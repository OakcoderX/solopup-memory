#!/usr/bin/env node
/** Real DSH CLI/Loader, Session and Projection API check. Synthetic input, no model calls. */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { probeEnvironment } from './probe-env.mjs'

const CLI = process.env.DSH_CLI ?? '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'
if (!existsSync(CLI)) { console.error('[FAIL] DSH_CLI must identify an installed official host'); process.exit(2) }
const source = dirname(dirname(fileURLToPath(import.meta.url)))
const root = realpathSync(mkdtempSync(join(tmpdir(), 'dsh-history-probe-')))
const env = probeEnvironment(root), profile = join(env.HOME, 'profiles', 'probe')
mkdirSync(profile, { recursive: true }); mkdirSync(env.TMPDIR)
const reportFile = join(root, 'result.json'), driver = join(root, 'driver.mjs')
writeFileSync(driver, `
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as memory from ${JSON.stringify(pathToFileURL(join(source, 'index.mjs')).href)}
import { createProbeSession } from ${JSON.stringify(new URL('probe-env.mjs', import.meta.url).href)}
import { memoryContextProjection, reconcileMemoryContext, setupMemoryHistory } from ${JSON.stringify(pathToFileURL(join(source, 'context-history.mjs')).href)}
import { pruneExpiredDailyNotes, recordDailyNote } from ${JSON.stringify(pathToFileURL(join(source, 'daily-notes.mjs')).href)}
import { recordSessionCard } from ${JSON.stringify(pathToFileURL(join(source, 'session-cards.mjs')).href)}
export const name = 'solopup-history-probe'
export const inject = ['agents', 'llm', 'sessions', 'sessionQuery', 'sessionProjections', 'systemPrompt', 'workingDirectory', 'tools', 'compaction']

function fixtureAdapter(ctx, route, observe) {
  ctx.llm.registerAdapter([route.provider], {
    providerInfo: id => ({ id, name: id }), providerRetryPolicy: () => undefined,
    imageRequestPricing: () => undefined, listModels: async () => [],
    resolveModel: async (provider, id) => ({ provider, id, name: id }),
    async prepareCall(provider, model) {
      return { model: await this.resolveModel(provider, model), stream: options => this.stream(options) }
    },
    async *stream(options) {
      const call = observe(options)
      if (call) {
        yield { type: 'block-start', index: 0, blockType: 'tool-call' }
        yield { type: 'tool-call-delta', index: 0, id: call.id, name: call.name, argumentsDelta: call.arguments }
        yield { type: 'block-end', index: 0, block: { type: 'tool-call', ...call } }
        yield { type: 'finish', reason: { kind: 'tool-calls' } }
        return
      }
      const output = 'fixture response'
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: output }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: output } }
      yield { type: 'finish', reason: 'stop' }
    },
  })
}

async function probeProjectDetails(ctx) {
  const route = { provider: 'solopup-project-details-fixture', model: 'fixture' }
  const active = ${JSON.stringify(join(root, "active-project"))}
  const other = ${JSON.stringify(join(root, "other-project"))}
  mkdirSync(active); mkdirSync(other)
  const summary = 'Keep the previously agreed handoff format.'
  const detail = 'Put the runnable lifecycle example in examples/quickstart.mjs.'
  const hash = text => createHash('sha256').update(text).digest('hex')
  memory.writeMemory({
    dir: memory.storeDirFor('project', active), scope: 'project', type: 'feedback',
    summary, detail, line: memory.indexLine('feedback', summary, undefined, true),
    meaning: { kind: 'preference' },
    provenance: { basis: 'tool-context', sessionId: 'synthetic-source', callHash: hash('source-call'),
      evidence: [{ messageId: 'synthetic-owner', hash: hash(detail), quote: detail }] },
  })
  const requests = new Map()
  fixtureAdapter(ctx, route, ({ sessionId, messages }) => {
    if (!sessionId?.startsWith('solopup-project-details-') ||
        !messages.some(message => message.source?.kind === 'user' &&
          'solopup-project-details-' + message.id === sessionId)) return
    const snapshot = messages.findLast(message => message.source?.sections?.some(section => section.name === 'memory:index'))
    const sent = requests.get(sessionId) ?? []
    sent.push(snapshot?.source.sections.find(section => section.name === 'memory:index').text ?? '')
    requests.set(sessionId, sent)
  })
  const query = 'Update the lifecycle and keep the runnable example aligned with the API.'
  const cases = [
    { id: 'relevant', cwd: active, text: query, visible: true },
    { id: 'unrelated', cwd: active, text: 'Explain the landscape palette.', visible: false },
    { id: 'different-project', cwd: other, text: query, visible: false },
  ]
  for (const { id, cwd, text, visible } of cases) {
    const sessionId = 'solopup-project-details-' + id
    const handle = await ctx.agents.create({ sessionId, meta: { cwd }, agentOptions: route })
    try {
      const { agent } = handle
      agent.followup({ id, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] })
      await agent.whenIdle()
      const outcome = agent.session.snapshotEvents().findLast(event => event.type === 'turn/end')?.data.reason
      assert.ok(requests.has(sessionId), id + ' must reach the in-process adapter')
      assert.notEqual(outcome?.kind, 'error', id + ' must reach the in-process adapter: ' + JSON.stringify(outcome))
      for (const request of requests.get(sessionId)) {
        assert.equal(request.includes('来源摘录：' + detail), visible, id)
      }
    } finally { await handle.dispose() }
  }
  return { cases: cases.length, exactSourceMatched: true, paidRequests: 0 }
}

async function probeSearchWithNotes(ctx) {
  const route = { provider: 'solopup-search-notes-fixture', model: 'fixture' }
  const marked = ${JSON.stringify(join(root, 'marked-search-project'))}
  const unmarked = ${JSON.stringify(join(root, 'ordinary-search-folder'))}
  const casual = ${JSON.stringify(join(env.HOME, 'memory', 'casual'))}
  const mirror = ${JSON.stringify(join(env.HOME, 'dsh-fish-memory'))}
  const query = 'indigo lantern'
  const markedQuote = 'indigo lantern archive approved the brass hinge.'
  const unmarkedQuote = 'indigo lantern archive approved the copper hinge.'
  const projectNote = 'indigo lantern project daily observation.'
  const weeklyNote = 'indigo lantern project weekly observation.'
  const casualNote = 'indigo lantern casual observation.'
  const externalNote = 'indigo lantern external reference.'
  mkdirSync(marked)
  mkdirSync(unmarked)
  writeFileSync(marked + '/.dsh-root', '')
  mkdirSync(mirror)
  writeFileSync(mirror + '/notes.json', JSON.stringify([{ content: externalNote }]))

  for (const [i, [cwd, text]] of [[marked, markedQuote], [unmarked, unmarkedQuote]].entries()) {
    const session = await createProbeSession(ctx, 'search-archive-' + i, { meta: { cwd } })
    session.append('user/message', { id: 'archive-owner-' + i, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] }, { surfaceOp: 'append' })
  }
  const project = memory.storeDirFor('project', marked)
  mkdirSync(project, { recursive: true, mode: 0o700 })
  assert.equal(recordDailyNote(project, projectNote), true)
  assert.equal(recordDailyNote(project, weeklyNote, { now: Date.now() - 10 * 86_400_000 }), true)
  pruneExpiredDailyNotes(project)
  assert.equal(recordDailyNote(casual, casualNote), true)

  const cases = [
    { id: 'marked-project', cwd: marked, args: { scope: 'project' }, archive: markedQuote, daily: true, casual: false },
    { id: 'marked-default', cwd: marked, args: {}, archive: markedQuote, daily: true, casual: false, external: true },
    { id: 'marked-one-result', cwd: marked, args: { limit: 1 }, archive: markedQuote, daily: false, casual: false },
    { id: 'marked-global', cwd: marked, args: { scope: 'global' }, archive: undefined, daily: false, casual: false },
    { id: 'marked-explicit', cwd: marked, args: { scope: 'project', mode: 'exact' }, archive: undefined, daily: true, casual: false },
    { id: 'unmarked-project', cwd: unmarked, args: { scope: 'project' }, archive: unmarkedQuote, daily: false, casual: false },
    { id: 'unmarked-default', cwd: unmarked, args: {}, archive: unmarkedQuote, daily: false, casual: true, external: true },
  ]
  const bySession = new Map(cases.map(row => ['solopup-search-' + row.id, row]))
  const issued = new Set()
  const responses = new Map()
  fixtureAdapter(ctx, route, ({ sessionId, messages }) => {
    const row = bySession.get(sessionId)
    if (!row) return
    const tool = messages.findLast(message => message.role === 'tool')
    if (tool) {
      responses.set(sessionId, JSON.stringify(tool.content))
      return
    }
    if (issued.has(sessionId)) return
    issued.add(sessionId)
    return { id: 'call-' + row.id, name: 'memory_search', arguments: JSON.stringify({ query, ...row.args }) }
  })
  for (const [sessionId, row] of bySession) {
    const handle = await ctx.agents.create({ sessionId, meta: { cwd: row.cwd }, agentOptions: route })
    try {
      const { agent } = handle
      agent.followup({ id: row.id, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'Search the fixture project memory.' }] })
      await agent.whenIdle()
      const outcome = agent.session.snapshotEvents().findLast(event => event.type === 'turn/end')?.data.reason
      assert.notEqual(outcome?.kind, 'error', row.id + ': ' + JSON.stringify(outcome))
      const received = responses.get(sessionId)
      assert.ok(received, row.id + ': the tool result must reach the in-process adapter')
      for (const quote of [markedQuote, unmarkedQuote]) assert.equal(received.includes(quote), row.archive === quote, row.id + ': ' + quote)
      assert.equal(received.includes(projectNote), row.daily, row.id + ': project daily')
      assert.equal(received.includes(weeklyNote), row.daily, row.id + ': project weekly')
      assert.equal(received.includes(casualNote), row.casual, row.id + ': casual daily')
      assert.equal(received.includes(externalNote), row.external ?? false, row.id + ': external reference')
    } finally { await handle.dispose() }
  }
  return { cases: cases.length, toolResultsSeenByProvider: responses.size, paidRequests: 0 }
}

async function probeSessionBridge(ctx, unified) {
  const route = { provider: 'solopup-session-bridge-fixture', model: 'fixture' }
  const project = ${JSON.stringify(join(root, 'bridge-project'))}
  const withoutCard = ${JSON.stringify(join(root, 'bridge-empty-project'))}
  const marked = ${JSON.stringify(join(root, 'bridge-marked-project'))}
  const shortProject = ${JSON.stringify(join(root, 'bridge-short-project'))}
  const foreignProject = ${JSON.stringify(join(root, 'bridge-foreign-project'))}
  const casual = ${JSON.stringify(join(env.HOME, 'memory', 'casual'))}
  for (const cwd of [project, withoutCard, marked, shortProject, foreignProject]) mkdirSync(cwd)
  for (const cwd of [marked, shortProject, foreignProject]) writeFileSync(cwd + '/.dsh-root', '')
  const projectTopic = '项目开场保留壁灯和竹桥。'
  const casualTopic = '最近在闲聊里讨论过纸船。'
  const foreignTopic = '项目开场壁灯应改成琉璃灯塔。'
  const ownerTopic = 'Keep the watercolor storyboard for the project handover.'
  const now = Date.now()
  for (const cwd of [project, shortProject]) recordSessionCard(memory.storeDirFor('project', cwd), { sessionId: 'older-project-card', at: new Date(now - 120 * 60_000).toISOString(), cwd, topics: [projectTopic] })
  recordSessionCard(casual, { sessionId: 'newer-casual-card', at: new Date(now - 10 * 60_000).toISOString(), topics: [casualTopic] })
  recordSessionCard(memory.storeDirFor('project', foreignProject), { sessionId: 'same-topic-different-project', at: new Date(now - 5 * 60_000).toISOString(), cwd: foreignProject, topics: [foreignTopic] })

  const prefix = 'solopup-bridge-probe-'
  const lifecycleId = prefix + 'owner-lifecycle'
  const monitored = new Set()
  const requests = new Map()
  const receipts = new Map()
  fixtureAdapter(ctx, route, ({ sessionId, messages }) => {
    if (!monitored.has(sessionId) || !messages.some(message =>
      message.source?.kind === 'user' && prefix + message.id === sessionId)) return
    if (!requests.has(sessionId)) {
      const sections = messages.flatMap(message => message.source?.sections ?? [])
      requests.set(sessionId, sections.findLast(section => section.name === (unified ? 'memory:index' : 'memory:bridge'))?.text ?? '')
      if (unified) return { id: 'turn-memory-receipt', name: 'memory_turn', arguments: '{}' }
    }
    if (unified) {
      const tool = messages.findLast(message => message.role === 'tool')
      const text = tool?.content?.find(block => block.type === 'text')?.text
      if (typeof text === 'string' && text.includes('{')) receipts.set(sessionId, JSON.parse(text.slice(text.indexOf('{'))))
    }
  })
  const cases = [
    { id: 'project', cwd: project, topic: projectTopic, query: '继续聊上次的壁灯和纸船。' },
    { id: 'shared-background', cwd: withoutCard, topic: casualTopic, query: '接着聊上次的纸船。' },
    { id: 'marked', cwd: marked, query: '接着聊上次的纸船。' },
    ...(unified ? [
      { id: 'short', cwd: shortProject, topic: projectTopic, query: '壁灯呢？' },
      { id: 'same-topic-other-space', cwd: shortProject, topic: projectTopic, query: '继续聊壁灯的开场设计。' },
      { id: 'new-topic', cwd: project, query: '你能讲讲火星上的岩石吗？' },
      { id: 'greeting', cwd: project, query: '你好！' },
      { id: 'scheduler', cwd: shortProject, query: 'SYSTEM_WAKE_UP: 继续聊壁灯的开场设计。' },
    ] : []),
  ]
  async function runCase({ id, cwd, topic, query, excluded = [] }) {
    const sessionId = prefix + id
    monitored.add(sessionId)
    const handle = await ctx.agents.create({ sessionId, meta: { cwd }, agentOptions: route,
      ...(unified ? { setup(scoped) { scoped.tools.restrict({ allow: ['memory_turn'] }) } } : {}),
    })
    try {
      const { agent } = handle
      agent.followup({ id, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: query }] })
      await agent.whenIdle()
      const outcome = agent.session.snapshotEvents().findLast(event => event.type === 'turn/end')?.data.reason
      assert.notEqual(outcome?.kind, 'error', id + ': ' + JSON.stringify(outcome))
      assert.ok(requests.has(sessionId), id + ': the request must reach the in-process adapter')
      const bridge = requests.get(sessionId)
      for (const candidate of [projectTopic, casualTopic, foreignTopic, ownerTopic]) assert.equal(bridge.includes(candidate), topic === candidate, id + ': ' + candidate + ' | received ' + bridge)
      for (const candidate of excluded) assert.ok(!bridge.includes(candidate), id + ': unexpected carried content for ' + candidate)
      if (!unified) {
        assert.equal(bridge.includes('共享闲聊背景'), id === 'shared-background', id + ': shared context label')
        if (id === 'shared-background') assert.doesNotMatch(bridge, /上一会话/u)
        if (id === 'marked') assert.equal(bridge, '')
      }
      if (unified) {
        const receipt = receipts.get(sessionId)
        assert.equal(receipt?.status, 'sent', id + ': receipt reflects native dispatch')
        assert.equal(receipt.sha256, createHash('sha256').update(bridge).digest('hex'), id + ': receipt matches adapter bytes')
        assert.equal(receipt.contextBytes, Buffer.byteLength(bridge), id + ': receipt reports adapter length')
        assert.equal(receipt.copies, 1, id + ': receipt reports one adapter-observed copy')
        assert.equal(receipt.requestContextBytes, receipt.contextBytes, id + ': receipt includes all adapter-observed copies')
        const companion = receipt.entries.filter(row => row.kind === 'companion')
        assert.equal(companion.length, topic ? 1 : 0, id + ': only a single relevant companion background may be sent')
        if (topic) assert.ok(companion[0].text.includes(topic) && companion[0].scope === (id === 'shared-background' ? 'shared' : 'local'))
        assert.equal(receipt.reasons.companion === 'selected', Boolean(topic), id + ': receipt reason agrees with selection')
      }
    } finally { await handle.dispose() }
  }
  for (const candidate of cases) await runCase(candidate)
  const dir = memory.storeDirFor('project', marked)
  const cardPath = join(dir, '.session-cards.jsonl')
  const lifecycle = await ctx.agents.create({ sessionId: lifecycleId, meta: { cwd: marked }, agentOptions: route })
  let savedCard, owner
  try {
    const { agent } = lifecycle
    const submit = async (id, text) => {
      agent.followup({ id, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] })
      await agent.whenIdle()
      const events = agent.session.snapshotEvents()
      assert.notEqual(events.findLast(event => event.type === 'turn/end')?.data.reason?.kind, 'error')
      const message = events.find(event => event.type === 'user/message' && event.data.id === id)
      assert.ok(message, id + ': the host must record the input')
      return message
    }
    owner = await submit('owner-lifecycle', ownerTopic)
    savedCard = readFileSync(cardPath, 'utf8')
    const row = savedCard.trim().split('\\n').map(line => JSON.parse(line)).find(card => card.sessionId === lifecycleId)
    assert.ok(row?.topics.some(topic => topic.includes('watercolor storyboard')), 'the owner message must become a card')
    await submit('scheduler-wakeup', 'SYSTEM_WAKE_UP: Review the owner diary.')
    assert.ok(readFileSync(cardPath, 'utf8') === savedCard, 'a scheduler turn must leave the owner card untouched')
    assert.equal(row.at, new Date(owner.time).toISOString(), 'the card must keep the native owner event time')
  } finally { await lifecycle.dispose() }
  assert.ok(readFileSync(cardPath, 'utf8') === savedCard, 'disposing the session must leave the owner card untouched')
  let withdrawalDropsCompanion, mixedOwnerObservation
  if (unified) {
    const before = { id: 'before-withdrawal', cwd: marked, topic: ownerTopic, query: '继续' }
    const after = { id: 'after-withdrawal', cwd: marked, query: 'Could we continue the watercolor storyboard?' }
    await runCase(before)
    const source = [dir, lifecycleId, lifecycleId + ':' + owner.seq]
    const reviewed = memory.withdrawManagedSource(...source)
    const withdrawal = memory.withdrawManagedSource(...source, { apply: true, controlReview: reviewed.controlReview })
    assert.equal(withdrawal.applied, true)
    await runCase(after)
    cases.push(before, after)
    withdrawalDropsCompanion = true

    const mixedId = prefix + 'mixed-owner'
    const mixed = await ctx.agents.create({ sessionId: mixedId, meta: { cwd: marked }, agentOptions: route })
    const quote = '正式回执填松鹤，试映填白鹭。'
    const note = '咖啡豆到办公室了。'
    const hash = value => createHash('sha256').update(value).digest('hex')
    async function seed(id, raw, exactQuote, summary, supersedes) {
      const { agent } = mixed
      agent.followup({ id, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: raw }] })
      await agent.whenIdle()
      const event = agent.session.snapshotEvents().find(event => event.type === 'user/message' && event.data.id === id)
      assert.ok(event, 'the exact mixed-source owner input must be recorded by the host')
      const messageId = mixedId + ':' + event.seq
      memory.writeMemory({ dir, scope: 'project', type: 'feedback', summary, supersedes,
        line: memory.indexLine('feedback', summary, undefined, false), meaning: { kind: 'preference' },
        provenance: { basis: 'tool-context', sessionId: mixedId, callHash: hash(id),
          evidence: [{ messageId, hash: hash(raw), quote: exactQuote }] },
      })
      return messageId
    }
    let mixedMessageId
    try {
      mixedMessageId = await seed('mixed-original', quote + '随记：' + note, quote, '正式回执填松鹤。')
      await seed('mixed-revision', '更正：正式回执填青榕。', '更正：正式回执填青榕。', '正式回执填青榕。', '正式回执填松鹤。')
    } finally { await mixed.dispose() }
    // A two-character probe is a valid query and will not itself create a new note.
    const related = { id: 'mixed-related', cwd: marked, topic: note, query: '咖啡', excluded: ['松鹤', '白鹭'] }
    const foreign = { id: 'mixed-foreign', cwd: foreignProject, query: related.query, excluded: [note, '松鹤', '青榕'] }
    const revoked = { id: 'mixed-revoked', cwd: marked, query: related.query, excluded: [note, '松鹤'] }
    await runCase(related)
    await runCase(foreign)
    const revokeMixed = [dir, mixedId, mixedMessageId]
    const preview = memory.withdrawManagedSource(...revokeMixed)
    assert.equal(memory.withdrawManagedSource(...revokeMixed, { apply: true, controlReview: preview.controlReview }).applied, true)
    await runCase(revoked)
    cases.push(related, foreign, revoked)
    mixedOwnerObservation = true
  }
  return { cases: cases.length, scenarioIds: cases.map(row => row.id), requestsSeenByProvider: requests.size, receiptChecks: receipts.size,
    wakeupPreservesOwnerCard: true, withdrawalDropsCompanion, mixedOwnerObservation, paidRequests: 0 }
}

async function probeRequests(ctx) {
  const route = { provider: 'solopup-history-fixture', model: 'fixture' }
  const sessionId = 'solopup-generated-history-probe'
  const requests = []
  fixtureAdapter(ctx, route, options => {
    if (options.sessionId === sessionId && options.messages.some(m => m.source?.kind === 'runtime-context')) requests.push(options.messages)
  })

  let current = '<memory-store>original synthetic memory</memory-store>'
  const initial = current
  let other = 'old non-memory provider text with </SYSTEM-reminder > as data'
  const originalOther = other
  const history = await setupMemoryHistory(ctx, () => current)
  assert.equal(history.available, true)
  const handle = await ctx.agents.create({
    sessionId, agentOptions: route,
    setup(scoped) {
      scoped.systemPrompt.context({ name: 'memory:index', order: 10, required: true, interpolate: false, text: () => current })
      scoped.systemPrompt.context({ name: 'fixture:other', order: 20, required: true, interpolate: false, text: () => other })
      scoped.tools.restrict({ allow: [] })
    },
  })
  const { agent } = handle
  try {
    const submit = async turn => {
      const text = 'ordinary synthetic input ' + turn
      agent.followup({ id: 'user-' + turn, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] })
      await agent.whenIdle()
      const outcome = agent.session.snapshotEvents().findLast(e => e.type === 'turn/end')?.data.reason
      assert.equal(requests.length, turn, 'turn ' + turn + ' must reach the in-process adapter: ' + JSON.stringify(outcome))
      assert.notEqual(outcome?.kind, 'error')
      const messages = requests[turn - 1]
      assert.ok(messages.some(m => m.source?.kind === 'user' && m.content[0]?.text === text))
      const snapshot = messages.findLast(m => m.source?.kind === 'runtime-context' && m.source.sections?.some(s => s.name === 'memory:index'))
      assert.ok(snapshot, 'the host must assemble a memory snapshot')
      assert.equal(snapshot.source.sections.find(s => s.name === 'memory:index').text, current)
      return snapshot
    }
    const first = await submit(1)
    const reminder = first.content[0].text.startsWith('<system-reminder>')
    if (reminder) assert.match(first.content[0].text, /<\\\\\\/SYSTEM-reminder >/)
    current = '<memory-store>updated synthetic memory</memory-store>'
    other = 'current non-memory provider text'
    const second = await submit(2)
    if (reminder) assert.match(second.content[0].text, /replaces earlier versions of this context/)
    await submit(3)
    for (const messages of requests.slice(1)) {
      assert.ok(!JSON.stringify(messages).includes(initial), 'old memory must leave the request')
      assert.ok(messages.some(m => m.source?.sections?.some(s => s.name === 'fixture:other' && s.text === originalOther)))
      assert.ok(messages.some(m => m.source?.kind === 'user' && m.content[0]?.text === 'ordinary synthetic input 1'))
    }
    assert.ok(agent.session.snapshotEvents().some(e => e.type === 'user/message' &&
      e.data.source?.sections?.some(s => s.name === 'memory:index' && s.text === initial)), 'old memory remains in the append-only event log')
    return { format: reminder ? 'system-reminder' : 'legacy-snapshot', completedTurns: requests.length }
  } finally { await handle.dispose() }
}

async function probeRepeatedTurnMemory(ctx) {
  const route = { provider: 'solopup-repeated-turn-fixture', model: 'fixture' }
  const cwd = ${JSON.stringify(join(root, 'repeated-turn-project'))}
  mkdirSync(cwd)
  writeFileSync(join(cwd, '.dsh-root'), '')
  const proof = 'The irrigation release passphrase is Helianthus-531.'
  const marker = 'Helianthus-531'
  const dir = memory.storeDirFor('project', cwd)
  const hash = text => createHash('sha256').update(text).digest('hex')
  memory.writeMemory({ dir, scope: 'project', type: 'feedback', summary: proof,
    line: memory.indexLine('feedback', proof, undefined, false), meaning: { kind: 'preference' },
    provenance: { basis: 'tool-context', sessionId: 'synthetic-source', callHash: hash('repeat-source-call'),
      evidence: [{ messageId: 'synthetic-owner', hash: hash(proof), quote: proof }] },
  })
  const sessionId = 'solopup-repeated-turn-memory'
  const requests = []
  const timings = []
  let submittedAt, arrivedAt
  let agent, cancel = false
  fixtureAdapter(ctx, route, ({ sessionId: dispatched, messages }) => {
    if (dispatched !== sessionId || !messages.some(message => message.source?.kind === 'user' && message.id?.startsWith('repeat-'))) return
    arrivedAt = performance.now()
    const text = messages.map(message => (message.content ?? []).filter(block => block.type === 'text').map(block => block.text).join()).join()
    const copies = text.split(marker).length - 1
    const sections = messages.flatMap(message => message.source?.sections ?? [])
    const memorySections = sections.filter(section => section.name === 'memory:index').length
    const retentionMarker = sections.some(section => section.name === 'memory:retained-version')
    requests.push({ copies, memorySections, retentionMarker, bytes: Buffer.byteLength(text) })
    if (cancel) agent.cancel({ kind: 'user' })
  })
  const handle = await ctx.agents.create({ sessionId, meta: { cwd }, agentOptions: route, setup(scoped) { scoped.tools.restrict({ allow: [] }) } })
  agent = handle.agent
  const signal = new AbortController().signal
  const engine = ctx.compaction
  const original = engine.summarize
  const compact = session => engine.compactNow({ session, runMaintenance: run => run(signal) }, signal)
  const submit = async id => {
    submittedAt = performance.now()
    agent.followup({ id, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'Continue the irrigation release under the project passphrase convention.' }] })
    await agent.whenIdle()
    timings.push({ bytes: requests.at(-1)?.bytes, adapterArrivalMs: Number((arrivedAt - submittedAt).toFixed(3)), idleMs: Number((performance.now() - submittedAt).toFixed(3)) })
    return agent.session.snapshotEvents().findLast(event => event.type === 'turn/end')?.data.reason
  }
  let compactions = 0
  try {
    const empty = await createProbeSession(ctx, 'solopup-empty-compaction', { meta: { cwd } })
    const skipped = await compact(empty)
    assert.equal(skipped == null, true, 'An empty session must not publish a compaction')
    engine.summarize = async () => ({ summary: [{ type: 'text', text: 'Fixture summary did not retain the project agreement.' }], provider: route.provider, model: route.model })
    for (let turn = 1; turn <= 40; turn++) {
      if (turn === 11 || turn === 26) {
        const archived = await compact(agent.session)
        assert.ok(archived?.shadowedSeqs.length, 'The real host must compact existing native history')
        compactions++
      }
      const outcome = await submit('repeat-' + turn)
      assert.notEqual(outcome?.kind, 'error', 'Repeated native turn ' + turn + ': ' + JSON.stringify(outcome))
      assert.equal(requests.length, turn, 'A read-only foreground turn must make exactly one model request')
      assert.equal(requests.at(-1).copies, 1, 'The current project field must appear once in native request ' + turn)
      assert.equal(requests.at(-1).memorySections, 1, 'The native request can include only one unified memory section')
    }
    cancel = true
    const stopped = await submit('repeat-cancelled')
    assert.deepEqual(stopped, { kind: 'aborted', reason: { kind: 'user' } }, 'The adapter must dispatch the real host cancellation')
    cancel = false
    const recovered = await submit('repeat-recovered')
    assert.notEqual(recovered?.kind, 'error', 'A real host cancellation must not hide current memory on recovery')
    assert.equal(requests.length, 42)
    assert.equal(requests.at(-1).copies, 1)
    assert.equal(requests.at(-1).memorySections, 1)
  } finally {
    engine.summarize = original
    await handle.dispose()
  }
  return { checkedTurns: 40, compactions, emptyCompaction: true, cancelledAndRecovered: true,
    duplicateRequests: requests.filter(row => row.copies > 1 || row.memorySections > 1).length,
    retentionMarkerObserved: requests.some(row => row.retentionMarker),
    firstRequestBytes: requests[0].bytes, lastRequestBytes: requests.at(-1).bytes,
    syntheticTimings: { cold: timings[0], warm: timings[1], long: timings[39] }, paidRequests: 0 }
}

async function probeScopeAndConcurrentChange(ctx) {
  const route = { provider: 'solopup-scope-change-fixture', model: 'fixture' }
  const cwd = ${JSON.stringify(join(root, 'scope-change-project'))}
  mkdirSync(cwd)
  writeFileSync(join(cwd, '.dsh-root'), '')
  const dir = memory.storeDirFor('project', cwd)
  const hash = text => createHash('sha256').update(text).digest('hex')
  const seed = (summary, meaning, sourceId) => memory.writeMemory({ dir, scope: 'project', type: 'feedback', summary,
    line: memory.indexLine('feedback', summary, undefined, false), meaning,
    provenance: { basis: 'tool-context', sessionId: 'fixture-scope-' + sourceId, callHash: hash('fixture-call-' + sourceId),
      evidence: [{ messageId: 'fixture-owner-' + sourceId, hash: hash(summary), quote: summary }] },
  })
  const editionValue = '影杉-71'
  seed('摩天项目交付清单的结尾回执是「' + editionValue + '」。', {
    kind: 'decision', conditions: [{ dimension: 'edition', value: '正式版' }],
  }, 'edition')
  const withdrawnValue = '梧桐-53'
  seed('For the irrigation release, use the convention ' + withdrawnValue + '.', { kind: 'preference' }, 'concurrent')
  const ambiguityId = 'solopup-scope-unknown'
  const raceId = 'solopup-change-before-dispatch'
  const requests = new Map()
  fixtureAdapter(ctx, route, ({ sessionId, messages }) => {
    const text = messages.map(message => (message.content ?? []).filter(block => block.type === 'text').map(block => block.text).join()).join()
    requests.set(sessionId, [...(requests.get(sessionId) ?? []), text])
  })
  let changed = false, staleContextAssembled = false
  ctx.on('llm/stream', (request, next) => {
    if (request.sessionId === raceId && !changed) {
      staleContextAssembled = request.messages.some(message => message.source?.sections?.some(section => section.name === 'memory:index' && section.text.includes(withdrawnValue)))
      const source = [dir, 'fixture-scope-concurrent', 'fixture-owner-concurrent']
      const preview = memory.withdrawManagedSource(...source)
      changed = memory.withdrawManagedSource(...source, { apply: true, controlReview: preview.controlReview }).applied === true
    }
    return next()
  }, { prepend: true })
  async function run(sessionId, test) {
    const handle = await ctx.agents.create({ sessionId, meta: { cwd }, agentOptions: route,
      setup(scoped) { scoped.tools.restrict({ allow: [] }) } })
    const submit = async (id, text) => {
      const { agent } = handle
      agent.followup({ id, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] })
      await agent.whenIdle()
      return agent.session.snapshotEvents().findLast(event => event.type === 'turn/end')?.data.reason
    }
    try { await test(submit) } finally { await handle.dispose() }
  }
  await run(ambiguityId, async submit => {
    const result = await submit('ambiguous', '请按约定生成摩天项目交付清单。')
    assert.notEqual(result?.kind, 'error', JSON.stringify(result))
    assert.equal(requests.get(ambiguityId)?.length, 1)
    assert.match(requests.get(ambiguityId)[0], /条件待核对/u)
    assert.ok(!requests.get(ambiguityId)[0].includes(editionValue), 'A missing edition must leave its guarded value out of the request')
  })
  await run(raceId, async submit => {
    const question = 'Continue the irrigation release using the established convention.'
    const stopped = await submit('before-dispatch', question)
    assert.equal(staleContextAssembled, true, 'This race must occur after the host assembled the old context')
    assert.equal(changed, true, 'A second actor must withdraw the current record before model dispatch')
    assert.equal(stopped?.kind, 'error', JSON.stringify(stopped))
    assert.deepEqual(requests.get(raceId) ?? [], [], 'Stale context must never reach the native adapter')
    const recovered = await submit('after-dispatch', question)
    assert.notEqual(recovered?.kind, 'error', JSON.stringify(recovered))
    assert.equal(requests.get(raceId)?.length, 1)
    assert.ok(!requests.get(raceId)[0].includes(withdrawnValue), 'The next native request must recover without the withdrawn value')
  })
  return { ambiguousScopeHeld: true, staleContextAssembled, staleAdapterRequests: 0, recoveredWithoutWithdrawnValue: true, paidRequests: 0 }
}

export async function apply(ctx) {
  try {
    // Keep archived messages distinct from the deliberately seeded notes.
    let activationError
    const owner = await ctx.plugin({ ...memory, async apply(scope, config) {
      try { await memory.apply(scope, config) }
      catch (error) { activationError = error; throw error }
    } }, { autoCapture: { enabled: false }, dailyNotes: { enabled: false }, dream: { enabled: false } })
    if (typeof owner?.await === 'function') await owner.await()
    if (activationError) throw activationError
    const stamp = JSON.parse(readFileSync(${JSON.stringify(join(env.HOME, 'memory', '.loaded.json'))}, 'utf8'))
    assert.equal(stamp.memoryHistory.available, true)
    assert.ok(stamp.tools.includes('memory_document'))
    const key = 'solopup:synthetic-projection-probe'
    const definition = { ...memoryContextProjection(), key }
    const register = async () => {
      const value = await ctx.sessionProjections.register(definition)
      return typeof value?.stateOf === 'function' ? { ...value, retained: true } : { stateOf: session => ctx.sessionProjections.stateOf(session, key), dispose: value, retained: false }
    }
    const handle = await register()
    const session = await createProbeSession(ctx, 'solopup-synthetic-history')
    const ordinary = { id: 'ordinary', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'ordinary synthetic quotation remains' }] }
    session.append('user/message', ordinary, { surfaceOp: 'append' })
    const sections = [{ name: 'memory:index', text: 'obsolete synthetic memory' }, { name: 'other:context', text: 'keep other provider' }]
    const old = { id: 'old-context', role: 'user', source: { kind: 'runtime-context', form: 'snapshot', sections }, content: [{ type: 'text', text: 'Current runtime context. This snapshot supersedes earlier runtime-context snapshots.\\n\\n' + sections.map(s => s.text).join('\\n\\n') }] }
    const event = session.append('user/message', old, { surfaceOp: 'append' })
    assert.deepEqual(handle.stateOf(session).nodes, [{ id: 'old-context', seq: event.seq }])
    assert.equal(reconcileMemoryContext(session, handle.stateOf(session), 'current synthetic memory').replaced, 1)
    assert.deepEqual(session.deriveMessages()[0], ordinary)
    assert.doesNotMatch(JSON.stringify(session.deriveMessages()), /obsolete synthetic memory/)
    assert.match(JSON.stringify(session.deriveMessages()), /keep other provider/)
    assert.deepEqual(handle.stateOf(session).nodes, [])
    await handle.dispose()
    // A registration acquired after events exist must reconstruct from the real Session.
    const replay = await register()
    assert.deepEqual(replay.stateOf(session).nodes, [])
    const replayed = await createProbeSession(ctx, 'solopup-synthetic-replay', { seed: [{ ...event, seq: 0 }] })
    assert.equal(replay.stateOf(replayed).nodes.length, 1)
    await replay.dispose()
    if (replay.retained) assert.equal(replay.stateOf(replayed).nodes.length, 1, 'retained readers remain usable after owner disposal')
    await assert.rejects(async () => await ctx.sessionProjections.register({ ...definition, stateVersion: -1 }), /non-negative/)
    const projectDetails = await probeProjectDetails(ctx)
    const searchWithNotes = await probeSearchWithNotes(ctx)
    const sessionBridge = await probeSessionBridge(ctx, stamp.tools.includes('memory_turn'))
    const repeatedTurnMemory = stamp.tools.includes('memory_turn') ? await probeRepeatedTurnMemory(ctx) : undefined
    const scopeAndConcurrentChange = stamp.tools.includes('memory_turn') ? await probeScopeAndConcurrentChange(ctx) : undefined
    await owner.dispose()
    const hostGeneratedRequests = await probeRequests(ctx)
    writeFileSync(${JSON.stringify(reportFile)}, JSON.stringify({ passed: true, realDshHost: true, realModel: false, cleanHome: true, syntheticInput: true, tools: stamp.tools.length, projectionApi: handle.retained ? 'retained-handle' : 'legacy-registry', historyAvailable: stamp.memoryHistory.available, liveState: true, rewritePreservesOrdinaryAndOtherProvider: true, coldReplay: true, registrationRejected: true, ownerDisposed: true, hostGeneratedRequests, projectDetails, searchWithNotes, sessionBridge, repeatedTurnMemory, scopeAndConcurrentChange }) + '\\n')
  } catch (error) {
    writeFileSync(${JSON.stringify(reportFile)}, JSON.stringify({ passed: false, error: error.stack }) + '\\n')
  }
}
`)
writeFileSync(join(profile, 'package.json'), JSON.stringify({ name: 'solopup-history-probe', private: true, dependencies: {}, dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } } }))
writeFileSync(join(profile, 'cordis.yml'), '[]\n')
writeFileSync(join(profile, 'cordis.patch.yml'), JSON.stringify([
  { id: 'compaction-basic', disabled: false },
  { id: 'session-title-llm', disabled: true },
  { insert: [{ id: 'history-probe', name: pathToFileURL(driver).href }] },
]))
let output = '', child
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const diagnostics = () => output.slice(-6000).replace(/([?&](?:token|key|access_token)=)[^\s&"'<>]+/giu, '$1[redacted]')
try {
  child = spawn(CLI, ['--profile', 'probe', '--port', '0', '--no-open'], { env, stdio: ['ignore', 'pipe', 'pipe'] })
  child.stdout.on('data', chunk => { output += chunk }); child.stderr.on('data', chunk => { output += chunk })
  let childError
  child.once('error', error => { childError = error.code })
  const deadline = Date.now() + 40000
  while (!existsSync(reportFile) && !childError && child.exitCode === null && Date.now() < deadline) await sleep(100)
  if (!existsSync(reportFile)) throw Error(`history-probe-host-failed:${childError ?? child.exitCode ?? 'timeout'}\n${diagnostics()}`)
  const report = JSON.parse(readFileSync(reportFile, 'utf8'))
  if (!report.passed) throw Error(report.error + '\n' + diagnostics())
  console.log('[PASS] Real DSH history registration, rewrite, cold replay and host-generated requests')
  console.log(JSON.stringify(report))
} catch (error) {
  console.error('[FAIL] ' + error.message); process.exitCode = 1
} finally {
  if (child && child.exitCode === null && child.signalCode === null) {
    const stopped = new Promise(resolve => child.once('exit', resolve))
    child.kill('SIGTERM'); await Promise.race([stopped, sleep(1500)])
    if (child.exitCode === null && child.signalCode === null) { child.kill('SIGKILL'); await Promise.race([stopped, sleep(1500)]) }
  }
  rmSync(root, { recursive: true, force: true })
}
