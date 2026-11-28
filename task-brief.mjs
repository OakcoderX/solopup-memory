/**
 * Task- and executed-tool-focused active brief for SoloPup Memory.
 * Pure ESM, zero third-party dependencies. Derived SQLite index is strictly a cache.
 */

import { createHash } from 'node:crypto'
import { rankLines } from './retrieval.mjs'
import { frameIntegrity, isSmelly, normalizeText, sanitizeForInjection } from './security.mjs'
import { createMemoryIndexCache, sqliteAvailable } from './sqlite-index.mjs'

const HEADER = '## 当前任务重点约定（按本轮任务与工具检索）'
const MAX_ENTRY_BYTES = 680
const MAX_VERBATIM_BYTES = 240
const GLOBAL_BLOCK_MAX_BYTES = 1500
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

const READ_ONLY_ACTION_RE = /^(?:get|list|find|search|read|fetch|query|check|inspect|describe|view|show|count)(?:_|$)/iu
const MUTATING_TOOL_RE = /(?:^|[\W_])(?:mcp__[a-z0-9_-]+__|[a-z0-9-]+_)?((?:create|update|edit|write|send|post|put|patch|delete|remove|add|set|move|rename|assign|upgrade|extend|cancel|archive|schedule|invite|share|upload|submit|publish|approve|reject|merge|grant|revoke)_[a-z0-9_]+)/iu
const READ_ONLY_TOOL_RE = /(?:^|[\W_])(?:mcp__[a-z0-9_-]+__|[a-z0-9-]+_)?(?:get|list|find|search|read|fetch|query|check|inspect|describe|view|show|count)_[a-z0-9_]+/iu
const SCOPE_PREFIX_RE = /^-\s*\[(?:user|feedback|project|reference|global)\]\s*/iu
const BARE_SCOPE_PREFIX_RE = /^\[(?:user|feedback|project|reference|global)\]\s*/iu
const ANCHOR_RE = /(?:mcp__[a-z0-9_-]+__[a-z0-9_]+|[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+|[A-Za-z0-9]+(?:-[A-Za-z0-9]+)+|v?\d+(?:\.\d+){1,3}(?:-[A-Za-z0-9]+)?|[A-Za-z0-9_.-]+\.(?:mjs|js|ts|py|md|json|yaml|yml))/gu
const QUERY_ANCHOR_RE = /(?:mcp__[a-z0-9_-]+__[a-z0-9_]+|[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+|[A-Za-z][a-z0-9]+(?:[A-Z][a-z0-9]*)+|[A-Za-z0-9]+(?:-[A-Za-z0-9]+)+|v?\d+(?:\.\d+){1,3}(?:-[A-Za-z0-9]+)?|[A-Za-z0-9_.-]+\.(?:mjs|js|ts|py|md|json|yaml|yml))/gu
const BACKTICK_ANCHOR_RE = /`([^`\n]{2,60})`/gu
const JSON_KEY_ANCHOR_RE = /"([A-Za-z_][A-Za-z0-9_]{1,40})"\s*:/gu
const VERBATIM_LABEL_RE = /\bverbatim\s*:/giu
const MCP_SERVER_PHRASE_RE = /\bmcp\s+server\s+[`"\x27]?([a-z0-9_-]{2,})/giu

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

function buildRetrievalQuery(query, toolQueryTokens, firstTurn) {
  const normalized = normalizeText(String(query ?? '')).trim()
  const longQuery = normalized.length > QUERY_HEAD_CHARS + QUERY_TAIL_CHARS
  const head = longQuery ? normalized.slice(0, QUERY_HEAD_CHARS) : normalized
  const tail = longQuery ? normalized.slice(-QUERY_TAIL_CHARS) : ''
  const bounded = firstTurn ? [tail, head] : [head, tail]
  const queryAnchors = extractQueryAnchors(firstTurn ? bounded.join(' ') : normalized, toolQueryTokens)
  const parts = []
  if (toolQueryTokens.length > 0) parts.push(toolQueryTokens.join(' '))
  if (queryAnchors.length > 0) parts.push(queryAnchors.join(' '))
  parts.push(...bounded)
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

function makeCandidate(item, score, toolInfo, firstTurn = false) {
  const match = evaluateCandidateToolMatch(item.normText, toolInfo)
  return {
    item,
    score: firstTurn && item.mutatingAction ? score * 1.2 : score,
    boost: match.boost,
    mutatingGroupKey: firstTurn ? item.mutatingAction : match.mutatingGroupKey,
    lookupOnly: firstTurn && item.lookupOnly,
    mutatingRecency: match.mutatingRecency,
    anchorCount: match.boost >= 3 ? countAnchorTokens(item.normText) : 0,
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

function selectOrderedCandidates(ordered, mutatingGroupsCount, maxItems, firstTurn) {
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
      if (firstTurn) primary.push(candidate)
      else nonMutating.push(candidate)
      continue
    }
    const count = groupCounts.get(candidate.mutatingGroupKey) ?? 0
    if (count < SOFT_GROUP_CAP) {
      groupCounts.set(candidate.mutatingGroupKey, count + 1)
      primary.push(candidate)
    } else if (!firstTurn) {
      overflow.push(candidate)
    }
  }

  const selected = []
  for (const list of firstTurn ? [primary] : [primary, overflow, nonMutating]) {
    for (const item of list) {
      if (selected.length >= maxItems) return selected
      selected.push(item)
    }
  }
  return selected
}

/**
 * Build a bounded task- and executed-tool-focused active memory brief.
 * Returns `''` for small pools or empty query+tool turns so small stores stay untouched.
 */
export function buildTaskBrief({
  query = '',
  executedTools = [],
  entries = [],
  maxItems = 8,
  maxBytes = 3600,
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
      const contractText = normText.split(' | Exclude: ', 1)[0]
      const mutatingAction = MUTATING_TOOL_RE.exec(contractText)?.[1].toLowerCase() ?? null
      const item = {
        mutatingAction,
        lookupOnly: mutatingAction === null && READ_ONLY_TOOL_RE.test(contractText),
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
    const globals = safeEntries.filter(item => item.scope === 'global')
    cached = {
      safeEntries,
      indexRows,
      poolBytes,
      storeKey,
      globals,
      hasProject: globals.length < safeEntries.length,
      byDocId: new Map(safeEntries.map(item => [item.docId, item])),
    }
    if (safeEntriesCache.size >= SAFE_ENTRIES_CACHE_MAX) {
      const oldestKey = safeEntriesCache.keys().next().value
      safeEntriesCache.delete(oldestKey)
    }
    safeEntriesCache.set(revHash, cached)
  }

  const { safeEntries, indexRows, storeKey, globals, hasProject, byDocId } = cached
  if (safeEntries.length === 0) return ''

  const toolInfo = extractToolInfo(tools)
  const firstTurn = tools.length === 0
  const retrievalQuery = buildRetrievalQuery(rawQuery, toolInfo.queryTokens, firstTurn)
  if (!retrievalQuery) return ''

  const servers = dedupeTokens([...normalizeText(rawQuery).matchAll(MCP_SERVER_PHRASE_RE)].map(match => match[1]))
  const serverPatterns = servers.map(server =>
    new RegExp(`(?:^|[^a-z0-9_])(?:mcp__${escapeRegExp(server)}__|mcp:${escapeRegExp(server)}(?![a-z0-9_-]))`, 'iu'),
  )
  const balanceScopes = globals.length > 0 && hasProject && servers.length === 0 && maxItems > 1
  const globalRelevance = new Map()
  const scoreMap = new Map()
  const searchLimit = Math.max(maxItems * (firstTurn ? 4 : 2), 12)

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
      if (balanceScopes) {
        const globalHits = idx.search(retrievalQuery, {
          scope: 'global', expandHops: 0, limit: 4, includeSuperseded: false,
        }).hits
        for (const hit of globalHits) globalRelevance.set(hit.doc_id, hit.score)
      }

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
      safeEntries.map(e => ({ file: e.docId, line: e.line, text: e.rawText })),
    )
    for (let i = 0; i < ranked.length; i += 1) {
      const r = ranked[i]
      const item = byDocId.get(r.file)
      if (!item || scoreMap.has(item.docId)) continue
      const score = 1 / (i + 1)
      if (i < searchLimit) scoreMap.set(item.docId, score)
      if (balanceScopes && item.scope === 'global') globalRelevance.set(item.docId, score)
    }
  }

  // Ensure entries matching executed non-generic tool/action identifiers are surfaced and boosted to top.
  const candidates = new Map()
  for (const [docId, score] of scoreMap.entries()) {
    const item = byDocId.get(docId)
    if (item) {
      candidates.set(docId, makeCandidate(item, score, toolInfo, firstTurn))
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
  if (firstTurn) {
    // Keep explicitly named services ahead of loosely related candidates.
    const serviceCards = new Set(ordered.filter(candidate => anyPatternMatches(candidate.item.normText, serverPatterns)))
    ordered.sort((a, b) => Number(serviceCards.has(b)) - Number(serviceCards.has(a)))

    // Prefer the best retrieved write contract to a lookup-only card of the same service priority.
    const writeIndex = ordered.findIndex(candidate => candidate.mutatingGroupKey !== null)
    const lookupIndex = ordered.findIndex(candidate => candidate.lookupOnly)
    if (lookupIndex >= 0 && writeIndex > lookupIndex &&
        serviceCards.has(ordered[writeIndex]) === serviceCards.has(ordered[lookupIndex])) {
      const [contract] = ordered.splice(writeIndex, 1)
      ordered.splice(lookupIndex, 0, contract)
    }
  }

  const projectFirst = balanceScopes && ordered.some(candidate => candidate.item.scope === 'project')
  const unreserved = projectFirst ? ordered.filter(candidate => candidate.item.scope === 'project') : ordered
  const groupsCount = firstTurn
    ? new Set(unreserved.flatMap(candidate => candidate.mutatingGroupKey ?? [])).size
    : toolInfo.mutatingGroups.length
  let pinned = []
  if (projectFirst) {
    const compareGlobals = (a, b) =>
      (globalRelevance.get(b.docId) ?? 0) - (globalRelevance.get(a.docId) ?? 0) ||
      (scoreMap.get(b.docId) ?? 0) - (scoreMap.get(a.docId) ?? 0) ||
      a.index - b.index
    if (globals.length <= 4 && !toolInfo.hasMcpTool) {
      const globalCap = Math.min(globals.length, Math.max(2, maxItems - 4), maxItems - 1)
      let globalBlockBytes = 0
      for (const item of [...globals].sort(compareGlobals)) {
        if (pinned.length >= globalCap) break
        const rendered = `- [${item.scope}] ${clipBriefItem(item.displayText)}`
        const lineBytes = Buffer.byteLength(rendered, 'utf8') + (pinned.length > 0 ? 1 : 0)
        if (pinned.length > 0 && globalBlockBytes + lineBytes > GLOBAL_BLOCK_MAX_BYTES) break
        pinned.push(candidates.get(item.docId) ?? makeCandidate(item, 0, toolInfo))
        globalBlockBytes += lineBytes
      }
    } else {
      const globalCap = Math.max(0, Math.min(2, maxItems - 2))
      pinned = globals
        .filter(item => globalRelevance.has(item.docId))
        .sort(compareGlobals)
        .slice(0, globalCap)
        .map(item => candidates.get(item.docId) ?? makeCandidate(item, 0, toolInfo))
    }
  }
  const selectedProjects = selectOrderedCandidates(unreserved, groupsCount, maxItems - pinned.length, firstTurn)
  const selected = [...selectedProjects, ...pinned]

  if (selected.length === 0) return ''

  // Reserve bytes for the top project card and the selected global preferences,
  // then render admitted global standing rules first followed by project hits.
  const budgetOrder = projectFirst && selectedProjects.length > 0
    ? [selectedProjects[0], ...pinned, ...selectedProjects.slice(1)]
    : selected
  const displayOrder = projectFirst ? [...pinned, ...selectedProjects] : selected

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
  const lines = displayOrder.filter(entry => admitted.has(entry)).map(entry => admitted.get(entry))

  if (lines.length === 0) return ''
  const output = `${HEADER}\n\n${lines.join('\n')}`
  return frameIntegrity(output).ok ? output : ''
}
