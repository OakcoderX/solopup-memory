import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync, existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { performance } from 'node:perf_hooks'
import { DatabaseSync } from 'node:sqlite'
import { createMemoryIndexCache, openDerivedIndex, sqliteAvailable } from '../sqlite-index.mjs'
import { indexLine, searchStore, writeMemory } from '../index.mjs'

test('sqliteAvailable & derived cache rebuild semantics (.cache/search.sqlite)', () => {
  assert.equal(sqliteAvailable(), true)
  const dir = mkdtempSync(join(tmpdir(), 'solopup-sqlite-'))
  try {
    const dbPath = join(dir, '.cache', 'search.sqlite')
    const idx = openDerivedIndex(dbPath)
    assert.ok(idx)
    const rows = [
      { doc_id: 'd1', record_id: 'r1', scope: 'project', file: 'MEMORY.md', line: 1, text: '《夜渡》终混母版导出 E01-Final。' },
    ]
    assert.deepEqual(idx.sync('rev-1', rows), { rebuilt: true, count: 1 })
    assert.deepEqual(idx.sync('rev-1', rows), { rebuilt: false })
    assert.deepEqual(idx.sync('rev-2', rows), { rebuilt: true, count: 1 })
    assert.ok(existsSync(dbPath))
    assert.equal(statSync(join(dir, '.cache')).mode & 0o777, 0o700)
    for (const file of [dbPath, dbPath + '-wal', dbPath + '-shm']) {
      assert.equal(statSync(file).mode & 0o777, 0o600)
    }
    idx.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('unicode61 indexes segmented Han words and recalls an embedded compound from a colloquial query', t => {
  const dir = mkdtempSync(join(tmpdir(), 'solopup-sqlite-segmentation-'))
  const dbPath = join(dir, 'search.sqlite')
  const idx = openDerivedIndex(dbPath)
  t.after(() => {
    idx.close()
    rmSync(dir, { recursive: true, force: true })
  })
  idx.sync('colloquial', [
    { doc_id: 'washroom', text: '社区活动室旁的洗手间全天开放。' },
    { doc_id: 'sink', text: '请到附近的水槽洗手。' },
  ])

  const db = new DatabaseSync(dbPath, { readOnly: true })
  try {
    const matches = db.prepare('SELECT d.doc_id FROM docs_fts JOIN docs d ON d.rowid = docs_fts.rowid WHERE docs_fts MATCH ?')
      .all('tokens : "洗手间"')
    assert.deepEqual(matches.map(row => row.doc_id), ['washroom'])
  } finally {
    db.close()
  }

  const { hits } = idx.search('请问附近哪儿能上洗手间啊？', { expandHops: 0 })
  assert.equal(hits[0]?.doc_id, 'washroom')
  assert.equal(hits[0].exactBonus, 0)
  assert.ok(hits[0].ftsNorm > hits[1].ftsNorm)
})

test('freshness uses the latest valid timestamp and applies the 30-day half-life before the result limit', t => {
  const idx = openDerivedIndex(':memory:')
  t.after(() => idx.close())
  const now = new Date('2026-06-30T12:00:00Z')
  const ago = days => new Date(now.getTime() - days * 86_400_000).toISOString()
  const text = 'Match the reference entry.'
  idx.sync('freshness', [
    { doc_id: 'old', text, createdAt: ago(60) },
    { doc_id: 'mid', text, updatedAt: ago(30), createdAt: ago(90) },
    { doc_id: 'recent', text, updatedAt: 'invalid', createdAt: ago(7.5) },
    { doc_id: 'current', text, updatedAt: ago(0), createdAt: ago(90) },
    { doc_id: 'future', text, updatedAt: ago(-1) },
    { doc_id: 'undated', text },
    { doc_id: 'invalid', text, updatedAt: null, createdAt: 'invalid' },
  ])
  const options = { now, expandHops: 0 }
  const hits = idx.search(text, options).hits
  const scores = new Map(hits.map(hit => [hit.doc_id, hit.score]))
  const baseScore = scores.get('undated')
  assert.ok(baseScore > 0)
  assert.deepEqual(hits.map(hit => hit.doc_id), ['current', 'future', 'undated', 'invalid', 'recent', 'mid', 'old'])
  assert.deepEqual(idx.search(text, { ...options, limit: 1 }).hits.map(hit => hit.doc_id), ['current'])
  for (const [id, days] of [['old', 60], ['mid', 30], ['recent', 7.5]]) {
    assert.ok(Math.abs(scores.get(id) / baseScore - (0.85 + 0.15 * Math.pow(0.5, days / 30))) < 1e-12, id)
  }
  for (const id of ['current', 'future', 'invalid']) assert.equal(scores.get(id), baseScore, id)
})

test('legacy derived caches stay readable and persist freshness metadata after rebuilding', t => {
  const dir = mkdtempSync(join(tmpdir(), 'solopup-sqlite-freshness-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const dbPath = join(dir, '.cache', 'search.sqlite')
  const text = 'Match the reference entry.'
  const rows = [{ doc_id: 'old', text, createdAt: '2026-04-01' }, { doc_id: 'new', text, createdAt: '2026-05-01' }]
  const options = { now: '2026-06-01', expandHops: 0 }

  let idx = openDerivedIndex(dbPath)
  idx.sync('one', rows)
  idx.close()
  const legacy = new DatabaseSync(dbPath)
  legacy.exec("ALTER TABLE docs DROP COLUMN modified_at; UPDATE meta SET value = '2:one' WHERE key = 'revision';")
  legacy.close()

  idx = openDerivedIndex(dbPath)
  const [first, second] = idx.search(text, options).hits
  assert.equal(first.score, second.score)
  assert.deepEqual(idx.sync('one', rows), { rebuilt: true, count: 2 })
  idx.close()

  idx = openDerivedIndex(dbPath)
  try {
    assert.deepEqual(idx.sync('one'), { rebuilt: false })
    assert.deepEqual(idx.search(text, options).hits.map(hit => hit.doc_id), ['new', 'old'])
  } finally {
    idx.close()
  }
})

test('freshness also ranks synonym-only and entity-expanded hits', t => {
  const idx = openDerivedIndex(':memory:')
  t.after(() => idx.close())
  const now = '2026-06-30'
  idx.sync('secondary freshness', [
    { doc_id: 'literal', text: '费用上限', entities: ['reference-link'] },
    { doc_id: 'synonym-old', text: 'The selected amount is 40.', tags: ['budget', 'cost'], createdAt: '2026-05-31' },
    { doc_id: 'synonym-new', text: 'The selected amount is 40.', tags: ['budget', 'cost'], createdAt: now },
    { doc_id: 'hop-old', text: 'A separate observation.', entities: ['reference-link'], createdAt: '2026-05-31' },
    { doc_id: 'hop-new', text: 'A separate observation.', entities: ['reference-link'], createdAt: now },
  ])
  const direct = idx.search('费用', { now, expandHops: 0 }).hits
  assert.deepEqual(direct.map(hit => hit.doc_id), ['literal', 'synonym-new', 'synonym-old'])
  const hops = idx.search('费用上限', { now }).hits.filter(hit => hit.viaHop)
  assert.deepEqual(hops.map(hit => hit.doc_id), ['hop-new', 'hop-old'])
  for (const [older, newer] of [[direct[2], direct[1]], [hops[1], hops[0]]]) {
    assert.ok(Math.abs(older.score / newer.score - 0.925) < 1e-12)
  }
})

test('ranked store search uses dates from source-backed index lines', t => {
  const dir = mkdtempSync(join(tmpdir(), 'solopup-store-freshness-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-01-01') })
  function write(summary, seed) {
    const hash = seed.repeat(64)
    writeMemory({
      type: 'reference', scope: 'global', dir, summary, line: indexLine('reference', summary, undefined, false),
      provenance: {
        basis: 'tool-context', sessionId: 'owner', callHash: hash,
        evidence: [{ messageId: seed, quote: summary, hash }],
      },
    })
  }
  write('Archive ref_42 with paper.', 'a')
  t.mock.timers.setTime(Date.parse('2026-06-30'))
  write('Attach ref_42 to metal.', 'b')
  const legacy = searchStore(dir, 'ref_42', { engine: 'js' }).hits
  const ranked = searchStore(dir, 'ref_42', { expandHops: 0 }).hits
  assert.match(legacy[0].text, /Archive/)
  assert.match(ranked[0].text, /Attach/)
  assert.match(ranked[1].text, /Archive/)
})

test('9 条中文自然问句与标识符混合查询均精确命中目标记录', () => {
  const idx = openDerivedIndex(':memory:')
  try {
    idx.sync('rev-9q', [
      {
        doc_id: 'target-color',
        record_id: 'r-color',
        scope: 'project',
        text: '《青岚计划》院线版调色预设最终敲定为玉桥Log，放弃早期的砂岩709方案。',
      },
      {
        doc_id: 'target-audio',
        record_id: 'r-audio',
        scope: 'project',
        text: '《夜渡》展映版声音交付必须保留船尾最后一声铃响，导出文件 E01-Final。',
      },
      {
        doc_id: 'target-api',
        record_id: 'r-api',
        scope: 'project',
        text: '会议音频通话统一调用 create_call，参数里同时传 source 与 targets。',
      },
      {
        doc_id: 'target-ver',
        record_id: 'r-ver',
        scope: 'project',
        text: '字幕切分脚本已升级到 v2.1，配置文件位于 docs/subtitles.md。',
      },
      {
        doc_id: 'target-cut',
        record_id: 'r-cut',
        scope: 'project',
        text: '《月台》主交付剪辑采用预设 CUT_A，试映版禁止覆盖母版。',
      },
      {
        doc_id: 'distractor-1',
        record_id: 'r-d1',
        scope: 'project',
        text: '剧组明天中午十二点在东门集合吃盒饭，最后定了加鸡腿。',
      },
      {
        doc_id: 'distractor-2',
        record_id: 'r-d2',
        scope: 'project',
        text: '海报背景保留原图，不要改动人物脸部光影。',
      },
    ])

    const cases = [
      ['院线版最后定了哪套调色预设？', 'target-color'],
      ['请问一下目前《青岚计划》采用的是哪个调色预设呢？', 'target-color'],
      ['《夜渡》展映版声音交付的时候用了什么规范？', 'target-audio'],
      ['E01-Final 是哪个片子的交付文件？', 'target-audio'],
      ['音频通话应该用哪个接口？', 'target-api'],
      ['create_call 要怎么传参数呀？', 'target-api'],
      ['请问字幕切分脚本现在用的是哪个版本？', 'target-ver'],
      ['《月台》主交付到底用的是哪一套剪辑预设？', 'target-cut'],
      ['砂岩709是不是被放弃了？', 'target-color'],
    ]

    for (const [query, expectedDocId] of cases) {
      const res = idx.search(query, { limit: 3 })
      assert.equal(res.engine, 'sqlite-fts5')
      assert.ok(res.hits.length >= 1, `query "${query}" should return at least 1 hit`)
      assert.equal(res.hits[0].doc_id, expectedDocId, `query "${query}" expected top hit ${expectedDocId}, got ${res.hits[0].doc_id}`)
    }
  } finally {
    idx.close()
  }
})

test('青岚计划 4-session 1-hop 实体扩展在单次调用返回 {D, C, A, B} 并区分 active 与 supersededPath', () => {
  const idx = openDerivedIndex(':memory:')
  try {
    idx.sync('rev-qinglan', [
      {
        doc_id: 'session-A',
        record_id: 'A',
        scope: 'project',
        text: '《青岚计划》院线版调色预设暂定采用砂岩709。',
      },
      {
        doc_id: 'session-B',
        record_id: 'B',
        scope: 'project',
        text: '砂岩709在高光部分容易偏青，需要手动压低蓝通道曲线。',
      },
      {
        doc_id: 'session-C',
        record_id: 'C',
        scope: 'project',
        supersedes: 'A',
        text: '《青岚计划》院线版调色预设最终改用玉桥Log。',
      },
      {
        doc_id: 'session-D',
        record_id: 'D',
        scope: 'project',
        text: '玉桥Log暗部颗粒参数固定为 0.15，输出院线 DCP 母版。',
      },
    ])

    const res = idx.search('院线版最后定了哪套调色预设？', { expandHops: 1, limit: 8 })
    const ids = res.hits.map((h) => h.record_id)
    assert.deepEqual(new Set(ids), new Set(['D', 'C', 'A', 'B']))
    assert.ok(res.expandedCount >= 1)

    const byId = new Map(res.hits.map((h) => [h.record_id, h]))
    assert.equal(byId.get('C').supersededPath, false)
    assert.equal(byId.get('D').supersededPath, false)
    assert.equal(byId.get('A').supersededPath, true)
    assert.equal(byId.get('B').supersededPath, true)

    // B is only reachable via 1-hop from A through 砂岩709
    assert.equal(byId.get('B').viaHop?.fromRecordId, 'A')
    assert.equal(byId.get('B').viaHop?.entity, '砂岩709')

    // D is reachable via 1-hop from C through 玉桥Log (or direct + active)
    if (byId.get('D').viaHop) {
      assert.equal(byId.get('D').viaHop.fromRecordId, 'C')
      assert.equal(byId.get('D').viaHop.entity, '玉桥Log')
    }

    // Active path hits (D, C) must rank strictly above superseded path hits (A, B)
    const firstSupersededIdx = res.hits.findIndex((h) => h.supersededPath)
    const lastActiveIdx = res.hits.map((h) => h.supersededPath).lastIndexOf(false)
    assert.ok(lastActiveIdx >= 0 && firstSupersededIdx > lastActiveIdx)
  } finally {
    idx.close()
  }
})

test('1-hop 扩展若同时存在 active 与 superseded 来源，保留 active 路径而不误标 supersededPath', () => {
  const idx = openDerivedIndex(':memory:')
  try {
    idx.sync('rev-shared-hop', [
      {
        doc_id: 'old-A',
        record_id: 'A',
        text: '《青岚计划》初版选用玉桥Log。',
      },
      {
        doc_id: 'new-C',
        record_id: 'C',
        supersedes: 'A',
        text: '《青岚计划》复审确认继续使用玉桥Log并调整高光。',
      },
      {
        doc_id: 'detail-D',
        record_id: 'D',
        text: '玉桥Log 的 gamma 参数统一锁定 2.4。',
      },
    ])

    const res = idx.search('《青岚计划》', { expandHops: 1, limit: 8 })
    const byId = new Map(res.hits.map((h) => [h.record_id, h]))
    assert.equal(byId.get('C').supersededPath, false)
    assert.equal(byId.get('A').supersededPath, true)
    assert.equal(byId.get('D').supersededPath, false)
    assert.equal(byId.get('D').viaHop?.fromRecordId, 'C')
  } finally {
    idx.close()
  }
})

test('branch / scope / edition / includeSuperseded 过滤语义准确隔离', () => {
  const idx = openDerivedIndex(':memory:')
  try {
    idx.sync('rev-branch', [
      { doc_id: 'proj-global', record_id: 'g1', scope: 'project', branch: null, edition: 'theatrical', text: '《青岚计划》全局交付规范：禁止覆盖原始素材。' },
      { doc_id: 'feat-a', record_id: 'ba1', scope: 'project', branch: 'feat-color', edition: 'theatrical', text: '《青岚计划》分支实验：尝试砂岩709高反差。' },
      { doc_id: 'feat-b', record_id: 'bb1', scope: 'project', branch: 'feat-audio', edition: 'festival', text: '《青岚计划》声效分支：混音提升 2dB。' },
      { doc_id: 'user-pref', record_id: 'u1', scope: 'user', branch: null, edition: null, text: '《青岚计划》个人偏好：审片用耳机。' },
      { doc_id: 'old-status', record_id: 's1', scope: 'project', branch: null, status: 'superseded', text: '《青岚计划》旧规范已废弃。' },
    ])

    // Unscoped branch query: only branch IS NULL (and status != 'superseded')
    const noBranch = idx.search('青岚计划', { limit: 10 }).hits.map((h) => h.doc_id)
    assert.deepEqual(new Set(noBranch), new Set(['proj-global', 'user-pref']))

    // Branch A: sees branch IS NULL + feat-color, never feat-audio
    const branchA = idx.search('青岚计划', { branch: 'feat-color', limit: 10 }).hits.map((h) => h.doc_id)
    assert.deepEqual(new Set(branchA), new Set(['proj-global', 'user-pref', 'feat-a']))

    // Branch B: sees branch IS NULL + feat-audio, never feat-color
    const branchB = idx.search('青岚计划', { branch: 'feat-audio', limit: 10 }).hits.map((h) => h.doc_id)
    assert.deepEqual(new Set(branchB), new Set(['proj-global', 'user-pref', 'feat-b']))

    // Scope + edition + includeSuperseded
    const scoped = idx.search('青岚计划', { scope: 'project', branch: 'feat-color', edition: 'theatrical', limit: 10 }).hits.map((h) => h.doc_id)
    assert.deepEqual(new Set(scoped), new Set(['proj-global', 'feat-a']))

    const withSup = idx.search('青岚计划', { includeSuperseded: true, limit: 10 }).hits.map((h) => h.doc_id)
    assert.ok(withSup.includes('old-status'))
  } finally {
    idx.close()
  }
})

test('300 条记录混合检索中位延迟 < 5 ms', () => {
  const idx = openDerivedIndex(':memory:')
  try {
    const rows = []
    for (let i = 0; i < 295; i += 1) {
      rows.push({
        doc_id: `bg-${i}`,
        record_id: `bg-${i}`,
        scope: 'project',
        file: `notes-${i % 10}.md`,
        line: i + 1,
        text: `第 ${i} 条项目日志：场景 S${100 + i} 完成粗剪与素材归档，参考 config_${i}.json，版本 v1.${i % 9}.0。`,
      })
    }
    rows.push(
      { doc_id: 'needle-1', record_id: 'n1', scope: 'project', text: '《青岚计划》院线版调色预设最终定为玉桥Log，保留胶片颗粒。' },
      { doc_id: 'needle-2', record_id: 'n2', scope: 'project', text: '玉桥Log 在暗部保留 0.15 颗粒并输出 E01-Final。' },
      { doc_id: 'needle-3', record_id: 'n3', scope: 'project', text: '音频接口 create_call 必须同时传入 source 与 targets。' },
      { doc_id: 'needle-4', record_id: 'n4', scope: 'project', text: '《夜渡》展映版保留船尾最后一声铃响。' },
      { doc_id: 'needle-5', record_id: 'n5', scope: 'project', text: '字幕切分工具 docs/subtitles.md 已更新至 v2.1。' },
    )
    const syncRes = idx.sync('rev-300', rows)
    assert.equal(syncRes.rebuilt, true)
    assert.equal(syncRes.count, 300)

    const queries = [
      '院线版最后定了哪套调色预设？',
      'create_call 参数有哪些？',
      '《夜渡》展映版声音有什么要求？',
      '字幕切分现在用的是哪个版本？',
      'S142 素材归档情况怎么样？',
    ]

    // Warmup
    for (const q of queries) idx.search(q, { expandHops: 1, limit: 8 })

    const timings = []
    for (let round = 0; round < 5; round += 1) {
      for (const q of queries) {
        const t0 = performance.now()
        const res = idx.search(q, { expandHops: 1, limit: 8 })
        const dt = performance.now() - t0
        assert.ok(res.hits.length >= 1)
        timings.push(dt)
      }
    }
    timings.sort((a, b) => a - b)
    const medianMs = timings[Math.floor(timings.length / 2)]
    console.log(`  [bench] 300-record search median latency: ${medianMs.toFixed(3)} ms (min=${timings[0].toFixed(3)} ms, max=${timings[timings.length - 1].toFixed(3)} ms)`)
    assert.ok(medianMs < 5, `expected median latency < 5 ms, got ${medianMs.toFixed(3)} ms`)
  } finally {
    idx.close()
  }
})

test('青岚计划否定实体阻断：active D 提及「不再使用砂岩709」不误连 B；includeSuperseded 控制 A/B 可见性与排序', () => {
  const idx = openDerivedIndex(':memory:')
  try {
    idx.sync('rev-neg-qinglan', [
      {
        doc_id: 'session-A',
        record_id: 'A',
        scope: 'project',
        status: 'superseded',
        text: '《青岚计划》初版暂定采用砂岩709。',
      },
      {
        doc_id: 'session-B',
        record_id: 'B',
        scope: 'project',
        text: '砂岩709在高光部分容易偏青，需要压低蓝通道曲线。',
      },
      {
        doc_id: 'session-C',
        record_id: 'C',
        scope: 'project',
        text: '玉桥Log暗部颗粒参数固定为 0.15，输出院线 DCP 母版。',
      },
      {
        doc_id: 'session-D',
        record_id: 'D',
        scope: 'project',
        supersedes: 'A',
        text: '青岚计划现行版本改用玉桥Log，不再使用砂岩709。',
      },
    ])

    const activeOnly = idx.search('青岚计划现行版本用的哪套方案？', { includeSuperseded: false, expandHops: 1, limit: 8 })
    assert.deepEqual(activeOnly.hits.map((h) => h.record_id), ['D', 'C'])
    assert.equal(activeOnly.hits[1].viaHop?.fromRecordId, 'D')
    assert.equal(activeOnly.hits[1].viaHop?.entity, '玉桥Log')
    assert.equal(activeOnly.hits[1].supersededPath, false)

    const withSup = idx.search('青岚计划现行版本用的哪套方案？', { includeSuperseded: true, expandHops: 1, limit: 8 })
    const byId = new Map(withSup.hits.map((h) => [h.record_id, h]))
    assert.deepEqual(new Set(withSup.hits.map((h) => h.record_id)), new Set(['D', 'C', 'A', 'B']))
    assert.equal(byId.get('D').supersededPath, false)
    assert.equal(byId.get('C').supersededPath, false)
    assert.equal(byId.get('A').supersededPath, true)
    assert.equal(byId.get('B').supersededPath, true)
    assert.equal(byId.get('B').viaHop?.fromRecordId, 'A')
    assert.equal(byId.get('B').viaHop?.entity, '砂岩709')

    const firstSupIdx = withSup.hits.findIndex((h) => h.supersededPath)
    const lastActiveIdx = withSup.hits.map((h) => h.supersededPath).lastIndexOf(false)
    assert.ok(lastActiveIdx >= 0 && firstSupIdx > lastActiveIdx)
  } finally {
    idx.close()
  }
})

test('createMemoryIndexCache: 零磁盘 I/O 的 LRU 缓存淘汰并自动关闭淘汰实例', () => {
  const cache = createMemoryIndexCache(2)
  try {
    const idx1 = cache.get('k1', 'rev-1', [{ doc_id: 'd1', record_id: 'r1', text: '《青岚计划》使用玉桥Log。' }])
    const idx2 = cache.get('k2', 'rev-1', [{ doc_id: 'd2', record_id: 'r2', text: '《夜渡》使用 E01-Final。' }])
    assert.ok(idx1 && idx2)
    assert.equal(cache.get('k1', 'rev-1', []), idx1)

    // Inserting k3 should evict k2 (since k1 was touched most recently)
    const idx3 = cache.get('k3', 'rev-1', [{ doc_id: 'd3', record_id: 'r3', text: '《月台》使用 CUT_A。' }])
    assert.ok(idx3)
    assert.throws(() => idx2.search('E01-Final'), /closed/)
    assert.equal(idx1.search('玉桥Log').hits[0].doc_id, 'd1')

    const idx2Reloaded = cache.get('k2', 'rev-2', [{ doc_id: 'd2', record_id: 'r2', text: '《夜渡》使用 E01-Final。' }])
    assert.notEqual(idx2Reloaded, idx2)
    assert.equal(idx2Reloaded.search('E01-Final').hits[0].doc_id, 'd2')
  } finally {
    cache.clear()
  }
})

test('FTS5 异常符号安全降级与多子句弱匹配质量过滤', () => {
  const idx = openDerivedIndex(':memory:')
  try {
    idx.sync('rev-safe', [
      { doc_id: 'emoji', record_id: 'e1', text: '现场机位标记 🎥 已归档。' },
      { doc_id: 'cpp', record_id: 'c1', text: '渲染模块使用 C++20 编译。' },
      { doc_id: 'strong', record_id: 's1', text: '《青岚计划》院线版调色预设最终定为玉桥Log。' },
      { doc_id: 'weak-noise', record_id: 'w1', text: '在线版讨论一下明天盒饭。' },
    ])

    for (const weird of ['🎥', 'C++', 'a"b*c:^()', '(foo OR [bar])']) {
      const res = idx.search(weird, { limit: 5 })
      assert.equal(res.engine, 'sqlite-fts5')
    }
    assert.equal(idx.search('🎥', { limit: 5 }).hits[0].doc_id, 'emoji')

    const multi = idx.search('院线版最后定了哪套调色预设？', { limit: 8 })
    assert.deepEqual(multi.hits.map((h) => h.doc_id), ['strong'])
  } finally {
    idx.close()
  }
})

test('已落盘数据库未重建直接检索时懒加载 featureCache，且长查询优先保留标识符词元', () => {
  const dir = mkdtempSync(join(tmpdir(), 'solopup-sqlite-reopen-'))
  try {
    const dbPath = join(dir, '.cache', 'search.sqlite')
    const idx1 = openDerivedIndex(dbPath)
    assert.ok(idx1)
    idx1.sync('rev-disk-1', [
      { doc_id: 'target-id', record_id: 'r1', scope: 'project', text: '处理订单幂等校验需调用 ledger_write_v2 并传入 trace_token。' },
      { doc_id: 'noise-1', record_id: 'r2', scope: 'project', text: '常规流程检查系统日志与队列状态即可。' },
    ])
    idx1.close()

    const idx2 = openDerivedIndex(dbPath)
    assert.ok(idx2)
    assert.deepEqual(idx2.sync('rev-disk-1', []), { rebuilt: false })

    // Long query with >40 generic prose words before the identifier at the tail
    const words = [
      'about', 'above', 'across', 'after', 'again', 'against', 'almost', 'alone', 'along', 'already',
      'always', 'among', 'another', 'around', 'because', 'before', 'behind', 'below', 'between', 'beyond',
      'common', 'couple', 'course', 'current', 'during', 'either', 'enough', 'every', 'first', 'follow',
      'further', 'general', 'however', 'inside', 'instead', 'little', 'matter', 'middle', 'nearly', 'normal',
      'often', 'order', 'other', 'outside', 'rather',
    ]
    const filler = words.join(' ')
    const res1 = idx2.search(`${filler} ledger_write_v2`, { limit: 5 })
    assert.ok(res1.hits.length >= 1)
    assert.equal(res1.hits[0].doc_id, 'target-id')

    // Second search hits populated featureCache
    const res2 = idx2.search(`${filler} ledger_write_v2`, { limit: 5 })
    assert.equal(res2.hits[0].doc_id, 'target-id')
    idx2.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

 test('disk cache reopens warm and recovers corrupt bytes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'derived-recovery-'))
  const path = join(dir, 'search.sqlite')
  try {
    let index = openDerivedIndex(path)
    index.sync('stable', [])
    index.close()
    index = openDerivedIndex(path)
    const start = performance.now()
    assert.deepEqual(index.sync('stable', []), { rebuilt: false })
    assert.ok(performance.now() - start < 2)
    index.close()
    writeFileSync(path, 'invalid sqlite cache')
    index = openDerivedIndex(path)
    assert.deepEqual(index.sync('stable', []), { rebuilt: true, count: 0 })
    index.close()
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
