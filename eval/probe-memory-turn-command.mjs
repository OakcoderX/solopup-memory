#!/usr/bin/env node
/** Exercise the registered user command in a clean native DSH without network model calls. */
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { probeEnvironment } from '../scripts/probe-env.mjs'

export const name = 'solopup-memory-turn-command-probe'
export const inject = ['agents', 'commands', 'llm', 'sessions']
const route = { provider: 'solopup-memory-turn-command-fixture', model: 'fixture' }
const query = '周末还想聊翡翠青梧桐木门。'
const memoryCanary = '周末给翡翠青梧桐木门录了推门的碰撞声。'
const typedCanary = 'unexpected-private-input-2897'

export async function apply(ctx) {
  const root = dirname(process.env.DSH_HOME)
  const { source, project } = JSON.parse(readFileSync(join(root, 'settings.json'), 'utf8'))
  const settings = { dream: { enabled: false }, autoCapture: { enabled: false }, dailyNotes: { enabled: false } }
  const messages = []
  const handles = []
  let result
  try {
    const memory = await import(pathToFileURL(join(source, 'index.mjs')).href)
    const { recordSessionCard } = await import(pathToFileURL(join(source, 'session-cards.mjs')).href)
    const { observationRoots } = await import(pathToFileURL(join(source, 'daily-notes.mjs')).href)
    const memoryHandle = await ctx.plugin(memory, settings)
    if (typeof memoryHandle?.await === 'function') await memoryHandle.await()
    const dir = memory.storeDirFor('project', project)
    const sourceSession = ctx.sessions.create('command-probe-synthetic-source', { meta: { cwd: project } })
    const sourceMessage = { id: 'source', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: memoryCanary }] }
    const sourceEvent = sourceSession.append('user/message', sourceMessage, { surfaceOp: 'append' })
    recordSessionCard(dir, {
      sessionId: sourceSession.id,
      at: new Date(Date.now() - 60_000).toISOString(),
      cwd: project,
      topics: [memoryCanary],
      topicSources: [observationRoots(sourceSession, sourceEvent, sourceMessage)],
    })

    ctx.llm.registerAdapter([route.provider], {
      providerInfo: id => ({ id, name: id }),
      providerRetryPolicy: () => undefined,
      imageRequestPricing: () => undefined,
      listModels: async () => [],
      resolveModel: async (provider, id) => ({ provider, id, name: id }),
      async prepareCall(provider, model) {
        return { model: await this.resolveModel(provider, model), stream: options => this.stream(options) }
      },
      async *stream(options) {
        messages.push(JSON.stringify(options.messages))
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'text-delta', index: 0, text: 'fixture response' }
        yield { type: 'block-end', index: 0, block: { type: 'text', text: 'fixture response' } }
        yield { type: 'finish', reason: 'stop' }
      },
    })
    const create = async sessionId => {
      const handle = await ctx.agents.create({ sessionId, meta: { cwd: project }, agentOptions: route,
        setup(scoped) { scoped.tools.restrict({ allow: [] }) } })
      handles.push(handle)
      return handle.agent
    }
    const showcase = await create('solopup-memory-command-main')
    const other = await create('solopup-memory-command-other')
    assert.ok(ctx.commands.list(showcase).some(command => command.name === 'memory-turn'))
    const execute = (agent, name = '/memory-turn') => ctx.commands.execute(agent, name, [], new AbortController().signal)
    const dispatch = async (id, text) => {
      showcase.followup({ id, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] })
      await showcase.whenIdle()
      assert.equal(showcase.session.snapshotEvents().findLast(event => event.type === 'turn/end')?.data?.reason?.kind, 'completed')
    }
    await dispatch('one', query)
    const mainFirst = await execute(showcase)
    assert.match(mainFirst.result.text, /包含 1 条记忆/)
    assert.match(mainFirst.result.text, /本地接话/)
    assert.equal(messages.length, 1, 'slash command does not reach the adapter')
    assert.ok(messages[0].includes(memoryCanary), 'fixture first sent the private companion text')

    await dispatch('two', '你好')
    assert.ok(!messages[1].includes(memoryCanary), 'fresh context must not retain the companion note')
    const surfaceBefore = JSON.stringify(showcase.session.deriveMessages())
    const current = await execute(showcase, '/memory-turn current')
    const previous = await execute(showcase, '/memory-turn previous')
    assert.match(current.result.text, /包含 0 条记忆/)
    assert.equal(previous.result.text, mainFirst.result.text)
    assert.match((await execute(other)).result.text, /暂无可核对/)
    assert.equal((await execute(showcase, '/memory-turn ' + typedCanary)).result.kind, 'error')
    const target = [dir, sourceSession.id, sourceSession.id + ':' + sourceEvent.seq]
    const reviewed = memory.withdrawManagedSource(...target)
    assert.equal(memory.withdrawManagedSource(...target, { apply: true, controlReview: reviewed.controlReview }).applied, true)
    assert.match((await execute(showcase, '/memory-turn previous')).result.text, /暂无可核对/)
    assert.equal(JSON.stringify(showcase.session.deriveMessages()), surfaceBefore, 'command events never enter the model surface')
    assert.equal(messages.length, 2)

    const events = showcase.session.snapshotEvents().filter(event => ['command/run', 'command/done'].includes(event.type))
    assert.equal(events.length, 10)
    assert.ok(events.filter(event => event.type === 'command/run').every(event => event.data.args === undefined))
    const serialized = JSON.stringify(events)
    assert.ok(!serialized.includes(memoryCanary) && !serialized.includes(typedCanary))
    await ctx.sessions.flush(showcase.session)
    result = { passed: true, providerRequestsFromTwoUserTurns: messages.length, commandModelRequests: 0,
      commandInvocations: 6, currentAndPrevious: true, receivingSessionIsolated: true, noSensitiveCommandEvents: true,
      withdrawalInvalidatesReceipt: true,
      surfaceUnchanged: true, realModel: false, paidRequests: 0 }
  } catch (error) {
    result = { passed: false, error: error.stack }
  } finally {
    writeFileSync(join(root, 'result.json'), JSON.stringify(result), { mode: 0o600 })
    for (const handle of handles.reverse()) await handle.dispose()
  }
}

async function main() {
  const { values } = parseArgs({ options: { candidate: { type: 'string' }, report: { type: 'string' } } })
  const input = realpathSync(values.candidate ?? fileURLToPath(new URL('..', import.meta.url)))
  const cli = process.env.DSH_CLI ?? '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'
  assert.ok(existsSync(cli), 'Set DSH_CLI to the installed native DSH executable')
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'solopup-memory-command-')))
  const env = probeEnvironment(root)
  let child, childError, log = '', report
  try {
    let source = input
    const profile = join(env.DSH_HOME, 'profiles', 'probe')
    const project = join(root, 'project')
    mkdirSync(profile, { recursive: true }); mkdirSync(project); mkdirSync(env.TMPDIR)
    writeFileSync(join(project, '.dsh-root'), '')
    if (!statSync(input).isDirectory()) {
      const extracted = spawnSync('tar', ['-xzf', input, '-C', root], { encoding: 'utf8' })
      assert.equal(extracted.status, 0, extracted.stderr)
      source = join(root, 'package')
    }
    const { version } = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'))
    const driver = join(root, 'driver.mjs')
    writeFileSync(driver, `export { name, inject, apply } from ${JSON.stringify(import.meta.url)}\n`)
    writeFileSync(join(root, 'settings.json'), JSON.stringify({ source, project }), { mode: 0o600 })
    writeFileSync(join(profile, 'package.json'), JSON.stringify({ name, private: true, dependencies: {}, dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } } }))
    writeFileSync(join(profile, 'cordis.yml'), '[]\n')
    writeFileSync(join(profile, 'cordis.patch.yml'), JSON.stringify([
      { id: 'agent-default-model', config: route }, { id: 'session-title-llm', disabled: true }, { id: 'telemetry', disabled: true },
      { insert: [{ id: name, name: pathToFileURL(driver).href }] },
    ]))
    child = spawn(cli, ['--profile', 'probe', '--port', '0', '--no-open'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] })
    for (const pipe of [child.stdout, child.stderr]) pipe.on('data', chunk => { log = (log + chunk).slice(-5000) })
    child.once('error', error => { childError = error.message })
    const receipt = join(root, 'result.json')
    const deadline = Date.now() + 40_000
    while (!existsSync(receipt) && child.exitCode === null && child.signalCode === null && !childError && Date.now() < deadline) await delay(100)
    assert.ok(existsSync(receipt), 'Probe result unavailable: ' + (childError ?? log.replace(/([?&]token=)[^\s&]+/gu, '$1[redacted]')))
    const hostVersion = spawnSync('/usr/libexec/PlistBuddy', ['-c', 'Print CFBundleShortVersionString', resolve(dirname(cli), '../../../../Info.plist')], { encoding: 'utf8' }).stdout?.trim()
    report = { version, hostVersion, ...JSON.parse(readFileSync(receipt, 'utf8')) }
    if (source !== input) report.archiveSha256 = createHash('sha256').update(readFileSync(input)).digest('hex')
  } catch (error) {
    report = { passed: false, error: error.message }
  } finally {
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      const exited = new Promise(done => child.once('exit', done))
      child.kill()
      await Promise.race([exited, delay(1500)])
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
    }
    rmSync(root, { recursive: true, force: true })
    const text = JSON.stringify(report, null, 2) + '\n'
    if (values.report) writeFileSync(resolve(values.report), text, { mode: 0o600 })
    process.stdout.write(text)
    if (!report.passed) process.exitCode = 1
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await main()
