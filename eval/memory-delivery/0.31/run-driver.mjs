import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { constants, lstatSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { normalizeDreamUsage } from '../../../dream-ordinary.mjs'

export const name = 'solopup-delivery-runner'
export const inject = ['agents', 'sessions', 'workspaceRegistry', 'llm', 'tools', 'compaction']

const compileSettings = () => JSON.parse(readFileSync(process.env.SOLUPUP_DELIVERY_EVAL_SETTINGS, 'utf8'))
const hash = text => createHash('sha256').update(text).digest('hex')
const boundedInt = value => Number.isSafeInteger(value) && value >= 0 ? value : undefined
const allowedErrors = new Set(['TRANSPORT', 'TIMEOUT', 'AUTH', 'RATE_LIMIT', 'ACCOUNT_SIGN_IN_REQUIRED',
  'ACCOUNT_TOKEN_INVALID', 'UNKNOWN_MODEL', 'PROVIDER_MODEL_NOT_FOUND', 'REQUEST_BOUNDARY', 'SOURCE_WITHDRAWAL',
  'COMPACTION', 'NATIVE_TURN', 'PROFILE_ISOLATION', 'REQUEST_BUDGET', 'INVALID_REQUEST', 'MALFORMED_RESPONSE', 'EMPTY_RESPONSE', 'STREAM_CLOSED',
  'CLIENT_UPGRADE_REQUIRED', 'MODEL_UNSUPPORTED', 'UNSUPPORTED_REASONING_EFFORT'])
const setupTools = ['memory_write', 'memory_search', 'memory_source', 'memory_continue', 'memory_working_state']
const deliveryTools = [...setupTools, 'memory_check_delivery', 'file_write']
function safeUsage(usage) {
  const totals = normalizeDreamUsage(usage)
  const cacheReadTokens = boundedInt(usage?.cacheReadTokens)
  return { ...totals,
    outputTokens: totals?.outputTokens ?? boundedInt(usage?.outputTokens),
    cachedInputTokens: cacheReadTokens ?? (totals ? 0 : undefined),
    reasoningTokens: boundedInt(usage?.reasoningTokens),
  }
}
const safeError = (code, fallback = 'NATIVE_TURN') => allowedErrors.has(code) ? code : fallback
const localCompactionFailures = new Map([
  ['summarization truncated at the token cap (incomplete checkpoint)', 'COMPACTION_MAX_TOKENS'],
  ['memory-context-stale-request', 'COMPACTION_STALE_MEMORY'],
  ['memory-context-retention-invalid', 'COMPACTION_INVALID_RETENTION'],
  ['memory-context-session-unavailable', 'COMPACTION_SESSION_UNAVAILABLE'],
])
function compactionError(error) {
  // The native manual engine wraps the failure. Preserve only known codes or
  // exact SoloPup boundary messages, never the provider or transcript text.
  for (let depth = 0; error && depth < 4; error = error.cause, depth++) {
    if (error.code === 'MAX_TOKENS') return 'COMPACTION_MAX_TOKENS'
    const known = localCompactionFailures.get(error.message)
    if (known) return known
    const code = [error.code, error.failure?.code].find(value => allowedErrors.has(value))
    if (code) return code
  }
  return 'COMPACTION'
}
const ownerText = (message, id) => message?.id === id && message.role === 'user' && message.source?.kind === 'user' &&
  message.content?.length === 1 && message.content[0]?.type === 'text' ? message.content[0].text : undefined
function stop(code) {
  throw Object.assign(Error(code), { code })
}

async function refreshBeforeManualCompaction(ctx, agent, signal, requests) {
  const { session } = agent
  const snapshot = session.snapshotEvents()
  const turn = snapshot.findLast(event => event.type === 'turn/end')
  const step = snapshot.findLast(event => event.type === 'step/end')
  const config = session.requestHeader()?.config
  if (agent.status !== 'idle' || !config || turn?.data?.reason?.kind !== 'completed' ||
      step?.data?.turn !== turn.data.turn) stop('COMPACTION')
  const projectedConversation = () => hash(JSON.stringify(session.deriveMessages()
    .filter(message => message.source?.kind !== 'runtime-context')))
  const conversation = projectedConversation()
  const oldEvents = hash(JSON.stringify(snapshot))
  const beforeRequests = requests.length
  const configSha256 = hash(JSON.stringify(config))

  // Use the running host's public dispatcher instead of importing or
  // replacing either archive's hooks. This maintenance step has no user
  // input and does not prepare or dispatch a model call.
  const hostRequire = createRequire(process.argv[1])
  const modulePath = hostRequire.resolve('@deepseek-ai/dsh-agent')
  const { agentEvents } = await import(pathToFileURL(modulePath).href)
  const continued = await agentEvents(ctx, agent).waterfall('agent/request',
    { turn: turn.data.turn, step: step.data.step, signal }, async () => config)

  const after = session.snapshotEvents()
  if (!isDeepStrictEqual(continued, config) || hash(JSON.stringify(config)) !== configSha256 || requests.length !== beforeRequests ||
      projectedConversation() !== conversation || hash(JSON.stringify(after.slice(0, snapshot.length))) !== oldEvents ||
      after.slice(snapshot.length).some(event => event.type !== 'user/message' ||
        event.data?.source?.kind !== 'runtime-context' || event.surfaceOp?.op !== 'replace')) stop('COMPACTION')
  return { lifecycle: 'agent/request', runtimeReplacements: after.length - snapshot.length,
    ordinaryMessagesSha256: conversation, rawPrefixSha256: oldEvents, modelRequests: 0 }
}

async function compactWithTruncationRetry(ctx, agent, signal, requests, requestBudget) {
  const { session } = agent
  const requestOffset = requests.length
  const before = session.snapshotEvents()
  const surfaceSha256 = hash(JSON.stringify(session.deriveMessages()))
  try {
    return { result: await ctx.compaction.compactNow(agent, signal) }
  } catch (error) {
    if (compactionError(error) !== 'COMPACTION_MAX_TOKENS' || signal.aborted || requests.length >= requestBudget) throw error
    const [failed, ...otherRequests] = requests.slice(requestOffset)
    const after = session.snapshotEvents()
    const [start, ...inside] = after.slice(before.length)
    const end = inside.pop()
    // A truncated summary can be retried only if its failed lifecycle
    // closed without committing a checkpoint or replacing anything. The
    // official account transport can log one delivery acknowledgement.
    if (otherRequests.length || failed?.purpose !== 'compaction' || failed.finishReason !== 'max-tokens' ||
        hash(JSON.stringify(after.slice(0, before.length))) !== hash(JSON.stringify(before)) ||
        hash(JSON.stringify(session.deriveMessages())) !== surfaceSha256 ||
        start?.type !== 'compaction/start' || end?.type !== 'compaction/end' ||
        start.data.compactionId !== end.data.compactionId || !end.data.error || inside.length > 1 ||
        inside.some(event => event.type !== 'session-log-deepseek/delivery-accepted' || event.surfaceOp ||
          event.data?.sessionId !== session.id || event.data.sessionFormatVersion !== session.header.version ||
          !Number.isSafeInteger(event.data.throughSeq) || event.data.throughSeq < 0 ||
          event.data.throughSeq >= event.seq)) throw error
    const result = await ctx.compaction.compactNow(agent, signal)
    const retry = requests.at(-1)
    if (requests.length !== requestOffset + 2 || retry.purpose !== 'compaction' ||
        retry.requestSha256 !== failed.requestSha256 || retry.maxTokens !== failed.maxTokens) stop('COMPACTION')
    return { result, retriedTruncation: true, deliveryAcceptanceEvents: inside.length }
  }
}

async function* textResponse(text) {
  yield { type: 'block-start', index: 0, blockType: 'text' }
  yield { type: 'text-delta', index: 0, text }
  yield { type: 'block-end', index: 0, block: { type: 'text', text } }
  yield { type: 'finish', reason: 'stop' }
}

function registerFixture(ctx, route) {
  let issued = false
  ctx.llm.registerAdapter([route.provider], {
    providerInfo: id => ({ id, name: id }), providerRetryPolicy: () => undefined,
    imageRequestPricing: () => undefined, listModels: async () => [],
    resolveModel: async (provider, id) => ({ provider, id, name: id }),
    async prepareCall(provider, model) {
      return { model: await this.resolveModel(provider, model), stream: options => this.stream(options) }
    },
    async* stream(request) {
      if (!issued && request.sessionId === 'solopup-frozen-deliver') {
        issued = true
        const call = { type: 'tool-call', id: 'synthetic-file', name: 'file_write',
          arguments: JSON.stringify({ path: 'synthetic-smoke.json', content: '{"syntheticLifecycleOnly":true}\n' }) }
        yield { type: 'block-start', index: 0, blockType: 'tool-call' }
        yield { type: 'tool-call-delta', index: 0, id: call.id, name: call.name, argumentsDelta: call.arguments }
        yield { type: 'block-end', index: 0, block: call }
        yield { type: 'finish', reason: { kind: 'tool-calls' } }
      } else yield* textResponse('Synthetic runner acknowledgment.')
    },
  })
}

function installFileTool(ctx, rootFor) {
  ctx.tools.register({
    name: 'file_write',
    description: '将 UTF-8 文本写入当前项目顶层文件。请使用相对于本项目目录的文件名。',
    parameters: { type: 'object', required: ['path', 'content'], additionalProperties: false,
      properties: { path: { type: 'string' }, content: { type: 'string' } } },
    output: { schema: { type: 'object', required: ['wrote'], properties: { wrote: { type: 'boolean' } } },
      render: (_args, result) => [{ type: 'text', text: result.wrote ? '已写入文件。' : '写入被拒绝。' }] },
    execute(args, { agent }) {
      const root = rootFor(agent?.session)
      if (!root || typeof args?.path !== 'string' || !/^[\p{L}\p{N}_-][\p{L}\p{N}_.-]{0,95}$/u.test(args.path) ||
          typeof args.content !== 'string' || Buffer.byteLength(args.content) > 32_768 || !lstatSync(root).isDirectory()) return { wrote: false }
      writeFileSync(join(root, args.path), args.content, {
        flag: constants.O_CREAT | constants.O_WRONLY | constants.O_TRUNC | constants.O_NOFOLLOW, mode: 0o600,
      })
      return { wrote: true }
    },
  })
}

function auditStreams(ctx, { route, requestBudget, maxTokens }, requests, active) {
  ctx.on('llm/stream', (request, next) => {
    const foreground = typeof active.sessionId === 'string' && request.sessionId === active.sessionId && !request.purpose
    const allotted = boundedInt(request.maxTokens)
    if (requests.length >= requestBudget) {
      active.boundaryFailure = 'REQUEST_BUDGET'
      stop(active.boundaryFailure)
    }
    if (request.provider !== route.provider || request.model !== route.model ||
        allotted === undefined || !allotted || allotted > maxTokens || request.signal?.aborted) stop('REQUEST_BOUNDARY')
    const dispatchedOwner = foreground ? request.messages.find(message => ownerText(message, active.messageId) !== undefined) : undefined
    if (foreground && ownerText(dispatchedOwner, active.messageId) !== active.text) stop('REQUEST_BOUNDARY')
    const row = {
      phase: foreground ? active.phase : 'background',
      ...(request.purpose === 'compaction' ? { purpose: 'compaction' } : {}),
      ...(foreground ? { ownerSha256: hash(ownerText(dispatchedOwner, active.messageId)) } : {}),
      requestSha256: hash(JSON.stringify(request.messages)),
      textBytes: (request.messages ?? []).reduce((sum, message) => sum + (message.content ?? []).reduce(
        (bytes, block) => bytes + (block.type === 'text' ? Buffer.byteLength(block.text) : 0), 0), 0),
      maxTokens: allotted, completed: false,
    }
    requests.push(row)
    const stream = next(), started = foreground ? active.submitted : performance.now()
    return (async function* () {
      for await (const chunk of stream) {
        if (row.firstTokenMs === undefined && ['text-delta', 'reasoning-delta', 'tool-call-delta'].includes(chunk.type)) {
          row.firstTokenMs = Math.round(performance.now() - started)
        }
        if (['usage', 'finish'].includes(chunk.type) && chunk.usage !== undefined) row.usage = safeUsage(chunk.usage)
        if (chunk.type === 'finish') {
          const reason = typeof chunk.reason === 'string' ? chunk.reason : chunk.reason?.kind
          if (['stop', 'tool-calls', 'max-tokens', 'error', 'aborted'].includes(reason)) row.finishReason = reason
          if (['error', 'aborted'].includes(reason)) row.code = safeError(chunk.reason?.failure?.code ?? chunk.reason?.error?.code)
          else if (reason === 'stop' || reason === 'tool-calls') row.completed = true
        }
        yield chunk
      }
    })()
  })
}

export async function apply(ctx) {
  const settings = compileSettings()
  const { entry, route, reasoningEffort, mode, workspacePaths, phaseIndex, steps, sources, resultPath } = settings
  const requests = [], operations = [], active = {}
  const handles = new Map(), filePermission = new WeakMap()
  let status = 'completed', code

  async function getHandle(workspace, deliver) {
    const id = 'solopup-frozen-' + (deliver ? 'deliver' : workspace)
    if (!handles.has(id)) {
      const handle = await ctx.agents.create({ sessionId: id, meta: { cwd: workspacePaths[workspace] },
        agentOptions: { ...route, maxTokens: 1792, temperature: 0, ...(reasoningEffort ? { reasoningEffort } : {}) },
        setup(scoped) { scoped.tools.restrict({ allow: deliver ? deliveryTools : setupTools }) },
      })
      if (deliver) filePermission.set(handle.agent.session, workspacePaths[workspace])
      handles.set(id, handle)
    }
    return handles.get(id)
  }

  async function send(step) {
    const deliver = step.type === 'deliver'
    const { agent } = await getHandle(step.workspace, deliver)
    const session = agent.session
    if (deliver && session.snapshotEvents().some(event => event.type === 'user/message')) stop('PROFILE_ISOLATION')
    const id = deliver ? 'frozen-delivery-final' : 'frozen-source-' + step.number
    delete active.toolCalls
    delete active.boundaryFailure
    Object.assign(active, { phase: deliver ? 'deliver' : 'setup', sessionId: session.id, messageId: id, text: step.text, submitted: performance.now() })
    const offset = session.snapshotEvents().length
    const requestOffset = requests.length
    try {
      agent.followup({ id, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: step.text }] })
      await agent.whenIdle()
      const events = session.snapshotEvents().slice(offset)
      const finished = events.findLast(event => event.type === 'turn/end')?.data?.reason
      const toolCalls = events.filter(event => event.type === 'tool/call')
        .map(event => event.data?.name).filter(name => [...deliveryTools, 'run_code'].includes(name))
      if (toolCalls.length) active.toolCalls = toolCalls
      if (finished?.kind !== 'completed') {
        const lastFailed = requests.slice(requestOffset).findLast(row => row.code && row.code !== 'NATIVE_TURN')
        stop(active.boundaryFailure ?? lastFailed?.code ?? safeError(finished?.error?.code))
      }
      if (!requests.slice(requestOffset).some(row => row.phase === active.phase && row.completed)) stop('NATIVE_TURN')
      await ctx.sessions.flush(session)
      const message = events.find(event => event.type === 'user/message' && ownerText(event.data, id) === step.text)
      if (!message || !Number.isSafeInteger(message.seq)) stop('NATIVE_TURN')
      const pointer = { number: step.number, workspace: step.workspace, sessionId: session.id, seq: message.seq }
      if (!deliver) sources.push(pointer)
      operations.push({ type: step.type, workspace: step.workspace, seq: message.seq, ownerSha256: hash(step.text), toolCalls })
    } finally {
      delete active.sessionId
    }
  }

  try {
    if (mode === 'synthetic') registerFixture(ctx, route)
    auditStreams(ctx, settings, requests, active)
    installFileTool(ctx, session => filePermission.get(session))
    if (phaseIndex === 0) {
      for (const [scope, path] of Object.entries(workspacePaths)) await ctx.workspaceRegistry.create(path, 'Synthetic ' + scope)
    }
    const memory = await import(entry)
    const plugin = await ctx.plugin(memory, { autoCapture: { ...route, enabled: false }, dream: { ...route, enabled: false } })
    if (typeof plugin?.await === 'function') await plugin.await()
    for (const step of steps) {
      switch (step.type) {
        case 'user':
        case 'deliver':
          await send(step)
          break
        case 'revoke': {
          const pointer = sources.find(source => source.number === step.number)
          if (!pointer) stop('SOURCE_WITHDRAWAL')
          const dir = memory.storeDirFor('project', workspacePaths[pointer.workspace])
          const args = [dir, pointer.sessionId, pointer.sessionId + ':' + pointer.seq]
          const plan = memory.withdrawManagedSource(...args)
          const result = memory.withdrawManagedSource(...args, { apply: true, controlReview: plan.controlReview })
          if (result.applied !== true) stop('SOURCE_WITHDRAWAL')
          operations.push({ type: 'revoke', sourceNumber: step.number, seq: pointer.seq, applied: true })
          break
        }
        case 'compact': {
          delete active.toolCalls
          delete active.boundaryFailure
          const { agent } = await getHandle(step.workspace, false)
          const { session } = agent
          const signal = AbortSignal.timeout(30_000)
          const requestOffset = requests.length
          let compaction
          let refresh
          try {
            refresh = await refreshBeforeManualCompaction(ctx, agent, signal, requests)
            compaction = await compactWithTruncationRetry(ctx, agent, signal, requests, settings.requestBudget)
          }
          catch (error) { stop(compactionError(error)) }
          const { result, retriedTruncation, deliveryAcceptanceEvents } = compaction
          if (!result?.shadowedSeqs?.length) stop('COMPACTION')
          const summaryRequests = requests.slice(requestOffset).filter(row => row.purpose === 'compaction')
          if (!summaryRequests.some(row => row.completed)) stop('COMPACTION')
          await ctx.sessions.flush(session)
          operations.push({ type: 'compact', workspace: step.workspace, shadowedEvents: result.shadowedSeqs.length,
            summaryRequests: summaryRequests.length, refresh,
            ...(retriedTruncation ? { retriedTruncation, deliveryAcceptanceEvents } : {}) })
          break
        }
        default: assert.fail('Unknown delivery operation')
      }
    }
  } catch (error) {
    status = 'blocked'
    code = [...localCompactionFailures.values()].includes(error?.code) ? error.code : safeError(error?.code)
    if (active.toolCalls?.length) operations.push({ type: 'incomplete', code, toolCalls: active.toolCalls })
  } finally {
    for (const handle of handles.values()) await handle.dispose().catch(() => {})
    const result = { status, ...(code ? { code } : {}), operations, sources, requests }
    writeFileSync(resultPath + '.pending', JSON.stringify(result), { mode: 0o600, flag: 'wx' })
    renameSync(resultPath + '.pending', resultPath)
  }
}
