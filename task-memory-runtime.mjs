import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { captureSessionEligible } from './capture-inputs.mjs'
import { privateMemory } from './privacy.mjs'
import { findSecrets, normalizeText } from './security.mjs'

const MAX_TEXT_BYTES = 64 * 1024
const MAX_QUERY_CHARS = 4000
const FILE_MUTATION = /^(?:edit|write|apply_patch|file_edit|file_write)$/u
const SHELL_TOOL = /^(?:bash|workspace_bash|shell|run_command|mcp__[a-z0-9_-]+__(?:bash|workspace_bash|shell))$/iu
const MCP_MUTATION = /^mcp__[a-z0-9_-]+__(?:create|update|edit|write|send|post|add|delete|remove|set|patch|put|upsert|move|rename|assign|upgrade|extend|cancel|archive|schedule|invite|share|upload|submit|publish|approve|reject|complete|close|start|stop|trigger|merge|grant|revoke|replace|append|insert|reply|forward|draft)_[a-z0-9_]+$/iu
const MCP_HTTP_WRAPPER = /^mcp__[a-z0-9_-]+__(?:api_fetch|http_request|request|fetch|call_api|invoke)$/iu
const HTTP_MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
const HTTP_VALID_METHODS = new Set(['GET', 'HEAD', 'OPTIONS', 'POST', 'PUT', 'PATCH', 'DELETE'])
const MEMORY_TOOL_RE = /^(?:memory_[a-z0-9_]+|continuity_search)$/iu
const MAX_EXECUTED_TOOLS = 16
const COMMIT = /(?:^|[;&|]\s*)\s*git\s+commit(?:\s|$)/u
const LEADING_CD = /^\s*cd\s+(?:(?:'[^']*'|"[^"]*"|[^\s;&|]+))\s*&&\s*/u
const HEREDOC_REDIRECT_FIRST = /^\s*cat\s+>>?\s*(['"]?)([\p{L}\p{N}_./-]+)\1\s+<<-?\s*['"]?\w+['"]?\s*$/u
const HEREDOC_INPUT_FIRST = /^\s*cat\s+<<-?\s*['"]?\w+['"]?\s+>>?\s*(['"]?)([\p{L}\p{N}_./-]+)\1\s*$/u
const TRANSIENT_PATH = /^\/(?:dev|proc|sys|tmp|var\/tmp|private\/tmp)(?:\/|$)/u
const SHELL_HEAD_CHARS = 2048
const PATCH_CMD_RE = /^(?:git(?:\s+-C\s+\S+)?\s+apply(?:\s|$)|patch(?:\s|$))/u
const DRY_RUN_RE = /(?:^|\s)--(?:dry-run|check)(?:\s|$)/u
const CAT_REDIRECT_RE = /^cat\b[^>]*>>?\s*(['"]?)([\p{L}\p{N}_./-]+)\1/u
const APPEND_REDIRECT_RE = />>\s*(['"]?)([\p{L}\p{N}_./-]+)\1/u
const TEE_CMD_RE = /^tee\s+(?:-[a-zA-Z]+\s+)*(['"]?)([\p{L}\p{N}_./-]+)\1/u
const INPLACE_EDIT_RE = /^(?:sed\s+(?:-[^i\s]*\s+)*-(?:[a-zA-Z]*i)\S*|perl\s+(?:-[^i\s]*\s+)*-(?:p?i)\S*)(?:\s|$)/u
const INLINE_SCRIPT_HOST_RE = /(?:^|[;&|]\s*)(?:python3?|node)(?:\s|$)/mu
const PATH_WRITE_RE = /([^\n;]*?)\.(?:write_text|write_bytes)\(/gu
const OPEN_WRITE_RE = /\bopen\(\s*([^,\n)]+?)\s*,\s*['"](?:w|a|wb|ab|x|xb)['"]/gu
const NODE_WRITE_RE = /\b(?:writeFileSync|writeFile|appendFileSync)\(\s*([^,\n)]+)/gu
const TRANSIENT_OR_PARENT_RE = /(?:^|['"\s(,])(?:\/(?:dev|proc|sys|tmp|var\/tmp|private\/tmp)(?:\/|['"\s)]|$)|\.\.\/)/u
const EDITION_HEADER = /^(?:本轮稿本[：:]|Current edition:)[ \t]*/iu
const EDITION_NAME = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._-]{0,79}$/u
const BRANCH_NAME = /^[\p{L}\p{N}._/-]{1,80}$/u
const HEAD_REF_PREFIX = 'ref: refs/heads/'

/** Read the active Git branch from `.git/HEAD` without spawning subprocesses. */
export function readGitBranch(cwd) {
  if (typeof cwd !== 'string' || !cwd || !isAbsolute(cwd)) return undefined
  try {
    let dir = resolve(cwd)
    let headPath
    for (let depth = 0; depth <= 8; depth++) {
      const gitPath = join(dir, '.git')
      try {
        const stat = statSync(gitPath)
        if (stat.isDirectory()) {
          headPath = join(gitPath, 'HEAD')
          break
        }
        if (stat.isFile() && stat.size <= 4096) {
          const pointer = readFileSync(gitPath, 'utf8')
          const match = /^gitdir:[ \t]*([^\r\n]+)/u.exec(pointer)
          if (!match) return undefined
          headPath = join(resolve(dir, match[1].trim()), 'HEAD')
          break
        }
        return undefined
      } catch {
        const parent = dirname(dir)
        if (parent === dir) return undefined
        dir = parent
      }
    }
    if (!headPath) return undefined
    const headStat = statSync(headPath)
    if (!headStat.isFile() || headStat.size > 1024) return undefined
    const head = readFileSync(headPath, 'utf8').trim()
    if (!head.startsWith(HEAD_REF_PREFIX)) return undefined
    const branch = head.slice(HEAD_REF_PREFIX.length).trim()
    return BRANCH_NAME.test(branch) ? branch : undefined
  } catch {
    return undefined
  }
}

function declaredEdition(text) {
  if (!EDITION_HEADER.test(text)) return undefined
  const [first, ...rest] = text.split(/\r?\n/u)
  const header = EDITION_HEADER.exec(first)
  if (!header || rest.some(line => EDITION_HEADER.test(line.trimStart()))) return undefined
  const name = first.slice(header[0].length).trimEnd()
  return EDITION_NAME.test(name) && name === normalizeText(name) ? name : undefined
}

function userTask(message) {
  if (message?.role !== 'user' || message.source?.kind !== 'user' || message.source.principal !== undefined) return {}
  if (!Array.isArray(message.content)) return {}
  const text = message.content.filter(block => block?.type === 'text' && typeof block.text === 'string')
    .map(block => block.text).join('\n').slice(0, MAX_TEXT_BYTES + 1)
  if (!text || Buffer.byteLength(text) > MAX_TEXT_BYTES || privateMemory(text) || findSecrets(text).length) return {}
  const normalized = normalizeText(text).trim()
  const half = MAX_QUERY_CHARS / 2
  const query = normalized.length <= MAX_QUERY_CHARS ? normalized : normalized.slice(0, half) + '\n' + normalized.slice(-half)
  // Inspect the literal first line before normalization or shortening. A quoted
  // example, code block, or second declaration cannot silently select a draft.
  const edition = message.content[0]?.type === 'text' ? declaredEdition(text) : undefined
  return { query, edition }
}

function parseToolArgs(rawArgs) {
  if (!rawArgs) return undefined
  if (typeof rawArgs === 'string') {
    if (rawArgs.length > 16384) return undefined
    try { return JSON.parse(rawArgs) } catch { return undefined }
  }
  return typeof rawArgs === 'object' ? rawArgs : undefined
}

function isWorkspaceTargetPath(rawPath) {
  if (typeof rawPath !== 'string') return false
  const clean = rawPath.trim().replace(/^['"]|['"]$/gu, '')
  if (!clean || clean === '.' || clean === '-' || clean.startsWith('&') || clean.startsWith('-')) return false
  if (clean.split(/[\\/]/u).includes('..')) return false
  return !TRANSIENT_PATH.test(clean)
}

function hasInlineScriptWrite(text) {
  if (!INLINE_SCRIPT_HOST_RE.test(text)) return false
  const hasTransientOrParent = TRANSIENT_OR_PARENT_RE.test(text)
  const checkTarget = (rawTarget, fromPathCall = false) => {
    const trimmed = rawTarget.trim()
    const literal = fromPathCall
      ? /\bPath\(\s*(['"])([^'"]+)\1\s*\)\s*$/u.exec(trimmed)?.[2]
      : /^(['"])([^'"]+)\1$/u.exec(trimmed)?.[2]
    if (literal !== undefined) return isWorkspaceTargetPath(literal)
    return !hasTransientOrParent && !TRANSIENT_OR_PARENT_RE.test(trimmed)
  }
  for (const match of text.matchAll(PATH_WRITE_RE)) {
    if (checkTarget(match[1], true)) return true
  }
  for (const match of text.matchAll(OPEN_WRITE_RE)) {
    if (checkTarget(match[1], false)) return true
  }
  for (const match of text.matchAll(NODE_WRITE_RE)) {
    if (checkTarget(match[1], false)) return true
  }
  return false
}

function lineMutatesWorkspaceFile(line) {
  const unquoted = line.replace(
    /((?:>>?\s*|\btee\s+(?:-[a-zA-Z]+\s+)*))(?:'[^'\n]*'|"[^"\n]*")|(?:'[^'\n]*'|"[^"\n]*")/gu,
    (match, keep) => (keep ? match : ' '),
  )
  for (const rawSegment of unquoted.split(/[;&|]+/u)) {
    const seg = rawSegment.trim()
    if (!seg) continue
    if (PATCH_CMD_RE.test(seg) && !DRY_RUN_RE.test(seg)) return true
    const catMatch = CAT_REDIRECT_RE.exec(seg)
    if (catMatch && isWorkspaceTargetPath(catMatch[2])) return true
    const appendMatch = APPEND_REDIRECT_RE.exec(seg)
    if (appendMatch && isWorkspaceTargetPath(appendMatch[2])) return true
    const teeMatch = TEE_CMD_RE.exec(seg)
    if (teeMatch && isWorkspaceTargetPath(teeMatch[2])) return true
    if (INPLACE_EDIT_RE.test(seg)) {
      const tokens = seg.split(/\s+/u)
      const last = tokens.at(-1)
      if (tokens.length >= 2 && isWorkspaceTargetPath(last) && !/^s\/.*\//u.test(last)) return true
    }
  }
  return false
}

function changesShellFiles(call) {
  try {
    const args = parseToolArgs(call.arguments)
    if (typeof args?.command !== 'string') return false
    const [rawFirstLine] = args.command.slice(0, 512).split(/\r?\n/u, 1)
    const firstLine = rawFirstLine.replace(LEADING_CD, '')
    const output = (HEREDOC_REDIRECT_FIRST.exec(firstLine) ?? HEREDOC_INPUT_FIRST.exec(firstLine))?.[2]
    if ((args.command.length <= 8192 && COMMIT.test(args.command)) ||
        (firstLine.length < 512 && isWorkspaceTargetPath(output))) {
      return true
    }
    const nonCommentLines = args.command
      .slice(0, SHELL_HEAD_CHARS)
      .split(/\r?\n/u)
      .filter(line => !/^\s*#/u.test(line))
    if (nonCommentLines.some(lineMutatesWorkspaceFile)) return true
    return hasInlineScriptWrite(nonCommentLines.join('\n'))
  } catch { return false }
}

function sanitizeHttpToolTag(name, args) {
  const rawMethod = typeof args?.method === 'string' ? args.method.trim().toUpperCase() : 'GET'
  const method = HTTP_VALID_METHODS.has(rawMethod) ? rawMethod : 'GET'
  let segments = []
  const rawTarget = args?.url ?? args?.path ?? args?.endpoint ?? args?.uri
  if (typeof rawTarget === 'string' && rawTarget.trim()) {
    let pathPart = normalizeText(rawTarget).trim()
    const schemeIdx = pathPart.indexOf('://')
    if (schemeIdx >= 0) {
      const afterHost = pathPart.indexOf('/', schemeIdx + 3)
      pathPart = afterHost >= 0 ? pathPart.slice(afterHost) : ''
    }
    pathPart = pathPart.split(/[?#]/u, 1)[0]
    segments = pathPart.split('/').map(s => s.trim()).filter(s =>
      s.length >= 2 && s.length <= 48 &&
      /^[a-z0-9_-]+$/iu.test(s) &&
      !/^\d+$/u.test(s) &&
      !/^[a-f0-9]{16,}$/iu.test(s) &&
      !/^(?:v\d+|api|rest|graphql)$/iu.test(s) &&
      !findSecrets(s).length,
    ).slice(-2)
  }
  return segments.length > 0 ? `${name}:${method}:${segments.join('/')}` : `${name}:${method}`
}

function classifyToolCall(call) {
  const name = typeof call?.name === 'string' ? normalizeText(call.name).trim() : ''
  if (!name) return { mutationKind: null, toolTag: undefined }

  let mutationKind = null
  let toolTag
  const args = MCP_HTTP_WRAPPER.test(name) || SHELL_TOOL.test(name) ? parseToolArgs(call.arguments) : undefined

  if (FILE_MUTATION.test(name)) {
    mutationKind = 'file'
  } else if (SHELL_TOOL.test(name)) {
    if (changesShellFiles(call)) mutationKind = 'file'
  } else if (MCP_MUTATION.test(name)) {
    mutationKind = 'external'
  } else if (MCP_HTTP_WRAPPER.test(name)) {
    const method = typeof args?.method === 'string' ? args.method.trim().toUpperCase() : ''
    if (HTTP_MUTATION_METHODS.has(method)) mutationKind = 'external'
  }

  if (!MEMORY_TOOL_RE.test(name) && !findSecrets(name).length) {
    if (MCP_HTTP_WRAPPER.test(name)) {
      toolTag = sanitizeHttpToolTag(name, args)
    } else if (/^[a-z0-9_.:-]+$/iu.test(name) && name.length <= 120) {
      toolTag = name
    }
  }

  return { mutationKind, toolTag }
}

const HASH = /^[a-f0-9]{64}$/u
const WRITE_STATES = ['recorded', 'duplicate', 'pending-review', 'rejected', 'not-applied']
const FILE_STATES = ['matched', 'mismatch', 'record-unavailable', 'rule-unavailable',
  'context-needed', 'not-applicable', 'reference-unavailable', 'unsafe-path', 'too-large',
  'changed', 'invalid-text', 'missing', 'unavailable']
const MAX_RECEIPT_ROWS = 6
const isScope = value => value === 'project' || value === 'global'
const isHash = value => typeof value === 'string' && HASH.test(value)
const isPosition = value => Number.isSafeInteger(value) && value >= 0

function nativeResultDigest(message) {
  if (!Array.isArray(message.content) || !message.content.length ||
      message.content.length > 32 || message.content.some(block => block?.type !== 'text' ||
        typeof block.text !== 'string' || block.text.length > MAX_TEXT_BYTES)) return undefined
  const payload = JSON.stringify(message.content.map(block => block.text))
  if (Buffer.byteLength(payload) <= MAX_TEXT_BYTES) return createHash('sha256').update(payload).digest('hex')
}

/** Retain task text only while an owner turn is open. Receipts retain evidence metadata through the next turn. */
export function trackTaskMemory(ctx, {
  workspaceFor = session => ctx.workingDirectory?.get?.(session) ?? session?.header?.cwd,
  resolveCwd,
  trackContext = true,
} = {}) {
  const turns = new WeakMap(), completed = new WeakMap()
  function workspace(session) {
    try {
      const value = workspaceFor(session)
      if (typeof value === 'string' && value) return value
    } catch { /* The receipt stays unavailable when the workspace cannot be established. */ }
  }
  function cwdFor(session) {
    try {
      const value = typeof resolveCwd === 'function'
        ? resolveCwd(session)
        : workspace(session) ?? session?.header?.cwd
      return typeof value === 'string' && isAbsolute(value) ? value : undefined
    } catch {
      return undefined
    }
  }
  function freshReceipt(turn) {
    return { turn, writes: [], sources: [], delivery: [], truncated: false }
  }
  function append(receipt, kind, item) {
    const list = receipt[kind]
    if (JSON.stringify(list.at(-1)) === JSON.stringify(item)) return
    if (list.length === MAX_RECEIPT_ROWS) {
      list.shift()
      receipt.truncated = true
    }
    list.push(item)
  }
  function receiptState(session, state = turns.get(session)) {
    return state?.receipt && state.workspace === workspace(session) ? state : undefined
  }
  function compact(receipt) {
    const file = receipt.delivery.findLast(item => item.kind === 'file-checked')
    const write = receipt.writes.at(-1)
    const rule = receipt.context?.rules.at(-1)
    // A single entry is tied to one record. Never combine unrelated evidence.
    const recordId = file?.recordId ?? write?.recordId ?? rule?.recordId
    const relatedWrite = recordId ? receipt.writes.findLast(item => item.recordId === recordId) : write
    const relatedRule = receipt.context?.rules.find(item => item.recordId === recordId)
    const relatedSource = receipt.sources.findLast(item => item.recordId === recordId)
    const scope = relatedSource?.scope ?? relatedWrite?.scope ?? relatedRule?.scope
    return {
      request: { status: relatedRule ? 'request-validated' : 'unavailable',
        ...(relatedRule ? { step: receipt.context.step, sha256: receipt.context.sha256 } : {}) },
      save: { status: relatedWrite?.status ?? 'unavailable' },
      file: file && file.recordId === recordId
        ? { status: file.status, observedTurn: receipt.turn,
          ...(file.sha256 ? { sha256: file.sha256 } : {}) }
        : { status: 'unavailable' },
      ...(recordId && scope ? { source: { recordId, scope } } : {}),
      incomplete: receipt.truncated || !relatedRule || !relatedWrite || !file,
    }
  }
  if (trackContext) ctx.on('agent/pre-step', (input, next) => {
    const session = input?.agent?.session
    const state = session && turns.get(session)
    if (state && state.turn === input.turn && Array.isArray(input.messages)) {
      state.step = isPosition(input.step) ? input.step : undefined
      // DSH constructs the runtime snapshot before it appends claimed messages
      // as session events. Fix the query before snapshot reconciliation.
      const owners = input.messages.filter(message => message?.source?.kind === 'user')
      if (owners.length) {
        const task = userTask(owners.at(-1))
        state.query = task.query ?? ''
        state.singleOwner = owners.length === 1
        state.edition = owners.length === 1 && !state.directoryChanged && session.header?.origin !== 'subagent'
          ? task.edition : undefined
      }
    }
    return next()
  }, { prepend: true })
  function event(session, event) {
    if (!captureSessionEligible(session)) return
    const data = event?.data
    if (event?.type === 'turn/start') {
      const currentWorkspace = workspace(session)
      turns.set(session, {
        turn: data?.turn,
        query: '',
        pending: new Map(),
        searchEvidence: new Set(),
        edited: false,
        editedFiles: false,
        externalCalls: false,
        executedTools: new Set(),
        workspace: currentWorkspace,
        receipt: currentWorkspace && isPosition(data?.turn) ? freshReceipt(data.turn) : undefined,
      })
      return
    }
    if (event?.type === 'turn/end') {
      const current = receiptState(session)
      if (current && (data?.turn === undefined || current.turn === data.turn)) completed.set(session, current)
      turns.delete(session)
      return
    }
    const state = turns.get(session)
    if (!state) return
    if (event.type === 'working-directory/change') {
      state.edited = false
      state.editedFiles = false
      state.externalCalls = false
      state.executedTools.clear()
      state.edition = undefined
      state.directoryChanged = true
      state.pending.clear()
      state.searchEvidence.clear()
      completed.delete(session)
      state.workspace = workspace(session)
      state.receipt = state.workspace && isPosition(state.turn) ? freshReceipt(state.turn) : undefined
    }
    if (event.type === 'tool/call' && data?.turn === state.turn && typeof data.callId === 'string') {
      const { mutationKind, toolTag } = classifyToolCall(data)
      if ((mutationKind || toolTag) && state.pending.size < 64) {
        state.pending.set(data.callId, { seq: event.seq, mutationKind, toolTag })
      }
    }
    if (event.type === 'tool/result' && data?.turn === state.turn) {
      const message = data.message
      const pending = state.pending.get(message?.toolCallId)
      if (!pending) return
      state.pending.delete(message.toolCallId)
      if (message.source?.kind === 'tool' && message.source.callId === message.toolCallId &&
          message.role === 'tool' && !message.isError && !data.error && event.surfaceOp === 'append' &&
          event.sourceEventSeqs?.length === 1 && event.sourceEventSeqs[0] === pending.seq) {
        if (pending.toolTag && state.executedTools.size < MAX_EXECUTED_TOOLS) {
          state.executedTools.add(pending.toolTag)
        }
        if (pending.mutationKind === 'file') {
          state.editedFiles = true
          state.edited = true
        } else if (pending.mutationKind === 'external') {
          state.externalCalls = true
          state.edited = true
        }
        if (pending.mutationKind) {
          const sha256 = receiptState(session, state) && nativeResultDigest(message)
          if (sha256 && isPosition(event.seq) && event.seq > pending.seq) {
            append(state.receipt, 'delivery', { kind: 'tool-result-observed', status: 'succeeded', seq: event.seq, sha256 })
          }
        }
      }
    }
  }
  return {
    event,
    disposeSession(session) {
      turns.delete(session)
      completed.delete(session)
    },
    queryFor: session => turns.get(session)?.query ?? '',
    ownerQueryInWorkspace: session => {
      const state = turns.get(session)
      return state?.workspace && state.singleOwner && !state.directoryChanged && state.workspace === workspace(session) &&
        session.header?.origin !== 'subagent' ? state.query : ''
    },
    noteSearchEvidence(session, digest) {
      const state = turns.get(session)
      if (!state?.workspace || state.workspace !== workspace(session)) return false
      const seen = state.searchEvidence.has(digest)
      if (state.searchEvidence.size < 16) state.searchEvidence.add(digest)
      return seen
    },
    turnFor: session => turns.get(session)?.turn,
    contextFor(session, { includeBranch = false } = {}) {
      const edition = turns.get(session)?.edition
      const branch = includeBranch ? readGitBranch(cwdFor(session)) : undefined
      return {
        ...(edition !== undefined ? { edition } : {}),
        ...(branch !== undefined ? { branch } : {}),
      }
    },
    hasAppliedWork: (session, turn) => {
      const current = turns.get(session)
      return current !== undefined && current.turn === turn && Boolean(current.editedFiles || current.externalCalls)
    },
    workSummaryFor: (session, turn) => {
      const current = turns.get(session)
      const active = current !== undefined && current.turn === turn
      return {
        applied: Boolean(active && (current.editedFiles || current.externalCalls)),
        editedFiles: Boolean(active && current.editedFiles),
        externalCalls: Boolean(active && current.externalCalls),
        tools: active ? [...current.executedTools] : [],
      }
    },
    executedToolsFor: session => {
      const current = turns.get(session)
      return current ? [...current.executedTools] : []
    },
    observeContext(session, sha256, rules) {
      const current = receiptState(session)
      if (!current || !isPosition(current.step) || !isHash(sha256)) return
      const consistent = rules.filter(rule => isHash(rule.id) && isScope(rule.scope) &&
        ['applicable', 'unknown'].includes(rule.applicability)).slice(0, 4)
      current.receipt.context = { phase: 'request-validated', step: current.step, sha256,
        rules: consistent.map(({ id: recordId, scope, applicability }) => ({ recordId, scope, applicability })) }
    },
    begin(session) {
      const initial = receiptState(session)
      if (!initial) return
      const captured = initial.receipt
      function add(kind, item) {
        if (receiptState(session)?.receipt === captured) append(captured, kind, item)
      }
      return {
        write(scope, value) {
          if (!isScope(scope) || !WRITE_STATES.includes(value?.status)) return
          const item = { scope, status: value.status }
          if (['recorded', 'duplicate'].includes(value.status) && isHash(value.recordId)) item.recordId = value.recordId
          if (value.status === 'pending-review' && isHash(value.candidateId)) item.candidateId = value.candidateId
          add('writes', item)
        },
        source(value) {
          if (value?.status !== 'verified' || !isScope(value.scope) || !isHash(value.recordId)) return
          const pointers = value.sources.slice(0, 3).flatMap(({ sha256, seq }) =>
            isHash(sha256) && isPosition(seq) ? [{ sha256, seq }] : [])
          if (pointers.length) add('sources', { recordId: value.recordId, scope: value.scope, pointers })
        },
        file(value) {
          if (!isHash(value?.recordId) || !FILE_STATES.includes(value.status)) return
          if (['matched', 'mismatch'].includes(value.status) && !isHash(value.sha256)) return
          add('delivery', { kind: 'file-checked', status: value.status, recordId: value.recordId,
            ...(isHash(value.sha256) ? { sha256: value.sha256 } : {}) })
        },
      }
    },
    receiptFor(session, view) {
      const state = view === 'previous' ? receiptState(session, completed.get(session) ?? null) : receiptState(session)
      if (!state) return { status: 'unavailable' }
      return { status: 'observed', view, ...structuredClone(state.receipt), summary: compact(state.receipt) }
    },
  }
}

// The DSH tool schema uses a JSON Schema subset. Runtime collection enforces bounds.
const digestSchema = { type: 'string' }
const scopeSchema = { type: 'string', enum: ['project', 'global'] }
const list = (properties, required) => ({ type: 'array',
  items: { type: 'object', additionalProperties: false, properties, required } })
const seqSchema = { type: 'integer' }

export function defineMemoryReceiptTool(tracker) {
  return {
    name: 'memory_receipt',
    description: '查看当前或上一轮同工作区的记忆与交付回执。request-validated 表示宿主准备的请求通过当前记忆校验。文件检查是当时读取的结果及内容指纹，不代表当前文件状态；工具结果记录只表示工具返回。',
    parameters: { type: 'object', additionalProperties: false, properties: {
      view: { type: 'string', enum: ['current', 'previous'] },
    } },
    output: { schema: { type: 'object', additionalProperties: false, required: ['status'], properties: {
      status: { type: 'string', enum: ['observed', 'unavailable'] },
      view: { type: 'string', enum: ['current', 'previous'] }, turn: seqSchema, truncated: { type: 'boolean' },
      summary: { type: 'object', additionalProperties: false, required: ['request', 'save', 'file', 'incomplete'], properties: {
        request: { type: 'object', additionalProperties: false, required: ['status'], properties: {
          status: { type: 'string', enum: ['request-validated', 'unavailable'] }, step: seqSchema, sha256: digestSchema } },
        save: { type: 'object', additionalProperties: false, required: ['status'], properties: {
          status: { type: 'string', enum: [...WRITE_STATES, 'unavailable'] } } },
        file: { type: 'object', additionalProperties: false, required: ['status'], properties: {
          status: { type: 'string', enum: FILE_STATES }, observedTurn: seqSchema, sha256: digestSchema } },
        source: { type: 'object', additionalProperties: false, required: ['recordId', 'scope'], properties: {
          recordId: digestSchema, scope: scopeSchema } }, incomplete: { type: 'boolean' },
      } },
      context: { type: 'object', additionalProperties: false, required: ['phase', 'step', 'sha256', 'rules'], properties: {
        phase: { type: 'string', const: 'request-validated' }, step: seqSchema, sha256: digestSchema,
        rules: list({ recordId: digestSchema, scope: scopeSchema,
          applicability: { type: 'string', enum: ['applicable', 'unknown'] } }, ['recordId', 'scope', 'applicability']),
      } },
      writes: list({ scope: scopeSchema, status: { type: 'string', enum: WRITE_STATES },
        recordId: digestSchema, candidateId: digestSchema }, ['scope', 'status']),
      sources: list({ recordId: digestSchema, scope: scopeSchema,
        pointers: list({ sha256: digestSchema, seq: seqSchema }, ['sha256', 'seq']) }, ['recordId', 'scope', 'pointers']),
      delivery: list({ kind: { type: 'string', enum: ['file-checked', 'tool-result-observed'] },
        status: { type: 'string', enum: [...FILE_STATES, 'succeeded'] }, recordId: digestSchema,
        seq: seqSchema, sha256: digestSchema }, ['kind', 'status']),
    } }, render: (_args, result) => [{ type: 'text', text: JSON.stringify(result) }] },
    execute(args, exec) {
      const { view = 'current' } = args ?? {}
      if (!['current', 'previous'].includes(view) || Object.keys(args ?? {}).some(key => key !== 'view')) return { status: 'unavailable' }
      return tracker.receiptFor(exec?.agent?.session, view)
    },
  }
}
