#!/usr/bin/env node
/** Reopen an exact candidate's sessions on public 0.30.0 after two exit paths. */
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { probeEnvironment } from '../scripts/probe-env.mjs'

export const name = 'solopup-public-cold-proof'
export const inject = ['agents', 'llm', 'sessions', 'systemPrompt']
const route = { provider: name, model: 'fixture' }
const publicSha = '48e4ec84c9e933547071b10b42b3484f885cfc8020f9db23ed04b0906e4ebda8'
const retained = 'LARKSPUR-912'
const withdrawn = 'CLOVER-713'
const foreign = 'Independent provider marker FILAMENT-17'
const ownerBefore = 'Continue the release procedure using the project conventions.'
const ownerAfter = 'Double-check the release procedure and report the current labels.'
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const body = message => (message?.content ?? []).filter(block => block.type === 'text').map(block => block.text).join('\n')
const textOf = messages => messages.map(body).join('\n')
const syntheticSource = marker => ['public-cold-synthetic-source', 'source-' + marker]
const textOfSearch = value => JSON.stringify(value.hits)

export async function apply(ctx) {
  const root = dirname(process.env.DSH_HOME)
  const { phase, exitMode, project, entry } = JSON.parse(readFileSync(join(root, 'settings.json'), 'utf8'))
  const result = { phase, exitMode, passed: false }
  const save = () => {
    const path = join(root, 'result.json')
    writeFileSync(path + '.tmp', JSON.stringify(result), { mode: 0o600 })
    renameSync(path + '.tmp', path)
  }
  const id = 'public-cold-' + exitMode
  const settings = { agentOptions: route, setup(scoped) { scoped.tools.restrict({ allow: [] }) } }
  let request, handle
  const submit = (messageId, text) => {
    handle.agent.followup({ id: messageId, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] })
    return handle.agent.whenIdle()
  }
  const rawCanonical = session => session.snapshotEvents().filter(event => event.type === 'user/message' &&
    event.data.source?.sections?.some(section => section.name === 'memory:index' && section.text.includes(withdrawn))).length
  try {
    ctx.systemPrompt.context({ name: 'fixture:public-cold-foreign', order: 13, text: () => foreign })
    ctx.llm.registerAdapter([route.provider], {
      providerInfo: id => ({ id, name: id }), providerRetryPolicy: () => undefined,
      imageRequestPricing: () => undefined, listModels: async () => [],
      resolveModel: async (provider, id) => ({ provider, id, name: id }),
      async prepareCall(provider, id) { return { model: await this.resolveModel(provider, id), stream: options => this.stream(options) } },
      async* stream(options) {
        request = options.messages
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'text-delta', index: 0, text: 'fixture' }
        yield { type: 'block-end', index: 0, block: { type: 'text', text: 'fixture' } }
        yield { type: 'finish', reason: 'stop' }
      },
    })
    const memory = await import(pathToFileURL(entry).href)
    const plugin = await ctx.plugin(memory, { dream: { enabled: false }, autoCapture: { enabled: false }, dailyNotes: { enabled: false } })
    if (typeof plugin?.await === 'function') await plugin.await()
    const loaded = JSON.parse(readFileSync(join(process.env.DSH_HOME, 'memory', '.loaded.json'), 'utf8'))
    result.loadedVersion = loaded.version
    const dir = memory.storeDirFor('project', project)
    const search = marker => memory.searchStore(dir, marker, { mode: 'exact', limit: 10 })
    if (phase === 'seed') {
      for (const [marker, field] of [[retained, 'shipping docket'], [withdrawn, 'pallet insert']]) {
        const rule = `Always label the ${field} ${marker} in this project.`
        const [sessionId, messageId] = syntheticSource(marker)
        memory.writeMemory({ dir, scope: 'project', type: 'feedback', summary: rule,
          line: memory.indexLine('feedback', rule, undefined, false), meaning: { kind: 'preference' },
          provenance: { basis: 'tool-context', sessionId, callHash: digest(marker),
            evidence: [{ messageId, hash: digest(rule), quote: rule }] } })
      }
      handle = await ctx.agents.create({ ...settings, sessionId: id, meta: { cwd: project } })
      const session = handle.agent.session
      const markWithdrawal = async () => {
        const args = [dir, ...syntheticSource(withdrawn)]
        const review = memory.withdrawManagedSource(...args)
        assert.equal(memory.withdrawManagedSource(...args, { apply: true, controlReview: review.controlReview }).applied, true)
        assert.ok(!textOfSearch(search(withdrawn)).includes(withdrawn))
        await ctx.sessions.flush(session)
        result.withdrawalPersisted = true
        result.rawCanonicalBeforeExit = rawCanonical(session)
        assert.ok(result.rawCanonicalBeforeExit > 0)
      }
      await submit(id + '-first', ownerBefore)
      assert.ok(textOf(request).includes(retained) && textOf(request).includes(withdrawn))
      await submit(id + '-steady-1', 'Continue with the same project convention.')
      await submit(id + '-steady-2', 'Keep the same labels on the existing checklist.')
      assert.ok(textOf(request).includes(retained) && textOf(request).includes(withdrawn))
      if (exitMode === 'sigkill') {
        const first = request
        ctx.on('llm/stream', (input, next) => {
          if (input.sessionId !== id || input.purpose === 'compaction') return next()
          return (async function* () {
            try {
              assert.ok(Object.isFrozen(input.messages))
              assert.ok(textOf(input.messages).includes(withdrawn))
              await markWithdrawal()
              result.frozenBeforeKill = true
              result.adapterReachedAfterWithdrawal = request !== first
              result.passed = true
              save()
            } catch (error) { result.error = error.stack; save() }
            await new Promise(() => {})
          })()
        }, { prepend: true })
        await submit(id + '-interrupted', 'Continue with the same project convention.')
        return
      }
      await markWithdrawal()
      await handle.dispose()
    } else {
      handle = await ctx.agents.resume({ ...settings, resumeSessionId: id })
      const session = handle.agent.session
      await submit(id + '-reopened', ownerAfter)
      const text = textOf(request ?? [])
      result.withdrawnRequestCopies = text.split(withdrawn).length - 1
      result.withdrawnSearchCopies = textOfSearch(search(withdrawn)).split(withdrawn).length - 1
      result.retainedInRequest = text.includes(retained)
      result.retainedInSearch = textOfSearch(search(retained)).includes(retained)
      result.ownerPreserved = request?.some(message => message.id === id + '-first' && body(message) === ownerBefore) &&
        request.some(message => message.id === id + '-reopened' && body(message) === ownerAfter)
      result.foreignPreserved = request?.some(message => message.source?.sections?.some(section =>
        section.name === 'fixture:public-cold-foreign' && section.text === foreign))
      result.rawCanonicalAfterReopen = rawCanonical(session)
      assert.equal(result.withdrawnRequestCopies, 0)
      assert.equal(result.withdrawnSearchCopies, 0)
      assert.ok(result.retainedInRequest && result.retainedInSearch && result.ownerPreserved && result.foreignPreserved)
      assert.ok(result.rawCanonicalAfterReopen > 0)
      await handle.dispose()
    }
    result.passed = true
  } catch (error) { result.error = error.stack }
  save()
}

async function main() {
  const { values } = parseArgs({ options: { candidate: { type: 'string' }, baseline: { type: 'string' }, report: { type: 'string' } } })
  assert.ok(values.candidate && values.baseline && values.report,
    'Supply --candidate EXACT.tgz --baseline PUBLIC-0.30.0.tgz --report PATH.json')
  assert.equal(digest(readFileSync(values.baseline)), publicSha, 'Expected the public 0.30.0 archive')
  const cli = process.env.DSH_CLI ?? '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'
  const hostVersion = spawnSync('/usr/libexec/PlistBuddy', ['-c', 'Print CFBundleShortVersionString',
    resolve(dirname(cli), '../../../../Info.plist')], { encoding: 'utf8' }).stdout?.trim()
  assert.equal(hostVersion, '0.2.2-rc.5')
  const report = { hostVersion, officialDSH: true, realModel: false, paidRequests: 0, separateNativeProcesses: true,
    candidateSha256: digest(readFileSync(values.candidate)), baselineSha256: publicSha, passed: false, runs: {} }
  const parent = realpathSync(mkdtempSync(join(tmpdir(), 'solopup-public-cold-')))
  try {
    const entry = {}
    for (const [phase, archive] of [['seed', values.candidate], ['fallback', values.baseline]]) {
      const dest = join(parent, phase)
      mkdirSync(dest)
      const unpack = spawnSync('tar', ['-xzf', resolve(archive), '-C', dest], { encoding: 'utf8' })
      assert.equal(unpack.status, 0, unpack.stderr)
      entry[phase] = join(dest, 'package', 'index.mjs')
    }
    const version = phase => JSON.parse(readFileSync(join(dirname(entry[phase]), 'package.json'), 'utf8')).version
    report.candidateVersion = version('seed')
    for (const exitMode of ['graceful', 'sigkill']) {
      const run = report.runs[exitMode] = {}
      const root = join(parent, exitMode)
      const env = probeEnvironment(root)
      const profile = join(env.DSH_HOME, 'profiles', 'probe'), project = join(root, 'project')
      for (const dir of [env.TMPDIR, profile, project]) mkdirSync(dir, { recursive: true, mode: 0o700 })
      writeFileSync(join(project, '.dsh-root'), '')
      writeFileSync(join(profile, 'package.json'), JSON.stringify({ name, private: true,
        dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } } }))
      writeFileSync(join(profile, 'cordis.yml'), '[]\n')
      writeFileSync(join(profile, 'cordis.patch.yml'), JSON.stringify([
        { id: 'session-title-llm', disabled: true }, { id: 'telemetry', disabled: true },
        { insert: [{ id: name, name: import.meta.url }] },
      ]))
      for (const phase of ['seed', 'fallback']) {
        const resultPath = join(root, 'result.json')
        rmSync(resultPath, { force: true })
        writeFileSync(join(root, 'settings.json'), JSON.stringify({ phase, exitMode, project, entry: entry[phase] }))
        const child = spawn(cli, ['--profile', 'probe', '--port', '0', '--no-open'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] })
        let logs = '', launchError
        child.once('error', error => { launchError = error.message })
        for (const pipe of [child.stdout, child.stderr]) pipe.on('data', chunk => { logs = (logs + chunk).slice(-5000) })
        const stop = signal => {
          const exited = new Promise(done => child.once('exit', done))
          child.kill(signal)
          return Promise.race([exited, delay(1500)])
        }
        try {
          const expires = Date.now() + 25000
          while (!existsSync(resultPath) && !launchError && child.exitCode === null && child.signalCode === null && Date.now() < expires) await delay(100)
          assert.ok(existsSync(resultPath), launchError ?? logs.replace(/([?&]token=)[^\s&]+/gu, '$1[redacted]'))
          run[phase] = JSON.parse(readFileSync(resultPath, 'utf8'))
          assert.equal(run[phase].passed, true, run[phase].error)
          assert.equal(run[phase].loadedVersion, version(phase))
          if (phase === 'fallback' || exitMode === 'graceful') {
            while (!/dsh web: http/u.test(logs) && child.exitCode === null && child.signalCode === null && Date.now() < expires) await delay(50)
            assert.match(logs.replace(/([?&]token=)[^\s&]+/gu, '$1[redacted]'), /dsh web: http/u, 'The isolated host did not reach readiness before graceful shutdown')
          }
        } finally {
          if (child.pid && child.exitCode === null && child.signalCode === null) await stop(phase === 'seed' && exitMode === 'sigkill' ? 'SIGKILL' : 'SIGTERM')
          const exited = child.exitCode !== null || child.signalCode !== null
          run[phase + 'Exit'] = { code: child.exitCode, signal: child.signalCode }
          if (!exited && child.pid) await stop('SIGKILL')
          assert.ok(exited, 'The previous isolated host did not exit in time')
        }
      }
      assert.deepEqual(run.seedExit, exitMode === 'sigkill' ? { code: null, signal: 'SIGKILL' } : { code: 0, signal: null })
      assert.equal(run.fallback.rawCanonicalAfterReopen, run.seed.rawCanonicalBeforeExit)
    }
    report.passed = true
  } catch (error) { report.error = error.message; process.exitCode = 1 }
  finally {
    const json = JSON.stringify(report, null, 2) + '\n'
    writeFileSync(resolve(values.report), json, { mode: 0o600, flag: 'wx' })
    process.stdout.write(json)
    rmSync(parent, { recursive: true, force: true })
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) await main()
