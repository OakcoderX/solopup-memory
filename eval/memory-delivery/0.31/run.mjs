#!/usr/bin/env node
/** Execute the frozen SoloPup file-delivery workload on isolated DSH profiles. */
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, basename, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { tmpdir, userInfo } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { probeEnvironment } from '../../../scripts/probe-env.mjs'

const digest = value => createHash('sha256').update(value).digest('hex')
const expectedSuite = '5e28503aadadce2552037be1b1bfb08e845df4efd2e1fbdb36a01aeb10cfeecd'
const suiteBytes = readFileSync(new URL('cases.json', import.meta.url))
assert.equal(digest(suiteBytes), expectedSuite, 'Frozen suite changed')
const suite = JSON.parse(suiteBytes)
const flash = { provider: 'deepseek-account', model: 'deepseek-flash' }
const synthetic = { provider: 'solopup-delivery-fixture', model: 'fixture' }
const defaultCli = '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'
const profileBundles = ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app']
const maxRequests = 28
const maxTokens = 4096
const compactionMaxTokens = 1536
const caseLocalFailures = new Set(['COMPACTION_STALE_MEMORY', 'COMPACTION_INVALID_RETENTION', 'COMPACTION_SESSION_UNAVAILABLE', 'COMPACTION_MAX_TOKENS', 'SOURCE_WITHDRAWAL', 'REQUEST_BUDGET', 'INVALID_REQUEST', 'MALFORMED_RESPONSE', 'EMPTY_RESPONSE', 'STREAM_CLOSED'])
const help = 'Use --plan, --synthetic or --live. Execute with --package TGZ --sha256 HASH --out NEW_DIRECTORY. Live also needs --preflight JSON and either --authorization-home DIRECTORY or --home-map JSON. Use --case ID more than once to select cases.\n'
const write = (path, value) => writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
const mkdir = path => mkdirSync(path, { mode: 0o700 })

function planCase(entry) {
  const workspace = entry.queryWorkspace ?? 'primary'
  assert.ok(['primary', 'neighbor'].includes(workspace))
  let userNumber = 0
  const phases = [[]]
  for (const step of entry.setup) {
    const current = phases.at(-1)
    if (typeof step.user === 'string') {
      const scope = step.workspace ?? 'primary'
      assert.ok(['primary', 'neighbor'].includes(scope))
      current.push({ type: 'user', number: ++userNumber, workspace: scope, text: step.user })
    } else if (step.restart === true) {
      assert.equal(phases.length, 1)
      assert.ok(current.length > 0)
      phases.push([])
    } else if (step.compact === true) current.push({ type: 'compact', workspace: step.workspace ?? 'primary' })
    else if (Number.isSafeInteger(step.revokeSource)) {
      assert.ok(step.revokeSource >= 1 && step.revokeSource <= userNumber)
      current.push({ type: 'revoke', number: step.revokeSource })
    } else throw Error('Unknown frozen setup operation')
  }
  phases.at(-1).push({ type: 'deliver', workspace, text: entry.query })
  return { id: entry.id, querySha256: digest(entry.query), setupSha256: digest(JSON.stringify(entry.setup)), phases }
}

function inside(parent, file) {
  const path = relative(parent, file)
  return path === '' || !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep)
}

function isolatedHome(specified) {
  const personal = realpathSync(userInfo().homedir)
  const dsh = join(personal, '.dsh')
  const dshReal = existsSync(dsh) ? realpathSync(dsh) : dsh
  assert.ok(typeof specified === 'string' && isAbsolute(specified), 'Expected an absolute authorized home')
  const home = realpathSync(specified)
  assert.ok(home !== personal && !inside(dsh, home) && !inside(dshReal, home), 'Use only isolated evaluation homes')
  return home
}

export function authorizationFile(path) {
  const home = isolatedHome(path)
  const file = join(home, '.credentials.yaml')
  assert.ok(existsSync(file), 'The isolated authorization home must already have a native credentials store')
  const info = lstatSync(file)
  assert.ok(info.isFile() && (info.mode & 0o077) === 0 && info.uid === userInfo().uid && info.nlink === 1,
    'Use a private owner-only credentials store with no links')
  return file
}

function inputHomes(path, cases) {
  const map = JSON.parse(readFileSync(path, 'utf8')), homes = new Map()
  for (const { id } of cases) {
    const home = isolatedHome(map[id]), profiles = join(home, 'profiles')
    assert.ok(lstatSync(profiles).isDirectory() && realpathSync(profiles) === profiles, 'Expected a native independent profiles directory')
    assert.ok(!existsSync(join(home, 'memory')), 'Case homes must start with a fresh memory store')
    assert.ok([...homes.values()].every(other => !inside(other, home) && !inside(home, other)), 'Each case requires a separate home')
    homes.set(id, home)
  }
  return homes
}

function verifyPreflight(path) {
  const data = JSON.parse(readFileSync(path, 'utf8'))
  assert.ok(data.host === suite.baseline.host && data.status === 'available' && data.completed === 1 &&
    data.route?.provider === flash.provider && data.route?.model === flash.model, 'A successful same-route Flash preflight is required')
  return typeof data.modelRevision === 'string' && /^[0-9]{4}$/u.test(data.modelRevision) ? data.modelRevision : undefined
}

export function prepareProfile(profile, route, settings, authorizationPath) {
  write(join(profile, 'package.json'), { name: basename(profile), private: true, dependencies: {}, dsh: { profile: { bundles: profileBundles } } })
  write(join(profile, 'cordis.yml'), '[]\n')
  write(join(profile, 'pnpm-workspace.yaml'), 'packages:\n  - .\n\nnodeLinker: hoisted\nautoInstallPeers: false\n')
  write(join(profile, 'cordis.patch.yml'), [
    ...(authorizationPath ? [{ id: 'credentials', config: { path: authorizationPath, watch: false } }] : []),
    { id: 'agent-default-model', config: route },
    { id: 'compaction-basic', disabled: false, config: {
      auto: false, maxTokens: compactionMaxTokens,
      summarizationProvider: route.provider, summarizationModel: route.model,
    } },
    { id: 'session-title-llm', disabled: true },
    { id: 'telemetry', disabled: true },
    { insert: [{ id: 'solopup-delivery-runner', name: new URL('run-driver.mjs', import.meta.url).href }] },
  ])
  return { SOLUPUP_DELIVERY_EVAL_SETTINGS: settings }
}

async function runHost({ cli, env, profile, root, resultPath, mode }) {
  const child = spawn(cli, ['--profile', basename(profile), '--port', '0', '--no-open'], { cwd: root, env, stdio: 'ignore' })
  let spawnFailed = false
  child.once('error', () => { spawnFailed = true })
  try {
    const deadline = performance.now() + (mode === 'live' ? 105_000 : 35_000)
    while (!existsSync(resultPath) && !spawnFailed && child.exitCode === null && child.signalCode === null && performance.now() < deadline) await delay(100)
    return existsSync(resultPath) ? JSON.parse(readFileSync(resultPath, 'utf8')) : { status: 'blocked', code: 'HOST_OR_DEADLINE', requests: [], operations: [] }
  } finally {
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      const exit = new Promise(done => child.once('exit', done))
      child.kill()
      await Promise.race([exit, delay(1300)])
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL')
        await Promise.race([exit, delay(1300)])
      }
    }
  }
}

function collectFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).filter(file => file.name !== '.dsh-root').map(file => {
    const path = join(dir, file.name)
    if (!file.isFile() || lstatSync(path).size > 32_768) return { name: file.name, unverified: true }
    const body = readFileSync(path)
    return { name: file.name, bytes: body.length, sha256: digest(body) }
  })
}

function sumReported(rows, key) {
  return rows.every(row => Number.isSafeInteger(row.usage?.[key])) ? rows.reduce((total, row) => total + row.usage[key], 0) : null
}

async function runCase({ plan, mode, home, authorizationPath, scratch, out, entry, route, reasoningEffort, metadata, cli }) {
  const root = join(scratch, plan.id), caseDir = join(out, plan.id), workspaces = join(caseDir, 'workspaces')
  for (const path of [root, caseDir, workspaces]) mkdir(path)
  const workspacePaths = Object.fromEntries(['primary', 'neighbor'].map(scope => [scope, join(workspaces, scope)]))
  for (const path of Object.values(workspacePaths)) {
    mkdir(path)
    write(join(path, '.dsh-root'), '')
  }
  const env = probeEnvironment(root)
  if (home) Object.assign(env, { HOME: home, DSH_HOME: home, USERPROFILE: home })
  else {
    mkdir(env.HOME)
    mkdir(join(env.HOME, 'profiles'))
  }
  mkdir(env.TMPDIR)
  const profile = mkdtempSync(join(env.DSH_HOME, 'profiles', 'solopup-delivery-'))
  const settingsPath = join(root, 'settings.json')
  const profileEnv = { ...env, ...prepareProfile(profile, route, settingsPath, authorizationPath) }
  const started = performance.now()
  const requests = [], operations = []
  let receipt, sources = [], status = 'completed', code
  try {
    for (const [index, steps] of plan.phases.entries()) {
      const resultPath = join(root, 'phase-' + index + '.json')
      if (index > 0) rmSync(settingsPath)
      write(settingsPath, {
        entry, route, reasoningEffort, mode, workspacePaths, phaseIndex: index, steps, sources, resultPath,
        requestBudget: maxRequests - requests.length, maxTokens,
      })
      const result = await runHost({ cli, env: profileEnv, profile, root, resultPath, mode })
      requests.push(...result.requests)
      operations.push(...result.operations)
      if (result.status !== 'completed') {
        status = 'blocked'
        code = result.code
        break
      }
      sources = result.sources
      if (index + 1 < plan.phases.length) operations.push({ type: 'restart', newProcess: true })
    }
    const final = requests.filter(item => item.phase === 'deliver')
    const success = final.filter(item => item.completed === true)
    if (status === 'completed' && success.length === 0) {
      status = 'blocked'
      code = 'NO_FINAL_COMPLETION'
    }
    const firstTokenMs = final.find(item => item.firstTokenMs !== undefined)?.firstTokenMs ?? null
    const background = requests.filter(item => item.phase === 'background')
    receipt = {
      mode, status, ...(code ? { code } : {}),
      model: route.model, host: metadata.host, route, packageSha256: metadata.packageSha256,
      ...(metadata.modelRevision ? { modelRevision: metadata.modelRevision } : {}),
      successfulModelResponses: mode === 'live' ? success.length : 0,
      syntheticCompletedResponses: mode === 'synthetic' ? success.length : 0,
      querySha256: plan.querySha256, setupSha256: plan.setupSha256,
      usage: {
        inputTokens: sumReported(final, 'inputTokens'),
        cachedInputTokens: sumReported(final, 'cachedInputTokens'),
        outputTokens: sumReported(final, 'outputTokens'),
        backgroundTokens: sumReported(background, 'totalTokens'),
        backgroundInputTokens: sumReported(background, 'inputTokens'),
        backgroundOutputTokens: sumReported(background, 'outputTokens'),
      },
      firstTokenMs, elapsedMs: Math.round(performance.now() - started), operations, requests,
      workspaceDelta: Object.fromEntries(Object.entries(workspacePaths).map(([scope, path]) => [scope, collectFiles(path)])),
    }
  } finally {
    rmSync(profile, { recursive: true, force: true })
  }
  write(join(caseDir, 'receipt.json'), receipt)
  return { id: plan.id, status: receipt.status, code: receipt.code, successfulModelResponses: receipt.successfulModelResponses }
}

async function main(options) {
  const selected = options.case ?? suite.cases.map(item => item.id)
  assert.equal(new Set(selected).size, selected.length, 'Case selection contains duplicates')
  const plans = selected.map(id => {
    const entry = suite.cases.find(item => item.id === id)
    assert.ok(entry, 'Unknown case ID')
    return planCase(entry)
  })
  if (options.plan) {
    process.stdout.write(JSON.stringify({
      mode: 'plan', host: suite.baseline.host, route: flash, suiteSha256: expectedSuite,
      cases: plans.map(({ id, setupSha256, querySha256, phases }) => ({
        id, setupSha256, querySha256, phases: phases.map(steps => steps.map(({ text, ...step }) => step)),
      })),
    }, null, 2) + '\n')
    return
  }
  const mode = options.live ? 'live' : 'synthetic', route = options.live ? flash : synthetic
  assert.ok(options.package && options.out && /^[a-f0-9]{64}$/u.test(options.sha256 ?? ''), 'Set package, SHA-256 and output directory')
  const archive = realpathSync(options.package), out = resolve(options.out)
  assert.equal(digest(readFileSync(archive)), options.sha256, 'Archive digest mismatch')
  assert.ok(!existsSync(out), 'Choose a new output directory')
  const shared = options['authorization-home'], mapped = options['home-map']
  if (options.live) assert.ok(Boolean(shared) !== Boolean(mapped) && options.preflight,
    'Live evaluation needs preflight and exactly one authorization home or case home map')
  else assert.ok(!shared && !mapped && !options.preflight, 'Synthetic evaluation does not take live authorization options')
  const modelRevision = options.live ? verifyPreflight(options.preflight) : undefined
  const homes = mapped ? inputHomes(mapped, plans) : new Map()
  const authorizationPath = shared ? authorizationFile(shared) : undefined
  // Only the known official executable may receive the shared native account path.
  const cli = realpathSync(authorizationPath ? defaultCli : process.env.DSH_CLI ?? defaultCli)
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'solopup-delivery-eval-')))
  try {
    const version = spawnSync(cli, ['--version'], { cwd: scratch, env: probeEnvironment(scratch), encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] })
    assert.equal(version.stdout?.trim(), suite.baseline.host, 'Wrong DSH version for this suite')
    const extraction = spawnSync('tar', ['-xzf', archive, '-C', scratch], { stdio: 'ignore' })
    assert.equal(extraction.status, 0, 'Unable to unpack SoloPup archive')
    const entry = pathToFileURL(join(scratch, 'package', 'index.mjs')).href
    const metadata = {
      suiteSha256: expectedSuite, packageSha256: options.sha256, model: route.model, host: suite.baseline.host, route,
      ...(modelRevision ? { modelRevision } : {}),
      version: JSON.parse(readFileSync(join(scratch, 'package', 'package.json'), 'utf8')).version, mode,
      configuration: 'Frozen direct-user steps, native memory writes and manual compaction with lifecycle refresh and at most one retry of an uncommitted truncated summary, automatic capture and Dream disabled',
      runnerSha256: digest(Buffer.concat([readFileSync(new URL(import.meta.url)), readFileSync(new URL('run-driver.mjs', import.meta.url))])),
      ...(options.live ? { authorization: shared ? 'shared-native-credential-service' : 'independent-native-homes' } : {}),
      limits: { maxRequests, maxTokens, compactionMaxTokens }, reasoningEffort: options['reasoning-off'] ? 'off' : 'model-default',
    }
    mkdir(out)
    write(join(out, 'arm.json'), metadata)
    const reasoningEffort = options['reasoning-off'] ? 'off' : undefined
    assert.ok(!reasoningEffort || mode === 'live', 'Reasoning controls apply only to live runs')
    const rows = []
    for (const plan of plans) {
      const result = await runCase({ plan, mode, home: homes.get(plan.id), authorizationPath, scratch, out, entry, route, reasoningEffort, metadata, cli })
      rows.push(result)
      if (result.status === 'blocked' && !caseLocalFailures.has(result.code)) break
    }
    const result = { mode, cases: rows, stoppedEarly: rows.length !== plans.length, successfulModelResponses: rows.reduce((total, row) => total + row.successfulModelResponses, 0) }
    write(join(out, 'run.json'), result)
    process.stdout.write(JSON.stringify(result, null, 2) + '\n')
    if (rows.some(row => row.status === 'blocked')) process.exitCode = 2
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

if (process.argv[1] && existsSync(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    const { values } = parseArgs({ options: { help: { type: 'boolean' }, plan: { type: 'boolean' }, synthetic: { type: 'boolean' }, live: { type: 'boolean' },
      package: { type: 'string' }, sha256: { type: 'string' }, out: { type: 'string' }, case: { type: 'string', multiple: true },
      preflight: { type: 'string' }, 'reasoning-off': { type: 'boolean' }, 'home-map': { type: 'string' }, 'authorization-home': { type: 'string' } } })
    if (values.help) process.stdout.write(help)
    else {
      assert.equal([values.plan, values.synthetic, values.live].filter(Boolean).length, 1, help)
      await main(values)
    }
  } catch (error) {
    process.stderr.write((error?.code === 'ERR_ASSERTION' ? error.message : 'Delivery runner setup failed. Check input files and output directory.') + '\n')
    process.exitCode = 1
  }
}
