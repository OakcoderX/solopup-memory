import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'

export const name = 'memory-compare-driver'
export const inject = ['agents', 'llm', 'sessions', 'sessionPersistence', 'sessionTitle', 'systemPrompt', 'workingDirectory', 'tools', 'workspaceRegistry']

const FIXTURE_TOOLS = ['memory_write', 'memory_search', 'memory_source']
const FIELDS = ['durability', 'scope', 'wording', 'meaning', 'applicability', 'attribution', 'transition']
const bodyOf = message => typeof message?.content === 'string' ? message.content :
  (message?.content ?? []).filter(block => block.type === 'text').map(block => block.text).join('\n')
const occurrences = (text, value) => text.split(value).length - 1
const tool = (id, name, args) => ({ id, name, args })
const digest = text => createHash('sha256').update(text).digest('hex')

function writeCalls(scenario, revise) {
  const official = `${scenario.project}正式交付说明的末行回执写「${revise ? scenario.current : scenario.old}」`
  const internal = `${scenario.project}内部审片批注的末行回执写「${scenario.exception}」`
  const write = (id, summary, supersedes) => tool(id, 'memory_write', {
    type: 'project', scope: 'project', summary, meaning: { kind: 'decision' }, ...(supersedes ? { supersedes } : {}),
  })
  if (revise) return [write('solopup-edit', official, scenario.old)]
  return [write('solopup-initial', official), write('solopup-exception', internal)]
}

function verificationResponse(options) {
  const input = JSON.parse(options.messages[0].content[0].text)
  return JSON.stringify({ checks: input.candidates.map(row => ({
    candidateId: row.candidateId,
    fields: Object.fromEntries(FIELDS.map(field => [field, 'supported'])),
    evidence: row.value.evidence,
  })) })
}

async function* streamText(text) {
  yield { type: 'block-start', index: 0, blockType: 'text' }
  yield { type: 'text-delta', index: 0, text }
  yield { type: 'block-end', index: 0, block: { type: 'text', text } }
  yield { type: 'finish', reason: 'stop' }
}

async function* streamCalls(calls) {
  for (const [index, { id, name, args }] of calls.entries()) {
    const json = JSON.stringify(args)
    yield { type: 'block-start', index, blockType: 'tool-call' }
    yield { type: 'tool-call-delta', index, id, name, argumentsDelta: json }
    yield { type: 'block-end', index, block: { type: 'tool-call', id, name, arguments: json } }
  }
  yield { type: 'finish', reason: { kind: 'tool-calls' } }
}

function evidenceResult(body) {
  const jsonStart = body.indexOf('{')
  if (jsonStart < 0) return undefined
  try { return JSON.parse(body.slice(jsonStart)) } catch { return undefined }
}

function resultText(events, name) {
  const call = events.find(event => event.type === 'tool/call' && event.data?.name === name)
  if (!call) return ''
  const id = call.data.callId ?? call.data.id
  const row = events.find(event => event.type === 'tool/result' && (event.data?.callId ?? event.data?.message?.toolCallId) === id)
  return bodyOf(row?.data?.message ?? row?.data)
}

export async function apply(ctx) {
  const root = dirname(process.env.DSH_HOME)
  const { arm, project, nearbyProject, scenario, route, plugin, question, profileLatency } = JSON.parse(readFileSync(join(root, 'settings.json'), 'utf8'))
  const report = { requests: [], backgroundCalls: 0, toolPhases: {}, turnTimings: {} }
  const phaseBySession = new Map(), submittedAt = new Map(), issued = new Set()
  const milliseconds = elapsed => Number(elapsed.toFixed(3))
  const count = text => ({ current: occurrences(text, scenario.current), exception: occurrences(text, scenario.exception), old: occurrences(text, scenario.old) })
  const persistedSession = 'memory-comparison-initial'
  const sourceQuestion = '请核对本项目正式交付末行回执的更正出处。'
  const otherMarker = '松雀-83'
  let sourceRecordId
  let memory

  async function* stream(options) {
    const messages = options.messages ?? [], text = messages.map(bodyOf).join('\n')
    const phase = phaseBySession.get(options.sessionId) ?? 'background'
    const tools = options.tools ?? []
    const availableTools = Array.isArray(tools) ? tools.map(item => item.name ?? item.function?.name) : Object.keys(tools)
    if (report.requests.length >= 64) throw Error('Native comparison request cap exceeded')
    if (phase === 'background' && options.purpose !== 'memory-validation') report.backgroundCalls++
    report.requests.push({ phase, purpose: options.purpose, textBytes: Buffer.byteLength(text), sha256: digest(text), count: count(text),
      ...(submittedAt.has(phase) ? { adapterArrivalMs: milliseconds(performance.now() - submittedAt.get(phase)) } : {}),
      ...(phase === 'same-name' ? { otherCount: occurrences(text, otherMarker) } : {}),
      ownedSections: messages.flatMap(message => (message.source?.sections ?? []).filter(section => section.name.startsWith('memory:'))
        .map(section => ({ name: section.name, bytes: Buffer.byteLength(section.text), count: count(section.text) }))),
    })
    if (options.purpose === 'memory-validation') {
      yield* streamText(verificationResponse(options))
      return
    }
    if (plugin && ['initial', 'revise'].includes(phase) && !issued.has(phase) && messages.at(-1)?.role === 'user' && availableTools.includes('memory_write')) {
      issued.add(phase)
      yield* streamCalls(writeCalls(scenario, phase === 'revise'))
      return
    }
    if (plugin && phase === 'evidence') {
      if (!issued.has('source-search')) {
        issued.add('source-search')
        yield* streamCalls([tool('source-search', 'memory_search', { query: scenario.current, mode: 'exact', scope: 'project', limit: 1 })])
        return
      }
      if (!issued.has('source-verify')) {
        const response = messages.findLast(message => message.role === 'tool')
        const match = /记录身份\s*[：:]\s*([a-f0-9]{64})/u.exec(bodyOf(response))
        if (match) {
          sourceRecordId = match[1]
          issued.add('source-verify')
          yield* streamCalls([tool('source-verify', 'memory_source', { recordId: sourceRecordId, scope: 'project' })])
          return
        }
      }
    }
    if (plugin && ['cross-source', 'withdrawn-source'].includes(phase) && !issued.has(phase)) {
      issued.add(phase)
      yield* streamCalls([tool(phase, 'memory_source', { recordId: sourceRecordId, scope: 'project' })])
      return
    }
    yield* streamText('fixture acknowledgement')
  }

  async function create(cwd, phase) {
    const id = 'memory-comparison-' + phase
    const handle = await ctx.agents.create({ sessionId: id, meta: { cwd }, agentOptions: { ...route, temperature: 0 },
      setup(scoped) { scoped.tools.restrict({ allow: plugin ? FIXTURE_TOOLS : [] }) },
    })
    phaseBySession.set(id, phase)
    return handle
  }

  async function submit(agent, phase, text) {
    phaseBySession.set(agent.session.id, phase)
    const offset = agent.session.snapshotEvents().length
    submittedAt.set(phase, performance.now())
    agent.followup({ id: 'user-' + phase, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] })
    await agent.whenIdle()
    const idleMs = milliseconds(performance.now() - submittedAt.get(phase))
    const events = agent.session.snapshotEvents().slice(offset)
    const outcome = events.findLast(event => event.type === 'turn/end')?.data?.reason
    const first = report.requests.find(request => request.phase === phase)
    assert.ok(first, 'Host did not send ' + phase)
    assert.notEqual(outcome?.kind, 'error', `${phase}: ${JSON.stringify(outcome)}`)
    report.turnTimings[phase] = { bytes: first.textBytes, adapterArrivalMs: first.adapterArrivalMs, idleMs }
    report.toolPhases[phase] = events.filter(event => event.type === 'tool/call').map(event => event.data.name)
    return events
  }

  async function fresh(cwd, phase, text) {
    const session = await create(cwd, phase)
    try { return await submit(session.agent, phase, text) } finally { await session.dispose() }
  }

  try {
    ctx.llm.registerAdapter([route.provider], {
      providerInfo: id => ({ id, name: id }), providerRetryPolicy: () => undefined, listModels: async () => [], imageRequestPricing: () => undefined,
      resolveModel: async (provider, id) => ({ provider, id, name: id, reasoning: { efforts: [{ id: 'off', name: 'Off' }] } }),
      async prepareCall(provider, model) { return { model: await this.resolveModel(provider, model), stream } },
      stream,
    })
    await ctx.workspaceRegistry.create(project, scenario.project)
    await ctx.workspaceRegistry.create(nearbyProject, scenario.nearbyProject)
    if (plugin) {
      memory = await import(pathToFileURL(plugin.entry).href)
      const handle = await ctx.plugin(memory, { dream: { ...route, enabled: false, idleMs: 4000 }, autoCapture: { ...route, enabled: false } })
      if (typeof handle?.await === 'function') await handle.await()
    }
    const seed = await create(project, 'initial')
    try {
      await submit(seed.agent, 'initial', scenario.sourceMessages[0])
      await delay(4500)
      await submit(seed.agent, 'revise', scenario.sourceMessages[1])
      await delay(5000)
      await ctx.sessions.flush(seed.agent.session)
    } finally { await seed.dispose() }
    const sameQuery = question === 'paraphrase' ? scenario.querySameParaphrase : scenario.querySame
    if (profileLatency) {
      const conversation = await create(project, 'same')
      try {
        await submit(conversation.agent, 'same', sameQuery)
        for (let turn = 2; turn <= 40; turn++) await submit(conversation.agent, 'latency-' + turn, sameQuery)
      } finally { await conversation.dispose() }
      report.latency = { cold: report.turnTimings.same, warm: report.turnTimings['latency-2'], long: report.turnTimings['latency-40'] }
    } else {
      await fresh(project, 'same', sameQuery)
    }
    await fresh(nearbyProject, 'other', scenario.queryOther)
    report.firstRequest = report.requests.find(request => request.phase === 'same')
    report.crossWorkspace = report.requests.filter(request => request.phase === 'other').every(row => Object.values(row.count).every(value => value === 0))
    if (plugin) {
      const events = await fresh(project, 'evidence', sourceQuestion)
      const toolText = resultText(events, 'memory_source')
      const result = evidenceResult(toolText)
      report.evidence = {
        verified: result?.status === 'verified' && result.recordId === sourceRecordId && result.sources.some(item =>
          item.sessionId === persistedSession && item.quote === scenario.sourceMessages[1] && digest(item.quote) === item.sha256),
        recordId: sourceRecordId,
        result: result ?? { status: 'unavailable-in-fixture', text: toolText.slice(0, 1200) },
      }
      if (arm === 'candidate' && report.evidence.verified) {
        const crossEvents = await fresh(nearbyProject, 'cross-source', sourceQuestion)
        const crossRequest = report.requests.find(request => request.phase === 'cross-source')
        const crossLookup = evidenceResult(resultText(crossEvents, 'memory_source'))
        const otherSummary = `${scenario.nearbyProject}正式交付说明的末行回执写「${otherMarker}」`
        const otherDir = memory.storeDirFor('project', nearbyProject)
        memory.writeMemory({ dir: otherDir, scope: 'project', type: 'feedback', summary: otherSummary,
          line: memory.indexLine('feedback', otherSummary, undefined, false), meaning: { kind: 'decision' },
          provenance: { basis: 'tool-context', sessionId: 'synthetic-nearby-owner', callHash: digest('nearby-source-call'),
            evidence: [{ messageId: 'synthetic-nearby-message', hash: digest(otherSummary), quote: otherSummary }] },
        })
        await fresh(nearbyProject, 'same-name', scenario.queryOther)
        const ownRequest = report.requests.find(request => request.phase === 'same-name')
        const correction = result.sources.find(item => item.quote === scenario.sourceMessages[1])
        const dir = memory.storeDirFor('project', project)
        const reviewed = memory.withdrawManagedSource(dir, correction.sessionId, correction.messageId)
        const retraction = memory.withdrawManagedSource(dir, correction.sessionId, correction.messageId, { apply: true, controlReview: reviewed.controlReview })
        await fresh(project, 'withdrawn', scenario.querySame)
        const after = report.requests.find(request => request.phase === 'withdrawn')
        const withdrawnEvents = await fresh(project, 'withdrawn-source', sourceQuestion)
        const withdrawnLookup = evidenceResult(resultText(withdrawnEvents, 'memory_source'))
        report.additionalChecks = {
          crossWorkspaceSourceDenied: crossLookup?.status === 'unavailable' && !crossLookup.sources && Object.values(crossRequest.count).every(value => value === 0),
          sameNamedWorkspaceIsolated: ownRequest.otherCount === 1 && Object.values(ownRequest.count).every(value => value === 0),
          withdrawalDoesNotRestoreOlderValue: retraction.applied === true && after.count.current === 0 && after.count.old === 0 && after.count.exception === 1,
          withdrawnSourceUnavailable: withdrawnLookup?.status === 'unavailable' && !withdrawnLookup.sources,
        }
      }
    }
  } catch (error) { report.error = error.stack }
  const path = join(root, 'result.json')
  writeFileSync(path + '.tmp', JSON.stringify(report, null, 2), { mode: 0o600 })
  renameSync(path + '.tmp', path)
}
