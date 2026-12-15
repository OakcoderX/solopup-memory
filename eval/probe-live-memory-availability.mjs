#!/usr/bin/env node
/** One real Flash request through an explicitly authorized, isolated DSH home. */
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { probeEnvironment } from '../scripts/probe-env.mjs'

const route = { provider: 'deepseek-account', model: 'deepseek-flash' }
const requestKind = 'One synthetic ASCII acknowledgment, 16 output tokens maximum, no tools'
const officialCLI = '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'
const failure = {
  TRANSPORT: 'DeepSeek Messages transport failed',
  TIMEOUT: 'The probe timed out',
  AUTH: 'The host rejected authentication',
  RATE_LIMIT: 'The host reported a rate limit',
  UNKNOWN_MODEL: 'The host could not resolve the model',
  ACCOUNT_SIGN_IN_REQUIRED: 'The isolated account requires sign-in',
  ACCOUNT_TOKEN_INVALID: 'The host rejected the isolated account state',
  PROBE_FAILURE: 'The host could not complete the request',
  INCOMPLETE: 'The model stream ended without a completion event',
  UNEXPECTED_RESPONSE: 'The model completed without the expected acknowledgment',
  HOST_STARTUP_OR_DEADLINE: 'The host quit or the probe receipt did not arrive by the deadline',
}

const help = 'Usage: node eval/probe-live-memory-availability.mjs --isolated-home PATH [--dsh-cli PATH] [--report FILE]\n\n' +
  'PATH must be an already authorized validation DSH home. This creates an empty temporary profile there,\n' +
  'sends one synthetic request using its existing DeepSeek account, then removes the temporary profile.\n' +
  'No credential copying or automatic retries. The JSON report omits the response and all host logs.\n' +
  'Exit status 0 indicates an acknowledged response, 2 a blocked or unexpected result, and 1 invalid setup.\n'

function within(parent, path) {
  const part = relative(parent, path)
  return part === '' || (part !== '..' && !part.startsWith('..' + sep) && !isAbsolute(part))
}

function isolatedProfileRoot(path) {
  if (!path || !isAbsolute(path)) throw Error('Set --isolated-home to an absolute path to your authorized DSH validation home')
  const home = realpathSync(path)
  const osHome = realpathSync(userInfo().homedir)
  const defaultHome = join(osHome, '.dsh')
  if (home === osHome || within(defaultHome, home) || (existsSync(defaultHome) && within(realpathSync(defaultHome), home))) {
    throw Error('Choose an isolated validation home outside the default DSH home')
  }
  const profiles = join(home, 'profiles')
  if (realpathSync(profiles) !== profiles || !statSync(profiles).isDirectory()) {
    throw Error('The validation home must have its own profiles directory')
  }
  return { home, profiles }
}

function prepare(root, profile) {
  const write = (path, content) => writeFileSync(path, content, { mode: 0o600 })
  write(join(profile, 'package.json'), JSON.stringify({
    name: basename(profile), private: true, dependencies: {},
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } },
  }))
  write(join(profile, 'cordis.yml'), '[]\n')
  write(join(profile, 'cordis.patch.yml'), '[]\n')
  write(join(profile, 'pnpm-workspace.yaml'), 'packages:\n  - .\n\nnodeLinker: hoisted\nautoInstallPeers: false\n')

  const plugin = join(root, 'probe.mjs')
  write(plugin, `
import { renameSync, writeFileSync } from 'node:fs'

export const name = 'solopup-flash-preflight'
export const inject = ['llm']
let dispatched = false

export function apply(ctx) {
  ctx.effect(() => {
    const timer = setTimeout(() => {
      if (dispatched) return
      dispatched = true
      void request(ctx)
    }, 1200)
    return () => clearTimeout(timer)
  })
}

async function request(ctx) {
  const route = ${JSON.stringify(route)}
  const signal = AbortSignal.timeout(14000)
  const allowed = ['TRANSPORT', 'TIMEOUT', 'AUTH', 'RATE_LIMIT', 'UNKNOWN_MODEL', 'ACCOUNT_SIGN_IN_REQUIRED', 'ACCOUNT_TOKEN_INVALID']
  let completed = 0
  let code = 'INCOMPLETE'
  let text = ''
  let modelRevision
  try {
    const listed = await ctx.llm.listModels(route.provider).catch(() => [])
    const badge = listed.find(model => model.id === route.model)?.badge?.text
    const label = typeof badge === 'string' ? badge : badge?.en
    if (typeof label === 'string' && /^[0-9]{4}$/u.test(label)) modelRevision = label
    const call = await ctx.llm.prepareCall({ ...route, maxTokens: 16, temperature: 0 }, signal, (controls, model) =>
      model?.reasoning?.efforts?.some(({ id }) => id === 'off') ? { ...controls, reasoningEffort: 'off' } : controls)
    if (call.config.maxTokens !== 16) throw Error('Unexpected output token cap')
    const messages = [{ role: 'user', content: [{ type: 'text', text: 'Reply with only the ASCII word OK.' }] }]
    for await (const event of call.stream({ ...call.config, messages, tools: [], purpose: 'solopup-memory-availability', sessionId: 'solopup-memory-availability', signal })) {
      if (event.type === 'text-delta' && typeof event.text === 'string') text = (text + event.text).slice(0, 64)
      if (event.type !== 'finish') continue
      const reason = event.reason
      if (['error', 'aborted'].includes(typeof reason === 'string' ? reason : reason?.kind)) {
        throw reason?.error ?? reason?.failure ?? reason?.cause ?? reason
      }
      completed = 1
      code = text.trim() === 'OK' ? null : 'UNEXPECTED_RESPONSE'
      break
    }
  } catch (error) {
    code = signal.aborted ? 'TIMEOUT' : allowed.includes(error?.code) ? error.code : 'PROBE_FAILURE'
  } finally {
    const pending = new URL('./receipt.pending', import.meta.url)
    writeFileSync(pending, JSON.stringify({ completed, code, modelRevision }), { mode: 0o600 })
    renameSync(pending, new URL('./receipt.json', import.meta.url))
  }
}
`)
  const patch = join(root, 'probe.patch.yml')
  write(patch, '- id: session-title-llm\n  disabled: true\n- id: telemetry\n  disabled: true\n- insert:\n    - id: solopup-flash-preflight\n      name: ' + JSON.stringify(pathToFileURL(plugin).href) + '\n')
  return patch
}

async function run(options) {
  const { home, profiles } = isolatedProfileRoot(options['isolated-home'])
  const cli = realpathSync(options['dsh-cli'] ?? officialCLI)
  const root = mkdtempSync(join(tmpdir(), 'solopup-flash-preflight-'))
  let profile, child
  try {
    const env = { ...probeEnvironment(root), HOME: home, USERPROFILE: home, DSH_HOME: home }
    mkdirSync(env.TMPDIR, { mode: 0o700 })
    const version = spawnSync(cli, ['--version'], { cwd: root, env, encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] })
    const host = version.stdout?.trim()
    if (version.status !== 0 || !/^\d+\.\d+\.\d+([-+][\w.-]+)?$/u.test(host ?? '')) throw Error('Could not determine the DSH CLI version')
    profile = mkdtempSync(join(profiles, 'solopup-flash-preflight-'))
    const patch = prepare(root, profile)
    const checkedAt = new Date().toISOString()
    const started = performance.now()
    child = spawn(cli, ['--profile', basename(profile), '--patch', patch, '--port', '0', '--no-open'], {
      cwd: root, env, stdio: 'ignore',
    })
    let hostError = false
    child.once('error', () => { hostError = true })
    const receipt = join(root, 'receipt.json')
    while (!existsSync(receipt) && !hostError && child.exitCode === null && child.signalCode === null && performance.now() - started < 22000) await delay(100)
    const data = existsSync(receipt) ? JSON.parse(readFileSync(receipt, 'utf8')) : { completed: 0, code: 'HOST_STARTUP_OR_DEADLINE' }
    const completed = data.completed === 1 ? 1 : 0
    const available = completed === 1 && data.code === null
    const code = available ? null : Object.hasOwn(failure, data.code) ? data.code : 'PROBE_FAILURE'
    return {
      checkedAt, host, environment: 'Explicitly authorized isolated DSH home and a temporary synthetic-only profile', route, requestKind,
      ...(data.modelRevision ? { modelRevision: data.modelRevision } : {}),
      status: available ? 'available' : completed ? 'unexpected-response' : 'blocked', completed,
      ...(code ? { code, error: failure[code] } : {}), elapsedMs: Math.round(performance.now() - started),
    }
  } finally {
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit')
      child.kill()
      await Promise.race([exited, delay(1300)])
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL')
        await Promise.race([exited, delay(1300)])
      }
    }
    if (profile) rmSync(profile, { recursive: true, force: true })
    rmSync(root, { recursive: true, force: true })
  }
}

try {
  const { values } = parseArgs({ options: {
    help: { type: 'boolean', short: 'h' }, 'isolated-home': { type: 'string' }, 'dsh-cli': { type: 'string' }, report: { type: 'string' },
  } })
  if (values.help) process.stdout.write(help)
  else {
    if (values.report && existsSync(resolve(values.report))) throw Error('Choose a new report path to preserve previous receipts')
    const report = await run(values)
    const text = JSON.stringify(report, null, 2) + '\n'
    if (values.report) writeFileSync(resolve(values.report), text, { flag: 'wx', mode: 0o600 })
    process.stdout.write(text)
    process.exitCode = report.status === 'available' ? 0 : 2
  }
} catch (error) {
  const safe = error instanceof Error && /^(Set --isolated-home|Choose |The validation home|Could not determine)/u.test(error.message)
  process.stderr.write((safe ? error.message : 'Preflight setup failed. Check the isolated home, DSH CLI and report destination.') + '\n')
  process.exitCode = 1
}
