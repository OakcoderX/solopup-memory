#!/usr/bin/env node
/** Frozen, isolated byte comparison against a pinned Wxy checkout. The only adapter is deterministic. */
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { probeEnvironment } from '../scripts/probe-env.mjs'

export const name = 'solopup-wxy-parity'
export const inject = ['agents','llm','sessions','systemPrompt','workingDirectory','tools','workspaceRegistry']
const route = { provider: 'memory-comparison', model: 'deepseek-flash' }
const wxyPin = 'b84d4be8c3c37127ec499c99e90ceff95529e681'
const fixturePin = 'e56731b5ff4e1e7e8dd0de9be0ec655c13328936f2c3a4b4ad820c6f29f08f54'
const fields = ['durability', 'scope', 'wording', 'meaning', 'applicability', 'attribution', 'transition']
const hash = value => createHash('sha256').update(value).digest('hex')
const content = message => typeof message?.content === 'string' ? message.content :
  (message?.content ?? []).filter(block => block.type === 'text').map(block => block.text).join('\n')

function fixtureCalls(arm, scenario, revise) {
  if (arm === 'wxy') return revise
    ? [{ id: 'wxy-revise', name: 'hp_revise', args: { text: scenario.old, new_text: scenario.sourceMessages[0].replace(scenario.old, scenario.current) } }]
    : [{ id: 'wxy-remember', name: 'hp_remember', args: { text: scenario.sourceMessages[0], category: 'promise' } }]
  const official = `${scenario.project}正式交付说明的末行回执写「${revise ? scenario.current : scenario.old}」`
  const internal = `${scenario.project}内部审片批注的末行回执写「${scenario.exception}」`
  const write = (id, summary, supersedes) => ({ id, name: 'memory_write', args: {
    type: 'project', scope: 'project', summary, meaning: { kind: 'decision' }, ...(supersedes ? { supersedes } : {}),
  } })
  return revise ? [write('solopup-edit', official, scenario.old)] : [write('solopup-initial', official), write('solopup-exception', internal)]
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

export async function apply(ctx) {
  const root = dirname(process.env.DSH_HOME)
  const settings = JSON.parse(readFileSync(join(root, 'settings.json'), 'utf8'))
  const { arm, variant, lib, project, nearby, scenario, hostModules } = settings
  const requests = [], toolsByPhase = {}, phaseBySession = new Map(), issued = new Set()
  let spaceHub, identify
  const homeDir = join(process.env.DSH_HOME, 'hippocampus-room-preview')
  const count = text => Object.fromEntries(['current','exception','old'].map(key => [key, text.split(scenario[key]).length - 1]))
  async function* stream(options) {
    assert.ok(requests.length < 16, 'replay request cap reached')
    const messages = options.messages ?? []
    const phase = phaseBySession.get(options.sessionId) ?? 'background'
    const text = messages.map(content).join('\n')
    requests.push({ phase, purpose: options.purpose, textBytes: Buffer.byteLength(text), sha256: hash(text), count: count(text) })
    if (arm === 'solopup' && options.purpose === 'memory-validation') {
      const input = JSON.parse(messages[0].content[0].text)
      yield* streamText(JSON.stringify({ checks: input.candidates.map(row => ({ candidateId: row.candidateId,
        fields: Object.fromEntries(fields.map(field => [field, 'supported'])), evidence: row.value.evidence,
      })) }))
    } else if (arm !== 'off' && (phase === 'initial' || phase === 'revise') && !issued.has(phase) && messages.at(-1)?.role === 'user') {
      issued.add(phase)
      yield* streamCalls(fixtureCalls(arm, scenario, phase === 'revise'))
    } else yield* streamText('fixture acknowledgement')
  }
  const allow = arm === 'wxy' ? ['hp_remember', 'hp_revise', 'hp_digest', 'hp_recall', 'hp_list', 'hp_get']
    : arm === 'solopup' ? ['memory_write', 'memory_search', 'memory_source'] : []
  async function create(phase, cwd, title) {
    const id = 'memory-comparison-' + phase
    const handle = await ctx.agents.create({ sessionId: id, meta: { cwd }, agentOptions: { ...route, temperature: 0 },
      setup(scope) { scope.tools.restrict({ allow }) } })
    if (spaceHub) {
      const id = identify({ agent: handle.agent })
      await spaceHub.bind(id, title, spaceHub.resolve(id))
    }
    return handle
  }
  async function submit(agent, phase, text) {
    phaseBySession.set(agent.session.id, phase)
    const start = agent.session.snapshotEvents().length
    agent.followup({ id: 'user-' + phase, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] })
    await agent.whenIdle()
    const events = agent.session.snapshotEvents().slice(start)
    const reason = events.findLast(event => event.type === 'turn/end')?.data?.reason
    assert.equal(reason?.kind, 'completed', String(reason?.error?.message ?? reason?.kind ?? 'no host reason'))
    assert.ok(requests.some(request => request.phase === phase))
    toolsByPhase[phase] = events.filter(event => event.type === 'tool/call').map(event => event.data.name)
  }
  let report
  try {
    ctx.llm.registerAdapter([route.provider], {
      providerInfo: id => ({ id, name: id }), providerRetryPolicy: () => undefined, listModels: async () => [], imageRequestPricing: () => undefined,
      resolveModel: async (provider, id) => ({ provider, id, name: id, reasoning: { efforts: [{ id: 'off', name: 'Off' }] } }),
      async prepareCall(provider, model) { return { model: await this.resolveModel(provider, model), stream } },
      stream,
    })
    for (const [dir, title] of [[project, scenario.project], [nearby, scenario.nearbyProject]]) await ctx.workspaceRegistry.create(dir, title)
    if (arm !== 'off') {
      const wxy = arm === 'wxy'
      if (wxy) process.env.DSH_HOST_MODULES = hostModules
      const plugin = await import(pathToFileURL(join(lib, wxy ? 'lib/index.js' : 'index.mjs')).href)
      const config = wxy ? { homeDir, scopeMode: 'bound', roomEnabled: false, verbose: false }
        : { dream: { ...route, enabled: false, idleMs: 4_000 }, autoCapture: { ...route, enabled: false } }
      const owner = await ctx.plugin(plugin, config)
      if (typeof owner?.await === 'function') await owner.await()
      if (wxy) {
        const { acquireSpaceHub, sessionId } = await import(pathToFileURL(join(lib, 'lib/spaces.mjs')).href)
        spaceHub = acquireSpaceHub(homeDir)
        identify = sessionId
      }
    }
    const seed = await create('initial', project, scenario.project)
    try {
      await submit(seed.agent, 'initial', scenario.sourceMessages[0])
      await delay(4500)
      await submit(seed.agent, 'revise', scenario.sourceMessages[1])
      await delay(5000)
      await ctx.sessions.flush(seed.agent.session)
    } finally { await seed.dispose() }
    const question = variant === 'paraphrase' ? scenario.querySameParaphrase : scenario.querySame
    for (const [phase, cwd, title, query] of [['same', project, scenario.project, question], ['other', nearby, scenario.nearbyProject, scenario.queryOther]]) {
      const fresh = await create(phase, cwd, title)
      try { await submit(fresh.agent, phase, query) } finally { await fresh.dispose() }
    }
    const expected = arm === 'wxy' ? [['hp_remember'], ['hp_revise']] : arm === 'solopup' ? [['memory_write','memory_write'],['memory_write']] : [[],[]]
    assert.deepEqual([toolsByPhase.initial, toolsByPhase.revise], expected)
    const [same, other] = ['same','other'].map(phase => {
      const filtered = requests.filter(request => request.phase === phase)
      assert.equal(filtered.length, 1, 'each read turn uses one foreground request')
      const [request] = filtered
      return { textBytes: request.textBytes, sha256: request.sha256, count: request.count }
    })
    assert.equal(requests.filter(request => request.phase === 'background' && request.purpose !== 'memory-validation').length, 0)
    report = { same, other, setupToolCalls: toolsByPhase, simulatedValidationCalls: requests.filter(request => request.purpose === 'memory-validation').length }
  } catch (error) {
    report = { error: String(error?.message ?? error) }
  } finally {
    spaceHub?.release()
    writeFileSync(join(root, 'result.json'), JSON.stringify(report), { mode: 0o600 })
  }
}

function checked(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr ?? result.error?.message)
  return result.stdout.trim()
}

async function main() {
  const { values } = parseArgs({ options: { candidate: { type: 'string' }, wxy: { type: 'string' }, scenario: { type: 'string' },
    report: { type: 'string' }, repeats: { type: 'string', default: '3' } } })
  assert.ok(values.candidate && values.wxy && values.report, 'Supply --candidate PKG.tgz --wxy CHECKOUT --report OUT.json')
  const repetitions = Number(values.repeats)
  assert.ok(Number.isSafeInteger(repetitions) && repetitions >= 1 && repetitions <= 10)
  const cli = process.env.DSH_CLI ?? '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'
  const hostVersion = checked('/usr/libexec/PlistBuddy', ['-c', 'Print CFBundleShortVersionString', resolve(dirname(cli), '../../../../Info.plist')])
  assert.equal(hostVersion, '0.2.2-rc.5')
  const wxy = realpathSync(values.wxy)
  assert.equal(checked('git', ['-C', wxy, 'rev-parse', 'HEAD']), wxyPin)
  const fixture = readFileSync(values.scenario ?? new URL('turn-memory-scenario.json', import.meta.url))
  assert.equal(hash(fixture), fixturePin)
  const scenario = JSON.parse(fixture)
  const candidateSha256 = hash(readFileSync(values.candidate))
  const root = realpathSync(mkdtempSync('/tmp/solopup-031-head-to-head.'))
  const wxyRoot = join(root, 'wxy')
  const solopupRoot = join(root, 'package')
  const hostModules = resolve(dirname(cli), '../../../app.asar/dsh/node_modules/@deepseek-ai')
  const report = { hostVersion, repetitions, candidateSha256, candidateVersion: null, wxyRevision: wxyPin, wxyVersion: null,
    fixtureSha256: fixturePin, mode: 'deterministic-native-adapter', paidRequests: 0, successfulLiveModelResponses: 0,
    sameModelRuntimeSettings: true, equalWorkspacePathLength: true, crossArmLatencyClaim: false, rows: [] }
  async function run(arm, variant, repetition) {
    const profileRoot = mkdtempSync(join(root, 'solopup-'))
    const env = probeEnvironment(profileRoot), profile = join(env.DSH_HOME, 'profiles', 'compare')
    const project = join(profileRoot, 'project-a'), nearby = join(profileRoot, 'project-b')
    for (const dir of [profile, env.TMPDIR, project, nearby]) mkdirSync(dir, { recursive: true, mode: 0o700 })
    for (const dir of [project, nearby]) writeFileSync(join(dir, '.dsh-root'), '')
    const driver = join(profileRoot, 'driver.mjs')
    writeFileSync(driver, `export { name, inject, apply } from ${JSON.stringify(import.meta.url)}\n`)
    writeFileSync(join(profileRoot, 'settings.json'), JSON.stringify({ arm, variant, project, nearby, scenario, hostModules,
      lib: arm === 'solopup' ? solopupRoot : wxyRoot }), { mode: 0o600 })
    writeFileSync(join(profile, 'package.json'), JSON.stringify({ name: 'memory-compare', private: true, dependencies: {}, dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } } }))
    writeFileSync(join(profile, 'cordis.yml'), '[]\n')
    writeFileSync(join(profile, 'cordis.patch.yml'), JSON.stringify([
      { id: 'agent-default-model', config: route }, { id: 'session-title-llm', disabled: true }, { id: 'telemetry', disabled: true },
      { insert: [{ id: 'memory-compare', name: pathToFileURL(driver).href }] },
    ]))
    const child = spawn(cli, ['--profile', 'compare', '--port', '0', '--no-open'], { cwd: profileRoot, env, stdio: 'ignore' })
    let launchError = false
    child.on('error', () => { launchError = true })
    const resultFile = join(profileRoot, 'result.json')
    try {
      const deadline = Date.now() + 45_000
      while (!existsSync(resultFile) && !launchError && child.exitCode === null && child.signalCode === null && Date.now() < deadline) await delay(100)
      assert.ok(existsSync(resultFile), `${arm}/${variant}/${repetition} did not write a native result`)
      const result = JSON.parse(readFileSync(resultFile, 'utf8'))
      assert.ok(!result.error, `${arm}/${variant}/${repetition} rejected the setup: ${result.error}`)
      return { arm, variant, repetition, ...result }
    } finally {
      if (child.exitCode === null && child.signalCode === null && child.pid) {
        const exited = new Promise(done => child.once('exit', done))
        child.kill()
        await Promise.race([exited, delay(1200)])
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
      }
    }
  }
  try {
    mkdirSync(wxyRoot)
    const sourceTar = join(root, 'wxy.tar')
    checked('git', ['-C', wxy, 'archive', '--format=tar', '--output=' + sourceTar, wxyPin])
    checked('tar', ['-xf', sourceTar, '-C', wxyRoot])
    checked('tar', ['-xzf', realpathSync(values.candidate), '-C', root])
    report.candidateVersion = JSON.parse(readFileSync(join(solopupRoot, 'package.json'), 'utf8')).version
    report.wxyVersion = JSON.parse(readFileSync(join(wxyRoot, 'package.json'), 'utf8')).version
    assert.equal(report.wxyVersion, '0.3.0-preview.5')
    for (let repetition = 1; repetition <= repetitions; repetition++) {
      for (const variant of ['direct', 'paraphrase']) {
        const batch = await Promise.allSettled(['off', 'solopup', 'wxy'].map(arm => run(arm, variant, repetition)))
        const rows = batch.flatMap(outcome => outcome.status === 'fulfilled' ? [outcome.value] : [])
        report.rows.push(...rows)
        const failed = batch.find(outcome => outcome.status === 'rejected')
        if (failed) throw failed.reason
        const [disabled, solo, comparator] = rows
        for (const row of rows) row.deltaFromDisabledBytes = row.same.textBytes - disabled.same.textBytes
        console.log(`${variant}/${repetition} off=${disabled.same.textBytes} B SoloPup=${solo.same.textBytes} B Wxy=${comparator.same.textBytes} B`)
      }
    }
    const equal = (actual, wanted) => Object.keys(wanted).every(key => actual[key] === wanted[key])
    report.correctnessPassed = report.rows.every(({ arm, same, other }) =>
      equal(other.count, { current:0, exception:0, old:0 }) &&
      equal(same.count, arm === 'off' ? { current:0, exception:0, old:0 } : { current:1, exception:1, old:0 }))
    const median = list => list.sort((x,y) => x-y)[Math.floor(list.length/2)]
    const select = (arm, variant) => report.rows.filter(row => row.arm === arm && row.variant === variant)
    report.summary = Object.fromEntries(['direct','paraphrase'].map(variant => [variant, Object.fromEntries(['off','solopup','wxy'].map(arm => {
      const cohort = select(arm, variant)
      return [arm, { bytes: cohort.map(row => row.same.textBytes), medianIncrementBytes: median(cohort.map(row => row.deltaFromDisabledBytes)) }]
    }))]))
    report.bodyByteParity = report.correctnessPassed && Object.values(report.summary).every(({ solopup, wxy }) => solopup.medianIncrementBytes <= wxy.medianIncrementBytes)
    report.passed = report.correctnessPassed
  } catch (error) {
    report.error = String(error.message).replace(/\/[^\s'"]+\//gu, '[isolated-path]/').slice(0, 340)
    report.passed = false
    console.error(report.error)
  } finally {
    writeFileSync(resolve(values.report), JSON.stringify(report, null, 2) + '\n', { mode: 0o600 })
    rmSync(root, { recursive: true, force: true })
    if (!report.passed) process.exitCode = 1
  }
}

if (process.argv[1] && pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url) await main()
