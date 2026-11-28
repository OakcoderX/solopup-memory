#!/usr/bin/env node
/**
 * SoloPup 0.28 — Level-1 0-Token Offline Evaluation Harness
 *
 * Strictly offline, deterministic, 0 LLM calls / 0 tokens.
 * Measures 4 quantitative benchmarks against real SoloPup 0.28 modules:
 *   Suite A: 9-Query Chinese Natural Language Control Fixture
 *   Suite B: 30-Query Held-Out Blind Chinese Natural Query Suite (18 records, 4 domains)
 *   Suite C: 4-Session Cross-Preset 1-Hop Association Fixture (青岚计划)
 *   Suite D: 300-Record Bilingual Retrieval Latency Benchmark (50 queries)
 *
 * Usage:
 *   /opt/homebrew/bin/node eval/eval-028-level1.mjs
 *   /opt/homebrew/bin/node eval/eval-028-level1.mjs --json
 */

import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { rankLines } from '../retrieval.mjs'
import { openDerivedIndex, sqliteAvailable } from '../sqlite-index.mjs'
import { searchWorkspaceHistory, workspaceHistoryAvailable } from '../workspace-history.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = dirname(HERE)
const JSON_ONLY = process.argv.includes('--json')

// ── Shared Quantitative Helpers ─────────────────────────────────────────────

function percentile(sorted, p) {
  if (!sorted.length) return 0
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[idx]
}

function summarizeLatencies(samplesMs) {
  const sorted = [...samplesMs].sort((a, b) => a - b)
  const sum = sorted.reduce((acc, v) => acc + v, 0)
  return {
    count: sorted.length,
    minMs: Number((sorted[0] ?? 0).toFixed(4)),
    medianMs: Number(percentile(sorted, 50).toFixed(4)),
    p95Ms: Number(percentile(sorted, 95).toFixed(4)),
    maxMs: Number((sorted.at(-1) ?? 0).toFixed(4)),
    meanMs: Number((sorted.length ? sum / sorted.length : 0).toFixed(4)),
  }
}

function byteSize(value) {
  return Buffer.byteLength(typeof value === 'string' ? value : JSON.stringify(value), 'utf8')
}

function roundRate(num, den) {
  return den === 0 ? 0 : Number((num / den).toFixed(4))
}

function makeWorkspaceCtx(sessionsById, workspace = '/fixture/eval-workspace') {
  const header = (id, cwd = workspace) => ({ id, cwd, isSeeded: false, createdAt: 1000 })
  const caller = { id: 'eval-caller', header: header('eval-caller') }

  const data = Object.fromEntries(
    Object.entries(sessionsById).map(([id, text], idx) => {
      const h = header(id)
      const events = [
        {
          seq: 0,
          time: 1000 + idx * 10,
          type: 'user/message',
          surfaceOp: 'append',
          data: {
            id: `msg-${id}-0`,
            role: 'user',
            source: { kind: 'user' },
            content: [{ type: 'text', text }],
          },
        },
      ]
      return [id, { header: h, events, sizeBytes: Math.max(512, byteSize(text) + 256), revision: `rev-${id}` }]
    }),
  )

  const ctx = {
    workingDirectory: {
      get(session) {
        return session.header.cwd
      },
    },
    sessionPersistence: {
      stat(id) {
        const row = data[id]
        return { header: row.header, sizeBytes: row.sizeBytes, revision: row.revision }
      },
    },
    sessionQuery: {
      filterSessions() {
        return Object.values(data).map(({ header: h }) => ({ header: h, live: false }))
      },
      inspectSession(id, read) {
        const row = data[id]
        return read({
          header: row.header,
          inheritedEventCount: 0,
          seq: row.events.length,
          eventAt: (seq) => row.events[seq],
        })
      },
    },
  }

  return { ctx, caller }
}

// ── Suite A: 9-Query Chinese Natural Language Control Fixture ───────────────

async function runSuiteA() {
  const records = [
    { id: 'R1', file: 'MEMORY.md', line: 1, text: '内部试用暂用灰雾LUT，待定。' },
    { id: 'R2', file: 'MEMORY.md', line: 2, text: '院线版采用砂岩709调色预设。' },
    { id: 'R3', file: 'MEMORY.md', line: 3, text: '网播版采用玉桥Log调色预设。' },
  ]
  const TARGET_LINE = 2
  const DISTRACTOR_LINE = 3

  const queries = [
    '砂岩709',
    '院线版',
    '调色预设',
    '院线版采用砂岩709调色预设',
    '院线版最后定了哪套调色预设？',
    '正片上线时用哪一套画面颜色设置？',
    '院线版 调色预设',
    '调色预设 院线版',
    '院线版 调色预设？',
  ]

  const { ctx, caller } = makeWorkspaceCtx({
    'rec-1': records[0].text,
    'rec-2': records[1].text,
    'rec-3': records[2].text,
  })
  const whAvailable = workspaceHistoryAvailable(ctx)

  const rankLinesDetails = []
  const workspaceHistoryDetails = []
  const sqliteDetails = []
  const rankLatencies = []
  const whLatencies = []
  const sqliteLatencies = []
  const rankBytes = []
  const whBytes = []
  const sqliteBytes = []

  const sqliteIdx = sqliteAvailable() ? openDerivedIndex(':memory:') : null
  if (sqliteIdx) {
    sqliteIdx.sync(
      'suite-a',
      records.map((r) => ({ doc_id: r.id, record_id: r.id, file: r.file, line: r.line, text: r.text })),
    )
    sqliteIdx.search('warmup', { expandHops: 1, limit: 8 })
  }

  try {
    for (const query of queries) {
      // 1. rankLines
      const t0 = performance.now()
      const hits = rankLines(query, records)
      const dtRank = performance.now() - t0
      rankLatencies.push(dtRank)
      rankBytes.push(byteSize(hits))

      const hitLines = hits.map((h) => h.line)
      rankLinesDetails.push({
        query,
        targetHit: hitLines.includes(TARGET_LINE),
        targetTop1: hitLines[0] === TARGET_LINE,
        distractorLeaked: hitLines.includes(DISTRACTOR_LINE),
        hitLines,
        latencyMs: Number(dtRank.toFixed(4)),
        bytes: rankBytes.at(-1),
      })

      // 2. searchWorkspaceHistory
      const t1 = performance.now()
      const whRes = await searchWorkspaceHistory(ctx, { session: caller, query })
      const dtWh = performance.now() - t1
      whLatencies.push(dtWh)
      whBytes.push(byteSize(whRes.sessions))

      const sessionIds = whRes.sessions.map((s) => s.sessionId)
      workspaceHistoryDetails.push({
        query,
        status: whRes.status,
        targetHit: sessionIds.includes('rec-2'),
        targetTop1: sessionIds[0] === 'rec-2',
        distractorLeaked: sessionIds.includes('rec-3'),
        sessionIds,
        latencyMs: Number(dtWh.toFixed(4)),
        bytes: whBytes.at(-1),
      })

      // 3. sqliteIndex
      if (sqliteIdx) {
        const t2 = performance.now()
        const sqRes = sqliteIdx.search(query, { expandHops: 1, limit: 8 })
        const dtSq = performance.now() - t2
        sqliteLatencies.push(dtSq)
        const projected = sqRes.hits.map((h) => ({ file: h.file, line: h.line, text: h.text }))
        sqliteBytes.push(byteSize(projected))

        const sqLines = projected.map((h) => h.line)
        sqliteDetails.push({
          query,
          targetHit: sqLines.includes(TARGET_LINE),
          targetTop1: sqLines[0] === TARGET_LINE,
          distractorLeaked: sqLines.includes(DISTRACTOR_LINE),
          hitLines: sqLines,
          latencyMs: Number(dtSq.toFixed(4)),
          bytes: sqliteBytes.at(-1),
        })
      }
    }
  } finally {
    sqliteIdx?.close()
  }

  const rankHitCount = rankLinesDetails.filter((d) => d.targetHit).length
  const rankTop1Count = rankLinesDetails.filter((d) => d.targetTop1).length
  const rankDistractorCount = rankLinesDetails.filter((d) => d.distractorLeaked).length

  const whHitCount = workspaceHistoryDetails.filter((d) => d.targetHit).length
  const whTop1Count = workspaceHistoryDetails.filter((d) => d.targetTop1).length
  const whDistractorCount = workspaceHistoryDetails.filter((d) => d.distractorLeaked).length

  const sqHitCount = sqliteDetails.filter((d) => d.targetHit).length
  const sqTop1Count = sqliteDetails.filter((d) => d.targetTop1).length
  const sqDistractorCount = sqliteDetails.filter((d) => d.distractorLeaked).length

  return {
    name: 'Suite A — 9-Query Chinese Control Fixture',
    totalQueries: queries.length,
    workspaceHistoryAvailable: whAvailable,
    rankLines: {
      targetHitCount: rankHitCount,
      targetHitRate: roundRate(rankHitCount, queries.length),
      top1Count: rankTop1Count,
      top1Precision: roundRate(rankTop1Count, queries.length),
      distractorLeakCount: rankDistractorCount,
      distractorLeakRate: roundRate(rankDistractorCount, queries.length),
      distractorAppeared: rankDistractorCount > 0,
      latency: summarizeLatencies(rankLatencies),
      avgInjectedBytes: Math.round(rankBytes.reduce((a, b) => a + b, 0) / rankBytes.length),
      perQuery: rankLinesDetails,
    },
    searchWorkspaceHistory: {
      targetHitCount: whHitCount,
      targetHitRate: roundRate(whHitCount, queries.length),
      top1Count: whTop1Count,
      top1Precision: roundRate(whTop1Count, queries.length),
      distractorLeakCount: whDistractorCount,
      distractorLeakRate: roundRate(whDistractorCount, queries.length),
      distractorAppeared: whDistractorCount > 0,
      latency: summarizeLatencies(whLatencies),
      avgInjectedBytes: Math.round(whBytes.reduce((a, b) => a + b, 0) / whBytes.length),
      perQuery: workspaceHistoryDetails,
    },
    sqliteIndex: sqliteLatencies.length
      ? {
          targetHitCount: sqHitCount,
          targetHitRate: roundRate(sqHitCount, queries.length),
          top1Count: sqTop1Count,
          top1Precision: roundRate(sqTop1Count, queries.length),
          distractorLeakCount: sqDistractorCount,
          distractorLeakRate: roundRate(sqDistractorCount, queries.length),
          distractorAppeared: sqDistractorCount > 0,
          latency: summarizeLatencies(sqliteLatencies),
          avgInjectedBytes: Math.round(sqliteBytes.reduce((a, b) => a + b, 0) / sqliteBytes.length),
          perQuery: sqliteDetails,
        }
      : null,
  }
}

// ── Suite B: 30-Query Held-Out Blind Chinese Natural Query Suite ──────────────

function runSuiteB() {
  // 18-record corpus across 4 domains with realistic distractors & superseded items
  const corpus = [
    // Domain 1: Long novel / script revision (lines 1-5)
    { line: 1, domain: 'novel_revision', status: 'superseded', text: '《潮汐列车》初稿设定：主角顾远在第三幕将铜钥匙留给妹妹顾宁。' },
    { line: 2, domain: 'novel_revision', status: 'active', text: '《潮汐列车》终稿修订：顾远在第三幕改把怀表交到林骁手里，铜钥匙戏份删除。' },
    { line: 3, domain: 'novel_revision', status: 'active', text: '《潮汐列车》第12场夜戏对白节奏偏慢，需保留站台广播底噪。' },
    { line: 4, domain: 'novel_revision', status: 'active', text: '角色表备注：反派周振明左眉有旧伤，出场必须穿深灰长风衣。' },
    { line: 5, domain: 'novel_revision', status: 'distractor', text: '外传短篇《北站》初版：顾宁独自登上末班车，未携带任何信物。' },

    // Domain 2: Documentary post-production (lines 6-10)
    { line: 6, domain: 'doc_post', status: 'superseded', text: '纪录片《山河脉动》粗剪审片版音频采用双声道AAC导出，仅作内部核对。' },
    { line: 7, domain: 'doc_post', status: 'active', text: '纪录片《山河脉动》公映母版E04-Mix必须交付5.1环绕声WAV（48kHz/24bit）。' },
    { line: 8, domain: 'doc_post', status: 'active', text: '《山河脉动》字幕规范：片头片名使用思源宋体SemiBold，人名条统一左下角对齐。' },
    { line: 9, domain: 'doc_post', status: 'distractor', text: '《山河脉动》花絮短片EP02使用思源黑体Regular并输出竖屏9:16版本。' },
    { line: 10, domain: 'doc_post', status: 'active', text: 'DIT素材归档规则：A机与B机RAW母带均需双份校验MD5后封存至LTO-9磁带。' },

    // Domain 3: Multi-branch coding repo (lines 11-14)
    { line: 11, domain: 'coding_repo', status: 'superseded', text: '旧版legacy-v1分支鉴权中间件读取X-Legacy-Token请求头，下月下线。' },
    { line: 12, domain: 'coding_repo', status: 'active', text: '分支release/v2.4鉴权改造：网关统一校验Authorization Bearer JWT，禁用X-Legacy-Token。' },
    { line: 13, domain: 'coding_repo', status: 'active', text: 'PR-418合并后缓存层默认开启zstd压缩，Redis键前缀统一改为mem:v2:。' },
    { line: 14, domain: 'coding_repo', status: 'distractor', text: '分支feature/bench-cache仅在本地压测时临时关闭zstd压缩，禁止合入main。' },

    // Domain 4: Operations handoff (lines 15-18)
    { line: 15, domain: 'ops_handoff', status: 'superseded', text: '上季度运维交接旧规：每周二凌晨两点由值班A手动重启node-pool-A。' },
    { line: 16, domain: 'ops_handoff', status: 'active', text: '现行运维交接规程：每周四03:00自动滚动排空node-pool-B，禁止手动硬重启。' },
    { line: 17, domain: 'ops_handoff', status: 'active', text: '预发环境staging-hz告警阈值设为CPU持续85%超过5分钟即触发企业微信通知。' },
    { line: 18, domain: 'ops_handoff', status: 'distractor', text: '生产环境prod-bj告警阈值设为CPU持续92%超过3分钟触发电话呼叫。' },
  ].map((r) => ({ file: 'MEMORY.md', ...r }))

  // 30 blind natural Chinese user questions (varied syntax, colloquialisms, inverted order, mixed IDs)
  const testCases = [
    // Novel / script revision (8 queries)
    { id: 'B01', domain: 'novel_revision', query: '《潮汐列车》第三幕现在到底交出去什么物件？', targetLine: 2, distractorLines: [1, 5] },
    { id: 'B02', domain: 'novel_revision', query: '顾远在终稿里最后把怀表给了谁？', targetLine: 2, distractorLines: [1] },
    { id: 'B03', domain: 'novel_revision', query: '改完之后还要不要保留铜钥匙那段戏？', targetLine: 2, distractorLines: [1] },
    { id: 'B04', domain: 'novel_revision', query: '站台广播底噪 第12场夜戏怎么处理？', targetLine: 3, distractorLines: [] },
    { id: 'B05', domain: 'novel_revision', query: '周振明出场服装和外貌有什么硬性设定？', targetLine: 4, distractorLines: [] },
    { id: 'B06', domain: 'novel_revision', query: '长风衣 深灰 反派 眉伤', targetLine: 4, distractorLines: [] },
    { id: 'B07', domain: 'novel_revision', query: '《北站》外传里顾宁带信物上车了吗？', targetLine: 5, distractorLines: [1, 2] },
    { id: 'B08', domain: 'novel_revision', query: '初稿中铜钥匙原本打算留给谁？', targetLine: 1, distractorLines: [2, 5] },

    // Documentary post-production (8 queries)
    { id: 'B09', domain: 'doc_post', query: '《山河脉动》公映母版声音格式最后敲定的是什么？', targetLine: 7, distractorLines: [6] },
    { id: 'B10', domain: 'doc_post', query: 'E04-Mix 交付音频规格要求是多少？', targetLine: 7, distractorLines: [6] },
    { id: 'B11', domain: 'doc_post', query: '5.1环绕声 48kHz 公映母版 山河脉动', targetLine: 7, distractorLines: [6] },
    { id: 'B12', domain: 'doc_post', query: '内部粗剪审片的时候音频先导成什么格式？', targetLine: 6, distractorLines: [7] },
    { id: 'B13', domain: 'doc_post', query: '正片片名和人名条字体对齐怎么定的？', targetLine: 8, distractorLines: [9] },
    { id: 'B14', domain: 'doc_post', query: 'EP02花絮竖屏短片用的是哪款字体？', targetLine: 9, distractorLines: [8] },
    { id: 'B15', domain: 'doc_post', query: 'A机B机RAW素材拍完怎么校验封存？', targetLine: 10, distractorLines: [] },
    { id: 'B16', domain: 'doc_post', query: 'LTO-9 磁带 MD5 归档规则', targetLine: 10, distractorLines: [] },

    // Multi-branch coding repo (7 queries)
    { id: 'B17', domain: 'coding_repo', query: 'release/v2.4 分支现在到底用哪个鉴权请求头？', targetLine: 12, distractorLines: [11] },
    { id: 'B18', domain: 'coding_repo', query: '网关改用JWT以后X-Legacy-Token还能用吗？', targetLine: 12, distractorLines: [11] },
    { id: 'B19', domain: 'coding_repo', query: 'legacy-v1 旧版接口靠什么header做认证？', targetLine: 11, distractorLines: [12] },
    { id: 'B20', domain: 'coding_repo', query: 'PR-418 合进去之后Redis键前缀改成啥了？', targetLine: 13, distractorLines: [14] },
    { id: 'B21', domain: 'coding_repo', query: 'zstd压缩 缓存层 PR-418 mem:v2:', targetLine: 13, distractorLines: [14] },
    { id: 'B22', domain: 'coding_repo', query: '压测分支 feature/bench-cache 能合入 main 吗？', targetLine: 14, distractorLines: [13] },
    { id: 'B23', domain: 'coding_repo', query: '正式发布分支Bearer校验方案敲定了没？', targetLine: 12, distractorLines: [11] },

    // Operations handoff (7 queries)
    { id: 'B24', domain: 'ops_handoff', query: '现在值班排空节点池到底周几几点做，还要手动重启吗？', targetLine: 16, distractorLines: [15] },
    { id: 'B25', domain: 'ops_handoff', query: 'node-pool-B 滚动排空规程是怎么规定的？', targetLine: 16, distractorLines: [15] },
    { id: 'B26', domain: 'ops_handoff', query: '周二凌晨两点手动重启那个老办法是不是废掉了？', targetLine: 15, distractorLines: [16] },
    { id: 'B27', domain: 'ops_handoff', query: 'staging-hz 预发环境CPU告警拉到多少发企业微信？', targetLine: 17, distractorLines: [18] },
    { id: 'B28', domain: 'ops_handoff', query: '生产环境 prod-bj 电话告警触发条件是什么？', targetLine: 18, distractorLines: [17] },
    { id: 'B29', domain: 'ops_handoff', query: '企业微信通知 85% 5分钟 预发', targetLine: 17, distractorLines: [18] },
    { id: 'B30', domain: 'ops_handoff', query: '周四03:00 交接规程 禁止硬重启', targetLine: 16, distractorLines: [15] },
  ]

  const evaluateBatch = (runFn) => {
    const latencies = []
    const top3BytesList = []
    const details = []
    for (const tc of testCases) {
      const t0 = performance.now()
      const hits = runFn(tc.query)
      const dt = performance.now() - t0
      latencies.push(dt)

      const top3 = hits.slice(0, 3)
      const top3Lines = top3.map((h) => h.line)
      const allLines = hits.map((h) => h.line)
      const top3Bytes = byteSize(top3)
      top3BytesList.push(top3Bytes)

      const hitTop3 = top3Lines.includes(tc.targetLine)
      const hitAny = allLines.includes(tc.targetLine)
      const top1 = top3Lines[0] === tc.targetLine
      const distractorInTop3 = tc.distractorLines.some((d) => top3Lines.includes(d))
      const distractorOutranksTarget = tc.distractorLines.some((d) => {
        const dIdx = top3Lines.indexOf(d)
        const tIdx = top3Lines.indexOf(tc.targetLine)
        return dIdx !== -1 && (tIdx === -1 || dIdx < tIdx)
      })

      details.push({
        id: tc.id,
        domain: tc.domain,
        query: tc.query,
        targetLine: tc.targetLine,
        top3Lines,
        hitTop3,
        hitAny,
        top1,
        distractorInTop3,
        distractorOutranksTarget,
        top3Bytes,
        latencyMs: Number(dt.toFixed(4)),
      })
    }

    const total = details.length
    const top3Hits = details.filter((d) => d.hitTop3).length
    const anyHits = details.filter((d) => d.hitAny).length
    const top1Hits = details.filter((d) => d.top1).length
    const distractorLeakTop3 = details.filter((d) => d.distractorInTop3).length
    const distractorOutranks = details.filter((d) => d.distractorOutranksTarget).length

    const byDomain = {}
    for (const domain of ['novel_revision', 'doc_post', 'coding_repo', 'ops_handoff']) {
      const sub = details.filter((d) => d.domain === domain)
      byDomain[domain] = {
        queries: sub.length,
        top3HitRate: roundRate(sub.filter((d) => d.hitTop3).length, sub.length),
        top1Precision: roundRate(sub.filter((d) => d.top1).length, sub.length),
        distractorLeakTop3Rate: roundRate(sub.filter((d) => d.distractorInTop3).length, sub.length),
      }
    }

    return {
      total,
      top3Hits,
      anyHits,
      top1Hits,
      distractorLeakTop3,
      distractorOutranks,
      byDomain,
      latencies,
      top3BytesList,
      details,
    }
  }

  const base = evaluateBatch((q) => rankLines(q, corpus))

  let sqliteSummary = null
  const sqliteIdx = sqliteAvailable() ? openDerivedIndex(':memory:') : null
  if (sqliteIdx) {
    try {
      sqliteIdx.sync(
        'suite-b',
        corpus.map((r) => ({
          doc_id: `b-${r.line}`,
          record_id: `b-${r.line}`,
          file: r.file,
          line: r.line,
          status: 'active',
          text: r.text,
        })),
      )
      sqliteIdx.search('warmup', { expandHops: 1, limit: 8 })
      const sq = evaluateBatch((q) =>
        sqliteIdx.search(q, { expandHops: 1, limit: 8 }).hits.map((h) => ({ file: h.file, line: h.line, text: h.text })),
      )
      sqliteSummary = {
        totalQueries: sq.total,
        top3HitCount: sq.top3Hits,
        top3HitRate: roundRate(sq.top3Hits, sq.total),
        anyHitCount: sq.anyHits,
        anyHitRate: roundRate(sq.anyHits, sq.total),
        top1Count: sq.top1Hits,
        top1Precision: roundRate(sq.top1Hits, sq.total),
        distractorLeakTop3Count: sq.distractorLeakTop3,
        distractorLeakTop3Rate: roundRate(sq.distractorLeakTop3, sq.total),
        distractorOutranksTargetCount: sq.distractorOutranks,
        byDomain: sq.byDomain,
        latency: summarizeLatencies(sq.latencies),
        avgTop3Bytes: Math.round(sq.top3BytesList.reduce((a, b) => a + b, 0) / sq.top3BytesList.length),
        misses: sq.details.filter((d) => !d.hitTop3).map(({ id, domain, query, targetLine, top3Lines }) => ({
          id, domain, query, targetLine, top3Lines,
        })),
      }
    } finally {
      sqliteIdx.close()
    }
  }

  return {
    name: 'Suite B — 30-Query Held-Out Blind Chinese Suite',
    corpusSize: corpus.length,
    totalQueries: base.total,
    top3HitCount: base.top3Hits,
    top3HitRate: roundRate(base.top3Hits, base.total),
    anyHitCount: base.anyHits,
    anyHitRate: roundRate(base.anyHits, base.total),
    top1Count: base.top1Hits,
    top1Precision: roundRate(base.top1Hits, base.total),
    distractorLeakTop3Count: base.distractorLeakTop3,
    distractorLeakTop3Rate: roundRate(base.distractorLeakTop3, base.total),
    distractorOutranksTargetCount: base.distractorOutranks,
    byDomain: base.byDomain,
    latency: summarizeLatencies(base.latencies),
    avgTop3Bytes: Math.round(base.top3BytesList.reduce((a, b) => a + b, 0) / base.top3BytesList.length),
    misses: base.details.filter((d) => !d.hitTop3).map(({ id, domain, query, targetLine, top3Lines }) => ({
      id, domain, query, targetLine, top3Lines,
    })),
    sqliteIndex: sqliteSummary,
  }
}

// ── Suite C: 4-Session Cross-Preset 1-Hop Association Fixture (青岚计划) ─────

async function runSuiteC() {
  const sessions = [
    { id: 'A', file: 'MEMORY.md', line: 1, status: 'superseded', text: '青岚计划原版采用砂岩709。' },
    { id: 'B', file: 'MEMORY.md', line: 2, status: 'superseded_hop', text: '砂岩709对应院线交付规范：4K ProRes 4444。' },
    { id: 'C', file: 'MEMORY.md', line: 3, status: 'active_hop', text: '玉桥Log对应网播交付规范：1080p H.265 10bit。' },
    { id: 'D', file: 'MEMORY.md', line: 4, status: 'active', text: '青岚计划现行版本改用玉桥Log，不再使用砂岩709。' },
  ]
  const lineToId = new Map(sessions.map((s) => [s.line, s.id]))
  const query = '青岚计划'

  // Check gracefully whether sqlite-index.mjs exists in 0.28
  const sqliteIndexPath = join(ROOT, 'sqlite-index.mjs')
  const sqlitePresent = existsSync(sqliteIndexPath)
  let sqliteResult = null
  if (sqlitePresent) {
    try {
      const mod = await import(sqliteIndexPath)
      sqliteResult = { loaded: true, exports: Object.keys(mod) }
    } catch (err) {
      sqliteResult = { loaded: false, error: err.message }
    }
  }

  // Baseline rankLines single lookup
  const t0 = performance.now()
  const rankHits = rankLines(query, sessions)
  const rankLatencyMs = Number((performance.now() - t0).toFixed(4))
  const retrievedIdsRank = rankHits.map((h) => lineToId.get(h.line))

  // Also check searchWorkspaceHistory single lookup on the 4 sessions
  const { ctx, caller } = makeWorkspaceCtx(
    Object.fromEntries(sessions.map((s) => [s.id, s.text])),
  )
  const t1 = performance.now()
  const whRes = await searchWorkspaceHistory(ctx, { session: caller, query })
  const whLatencyMs = Number((performance.now() - t1).toFixed(4))
  const retrievedIdsWh = whRes.sessions.map((s) => s.sessionId)

  const evaluateIds = (ids) => {
    const retrievedSet = new Set(ids)
    const activeTargetD = retrievedSet.has('D')
    const active1HopC = retrievedSet.has('C')
    const supersededA = retrievedSet.has('A')
    const superseded1HopB = retrievedSet.has('B')
    // Active vs superseded discriminated if:
    //   1) D is ranked strictly before A (or A is excluded), AND
    //   2) C (active 1-hop) is retrieved while B (superseded 1-hop) is excluded or ranked below C & D.
    const dBeforeA = activeTargetD && (!supersededA || ids.indexOf('D') < ids.indexOf('A'))
    const activeHopWithoutSuperseded = active1HopC && !superseded1HopB
    return {
      retrievedIds: ids,
      retrievedDirect: { A: supersededA, D: activeTargetD },
      retrieved1Hop: { B: superseded1HopB, C: active1HopC },
      oneHopAssociationResolved: active1HopC,
      dRankedBeforeA: dBeforeA,
      activeVsSupersededDistinguished: dBeforeA && activeHopWithoutSuperseded && !supersededA,
    }
  }

  let sqliteIndexEval = null
  const sqliteIdx = sqliteAvailable() ? openDerivedIndex(':memory:') : null
  if (sqliteIdx) {
    try {
      sqliteIdx.sync(
        'suite-c',
        sessions.map((s) => ({
          doc_id: s.id,
          record_id: s.id,
          file: s.file,
          line: s.line,
          status: s.status === 'superseded' ? 'superseded' : 'active',
          ...(s.id === 'D' ? { supersedes: 'A' } : {}),
          text: s.text,
        })),
      )

      const tSq0 = performance.now()
      const activeRes = sqliteIdx.search(query, { includeSuperseded: false, expandHops: 1, limit: 8 })
      const activeLatencyMs = Number((performance.now() - tSq0).toFixed(4))
      const activeProjected = activeRes.hits.map((h) => ({ file: h.file, line: h.line, text: h.text }))

      const tSq1 = performance.now()
      const supRes = sqliteIdx.search(query, { includeSuperseded: true, expandHops: 1, limit: 8 })
      const supLatencyMs = Number((performance.now() - tSq1).toFixed(4))
      const supProjected = supRes.hits.map((h) => ({ file: h.file, line: h.line, text: h.text }))

      sqliteIndexEval = {
        activeOnly: {
          ...evaluateIds(activeRes.hits.map((h) => h.record_id)),
          expandedCount: activeRes.expandedCount,
          latencyMs: activeLatencyMs,
          injectedBytes: byteSize(activeProjected),
        },
        includeSuperseded: {
          ...evaluateIds(supRes.hits.map((h) => h.record_id)),
          supersededPaths: Object.fromEntries(supRes.hits.map((h) => [h.record_id, h.supersededPath])),
          viaHops: Object.fromEntries(supRes.hits.filter((h) => h.viaHop).map((h) => [h.record_id, h.viaHop])),
          expandedCount: supRes.expandedCount,
          latencyMs: supLatencyMs,
          injectedBytes: byteSize(supProjected),
        },
      }
    } finally {
      sqliteIdx.close()
    }
  }

  return {
    name: 'Suite C — 4-Session Cross-Preset 1-Hop Fixture (青岚计划)',
    query,
    sqliteIndexPresent: sqlitePresent,
    sqliteIndexResult: sqliteResult,
    rankLines: {
      ...evaluateIds(retrievedIdsRank),
      latencyMs: rankLatencyMs,
      injectedBytes: byteSize(rankHits),
    },
    searchWorkspaceHistory: {
      status: whRes.status,
      ...evaluateIds(retrievedIdsWh),
      latencyMs: whLatencyMs,
      injectedBytes: byteSize(whRes.sessions),
    },
    sqliteIndex: sqliteIndexEval,
  }
}

// ── Suite D: 300-Record Bilingual Retrieval Latency Benchmark ───────────────

function runSuiteD() {
  const domains = [
    { zh: '后期调色', en: 'color grading', codes: ['LUT-709', 'ACEScct', 'LogC4', 'ProRes4444'] },
    { zh: '声音混录', en: 'audio mixing', codes: ['Atmos-5.1', 'E04-Mix', 'WAV-48k', 'LUFS-24'] },
    { zh: '后端网关', en: 'gateway auth', codes: ['JWT-v2', 'PR-418', 'zstd-cache', 'mem-v2'] },
    { zh: '运维发布', en: 'ops rollout', codes: ['node-pool-B', 'staging-hz', 'prod-bj', 'LTO-9'] },
    { zh: '剧本修订', en: 'script revision', codes: ['SC-12', 'Draft-V3', 'Final-Cut', 'Cue-09'] },
  ]
  const actionsZh = ['确认采用', '禁止回退到', '现行规范要求', '已完成归档', '待制片复核']
  const actionsEn = ['enforced for', 'deprecated in favor of', 'verified pipeline on', 'archived snapshot of', 'pending signoff for']

  // Deterministic 300-record generator
  const records = []
  for (let i = 0; i < 300; i++) {
    const d = domains[i % domains.length]
    const code = d.codes[(i * 3) % d.codes.length]
    const altCode = d.codes[(i * 3 + 1) % d.codes.length]
    const az = actionsZh[i % actionsZh.length]
    const ae = actionsEn[(i * 2) % actionsEn.length]
    const batch = `B${String(Math.floor(i / 10) + 1).padStart(2, '0')}`
    const text = i % 2 === 0
      ? `[${batch}] ${d.zh}节点#${i + 1}：${az} ${code}，同步替换旧方案 ${altCode}（${d.en} milestone-${i + 1}）。`
      : `[${batch}] ${d.en} node #${i + 1}: ${ae} ${code} instead of ${altCode}; ${d.zh}验收编号 R-${1000 + i}。`
    records.push({ file: `store-${Math.floor(i / 50)}.md`, line: i + 1, text })
  }

  // 50 varied natural Chinese & English queries
  const queries = [
    // 25 Chinese natural queries
    '后期调色现在采用哪个LUT-709方案？',
    'LUT-709 ACEScct 调色规范',
    '声音混录 E04-Mix 确认采用什么格式？',
    '后端网关 PR-418 现行规范要求什么？',
    '运维发布 node-pool-B 怎么处理？',
    '剧本修订 SC-12 最后定了哪版？',
    'Draft-V3 Final-Cut 剧本修改',
    'staging-hz 告警验收编号是多少？',
    'ProRes4444 替换了哪个旧方案？',
    'LogC4 待制片复核的批次是哪个？',
    'Atmos-5.1 混录节点归档状态',
    'WAV-48k LUFS-24 声音验收',
    'JWT-v2 网关鉴权替换方案',
    'zstd-cache mem-v2 缓存开启了吗？',
    'prod-bj LTO-9 归档编号',
    'B01 后期调色 确认采用',
    'B12 运维发布 禁止回退',
    'B24 剧本修订 Final-Cut',
    'R-1041 验收编号对应哪条？',
    'R-1199 归档记录是什么？',
    '为什么现行规范要求使用 ACEScct？',
    '混录项目到底保留 WAV-48k 还是 Atmos-5.1？',
    '网关改造后还允许回退到旧方案吗？',
    'Cue-09 剧本节点现在归档了吗？',
    '制片复核 后期调色 milestone-11',
    // 25 English natural queries
    'color grading LUT-709 enforced pipeline',
    'audio mixing E04-Mix deprecated format',
    'gateway auth JWT-v2 verified pipeline',
    'ops rollout node-pool-B archived snapshot',
    'script revision Final-Cut pending signoff',
    'which milestone uses ACEScct instead of LogC4',
    'verified pipeline on ProRes4444',
    'archived snapshot of Atmos-5.1',
    'deprecated in favor of mem-v2',
    'staging-hz ops rollout milestone',
    'B05 gateway auth PR-418',
    'B18 color grading LogC4',
    'B30 audio mixing LUFS-24',
    'enforced for Draft-V3 script revision',
    'pending signoff for Cue-09',
    'R-1105 ops rollout node',
    'R-1255 color grading node',
    'zstd-cache instead of JWT-v2',
    'LTO-9 instead of prod-bj',
    'WAV-48k instead of E04-Mix',
    'rendering color grading milestones',
    'archived snapshots for audio mixing',
    'enforced gateway auth rules',
    'pending signoffs in script revision',
    'deprecated LUT-709 presets',
  ]

  // Warm up JIT once (not counted in measured 50 queries)
  rankLines('warmup LUT-709', records)

  const latencies = []
  const hitCounts = []
  const top3BytesList = []
  const fullBytesList = []

  for (const query of queries) {
    const t0 = performance.now()
    const hits = rankLines(query, records)
    const dt = performance.now() - t0
    latencies.push(dt)
    hitCounts.push(hits.length)
    top3BytesList.push(byteSize(hits.slice(0, 3)))
    fullBytesList.push(byteSize(hits))
  }

  let sqliteSuiteD = null
  const sqliteIdx = sqliteAvailable() ? openDerivedIndex(':memory:') : null
  if (sqliteIdx) {
    try {
      sqliteIdx.sync(
        'suite-d',
        records.map((r) => ({ doc_id: `d-${r.line}`, record_id: `d-${r.line}`, file: r.file, line: r.line, text: r.text })),
      )
      // Warm up JIT once (not counted in measured 50 queries)
      sqliteIdx.search('warmup LUT-709', { expandHops: 1, limit: 8 })

      const sqLatencies = []
      const sqHitCounts = []
      const sqTop3Bytes = []
      const sqFullBytes = []

      for (const query of queries) {
        const t0 = performance.now()
        const res = sqliteIdx.search(query, { expandHops: 1, limit: 8 })
        const dt = performance.now() - t0
        sqLatencies.push(dt)
        const projected = res.hits.map((h) => ({ file: h.file, line: h.line, text: h.text }))
        sqHitCounts.push(projected.length)
        sqTop3Bytes.push(byteSize(projected.slice(0, 3)))
        sqFullBytes.push(byteSize(projected))
      }

      sqliteSuiteD = {
        corpusSize: records.length,
        totalQueries: queries.length,
        queriesWithHits: sqHitCounts.filter((c) => c > 0).length,
        hitRate: roundRate(sqHitCounts.filter((c) => c > 0).length, queries.length),
        avgHitsPerQuery: Number((sqHitCounts.reduce((a, b) => a + b, 0) / queries.length).toFixed(2)),
        latency: summarizeLatencies(sqLatencies),
        avgTop3InjectedBytes: Math.round(sqTop3Bytes.reduce((a, b) => a + b, 0) / sqTop3Bytes.length),
        p95FullInjectedBytes: percentile([...sqFullBytes].sort((a, b) => a - b), 95),
      }
    } finally {
      sqliteIdx.close()
    }
  }

  return {
    name: 'Suite D — 300-Record Bilingual Retrieval Latency Benchmark',
    corpusSize: records.length,
    totalQueries: queries.length,
    queriesWithHits: hitCounts.filter((c) => c > 0).length,
    hitRate: roundRate(hitCounts.filter((c) => c > 0).length, queries.length),
    avgHitsPerQuery: Number((hitCounts.reduce((a, b) => a + b, 0) / queries.length).toFixed(2)),
    latency: summarizeLatencies(latencies),
    avgTop3InjectedBytes: Math.round(top3BytesList.reduce((a, b) => a + b, 0) / top3BytesList.length),
    p95FullInjectedBytes: percentile([...fullBytesList].sort((a, b) => a - b), 95),
    sqliteIndex: sqliteSuiteD,
  }
}

// ── Main & Reporting ────────────────────────────────────────────────────────

async function main() {
  const suiteA = await runSuiteA()
  const suiteB = runSuiteB()
  const suiteC = await runSuiteC()
  const suiteD = runSuiteD()

  const report = {
    version: 'solopup-0.28',
    harness: 'eval-028-level1',
    llmCalls: 0,
    tokensUsed: 0,
    timestamp: new Date().toISOString(),
    suites: { suiteA, suiteB, suiteC, suiteD },
  }

  if (JSON_ONLY) {
    console.log(JSON.stringify(report, null, 2))
    return
  }

  console.log('=== SoloPup 0.28 Level-1 0-Token Offline Evaluation ===')
  console.log(`LLM calls: ${report.llmCalls} | Tokens: ${report.tokensUsed}\n`)

  console.log('── Summary Table ──')
  console.table([
    {
      Suite: 'A (rankLines)',
      Queries: suiteA.totalQueries,
      'Hit Rate': `${suiteA.rankLines.targetHitCount}/9 (${(suiteA.rankLines.targetHitRate * 100).toFixed(1)}%)`,
      'Top-1': `${suiteA.rankLines.top1Count}/9`,
      'Distractor Leak': `${suiteA.rankLines.distractorLeakCount}/9`,
      'Median ms': suiteA.rankLines.latency.medianMs,
      'P95 ms': suiteA.rankLines.latency.p95Ms,
      'Avg Bytes': suiteA.rankLines.avgInjectedBytes,
    },
    {
      Suite: 'A (workspaceHistory)',
      Queries: suiteA.totalQueries,
      'Hit Rate': `${suiteA.searchWorkspaceHistory.targetHitCount}/9 (${(suiteA.searchWorkspaceHistory.targetHitRate * 100).toFixed(1)}%)`,
      'Top-1': `${suiteA.searchWorkspaceHistory.top1Count}/9`,
      'Distractor Leak': `${suiteA.searchWorkspaceHistory.distractorLeakCount}/9`,
      'Median ms': suiteA.searchWorkspaceHistory.latency.medianMs,
      'P95 ms': suiteA.searchWorkspaceHistory.latency.p95Ms,
      'Avg Bytes': suiteA.searchWorkspaceHistory.avgInjectedBytes,
    },
    ...(suiteA.sqliteIndex ? [{
      Suite: 'A (sqliteIndex)',
      Queries: suiteA.totalQueries,
      'Hit Rate': `${suiteA.sqliteIndex.targetHitCount}/9 (${(suiteA.sqliteIndex.targetHitRate * 100).toFixed(1)}%)`,
      'Top-1': `${suiteA.sqliteIndex.top1Count}/9`,
      'Distractor Leak': `${suiteA.sqliteIndex.distractorLeakCount}/9`,
      'Median ms': suiteA.sqliteIndex.latency.medianMs,
      'P95 ms': suiteA.sqliteIndex.latency.p95Ms,
      'Avg Bytes': suiteA.sqliteIndex.avgInjectedBytes,
    }] : []),
    {
      Suite: 'B (Blind 18-rec)',
      Queries: suiteB.totalQueries,
      'Hit Rate': `${suiteB.top3HitCount}/30 (${(suiteB.top3HitRate * 100).toFixed(1)}%)`,
      'Top-1': `${suiteB.top1Count}/30 (${(suiteB.top1Precision * 100).toFixed(1)}%)`,
      'Distractor Leak': `${suiteB.distractorLeakTop3Count}/30`,
      'Median ms': suiteB.latency.medianMs,
      'P95 ms': suiteB.latency.p95Ms,
      'Avg Bytes': suiteB.avgTop3Bytes,
    },
    ...(suiteB.sqliteIndex ? [{
      Suite: 'B (sqliteIndex 18-rec)',
      Queries: suiteB.sqliteIndex.totalQueries,
      'Hit Rate': `${suiteB.sqliteIndex.top3HitCount}/30 (${(suiteB.sqliteIndex.top3HitRate * 100).toFixed(1)}%)`,
      'Top-1': `${suiteB.sqliteIndex.top1Count}/30 (${(suiteB.sqliteIndex.top1Precision * 100).toFixed(1)}%)`,
      'Distractor Leak': `${suiteB.sqliteIndex.distractorLeakTop3Count}/30`,
      'Median ms': suiteB.sqliteIndex.latency.medianMs,
      'P95 ms': suiteB.sqliteIndex.latency.p95Ms,
      'Avg Bytes': suiteB.sqliteIndex.avgTop3Bytes,
    }] : []),
    {
      Suite: 'C (青岚计划 rankLines)',
      Queries: 1,
      'Hit Rate': `retrieved [${suiteC.rankLines.retrievedIds.join(',')}]`,
      'Top-1': suiteC.rankLines.retrievedIds[0] ?? 'none',
      'Distractor Leak': `A=${suiteC.rankLines.retrievedDirect.A}, B=${suiteC.rankLines.retrieved1Hop.B}`,
      'Median ms': suiteC.rankLines.latencyMs,
      'P95 ms': suiteC.rankLines.latencyMs,
      'Avg Bytes': suiteC.rankLines.injectedBytes,
    },
    ...(suiteC.sqliteIndex ? [
      {
        Suite: 'C (青岚计划 sqlite active)',
        Queries: 1,
        'Hit Rate': `retrieved [${suiteC.sqliteIndex.activeOnly.retrievedIds.join(',')}]`,
        'Top-1': suiteC.sqliteIndex.activeOnly.retrievedIds[0] ?? 'none',
        'Distractor Leak': `A=${suiteC.sqliteIndex.activeOnly.retrievedDirect.A}, B=${suiteC.sqliteIndex.activeOnly.retrieved1Hop.B}`,
        'Median ms': suiteC.sqliteIndex.activeOnly.latencyMs,
        'P95 ms': suiteC.sqliteIndex.activeOnly.latencyMs,
        'Avg Bytes': suiteC.sqliteIndex.activeOnly.injectedBytes,
      },
      {
        Suite: 'C (青岚计划 sqlite +sup)',
        Queries: 1,
        'Hit Rate': `retrieved [${suiteC.sqliteIndex.includeSuperseded.retrievedIds.join(',')}]`,
        'Top-1': suiteC.sqliteIndex.includeSuperseded.retrievedIds[0] ?? 'none',
        'Distractor Leak': `A=${suiteC.sqliteIndex.includeSuperseded.retrievedDirect.A}, B=${suiteC.sqliteIndex.includeSuperseded.retrieved1Hop.B}`,
        'Median ms': suiteC.sqliteIndex.includeSuperseded.latencyMs,
        'P95 ms': suiteC.sqliteIndex.includeSuperseded.latencyMs,
        'Avg Bytes': suiteC.sqliteIndex.includeSuperseded.injectedBytes,
      },
    ] : []),
    {
      Suite: 'D (300-rec Latency)',
      Queries: suiteD.totalQueries,
      'Hit Rate': `${suiteD.queriesWithHits}/50 (${(suiteD.hitRate * 100).toFixed(1)}%)`,
      'Top-1': `avg ${suiteD.avgHitsPerQuery} hits`,
      'Distractor Leak': 'n/a',
      'Median ms': suiteD.latency.medianMs,
      'P95 ms': suiteD.latency.p95Ms,
      'Avg Bytes': suiteD.avgTop3InjectedBytes,
    },
    ...(suiteD.sqliteIndex ? [{
      Suite: 'D (sqliteIndex 300-rec)',
      Queries: suiteD.sqliteIndex.totalQueries,
      'Hit Rate': `${suiteD.sqliteIndex.queriesWithHits}/50 (${(suiteD.sqliteIndex.hitRate * 100).toFixed(1)}%)`,
      'Top-1': `avg ${suiteD.sqliteIndex.avgHitsPerQuery} hits`,
      'Distractor Leak': 'n/a',
      'Median ms': suiteD.sqliteIndex.latency.medianMs,
      'P95 ms': suiteD.sqliteIndex.latency.p95Ms,
      'Avg Bytes': suiteD.sqliteIndex.avgTop3InjectedBytes,
    }] : []),
  ])

  console.log('\n── Full Structured JSON ──')
  console.log(JSON.stringify(report, null, 2))
}

await main()
