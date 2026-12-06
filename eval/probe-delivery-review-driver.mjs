import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export const name = 'solopup-closing-native'
export const inject = ['agents', 'llm', 'systemPrompt', 'tools']

const route = { provider: 'solopup-closing-fixture', model: 'fixture' }
const sessionId = 'solopup-closing-native'
const notice = 'solopup-delivery-review'
const marker = 'Tern-Violet-671'
const hash = text => createHash('sha256').update(text).digest('hex')

export async function apply(ctx) {
  const settings = JSON.parse(readFileSync(join(dirname(process.env.DSH_HOME), 'settings.json'), 'utf8'))
  const { module, workspace, baseline, reportPath } = settings
  const requests = []
  let handle, phase, writes = 0, attempts = 0
  let withdrawn = false, staleAssembled = false
  const successfulWrites = new Set()
  const file = join(workspace, 'deliverable.txt')

  ctx.tools.register({
    name: 'file_write',
    description: 'Write the synthetic file for this isolated test.',
    parameters: { type: 'object', additionalProperties: false, properties: {} },
    output: { schema: { type: 'object', required: ['wrote'], properties: { wrote: { type: 'boolean' } } },
      render: () => [{ type: 'text', text: 'Fixture file written' }] },
    execute() {
      writeFileSync(file, 'synthetic deliverable ' + (++writes) + '\n')
      return { wrote: true }
    },
  })
  ctx.llm.registerAdapter([route.provider], {
    providerInfo: id => ({ id, name: id }), providerRetryPolicy: () => undefined,
    imageRequestPricing: () => undefined, listModels: async () => [],
    resolveModel: async (provider, id) => ({ provider, id, name: id }),
    async prepareCall(provider, model) {
      return { model: await this.resolveModel(provider, model), stream: options => this.stream(options) }
    },
    async* stream(request) {
      assert.equal(request.sessionId, sessionId)
      assert.ok(++attempts < 16, 'native review repeated too many steps')
      const visible = request.messages.map(message => (message.content ?? [])
        .filter(block => block.type === 'text').map(block => block.text).join('\n')).join('\n')
      const sections = request.messages.flatMap(message => message.source?.sections ?? [])
      requests.push({ phase, copies: visible.split(marker).length - 1,
        closingSections: sections.filter(section => section.name === 'memory:closing-checklist').length,
        hasNotice: request.messages.some(message => message.source?.kind === notice),
      })
      if ((phase === 'write' || phase === 'withdraw-before-review-dispatch') && !successfulWrites.has(phase)) {
        successfulWrites.add(phase)
        const call = { type: 'tool-call', id: phase + '-write', name: 'file_write', arguments: '{}' }
        yield { type: 'block-start', index: 0, blockType: 'tool-call' }
        yield { type: 'tool-call-delta', index: 0, id: call.id, name: call.name, argumentsDelta: call.arguments }
        yield { type: 'block-end', index: 0, block: call }
        yield { type: 'finish', reason: { kind: 'tool-calls' } }
        return
      }
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: 'fixture response' }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: 'fixture response' } }
      yield { type: 'finish', reason: 'stop' }
    },
  })
  try {
    const memory = await import(module)
    let cueCount = 0
    ctx.on('session/event', (session, event) => {
      if (session.id === sessionId && event.type === 'user/message' && event.data.source?.kind === notice) cueCount++
    })
    const owner = await ctx.plugin(memory, { autoCapture: { enabled: false }, dailyNotes: { enabled: false }, dream: { enabled: false }, deliveryReview: true })
    if (typeof owner?.await === 'function') await owner.await()
    const summary = 'Add the synthetic release footer ' + marker + '.'
    const dir = memory.storeDirFor('project', workspace)
    const source = [dir, 'synthetic-closing-source', 'synthetic-owner']
    memory.writeMemory({ dir, scope: 'project', type: 'feedback', summary,
      line: memory.indexLine('feedback', summary, undefined, false), meaning: { kind: 'preference' },
      provenance: { basis: 'tool-context', sessionId: source[1], callHash: hash('closing-fixture'),
        evidence: [{ messageId: source[2], hash: hash(summary), quote: summary }] },
    })
    ctx.on('llm/stream', (request, next) => {
      if (phase === 'withdraw-before-review-dispatch' && request.sessionId === sessionId && cueCount === 2 && !withdrawn) {
        staleAssembled = request.messages.some(message => message.source?.sections?.some(section => section.text.includes(marker)))
        const preview = memory.withdrawManagedSource(...source)
        withdrawn = memory.withdrawManagedSource(...source, { apply: true, controlReview: preview.controlReview }).applied === true
      }
      return next()
    }, { prepend: true })
    handle = await ctx.agents.create({ sessionId, meta: { cwd: workspace }, agentOptions: route,
      setup(scoped) { scoped.tools.restrict({ allow: ['file_write'] }) } })
    const { agent } = handle
    const submit = async (step, text, reason = 'completed') => {
      phase = step
      const offset = requests.length
      agent.followup({ id: step, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] })
      await agent.whenIdle()
      const outcome = agent.session.snapshotEvents().findLast(event => event.type === 'turn/end')?.data.reason
      assert.equal(outcome?.kind, reason, step + ': ' + JSON.stringify(outcome))
      return requests.slice(offset)
    }
    const write = await submit('write', 'Write the synthetic release artifact and follow the established release footer convention.')
    assert.equal(readFileSync(file, 'utf8'), 'synthetic deliverable 1\n')
    assert.equal(cueCount, 1)
    assert.equal(write.length, 3)
    assert.equal(write[0].copies, 1)
    assert.ok(write[2].hasNotice)
    const later = await submit('later', 'Describe the synthetic release footer convention without writing any file.')
    assert.equal(cueCount, 1)
    assert.equal(later.length, 1)
    if (baseline) {
      assert.ok(write[2].copies > 1)
      assert.ok(later[0].closingSections > 0)
    } else {
      assert.ok(requests.every(row => row.copies === 1 && row.closingSections === 0))
      const race = await submit('withdraw-before-review-dispatch', 'Write the synthetic release artifact again using the same release footer convention.', 'error')
      assert.equal(cueCount, 2)
      assert.equal(race.length, 2, 'withdrawn review step must not reach the adapter')
      assert.equal(staleAssembled, true)
      assert.equal(withdrawn, true)
      const recovery = await submit('recovery', 'Describe the release footer convention without writing another file.')
      assert.equal(cueCount, 2)
      assert.equal(recovery.length, 1)
      assert.equal(recovery[0].copies, 0)
      assert.equal(recovery[0].closingSections, 0)
      assert.equal(readFileSync(file, 'utf8'), 'synthetic deliverable 2\n')
    }
    const rawNotices = agent.session.snapshotEvents().filter(event => event.type === 'user/message' && event.data.source?.kind === notice)
    assert.equal(rawNotices.length, cueCount)
    assert.ok(rawNotices.every(event => !JSON.stringify(event.data).includes(marker)))
    writeFileSync(reportPath, JSON.stringify({ passed: true, baseline, writes, notices: cueCount, withdrawn, staleAssembled, requests }))
  } catch (error) {
    writeFileSync(reportPath, JSON.stringify({ passed: false, error: error.message, requests, writes, withdrawn, staleAssembled }))
  } finally {
    await handle?.dispose()
  }
}
