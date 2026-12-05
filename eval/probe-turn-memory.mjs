#!/usr/bin/env node
/** Compare two package directories or archives on a clean official DSH host. Uses no paid model. */
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { probeEnvironment } from '../scripts/probe-env.mjs'

const BASELINE_SHA = '49e5c6b2cf4bbeeac0987be4494ea17436599d605af599274095d4f919e3d0d2'
const INPUT_BUDGET = 4713
const DSH_APP = '/Applications/DeepSeek Harness.app'
const cli = process.env.DSH_CLI ?? join(DSH_APP, 'Contents/Resources/runtime/cli/bin/dsh')
const info = resolve(dirname(cli), '../../../../Info.plist')
const hostVersion = (spawnSync('/usr/libexec/PlistBuddy', ['-c', 'Print CFBundleShortVersionString', info], { encoding: 'utf8' }).stdout ?? '').trim()
const { values: options } = parseArgs({ options: { baseline: { type: 'string' }, candidate: { type: 'string' }, report: { type: 'string' }, repeats: { type: 'string', default: '3' }, 'baseline-only': { type: 'boolean' }, 'no-check': { type: 'boolean' } } })
const repeats = Number(options.repeats)
assert.ok(existsSync(cli), 'Set DSH_CLI to an installed native DSH executable')
assert.equal(hostVersion, '0.2.2-rc.5', 'The frozen size comparison requires official DSH 0.2.2-rc.5')
assert.ok(options.baseline && options.report && (options.candidate || options['baseline-only']), 'Supply --baseline DEV3.tgz --candidate PACKAGE.tgz|CHECKOUT --report OUT.json (or --baseline-only)')
assert.ok(Number.isSafeInteger(repeats) && repeats >= 1 && repeats <= 10, '--repeats must be between 1 and 10')
const scenario = JSON.parse(readFileSync(new URL('turn-memory-scenario.json', import.meta.url), 'utf8'))

// Match the prior native head-to-head's path lengths. Its raw body contains host paths.
const root = realpathSync(mkdtempSync('/tmp/solopup-031-head-to-head.'))
const redact = line => line.replace(/([?&](?:token|key|access_token)=)[^\s&"'<>]+/giu, '$1[redacted]').replace(/(bearer )\S+/giu, '$1[redacted]')
const route = { provider: 'memory-comparison', model: 'deepseek-flash' }
const driverUrl = new URL('probe-turn-memory-driver.mjs', import.meta.url).href
const report = { hostVersion, baselineExpectedSha256: BASELINE_SHA, inputBudget: INPUT_BUDGET, repetitions: repeats, modelMode: 'deterministic-native-adapter', paidRequests: 0, runs: [] }

function packageFrom(input, arm) {
  const path = realpathSync(input)
  if (statSync(path).isDirectory()) {
    assert.notEqual(arm, 'baseline', 'The frozen baseline must be the original archive')
    return { entry: join(path, 'index.mjs'), version: JSON.parse(readFileSync(join(path, 'package.json'), 'utf8')).version }
  }
  const sha256 = createHash('sha256').update(readFileSync(path)).digest('hex')
  if (arm === 'baseline') assert.equal(sha256, BASELINE_SHA, 'Wrong dev.3 archive')
  const target = join(root, arm)
  mkdirSync(target)
  const extracted = spawnSync('tar', ['-xzf', path, '-C', target], { encoding: 'utf8' })
  assert.equal(extracted.status, 0, extracted.stderr)
  const packageRoot = join(target, 'package')
  return { entry: join(packageRoot, 'index.mjs'), version: JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8')).version, sha256 }
}

async function run(arm, plugin, question, number) {
  const runRoot = mkdtempSync(join(root, 'solopup-'))
  const env = probeEnvironment(runRoot)
  const profile = join(env.HOME, 'profiles', 'compare')
  const project = join(runRoot, 'project-a'), nearbyProject = join(runRoot, 'project-b')
  for (const dir of [profile, env.TMPDIR, project, nearbyProject]) mkdirSync(dir, { recursive: true, mode: 0o700 })
  for (const dir of [project, nearbyProject]) writeFileSync(join(dir, '.dsh-root'), '')
  const driver = join(runRoot, 'driver.mjs'), resultPath = join(runRoot, 'result.json')
  writeFileSync(driver, `export { name, inject, apply } from ${JSON.stringify(driverUrl)}\n`)
  const profileLatency = arm !== 'off' && question === 'direct' && number === 1
  writeFileSync(join(runRoot, 'settings.json'), JSON.stringify({ arm, project, nearbyProject, scenario, route, plugin, question, profileLatency }), { mode: 0o600 })
  writeFileSync(join(profile, 'package.json'), JSON.stringify({ name: 'memory-compare', private: true, dependencies: {}, dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } } }))
  writeFileSync(join(profile, 'cordis.yml'), '[]\n')
  writeFileSync(join(profile, 'cordis.patch.yml'), JSON.stringify([
    { id: 'agent-default-model', config: route },
    { id: 'session-title-llm', disabled: true },
    { id: 'telemetry', disabled: true },
    { insert: [{ id: 'memory-compare', name: pathToFileURL(driver).href }] },
  ]))
  const child = spawn(cli, ['--profile', 'compare', '--port', '0', '--no-open'], { cwd: runRoot, env, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = '', hostError
  for (const pipe of [child.stdout, child.stderr]) pipe.on('data', chunk => { output = (output + chunk).slice(-8000) })
  child.on('error', error => { hostError = error.message })
  try {
    const deadline = Date.now() + 65000
    while (!existsSync(resultPath) && !hostError && child.exitCode === null && child.signalCode === null && Date.now() < deadline) await delay(100)
    if (!existsSync(resultPath)) throw Error(`Native DSH did not produce a report: ${hostError ?? child.exitCode ?? child.signalCode ?? 'timeout'}\n${redact(output)}`)
    const result = JSON.parse(readFileSync(resultPath, 'utf8'))
    const row = { arm, question, number, ...result }
    report.runs.push(row)
    if (result.error) throw Error(`Native DSH fixture error: ${result.error}\n${redact(output)}`)
    console.log(`${arm}/${question}/${number} ${result.firstRequest.textBytes} B`)
    return row
  } finally {
    if (child.exitCode === null && child.signalCode === null && child.pid) {
      const stopped = new Promise(done => child.once('exit', done))
      child.kill('SIGTERM')
      await Promise.race([stopped, delay(1200)])
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL')
        await Promise.race([stopped, delay(1200)])
      }
    }
  }
}

try {
  report.baseline = packageFrom(options.baseline, 'baseline')
  if (!options['baseline-only']) report.candidate = packageFrom(options.candidate, 'candidate')
  const off = await run('off', null, 'direct', 1)
  for (let number = 1; number <= repeats; number++) {
    await run('baseline', report.baseline, 'direct', number)
    if (report.candidate) await run('candidate', report.candidate, 'direct', number)
  }
  await run('baseline', report.baseline, 'paraphrase', 1)
  if (report.candidate) await run('candidate', report.candidate, 'paraphrase', 1)
  for (const row of report.runs) if (row.question === 'direct') row.pluginDeltaBytes = row.firstRequest.textBytes - off.firstRequest.textBytes
  const old = report.runs.filter(row => row.arm === 'baseline')
  const next = report.runs.filter(row => row.arm === 'candidate')
  report.baselineReproduced = old.every(row => row.firstRequest.textBytes > INPUT_BUDGET && row.firstRequest.count.current > 1 && row.firstRequest.count.exception > 1 && row.firstRequest.count.old > 0)
  report.syntheticTimings = {
    method: 'Milliseconds from agent.followup to first deterministic adapter stream and to agent.whenIdle; bytes are adapter text bodies',
    baseline: old.find(row => row.latency)?.latency,
    candidate: next.find(row => row.latency)?.latency,
  }
  report.cleanControl = off.firstRequest.count.current === 0 && off.firstRequest.count.exception === 0 && off.firstRequest.count.old === 0
  const hasExpectedText = ({ firstRequest, crossWorkspace, evidence }) => firstRequest.count.current === 1 && firstRequest.count.exception === 1 && firstRequest.count.old === 0 && crossWorkspace && evidence.verified
  report.candidateGates = next.length ? {
    retainedOnlyCurrentOnce: next.every(hasExpectedText),
    underBudget: next.filter(row => row.question === 'direct').every(row => row.firstRequest.textBytes <= INPUT_BUDGET),
    noExtraForegroundCalls: next.every(row => row.backgroundCalls === 0 &&
      ['same', 'other'].every(phase => row.requests.filter(request => request.phase === phase).length === 1)),
    protectedIsolationAndWithdrawal: next.every(row => Object.values(row.additionalChecks ?? {}).length === 4 && Object.values(row.additionalChecks).every(Boolean)),
  } : null
  report.passed = report.baselineReproduced && report.cleanControl && (report.candidateGates === null || Object.values(report.candidateGates).every(Boolean))
  if (!report.passed && !options['no-check']) process.exitCode = 1
} catch (error) {
  report.passed = false
  report.error = redact(error.message)
  console.error(report.error)
  process.exitCode = 1
} finally {
  if (report.baseline) delete report.baseline.entry
  if (report.candidate) delete report.candidate.entry
  writeFileSync(resolve(options.report), JSON.stringify(report, null, 2) + '\n', { mode: 0o600 })
  rmSync(root, { recursive: true, force: true })
}
