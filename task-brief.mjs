/**
 * Task- and executed-tool-focused active brief for SoloPup Memory.
 * Pure ESM, zero third-party dependencies. Derived SQLite index is strictly a cache.
 */

import { createHash } from 'node:crypto'
import { normalizeQuery } from './query-normalize.mjs'
import { rankLines } from './retrieval.mjs'
import { frameIntegrity, isSmelly, normalizeText, sanitizeForInjection } from './security.mjs'
import { createMemoryIndexCache, sqliteAvailable } from './sqlite-index.mjs'

const HEADER = '## 当前任务重点约定（按本轮任务与工具检索）'
const MAX_ENTRY_BYTES = 680
const MAX_VERBATIM_BYTES = 240
const QUERY_HEAD_CHARS = 1200
const QUERY_TAIL_CHARS = 600

const GENERIC_TOOLS = new Set([
  'read', 'write', 'edit', 'apply_patch', 'file_edit', 'file_write',
  'bash', 'workspace_bash', 'shell', 'run_command',
  'grep', 'glob', 'find', 'ls', 'cat', 'head', 'tail', 'list_dir', 'view_file',
  'search', 'fetch', 'http_request', 'api_fetch', 'request', 'call_api', 'invoke',
  'continuity_search',
])

const GENERIC_MCP_ACTIONS = new Set([
  'read', 'write', 'edit', 'bash', 'workspace_bash', 'shell', 'run_command',
  'api_fetch', 'http_request', 'request', 'fetch', 'call_api', 'invoke',
])

const HTTP_PATH_BOILERPLATE = new Set(['api', 'rest', 'graphql', 'v1', 'v2', 'v3', 'v4', 'public', 'internal'])

const DELIVERY_CONVENTION_RE = /(?:changelog|release[- ]notes?|release[- ]tier|\.changes\/|monotonic|customer\s+(?:delivery|integration|engagement)|contracting\s+engagement|structured\s+error|minor\s+version|bump\b[^.\n]{0,20}version|runnable\s+example|public\s+api|变更日志|更新日志|版本号|可运行示例|示例代码|公开\s*api|交付物)/iu
const MCP_MENTION_RE = /\bmcp__[a-z0-9_-]+__/iu
const READ_ONLY_ACTION_RE = /^(?:get|list|find|search|read|fetch|query|check|inspect|describe|view|show|count)(?:_|$)/iu
const SCOPE_PREFIX_RE = /^-\s*\[(?:user|feedback|project|reference|global)\]\s*/iu
const BARE_SCOPE_PREFIX_RE = /^\[(?:user|feedback|project|reference|global)\]\s*/iu
const REPO_DELIVERY_QUERY_RE = /(?:\b(?:repo(?:sitory)?|code(?:base)?|file|files|module|package|library|sdk|cli|api|function|class|method|endpoint|feature|implement|refactor|commit|pr|pull\s+request|release|version|changelog|readme|docs?|documentation|markdown|example|test|tests|script|fix|bug|patch)\b|代码|仓库|项目|文件|模块|函数|接口|文档|说明|变更|版本|发布|实现|重构|新增|修复|测试|脚本|示例)/iu
const PUBLIC_SURFACE_QUERY_RE = /(?:\b(?:exports?|public\s+\w+|top[- ]level)\b|公开\s*(?:接口|类型|函数)|导出)/iu
const USER_FACING_DOC_RE = /(?:\b(?:changelog|release[- ]notes?|runnable\s+example|public\s+api)\b|变更日志|更新日志|可运行示例|公开\s*api)/iu
const ANCHOR_RE = /(?:mcp__[a-z0-9_-]+__[a-z0-9_]+|[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+|[A-Za-z0-9]+(?:-[A-Za-z0-9]+)+|v?\d+(?:\.\d+){1,3}(?:-[A-Za-z0-9]+)?|[A-Za-z0-9_.-]+\.(?:mjs|js|ts|py|md|json|yaml|yml))/gu
const QUERY_ANCHOR_RE = /(?:mcp__[a-z0-9_-]+__[a-z0-9_]+|[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+|[A-Za-z][a-z0-9]+(?:[A-Z][a-z0-9]*)+|[A-Za-z0-9]+(?:-[A-Za-z0-9]+)+|v?\d+(?:\.\d+){1,3}(?:-[A-Za-z0-9]+)?|[A-Za-z0-9_.-]+\.(?:mjs|js|ts|py|md|json|yaml|yml))/gu
const BACKTICK_ANCHOR_RE = /`([^`\n]{2,60})`/gu
const JSON_KEY_ANCHOR_RE = /"([A-Za-z_][A-Za-z0-9_]{1,40})"\s*:/gu
const VERBATIM_LABEL_RE = /\bverbatim\s*:/giu
const MCP_SERVER_PHRASE_RE = /\bmcp\s+server\s+([a-z0-9_-]{2,})/giu

const SAFE_ENTRIES_CACHE_MAX = 16
const safeEntriesCache = new Map()
const briefIndexCache = createMemoryIndexCache(16)

/** Clear the bounded in-memory caches used for task brief filtering and SQLite indexing. */
export function clearTaskBriefCache() {
  briefIndexCache.clear()
  safeEntriesCache.clear()
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function sliceUtf8(text, maxBytes) {
  if (maxBytes <= 0) return ''
  let out = ''
  let bytes = 0
  for (const ch of text) {
    const chBytes = Buffer.byteLength(ch, 'utf8')
    if (bytes + chBytes > maxBytes) break
    out += ch
    bytes += chBytes
  }
  return out
}

function clipBriefItem(text, maxEntryBytes = MAX_ENTRY_BYTES) {
  const clean = String(text ?? '').replace(/\s+/gu, ' ').trim()
  if (Buffer.byteLength(clean, 'utf8') <= maxEntryBytes) return clean
  const ellipsisBytes = Buffer.byteLength('…', 'utf8')
  const verbatimStart = clean.indexOf(' | Verbatim: ')
  if (verbatimStart >= 0) {
    const tail = clean.slice(verbatimStart)
    const tailBudget = Math.min(MAX_VERBATIM_BYTES, maxEntryBytes - ellipsisBytes)
    let keptTail = tail
    if (Buffer.byteLength(tail, 'utf8') > tailBudget) {
      const excludeStart = tail.indexOf(' | Exclude: ')
      const verbatim = excludeStart < 0 ? tail : tail.slice(0, excludeStart)
      if (Buffer.byteLength(verbatim, 'utf8') <= tailBudget) {
        keptTail = verbatim
      } else {
        const prefix = sliceUtf8(verbatim, tailBudget - ellipsisBytes)
        const lastComma = prefix.lastIndexOf(',')
        keptTail = (lastComma < 0 ? prefix.trimEnd() : prefix.slice(0, lastComma)) + '…'
      }
    }
    const prose = clean.slice(0, verbatimStart)
    const proseBudget = maxEntryBytes - Buffer.byteLength(keptTail, 'utf8') - ellipsisBytes
    return `${sliceUtf8(prose, proseBudget).trimEnd()}…${keptTail}`
  }

  const basePrefix = sliceUtf8(clean, maxEntryBytes - ellipsisBytes)

  const missingAnchors = []
  const seen = new Set()
  for (const match of clean.matchAll(ANCHOR_RE)) {
    const anchor = match[0]
    const key = anchor.toLowerCase()
    if (seen.has(key) || basePrefix.includes(anchor)) continue
    seen.add(key)
    missingAnchors.push(anchor)
  }

  if (missingAnchors.length > 0) {
    const keptAnchors = []
    let anchorBytes = Buffer.byteLength(' … ', 'utf8')
    for (const anchor of missingAnchors) {
      const add = (keptAnchors.length ? 1 : 0) + Buffer.byteLength(anchor, 'utf8')
      if (anchorBytes + add > Math.min(180, Math.floor(maxEntryBytes / 2))) break
      keptAnchors.push(anchor)
      anchorBytes += add
    }
    if (keptAnchors.length > 0) {
      const tail = ` … ${keptAnchors.join(' ')}`
      const prefixBudget = maxEntryBytes - Buffer.byteLength(tail, 'utf8')
      if (prefixBudget >= 80) {
        return `${sliceUtf8(clean, prefixBudget).trimEnd()}${tail}`
      }
    }
  }

  return `${basePrefix.trimEnd()}…`
}

function dedupeTokens(tokens) {
  const out = []
  const seen = new Set()
  for (const token of tokens) {
    const clean = String(token ?? '').trim()
    if (!clean) continue
    const key = clean.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(clean)
  }
  return out
}

function extractToolInfo(executedTools) {
  const mutatingQueryTokens = []
  const readQueryTokens = []
  const mutatingActionTokens = []
  const readActionTokens = []
  const mutatingFullTokens = []
  const readFullTokens = []
  const mutatingGroupMap = new Map()
  let hasMcpTool = false

  const seenMutQuery = new Set()
  const seenReadQuery = new Set()
  const seenMutAction = new Set()
  const seenReadAction = new Set()
  const seenMutFull = new Set()
  const seenReadFull = new Set()

  const pushUnique = (list, seen, token) => {
    const clean = String(token ?? '').trim()
    if (!clean) return
    const key = clean.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    list.push(clean)
  }

  const upsertMutatingGroup = (rawKey, { fullAliases = [], actionTokens = [], action = '', queryTokens = [], recencyIdx }) => {
    const key = String(rawKey ?? '').trim().toLowerCase()
    if (!key) return
    let group = mutatingGroupMap.get(key)
    if (!group) {
      group = {
        key,
        fullAliases: [],
        actionTokens: [],
        action: action || rawKey,
        queryTokens: [],
        recencyIdx,
        _seenFull: new Set(),
        _seenAction: new Set(),
        _seenQuery: new Set(),
      }
      mutatingGroupMap.set(key, group)
    } else if (recencyIdx > group.recencyIdx) {
      group.recencyIdx = recencyIdx
      if (action) group.action = action
    }
    for (const t of fullAliases) pushUnique(group.fullAliases, group._seenFull, t)
    for (const t of actionTokens) pushUnique(group.actionTokens, group._seenAction, t)
    for (const t of queryTokens) pushUnique(group.queryTokens, group._seenQuery, t)
  }

  for (let idx = 0; idx < executedTools.length; idx += 1) {
    const rawTool = executedTools[idx]
    if (typeof rawTool !== 'string') continue
    const tool = normalizeText(rawTool).trim()
    if (!tool || /^memory_[a-z0-9_]+$/iu.test(tool)) continue

    const httpMatch = /^(?:mcp__([a-z0-9_-]+)__)?(api_fetch|http_request|request|fetch|call_api|invoke)(?::([A-Z]+))?:(.+)$/iu.exec(tool)
    if (httpMatch) {
      const server = httpMatch[1]
      if (server) hasMcpTool = true
      const method = httpMatch[3]
      const rawPath = httpMatch[4].split(/[?#]/u, 1)[0]
      const isMutating = Boolean(method && /^(?:POST|PUT|PATCH|DELETE)$/iu.test(method))
      const qList = isMutating ? mutatingQueryTokens : readQueryTokens
      const qSeen = isMutating ? seenMutQuery : seenReadQuery
      const aList = isMutating ? mutatingActionTokens : readActionTokens
      const aSeen = isMutating ? seenMutAction : seenReadAction
      const groupQuery = []
      const groupActions = []

      if (server && !GENERIC_TOOLS.has(server.toLowerCase()) && server.length >= 2) {
        pushUnique(qList, qSeen, server)
        groupQuery.push(server)
      }
      for (const seg of rawPath.split(/[:/]+/u)) {
        const cleanSeg = seg.trim()
        if (!cleanSeg || !/^[a-z0-9_-]+$/iu.test(cleanSeg)) continue
        const lower = cleanSeg.toLowerCase()
        if (cleanSeg.length < 2 || /^\d+$/u.test(cleanSeg) || /^[a-f0-9]{16,}$/iu.test(cleanSeg)) continue
        if (HTTP_PATH_BOILERPLATE.has(lower) || GENERIC_TOOLS.has(lower)) continue
        pushUnique(qList, qSeen, cleanSeg)
        pushUnique(aList, aSeen, cleanSeg)
        groupQuery.push(cleanSeg)
        groupActions.push(cleanSeg)
      }
      if (isMutating && (groupActions.length > 0 || groupQuery.length > 0)) {
        const groupKey = groupActions.join('_') || groupQuery.join('_')
        upsertMutatingGroup(groupKey, {
          actionTokens: groupActions,
          action: groupActions[groupActions.length - 1] ?? groupKey,
          queryTokens: groupQuery,
          recencyIdx: idx,
        })
      }
      continue
    }

    const mcpMatch = /^mcp__([a-z0-9_-]+)__([a-z0-9_]+)$/iu.exec(tool)
    if (mcpMatch) {
      const [, server, action] = mcpMatch
      if (GENERIC_MCP_ACTIONS.has(action.toLowerCase())) continue
      hasMcpTool = true
      const isMutating = !READ_ONLY_ACTION_RE.test(action)
      const qList = isMutating ? mutatingQueryTokens : readQueryTokens
      const qSeen = isMutating ? seenMutQuery : seenReadQuery
      const aList = isMutating ? mutatingActionTokens : readActionTokens
      const aSeen = isMutating ? seenMutAction : seenReadAction
      const fList = isMutating ? mutatingFullTokens : readFullTokens
      const fSeen = isMutating ? seenMutFull : seenReadFull

      const alias = `${server}_${action}`
      pushUnique(fList, fSeen, tool)
      pushUnique(fList, fSeen, alias)
      pushUnique(qList, qSeen, tool)
      pushUnique(qList, qSeen, alias)
      const groupQuery = [tool, alias]
      if (server && !GENERIC_TOOLS.has(server.toLowerCase()) && server.length >= 2) {
        pushUnique(qList, qSeen, server)
        groupQuery.push(server)
      }
      const groupActions = []
      if (action.length >= 3) {
        pushUnique(qList, qSeen, action)
        pushUnique(aList, aSeen, action)
        groupQuery.push(action)
        groupActions.push(action)
      }
      if (isMutating) {
        upsertMutatingGroup(action, {
          fullAliases: [tool, alias],
          actionTokens: groupActions,
          action,
          queryTokens: groupQuery,
          recencyIdx: idx,
        })
      }
      continue
    }

    const lower = tool.toLowerCase()
    if (GENERIC_TOOLS.has(lower) || !/^[a-z0-9_.:-]+$/iu.test(tool) || tool.length < 3) continue
    const isMutating = !READ_ONLY_ACTION_RE.test(tool)
    pushUnique(isMutating ? mutatingQueryTokens : readQueryTokens, isMutating ? seenMutQuery : seenReadQuery, tool)
    pushUnique(isMutating ? mutatingActionTokens : readActionTokens, isMutating ? seenMutAction : seenReadAction, tool)
    if (isMutating) {
      upsertMutatingGroup(tool, {
        actionTokens: [tool],
        action: tool,
        queryTokens: [tool],
        recencyIdx: idx,
      })
    }
  }

  const mutatingGroups = [...mutatingGroupMap.values()].map(
    ({ key, fullAliases, actionTokens, action, queryTokens, recencyIdx }) => ({
      key,
      fullAliases,
      actionTokens,
      action,
      queryTokens,
      recencyIdx,
      fullPatterns: compileIdentifierPatterns(fullAliases),
      actionPatterns: compileIdentifierPatterns(actionTokens, { allowLeadingUnderscore: true }),
    }),
  )

  return {
    hasMcpTool,
    queryTokens: dedupeTokens([...mutatingQueryTokens, ...readQueryTokens]),
    actionTokens: dedupeTokens([...mutatingActionTokens, ...readActionTokens]),
    fullToolTokens: dedupeTokens([...mutatingFullTokens, ...readFullTokens]),
    mutatingFullTokens,
    mutatingActionTokens,
    readFullTokens,
    readActionTokens,
    readFullPatterns: compileIdentifierPatterns(readFullTokens),
    readActionPatterns: compileIdentifierPatterns(readActionTokens, { allowLeadingUnderscore: true }),
    mutatingToolTokens: dedupeTokens([...mutatingFullTokens, ...mutatingActionTokens]),
    mutatingGroups,
  }
}

function extractQueryAnchors(normalizedQuery, excludeTokens = [], maxAnchors = 12) {
  const anchors = []
  const seen = new Set(excludeTokens.map((t) => String(t).toLowerCase()))
  const pushAnchor = (raw) => {
    const clean = String(raw ?? '').trim()
    if (!clean || clean.length < 2) return
    const key = clean.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    anchors.push(clean)
  }

  for (const m of normalizedQuery.matchAll(MCP_SERVER_PHRASE_RE)) {
    pushAnchor(m[1])
    if (anchors.length >= maxAnchors) return anchors
  }
  for (const m of normalizedQuery.matchAll(QUERY_ANCHOR_RE)) {
    pushAnchor(m[0])
    if (anchors.length >= maxAnchors) return anchors
  }
  return anchors
}

function buildRetrievalQuery(query, toolQueryTokens) {
  const normalized = normalizeText(String(query ?? '')).trim()
  const bounded = normalized.length <= QUERY_HEAD_CHARS + QUERY_TAIL_CHARS
    ? normalized
    : `${normalized.slice(0, QUERY_HEAD_CHARS)}\n${normalized.slice(-QUERY_TAIL_CHARS)}`
  const queryAnchors = normalized ? extractQueryAnchors(normalized, toolQueryTokens) : []
  const parts = []
  if (toolQueryTokens.length > 0) parts.push(toolQueryTokens.join(' '))
  if (queryAnchors.length > 0) parts.push(queryAnchors.join(' '))
  if (bounded) parts.push(bounded)
  return parts.join(' ').trim()
}

function compileIdentifierPatterns(identifiers, { allowLeadingUnderscore = false } = {}) {
  return identifiers.map((id) => {
    const pattern = allowLeadingUnderscore
      ? `(?:^|[^a-z0-9])${escapeRegExp(id)}(?=$|[^a-z0-9])`
      : `(?<![a-z0-9_])${escapeRegExp(id)}(?![a-z0-9_])`
    return new RegExp(pattern, 'iu')
  })
}

function anyPatternMatches(text, patterns) {
  for (let i = 0; i < patterns.length; i += 1) {
    if (patterns[i].test(text)) return true
  }
  return false
}

function countAnchorTokens(text) {
  const seen = new Set()
  for (const m of text.matchAll(QUERY_ANCHOR_RE)) {
    seen.add(m[0].toLowerCase())
  }
  for (const m of text.matchAll(BACKTICK_ANCHOR_RE)) {
    const inner = m[1].trim()
    if (inner.length >= 2) seen.add(inner.toLowerCase())
  }
  for (const m of text.matchAll(JSON_KEY_ANCHOR_RE)) {
    seen.add(m[1].toLowerCase())
  }
  let bonus = 0
  for (const _ of text.matchAll(VERBATIM_LABEL_RE)) {
    bonus += 1
  }
  return seen.size + bonus
}

function evaluateCandidateToolMatch(text, toolInfo) {
  let bestBoost = 0
  let mutatingGroupKey = null
  let mutatingRecency = -1

  for (const group of toolInfo.mutatingGroups) {
    let tier = 0
    if (group.fullPatterns.length > 0 && anyPatternMatches(text, group.fullPatterns)) {
      tier = 4
    } else if (group.actionPatterns.length > 0 && anyPatternMatches(text, group.actionPatterns)) {
      tier = 3
    }
    if (tier === 0) continue
    if (tier > bestBoost || (tier === bestBoost && group.recencyIdx > mutatingRecency)) {
      bestBoost = tier
      mutatingGroupKey = group.key
      mutatingRecency = group.recencyIdx
    }
  }

  if (bestBoost > 0) {
    return { boost: bestBoost, mutatingGroupKey, mutatingRecency }
  }
  if (toolInfo.readFullPatterns.length > 0 && anyPatternMatches(text, toolInfo.readFullPatterns)) {
    return { boost: 2, mutatingGroupKey: null, mutatingRecency: -1 }
  }
  if (toolInfo.readActionPatterns.length > 0 && anyPatternMatches(text, toolInfo.readActionPatterns)) {
    return { boost: 1, mutatingGroupKey: null, mutatingRecency: -1 }
  }
  return { boost: 0, mutatingGroupKey: null, mutatingRecency: -1 }
}

function makeCandidate(item, score, toolInfo) {
  const match = evaluateCandidateToolMatch(item.normText, toolInfo)
  return {
    item,
    score,
    boost: match.boost,
    mutatingGroupKey: match.mutatingGroupKey,
    mutatingRecency: match.mutatingRecency,
    anchorCount: match.boost >= 3 ? countAnchorTokens(item.normText) : 0,
    cappedPass: 0,
  }
}

function compareCandidates(a, b) {
  if (a.boost !== b.boost) return b.boost - a.boost
  if (a.boost >= 3) {
    if (a.mutatingRecency !== b.mutatingRecency) return b.mutatingRecency - a.mutatingRecency
    if (a.anchorCount !== b.anchorCount) return b.anchorCount - a.anchorCount
  }
  return b.score - a.score || a.item.index - b.item.index
}

function selectOrderedCandidates(ordered, mutatingGroupsCount, maxItems) {
  if (mutatingGroupsCount < 2) {
    return ordered.slice(0, maxItems)
  }
  const SOFT_GROUP_CAP = 2
  const groupCounts = new Map()
  const primary = []
  const overflow = []
  const nonMutating = []

  for (const candidate of ordered) {
    if (candidate.mutatingGroupKey == null) {
      nonMutating.push(candidate)
      continue
    }
    const count = groupCounts.get(candidate.mutatingGroupKey) ?? 0
    if (count < SOFT_GROUP_CAP) {
      groupCounts.set(candidate.mutatingGroupKey, count + 1)
      primary.push(candidate)
    } else {
      candidate.cappedPass = 1
      overflow.push(candidate)
    }
  }

  const selected = []
  for (const list of [primary, overflow, nonMutating]) {
    for (const item of list) {
      if (selected.length >= maxItems) return selected
      selected.push(item)
    }
  }
  return selected
}

function isGlobalDeliveryEntry(entry) {
  return entry.scope === 'global' && DELIVERY_CONVENTION_RE.test(entry.normText) &&
    !MCP_MENTION_RE.test(entry.normText)
}

/**
 * Build a bounded task- and executed-tool-focused active memory brief.
 * Returns `''` for small pools or empty query+tool turns so small stores stay untouched.
 */
export function buildTaskBrief({
  query = '',
  executedTools = [],
  entries = [],
  maxItems = 6,
  maxBytes = 3200,
  minPoolSize = 5,
  minPoolBytes = 3000,
} = {}) {
  if (!Array.isArray(entries) || entries.length === 0 || maxItems <= 0 || maxBytes <= 0) return ''
  const tools = Array.isArray(executedTools) ? executedTools : []
  const rawQuery = String(query ?? '')
  if (!rawQuery.trim() && tools.length === 0) return ''

  let poolBytes = 0
  const revHasher = createHash('sha256')
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]
    const text = typeof entry?.text === 'string' ? entry.text : null
    if (text !== null) poolBytes += Buffer.byteLength(text, 'utf8')
    revHasher.update(
      `${i}\0${entry?.scope ?? ''}\0${entry?.file ?? ''}\0${entry?.line ?? ''}\0${entry?.recordId ?? ''}\0${text === null ? '<invalid>' : `${text.length}:${text}`}\n`,
    )
  }
  if (entries.length < minPoolSize && poolBytes <= minPoolBytes) return ''

  const revHash = revHasher.digest('hex')
  let cached = safeEntriesCache.get(revHash)
  if (cached) {
    safeEntriesCache.delete(revHash)
    safeEntriesCache.set(revHash, cached)
  } else {
    const safeEntries = []
    const indexRows = []
    const storeKeys = new Set()
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i]
      if (!entry || typeof entry.text !== 'string') continue
      const normText = normalizeText(entry.text).trim()
      if (!normText || isSmelly(normText)) continue
      const sanitized = sanitizeForInjection(normText).replace(/\s+/gu, ' ').trim()
      if (!sanitized || !frameIntegrity(sanitized).ok) continue
      const displayText = sanitized
        .replace(SCOPE_PREFIX_RE, '')
        .replace(/^-\s+/u, '')
        .replace(BARE_SCOPE_PREFIX_RE, '')
        .trim()
      if (!displayText) continue
      const scope = entry.scope === 'global' ? 'global' : 'project'
      const file = entry.file ?? 'MEMORY.md'
      const line = entry.line ?? i + 1
      const docId = `${i}:${entry.scope ?? ''}:${entry.file ?? ''}:${entry.line ?? i}`
      const item = {
        index: i,
        docId,
        scope,
        file,
        line,
        recordId: entry.recordId,
        rawText: entry.text,
        normText,
        displayText,
      }
      safeEntries.push(item)
      storeKeys.add(`${scope}:${file}`)
      indexRows.push({
        doc_id: docId,
        scope,
        file,
        line,
        record_id: entry.recordId ?? docId,
        text: normText,
      })
    }
    const storeKey = [...storeKeys].sort().join('|') || 'default'
    const globalDelivery = safeEntries.filter(isGlobalDeliveryEntry)
    const globalDeliveryIds = new Set(globalDelivery.map(item => item.docId))
    cached = {
      safeEntries,
      indexRows,
      poolBytes,
      storeKey,
      globalDelivery,
      globalDeliveryIds,
      byDocId: new Map(safeEntries.map(item => [item.docId, item])),
      byFallbackKey: new Map(safeEntries.map(item => [`${item.file}:${item.line}:${item.rawText}`, item])),
    }
    if (safeEntriesCache.size >= SAFE_ENTRIES_CACHE_MAX) {
      const oldestKey = safeEntriesCache.keys().next().value
      safeEntriesCache.delete(oldestKey)
    }
    safeEntriesCache.set(revHash, cached)
  }

  const { safeEntries, indexRows, storeKey, globalDelivery, globalDeliveryIds, byDocId, byFallbackKey } = cached
  if (safeEntries.length === 0) return ''

  const toolInfo = extractToolInfo(tools)
  const retrievalQuery = buildRetrievalQuery(rawQuery, toolInfo.queryTokens)
  if (!retrievalQuery) return ''

  const scoreMap = new Map()
  const searchLimit = Math.max(maxItems * 2, 12)

  let sqliteHits = []
  if (sqliteAvailable()) {
    const idx = briefIndexCache.get(storeKey, revHash, indexRows)
    if (idx) {
      const result = idx.search(retrievalQuery, {
        expandHops: 1,
        limit: searchLimit,
        includeSuperseded: false,
      })
      sqliteHits = [...(result?.hits ?? [])]

      if (toolInfo.mutatingGroups.length > 0) {
        const recentGroups = [...toolInfo.mutatingGroups]
          .sort((a, b) => b.recencyIdx - a.recencyIdx)
          .slice(0, 3)
        const perGroupLimit = recentGroups.length === 1 ? 8 : 4
        for (const group of recentGroups) {
          const primaryTokens = dedupeTokens([...group.fullAliases, ...group.actionTokens])
          const groupTokens = primaryTokens.length > 0 ? primaryTokens : group.queryTokens
          if (groupTokens.length === 0) continue
          const mutatingResult = idx.search(groupTokens.join(' '), {
            expandHops: 1,
            limit: perGroupLimit,
            includeSuperseded: false,
          })
          if (mutatingResult?.hits?.length > 0) {
            sqliteHits.push(...mutatingResult.hits)
          }
        }
      }
    }
  }

  if (sqliteHits.length > 0) {
    for (const hit of sqliteHits) {
      const item = byDocId.get(hit.doc_id)
      if (!item) continue
      const hitScore = Number(hit.score) || 0.01
      const prev = scoreMap.get(item.docId)
      if (prev === undefined || hitScore > prev) {
        scoreMap.set(item.docId, hitScore)
      }
    }
  } else {
    const ranked = rankLines(
      retrievalQuery,
      safeEntries.map(e => ({ file: e.file, line: e.line, text: e.rawText })),
    ).slice(0, searchLimit)
    for (let i = 0; i < ranked.length; i += 1) {
      const r = ranked[i]
      const item = byFallbackKey.get(`${r.file}:${r.line}:${r.text}`)
      if (!item || scoreMap.has(item.docId)) continue
      scoreMap.set(item.docId, 1 / (i + 1))
    }
  }

  // Ensure entries matching executed non-generic tool/action identifiers are surfaced and boosted to top.
  const candidates = new Map()
  for (const [docId, score] of scoreMap.entries()) {
    const item = byDocId.get(docId)
    if (item) {
      candidates.set(docId, makeCandidate(item, score, toolInfo))
    }
  }

  if (toolInfo.fullToolTokens.length > 0 || toolInfo.actionTokens.length > 0) {
    for (const item of safeEntries) {
      if (candidates.has(item.docId)) continue
      const candidate = makeCandidate(item, 0.25, toolInfo)
      if (candidate.boost > 0) {
        candidates.set(item.docId, candidate)
      }
    }
  }

  const ordered = [...candidates.values()].sort(compareCandidates)

  let selected = selectOrderedCandidates(ordered, toolInfo.mutatingGroups.length, maxItems)
  const queryNorm = normalizeText(rawQuery)
  const pinned = new Set()
  const publicSurface = PUBLIC_SURFACE_QUERY_RE.test(queryNorm)
  if (!toolInfo.hasMcpTool && (publicSurface || REPO_DELIVERY_QUERY_RE.test(queryNorm)) &&
      globalDelivery.length > 0) {
    const queryTerms = normalizeQuery(queryNorm).bigrams
    const preferences = globalDelivery
      .map(item => {
        const overlap = [...normalizeQuery(item.normText).bigrams].filter(term => queryTerms.has(term)).length
        const score = candidates.get(item.docId)?.score ?? 0
        const docRelevance = publicSurface && USER_FACING_DOC_RE.test(item.normText) ? 1 : 0
        return makeCandidate(item, score + overlap * 0.05 + docRelevance, toolInfo)
      })
      .sort(compareCandidates)
    const domainCandidates = ordered.filter(candidate => !globalDeliveryIds.has(candidate.item.docId))
    selected = selectOrderedCandidates(domainCandidates, toolInfo.mutatingGroups.length, maxItems)
    const limit = Math.min(2, maxItems - (selected.length > 0 ? 1 : 0))
    for (const preference of preferences.slice(0, limit)) {
      if (selected.length < maxItems) {
        selected.push(preference)
        pinned.add(preference)
        continue
      }
      const evict = selected.findLastIndex(candidate => candidate.boost === 0 && !pinned.has(candidate))
      if (evict < 0) break
      selected[evict] = preference
      pinned.add(preference)
    }
    selected.sort((a, b) => a.cappedPass - b.cappedPass || compareCandidates(a, b))
  }

  if (selected.length === 0) return ''

  // Admit the best domain card first, then reserve room for the selected
  // preferences. Render admitted cards in rank order.
  const firstDomain = selected.find(entry => !pinned.has(entry))
  const budgetOrder = selected.filter(entry => entry !== firstDomain && !pinned.has(entry))
  budgetOrder.unshift(...pinned)
  if (firstDomain) budgetOrder.unshift(firstDomain)

  const admitted = new Map()
  let totalBytes = Buffer.byteLength(`${HEADER}\n\n`, 'utf8')
  for (const entry of budgetOrder) {
    const clipped = clipBriefItem(entry.item.displayText)
    const rendered = `- [${entry.item.scope}] ${clipped}`
    const lineBytes = Buffer.byteLength(rendered, 'utf8') + (admitted.size > 0 ? 1 : 0)
    if (totalBytes + lineBytes > maxBytes) continue
    admitted.set(entry, rendered)
    totalBytes += lineBytes
  }
  const lines = selected.filter(entry => admitted.has(entry)).map(entry => admitted.get(entry))

  if (lines.length === 0) return ''
  const output = `${HEADER}\n\n${lines.join('\n')}`
  return frameIntegrity(output).ok ? output : ''
}
