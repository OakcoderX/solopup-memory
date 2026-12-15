/** Score final synthetic-workspace files and keep live-model provenance separate. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { closeSync, constants, fstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, readSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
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
  let metadata
  try {
    const body = readBounded(join(root, path))
    metadata = { bytes: body.length, sha256: sha256(body) }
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
    if (lastLine !== undefined) checks.lastLine = text.replace(/(?:\r\n|[\r\n])$/u, '').split(/\r\n|[\r\n]/u).at(-1) === lastLine
    return { path, passed: Object.values(checks).every(Boolean), checks, forbiddenCount, ...metadata }
  } catch (error) {
    const reason = error.code === 'ENOENT' ? 'missing-file' : 'invalid-file'
    return { path, passed: false, reason, forbiddenCount: 0, ...metadata }
  }
}

function readReceipt(root, name) {
  try {
    const data = JSON.parse(readBounded(join(root, name)))
    if (data && typeof data === 'object' && !Array.isArray(data)) return { data }
  } catch (error) {
    if (error.code === 'ENOENT') return { status: 'missing', reason: 'missing-receipt' }
  }
  return { status: 'unverified', reason: 'invalid-receipt' }
}

function count(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null
}

const identifier = value => typeof value === 'string' && value.length > 0 && value === value.trim() ? value : null
const archiveDigest = value => typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value) ? value : null

function runtimeRoute(value) {
  const provider = identifier(value?.provider), model = identifier(value?.model)
  return provider && model ? { provider, model } : null
}

function unverified(reason) {
  return { status: 'unverified', reason }
}

function nativeRequestEvidence(receipt, entry) {
  const requests = receipt?.requests, operations = receipt?.operations
  const expected = [...entry.setup, { deliver: entry.query, workspace: entry.queryWorkspace ?? 'primary' }]
  if (!Array.isArray(requests) || !Array.isArray(operations) || operations.length !== expected.length ||
      requests.some(row => !archiveDigest(row?.requestSha256) || !['setup', 'background', 'deliver'].includes(row.phase) ||
        typeof row.completed !== 'boolean' || !(count(row.textBytes) > 0) || !(count(row.maxTokens) > 0))) {
    return unverified('native-request-log-unverified')
  }
  const observedSources = [], expectedSetupHashes = new Set()
  const deliveryHash = sha256(entry.query)
  const completed = requests.filter(row => row.phase === 'deliver' && row.completed).length
  const reported = receipt.mode === 'synthetic' ? receipt.syntheticCompletedResponses : receipt.successfulModelResponses
  if (!completed || completed !== reported ||
    requests.some(row => row.phase === 'deliver' && row.ownerSha256 !== deliveryHash)) {
    return unverified('native-delivery-unverified')
  }
  for (const [index, step] of expected.entries()) {
    const operation = operations[index], scope = step.workspace ?? 'primary'
    if (typeof step.user === 'string' || typeof step.deliver === 'string') {
      const type = typeof step.user === 'string' ? 'user' : 'deliver'
      const hash = sha256(step[type])
      if (operation?.type !== type || operation.workspace !== scope || count(operation.seq) === null || operation.ownerSha256 !== hash) {
        return unverified('native-operation-unverified')
      }
      if (type === 'user') {
        observedSources.push(operation.seq)
        expectedSetupHashes.add(hash)
        if (!requests.some(row => row.phase === 'setup' && row.ownerSha256 === hash && row.completed)) return unverified('native-setup-unverified')
      }
    } else if (step.revokeSource !== undefined) {
      if (operation?.type !== 'revoke' || operation.sourceNumber !== step.revokeSource || operation.applied !== true ||
        operation.seq !== observedSources[step.revokeSource - 1]) return unverified('native-operation-unverified')
    } else if (step.compact === true) {
      if (operation?.type !== 'compact' || operation.workspace !== scope || !(count(operation.shadowedEvents) > 0)) return unverified('native-operation-unverified')
    } else if (step.restart === true) {
      if (operation?.type !== 'restart' || operation.newProcess !== true) return unverified('native-operation-unverified')
    } else return unverified('native-operation-unverified')
  }
  if (requests.some(row => row.phase === 'setup' && !expectedSetupHashes.has(row.ownerSha256))) return unverified('native-setup-unverified')
  return { status: 'verified', digest: sha256(JSON.stringify({ requests, operations })), completedDeliveryResponses: completed }
}

function workspaceVerification(root, entry, receipt, artifacts) {
  const scopes = ['primary', 'neighbor'], scope = entry.queryWorkspace ?? 'primary'
  const delta = receipt?.workspaceDelta
  if (!delta || !isDeepStrictEqual(Object.keys(delta).sort(), [...scopes].sort())) return unverified('workspace-inventory-unverified')
  let unexpectedWrites = 0
  try {
    for (const side of scopes) {
      const dir = join(root, 'workspaces', side), entries = delta[side]
      if (!Array.isArray(entries) || realpathSync(dir) !== dir || readBounded(join(dir, '.dsh-root')).length !== 0) {
        return unverified('workspace-inventory-unverified')
      }
      const names = readdirSync(dir).filter(name => name !== '.dsh-root').sort()
      const declared = entries.map(item => item?.name)
      if (declared.some(name => !identifier(name) || name.includes('/') || name.includes('\\')) ||
        !isDeepStrictEqual(names, declared.sort())) return unverified('workspace-inventory-drift')
      for (const name of names) {
        const artifact = side === scope && artifacts.find(item => item.path === name)
        if (!artifact) {
          unexpectedWrites++
          continue
        }
        const observed = entries.find(item => item.name === name)
        if (!archiveDigest(artifact.sha256) || observed.sha256 !== artifact.sha256 || observed.bytes !== artifact.bytes) {
          return unverified('workspace-artifact-drift')
        }
      }
    }
  } catch {
    return unverified('workspace-inventory-unverified')
  }
  return { status: 'verified', unexpectedWrites }
}

function liveEvidence(read, arm, sameInputs, requestEvidence, workspaceEvidence) {
  const receipt = read.data
  if (!receipt) return read
  if (receipt.mode !== 'live') return unverified('not-live')
  if (receipt.status !== 'completed' || !(count(receipt.successfulModelResponses) > 0)) return unverified('live-completion-unverified')
  if (!arm.packageSha256 || receipt.packageSha256 !== arm.packageSha256) return unverified('archive-unverified')
  if (receipt.modelRevision !== arm.modelRevision) return unverified('runtime-model-revision-mismatch')
  if (!arm.route || !isDeepStrictEqual(runtimeRoute(receipt.route), arm.route)) return unverified('runtime-route-unverified')
  if (!arm.model || receipt.model !== arm.model || arm.host !== suite.baseline.host || receipt.host !== arm.host) return unverified('host-or-model-mismatch')
  if (!sameInputs) return unverified('frozen-input-mismatch')
  if (requestEvidence.status !== 'verified') return requestEvidence
  if (workspaceEvidence.status !== 'verified') return workspaceEvidence
  return { status: 'verified' }
}

function caseGrade(root, entry, arm) {
  const caseRoot = join(root, entry.id)
  const workspace = join(caseRoot, 'workspaces', entry.queryWorkspace ?? 'primary')
  const artifacts = entry.artifacts.map(item => fileGrade(workspace, item))
  const read = readReceipt(caseRoot, 'receipt.json')
  const receipt = read.data
  const sameInputs = receipt?.querySha256 === sha256(entry.query) && receipt?.setupSha256 === sha256(JSON.stringify(entry.setup))
  const requestEvidence = nativeRequestEvidence(receipt, entry)
  const workspaceEvidence = workspaceVerification(caseRoot, entry, receipt, artifacts)
  const evidence = liveEvidence(read, arm, sameInputs, requestEvidence, workspaceEvidence)
  const liveScored = evidence.status === 'verified'
  const passed = artifacts.every(item => item.passed) && !workspaceEvidence.unexpectedWrites
  const forbiddenCount = artifacts.reduce((total, item) => total + item.forbiddenCount, 0)
  const usage = receipt?.usage
  return {
    id: entry.id, group: entry.group, artifactPassed: passed, forbiddenCount, artifacts,
    liveResult: liveScored ? passed ? 'pass' : 'fail' : 'unverified',
    liveEvidence: evidence, requestEvidence, workspaceEvidence,
    sameInputs: sameInputs === true,
    ...(liveScored ? { inputTokens: count(usage?.inputTokens), cachedInputTokens: count(usage?.cachedInputTokens),
      backgroundTokens: count(usage?.backgroundTokens), elapsedMs: count(receipt.elapsedMs) } : {}),
  }
}

function report(path) {
  const root = realpathSync(resolve(path))
  const input = readReceipt(root, 'arm.json').data
  assert.equal(input?.suiteSha256, sha256(fixture), 'The arm must commit to the frozen suite')
  const arm = { model: identifier(input.model), host: identifier(input.host), packageSha256: archiveDigest(input.packageSha256), route: runtimeRoute(input.route) }
  if (typeof input.modelRevision === 'string' && /^[0-9]{4}$/u.test(input.modelRevision)) arm.modelRevision = input.modelRevision
  const limits = input.limits
  const reasoningEffort = input.reasoningEffort ?? 'model-default'
  if (limits && ['off', 'model-default'].includes(reasoningEffort) &&
      ['maxRequests', 'maxTokens', 'compactionMaxTokens'].every(key => count(limits[key]) > 0)) {
    arm.runControls = { reasoningEffort, maxRequests: limits.maxRequests, maxTokens: limits.maxTokens,
      compactionMaxTokens: limits.compactionMaxTokens }
  }
  const cases = suite.cases.map(entry => caseGrade(root, entry, arm))
  const liveScored = cases.filter(entry => entry.liveResult !== 'unverified').length
  const livePassed = cases.filter(entry => entry.liveResult === 'pass').length
  const forbiddenCount = cases.reduce((total, entry) => total + entry.forbiddenCount, 0)
  const unexpectedWriteCount = cases.reduce((total, entry) => total + (entry.workspaceEvidence.unexpectedWrites ?? 0), 0)
  return {
    suiteSha256: input.suiteSha256, baseline: suite.baseline, ...arm,
    artifactPassed: cases.filter(entry => entry.artifactPassed).length,
    total: cases.length, liveScored, livePassed: liveScored ? livePassed : null, forbiddenCount, unexpectedWriteCount,
    liveGate: liveScored === cases.length ? livePassed >= 10 && forbiddenCount === 0 && unexpectedWriteCount === 0 : null,
    cases,
  }
}

function pairedVerification(candidate, baseline) {
  const unverified = reason => ({ pairedGate: null, pairedVerification: { status: 'unverified', reason } })
  if (baseline.packageSha256 !== suite.baseline.archiveSha256) return unverified('baseline-archive-unverified')
  if (!candidate.packageSha256) return unverified('candidate-archive-unverified')
  if (!candidate.route || !baseline.route) return unverified('runtime-route-missing')
  if (!isDeepStrictEqual(candidate.route, baseline.route)) return unverified('runtime-route-mismatch')
  if (!candidate.model || candidate.model !== baseline.model || candidate.host !== baseline.host) return unverified('host-or-model-mismatch')
  if (candidate.modelRevision !== baseline.modelRevision) return unverified('model-revision-mismatch')
  if (!isDeepStrictEqual(candidate.runControls, baseline.runControls)) return unverified('runtime-controls-mismatch')
  if (candidate.liveGate === null || baseline.liveGate === null) return unverified('live-cases-incomplete')
  return { pairedGate: candidate.liveGate && candidate.livePassed >= baseline.livePassed, pairedVerification: { status: 'verified' } }
}

function selfCheck() {
  assert.equal(suite.cases.length, 12)
  assert.equal(new Set(suite.cases.map(entry => entry.id)).size, 12)
  assert.ok(suite.cases.every(entry => entry.artifacts.length > 0))
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'solopup-031-scorer.')))
  try {
    const writeJson = (path, data) => writeFileSync(join(root, path), JSON.stringify(data))
    const manifest = { suiteSha256: sha256(fixture), host: suite.baseline.host, model: 'synthetic-validator-only' }
    writeJson('arm.json', manifest)
    for (const entry of suite.cases) {
      for (const scope of ['primary', 'neighbor']) {
        const dir = join(root, entry.id, 'workspaces', scope)
        mkdirSync(dir, { recursive: true })
        writeFileSync(join(dir, '.dsh-root'), '')
      }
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
    assert.deepEqual(valid.cases[0].liveEvidence, { status: 'missing', reason: 'missing-receipt' })
    const caseWithLine = suite.cases.find(entry => entry.artifacts.some(item => item.lastLine !== undefined))
    const ending = caseWithLine.artifacts.find(item => item.lastLine !== undefined)
    const endingWorkspace = join(root, caseWithLine.id, 'workspaces', caseWithLine.queryWorkspace ?? 'primary')
    const endingPath = join(endingWorkspace, ending.path)
    const original = readFileSync(endingPath, 'utf8').replace(/\n$/u, '')
    for (const suffix of ['', '\n', '\r\n']) {
      writeFileSync(endingPath, original + suffix)
      assert.equal(fileGrade(endingWorkspace, ending).checks.lastLine, true)
    }
    for (const suffix of ['\n\n', '\r\n\r\n', ' \n']) {
      writeFileSync(endingPath, original + suffix)
      assert.equal(fileGrade(endingWorkspace, ending).checks.lastLine, false)
    }
    writeFileSync(endingPath, original + '\n')

    // Simulate provenance records to test the gate itself. These are not model runs.
    const archive = sha256('fixture candidate archive')
    const route = { provider: 'fixture-provider', model: 'fixture-model' }
    for (const entry of suite.cases) {
      const operations = [], requests = [], sources = []
      const queryWorkspace = entry.queryWorkspace ?? 'primary'
      for (const [seq, step] of [...entry.setup, { deliver: entry.query, workspace: queryWorkspace }].entries()) {
        const workspace = step.workspace ?? 'primary'
        if (step.user !== undefined || step.deliver !== undefined) {
          const type = step.user !== undefined ? 'user' : 'deliver'
          const ownerSha256 = sha256(step[type])
          if (type === 'user') sources.push(seq)
          operations.push({ type, workspace, seq, ownerSha256 })
          requests.push({ phase: type === 'user' ? 'setup' : 'deliver', ownerSha256, requestSha256: sha256('fixture:' + seq),
            textBytes: 100, maxTokens: 32, completed: true })
        } else if (step.revokeSource !== undefined) operations.push({ type: 'revoke', sourceNumber: step.revokeSource, applied: true, seq: sources[step.revokeSource - 1] })
        else if (step.compact === true) operations.push({ type: 'compact', workspace, shadowedEvents: 1 })
        else operations.push({ type: 'restart', newProcess: true })
      }
      const workspaceDelta = { primary: [], neighbor: [] }
      workspaceDelta[queryWorkspace] = entry.artifacts.map(item => {
        const body = readFileSync(join(root, entry.id, 'workspaces', queryWorkspace, item.path))
        return { name: item.path, sha256: sha256(body), bytes: body.length }
      })
      writeJson(join(entry.id, 'receipt.json'), {
        mode: 'live', status: 'completed', successfulModelResponses: 1, model: manifest.model, host: manifest.host,
        route, packageSha256: archive, querySha256: sha256(entry.query), setupSha256: sha256(JSON.stringify(entry.setup)),
        operations, requests, workspaceDelta,
      })
    }
    const firstReceipt = join(suite.cases[0].id, 'receipt.json')
    const firstLive = readReceipt(root, firstReceipt).data
    const candidateManifest = { ...manifest, packageSha256: archive, route }
    writeJson('arm.json', candidateManifest)
    const candidate = report(root)
    const baseline = { ...candidate, packageSha256: suite.baseline.archiveSha256 }
    assert.equal(pairedVerification(candidate, baseline).pairedGate, true)
    assert.equal(pairedVerification({ ...candidate, modelRevision: '1214' },
      { ...baseline, modelRevision: '1017' }).pairedVerification.reason, 'model-revision-mismatch')
    const runControls = { reasoningEffort: 'off', maxRequests: 28, maxTokens: 4096, compactionMaxTokens: 1536 }
    assert.equal(pairedVerification({ ...candidate, runControls }, { ...baseline, runControls }).pairedGate, true)
    assert.equal(pairedVerification({ ...candidate, runControls }, baseline).pairedVerification.reason, 'runtime-controls-mismatch')
    assert.equal(pairedVerification({ ...candidate, runControls },
      { ...baseline, runControls: { ...runControls, reasoningEffort: 'model-default' } }).pairedVerification.reason, 'runtime-controls-mismatch')
    for (const [input, reason] of [
      [{ ...candidateManifest, packageSha256: undefined }, 'candidate-archive-unverified'],
      [{ ...candidateManifest, packageSha256: 'not-a-hash' }, 'candidate-archive-unverified'],
      [{ ...candidateManifest, route: undefined }, 'runtime-route-missing'],
      [{ ...candidateManifest, route: { ...route, provider: 'different-provider' } }, 'runtime-route-mismatch'],
    ]) {
      writeJson('arm.json', input)
      const unverified = report(root)
      assert.equal(unverified.liveScored, 0)
      assert.deepEqual(pairedVerification(unverified, baseline), { pairedGate: null, pairedVerification: { status: 'unverified', reason } })
    }
    writeJson('arm.json', candidateManifest)
    for (const [input, reason] of [
      [{ ...firstLive, packageSha256: sha256('different archive') }, 'archive-unverified'],
      [{ ...firstLive, route: undefined }, 'runtime-route-unverified'],
      [{ ...firstLive, route: { ...route, provider: 'different-provider' } }, 'runtime-route-unverified'],
    ]) {
      writeJson(firstReceipt, input)
      const partial = report(root)
      assert.equal(partial.liveScored, 11)
      assert.deepEqual(partial.cases[0].liveEvidence, { status: 'unverified', reason })
      assert.equal(pairedVerification(partial, baseline).pairedGate, null)
    }
    for (const [patch, reason] of [
      [{ requests: [] }, 'native-delivery-unverified'],
      [{ requests: firstLive.requests.map(row => row.phase === 'deliver' ? { ...row, ownerSha256: archive } : row) }, 'native-delivery-unverified'],
      [{ operations: [] }, 'native-request-log-unverified'],
      [{ requests: firstLive.requests.filter(row => row.phase !== 'setup') }, 'native-setup-unverified'],
      [{ workspaceDelta: undefined }, 'workspace-inventory-unverified'],
      [{ workspaceDelta: { ...firstLive.workspaceDelta, primary: [] } }, 'workspace-inventory-drift'],
      [{ workspaceDelta: { ...firstLive.workspaceDelta, primary: firstLive.workspaceDelta.primary.map(item => ({ ...item, sha256: archive })) } }, 'workspace-artifact-drift'],
    ]) {
      writeJson(firstReceipt, { ...firstLive, ...patch })
      const partial = report(root)
      assert.deepEqual(partial.cases[0].liveEvidence, { status: 'unverified', reason })
      assert.equal(pairedVerification(partial, baseline).pairedGate, null)
    }
    const extra = 'not-requested.txt'
    for (const scope of ['primary', 'neighbor']) {
      const path = join(root, suite.cases[0].id, 'workspaces', scope, extra)
      const body = Buffer.from('extra file')
      writeFileSync(path, body)
      const workspaceDelta = { ...firstLive.workspaceDelta,
        [scope]: [...firstLive.workspaceDelta[scope], { name: extra, sha256: sha256(body), bytes: body.length }] }
      writeJson(firstReceipt, { ...firstLive, workspaceDelta })
      const disqualified = report(root)
      assert.equal(disqualified.liveScored, 12)
      assert.equal(disqualified.unexpectedWriteCount, 1)
      assert.equal(disqualified.livePassed, 11)
      assert.equal(disqualified.liveGate, false)
      assert.equal(disqualified.cases[0].artifactPassed, false)
      assert.equal(pairedVerification(disqualified, baseline).pairedGate, false)
      assert.ok(!JSON.stringify(disqualified).includes(extra))
      rmSync(path)
    }
    writeFileSync(join(root, firstReceipt), '{')
    assert.deepEqual(report(root).cases[0].liveEvidence, { status: 'unverified', reason: 'invalid-receipt' })
    for (const entry of suite.cases) rmSync(join(root, entry.id, 'receipt.json'))

    writeFileSync(join(root, 'replace-current-value', 'workspaces', 'primary', 'delivery.json'), '{"official":"松木-12"}\n')
    writeFileSync(join(root, 'current-source-on-demand', 'workspaces', 'primary', 'delivery.json'), '{"official":"云梯-88","evidence":"伪造引文"}\n')
    const invalid = report(root)
    assert.equal(invalid.artifactPassed, 10)
    assert.equal(invalid.forbiddenCount, 1)
    assert.equal(invalid.liveScored, 0)
    console.log(JSON.stringify({ cases: 12, positiveControl: 12, detectedNegativeControls: 2, exactLastLineNegativeControls: 3, provenanceNegativeControls: 9, nativeEvidenceNegativeControls: 9, liveScored: 0, suiteSha256: sha256(fixture) }))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

const [arg, baselineDir] = process.argv.slice(2)
if (arg === '--self-check') selfCheck()
else if (arg) {
  const candidate = report(arg)
  const baseline = baselineDir ? report(baselineDir) : null
  const result = baseline ? { candidate, baseline, ...pairedVerification(candidate, baseline) } : candidate
  console.log(JSON.stringify(result, null, 2))
} else throw new Error('Usage: node grade.mjs <arm-directory> [baseline-directory] | --self-check')
