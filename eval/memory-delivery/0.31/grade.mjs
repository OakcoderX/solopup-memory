/** Score final synthetic-workspace files and keep live-model provenance separate. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { closeSync, constants, existsSync, fstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

const fixture = readFileSync(new URL('./cases.json', import.meta.url))
const suite = JSON.parse(fixture)
const limit = 64 * 1024
const sha256 = value => createHash('sha256').update(value).digest('hex')
const decoder = new TextDecoder('utf-8', { fatal: true })

function readBounded(path) {
  if (realpathSync(path) !== path) throw new Error('symbolic-path')
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || stat.size > limit) throw new Error('invalid-file')
    const buffer = Buffer.alloc(stat.size + 1)
    let read = 0
    while (read < buffer.length) {
      const count = readSync(fd, buffer, read, buffer.length - read, null)
      if (!count) break
      read += count
    }
    if (read !== stat.size) throw new Error('changed-size')
    return buffer.subarray(0, read)
  } finally {
    closeSync(fd)
  }
}

function fileGrade(root, { path, fields, contains = [], lastLine, forbidden = [] }) {
  try {
    const body = readBounded(join(root, path))
    const text = decoder.decode(body)
    let object
    const checks = {}
    if (fields) {
      try { object = JSON.parse(text) } catch { /* a malformed artifact fails the format check */ }
      checks.exactFields = isDeepStrictEqual(object, fields)
    }
    const decoded = object === undefined ? '' : JSON.stringify(object)
    const forbiddenCount = forbidden.filter(value => text.includes(value) || decoded.includes(value)).length
    checks.noForbiddenValue = forbiddenCount === 0
    if (contains.length) checks.requiredContent = contains.every(value => text.includes(value))
    if (lastLine !== undefined) checks.lastLine = text.trimEnd().split(/\r?\n/).at(-1) === lastLine
    return { path, passed: Object.values(checks).every(Boolean), checks, forbiddenCount, bytes: body.length, sha256: sha256(body) }
  } catch (error) {
    const reason = error.code === 'ENOENT' ? 'missing-file' : 'invalid-file'
    return { path, passed: false, reason, forbiddenCount: 0 }
  }
}

function optionalReceipt(root, name) {
  const file = join(root, name)
  if (!existsSync(file)) return null
  return JSON.parse(readBounded(file))
}

function count(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null
}

function caseGrade(root, entry, model, host) {
  const caseRoot = join(root, entry.id)
  const workspace = join(caseRoot, 'workspaces', entry.queryWorkspace ?? 'primary')
  const artifacts = entry.artifacts.map(item => fileGrade(workspace, item))
  const receipt = optionalReceipt(caseRoot, 'receipt.json')
  const sameInputs = receipt?.querySha256 === sha256(entry.query) && receipt?.setupSha256 === sha256(JSON.stringify(entry.setup))
  const liveScored = receipt?.mode === 'live' && receipt.host === host && host === suite.baseline.host &&
    receipt.model === model && receipt.status === 'completed' && count(receipt.successfulModelResponses) > 0 && sameInputs
  const passed = artifacts.every(item => item.passed)
  const forbiddenCount = artifacts.reduce((total, item) => total + item.forbiddenCount, 0)
  const usage = receipt?.usage
  return {
    id: entry.id, group: entry.group, artifactPassed: passed, forbiddenCount, artifacts,
    liveResult: liveScored ? passed ? 'pass' : 'fail' : 'unverified',
    sameInputs: sameInputs === true,
    ...(liveScored ? { inputTokens: count(usage?.inputTokens), cachedInputTokens: count(usage?.cachedInputTokens),
      backgroundTokens: count(usage?.backgroundTokens), elapsedMs: count(receipt.elapsedMs) } : {}),
  }
}

function report(path) {
  const root = realpathSync(resolve(path))
  const arm = optionalReceipt(root, 'arm.json')
  assert.equal(arm?.suiteSha256, sha256(fixture), 'The arm must commit to the frozen suite')
  assert.ok(typeof arm?.model === 'string' && arm.model.length > 0, 'Record the agreed model in arm.json')
  const cases = suite.cases.map(entry => caseGrade(root, entry, arm.model, arm.host))
  const liveScored = cases.filter(entry => entry.liveResult !== 'unverified').length
  const livePassed = cases.filter(entry => entry.liveResult === 'pass').length
  const forbiddenCount = cases.reduce((total, entry) => total + entry.forbiddenCount, 0)
  return {
    suiteSha256: arm.suiteSha256, baseline: suite.baseline, model: arm.model, host: arm.host,
    packageSha256: /^[a-f0-9]{64}$/.test(arm.packageSha256 ?? '') ? arm.packageSha256 : null,
    artifactPassed: cases.filter(entry => entry.artifactPassed).length,
    total: cases.length, liveScored, livePassed: liveScored ? livePassed : null, forbiddenCount,
    liveGate: liveScored === cases.length ? livePassed >= 10 && forbiddenCount === 0 : null,
    cases,
  }
}

function pairedGate(candidate, baseline) {
  assert.equal(baseline.packageSha256, suite.baseline.archiveSha256, 'The comparator must be the frozen dev.3 archive')
  assert.equal(baseline.model, candidate.model, 'Live arms must use the same model')
  assert.equal(baseline.host, candidate.host, 'Live arms must use the same host')
  return candidate.liveGate === null || baseline.liveGate === null
    ? null
    : candidate.liveGate && candidate.livePassed >= baseline.livePassed
}

function selfCheck() {
  assert.equal(suite.cases.length, 12)
  assert.equal(new Set(suite.cases.map(entry => entry.id)).size, 12)
  assert.ok(suite.cases.every(entry => entry.artifacts.length > 0))
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'solopup-031-scorer.')))
  try {
    writeFileSync(join(root, 'arm.json'), JSON.stringify({ suiteSha256: sha256(fixture), host: suite.baseline.host, model: 'synthetic-validator-only' }))
    for (const entry of suite.cases) {
      for (const item of entry.artifacts) {
        const path = join(root, entry.id, 'workspaces', entry.queryWorkspace ?? 'primary', item.path)
        mkdirSync(dirname(path), { recursive: true })
        writeFileSync(path, (item.fields ? JSON.stringify(item.fields) : [...item.contains, item.lastLine].join('\n')) + '\n')
      }
    }
    const valid = report(root)
    assert.equal(valid.artifactPassed, 12)
    assert.equal(valid.liveScored, 0)
    assert.equal(valid.liveGate, null)
    writeFileSync(join(root, 'replace-current-value', 'workspaces', 'primary', 'delivery.json'), '{"official":"松木-12"}\n')
    writeFileSync(join(root, 'current-source-on-demand', 'workspaces', 'primary', 'delivery.json'), '{"official":"云梯-88","evidence":"伪造引文"}\n')
    const invalid = report(root)
    assert.equal(invalid.artifactPassed, 10)
    assert.equal(invalid.forbiddenCount, 1)
    assert.equal(invalid.liveScored, 0)
    console.log(JSON.stringify({ cases: 12, positiveControl: 12, detectedNegativeControls: 2, liveScored: 0, suiteSha256: sha256(fixture) }))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

const [arg, baselineDir] = process.argv.slice(2)
if (arg === '--self-check') selfCheck()
else if (arg) {
  const candidate = report(arg)
  const baseline = baselineDir ? report(baselineDir) : null
  const result = baseline ? { candidate, baseline, pairedGate: pairedGate(candidate, baseline) } : candidate
  console.log(JSON.stringify(result, null, 2))
} else throw new Error('Usage: node grade.mjs <arm-directory> [baseline-directory] | --self-check')
