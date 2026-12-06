#!/usr/bin/env node
/** Deterministic DSH adapter exercising delivery review with a real isolated file write. */
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { probeEnvironment } from '../scripts/probe-env.mjs'

const { values } = parseArgs({ options: { package: { type: 'string' }, report: { type: 'string' }, baseline: { type: 'boolean' } } })
const input = realpathSync(values.package ?? fileURLToPath(new URL('..', import.meta.url)))
const cli = process.env.DSH_CLI ?? '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'
assert.ok(existsSync(cli), 'Set DSH_CLI to the installed native DSH executable')
const root = realpathSync(mkdtempSync(join(tmpdir(), 'solopup-native-closing-')))
const env = probeEnvironment(root)
const profile = join(env.HOME, 'profiles', 'probe')
const reportPath = join(root, 'result.json')
const workspace = join(root, 'workspace')
const driver = join(root, 'driver.mjs')
const report = { passed: false, modelMode: 'deterministic-native-adapter', paidRequests: 0 }
let child

try {
  let source = input
  if (!statSync(input).isDirectory()) {
    const extraction = spawnSync('tar', ['-xzf', input, '-C', root], { encoding: 'utf8' })
    assert.equal(extraction.status, 0, extraction.stderr)
    source = join(root, 'package')
    report.archiveSha256 = createHash('sha256').update(readFileSync(input)).digest('hex')
  }
  report.version = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8')).version
  report.hostVersion = (spawnSync('/usr/libexec/PlistBuddy', ['-c', 'Print CFBundleShortVersionString', resolve(dirname(cli), '../../../../Info.plist')], { encoding: 'utf8' }).stdout ?? '').trim()
  for (const dir of [profile, env.TMPDIR, workspace]) mkdirSync(dir, { recursive: true })
  writeFileSync(join(workspace, '.dsh-root'), '')
  const setup = {
    module: pathToFileURL(join(source, 'index.mjs')).href,
    reportPath, workspace, baseline: values.baseline ?? false,
  }
  writeFileSync(join(root, 'settings.json'), JSON.stringify(setup))
  writeFileSync(driver, 'export { name, inject, apply } from ' + JSON.stringify(new URL('probe-delivery-review-driver.mjs', import.meta.url).href))
  writeFileSync(join(profile, 'package.json'), JSON.stringify({ name: 'solopup-closing-probe', private: true, dependencies: {}, dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } } }))
  writeFileSync(join(profile, 'cordis.yml'), '[]\n')
  writeFileSync(join(profile, 'cordis.patch.yml'), JSON.stringify([
    { id: 'session-title-llm', disabled: true },
    { id: 'telemetry', disabled: true },
    { insert: [{ id: 'solopup-closing-probe', name: pathToFileURL(driver).href }] },
  ]))
  child = spawn(cli, ['--profile', 'probe', '--port', '0', '--no-open'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] })
  let log = '', childError
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { log = (log + chunk).slice(-6500) })
  child.once('error', error => { childError = error.message })
  const until = Date.now() + 30000
  while (!existsSync(reportPath) && !childError && child.exitCode === null && child.signalCode === null && Date.now() < until) await delay(100)
  if (!existsSync(reportPath)) throw Error('Native closing report unavailable: ' + (childError ?? log.replace(/([?&]token=)[^\s&]+/g, '$1[redacted]')))
  Object.assign(report, JSON.parse(readFileSync(reportPath, 'utf8')))
  if (!report.passed) process.exitCode = 1
} catch (error) {
  report.error = error.message
  process.exitCode = 1
} finally {
  if (child && child.exitCode === null && child.signalCode === null) {
    const exited = new Promise(done => child.once('exit', done))
    child.kill()
    await Promise.race([exited, delay(1300)])
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
  }
  const json = JSON.stringify(report, null, 2) + '\n'
  if (values.report) writeFileSync(resolve(values.report), json, { mode: 0o600 })
  process.stdout.write(json)
  rmSync(root, { recursive: true, force: true })
}
