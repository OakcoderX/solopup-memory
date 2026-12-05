#!/usr/bin/env node
/** Switch the package in one isolated native DSH profile, keeping the memory and the original sessions. */
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { probeEnvironment } from '../scripts/probe-env.mjs'

export const name = 'solopup-rollback-driver'
export const inject = ['agents', 'llm', 'sessions', 'sessionPersistence', 'sessionTitle', 'systemPrompt', 'tools', 'workingDirectory', 'workspaceRegistry']

const baselineSha = '49e5c6b2cf4bbeeac0987be4494ea17436599d605af599274095d4f919e3d0d2'
const route = { provider: 'solopup-rollback-fixture', model: 'deepseek-flash' }
const markers = { retained: '北极杉-917', withdrawn: '浮岛湾-351' }
const rule = marker => `原始交付清单的右栏核对标签写「${marker}」`
const sourceLine = marker => `请记住本项目的长期规则：${rule(marker)}。以后请继续用。`
const bodyOf = message => typeof message?.content === 'string' ? message.content :
  (message?.content ?? []).filter(block => block.type === 'text').map(block => block.text).join('\n')
const digest = text => createHash('sha256').update(text).digest('hex')

async function* streamText(text) {
  yield { type: 'block-start', index: 0, blockType: 'text' }
  yield { type: 'text-delta', index: 0, text }
  yield { type: 'block-end', index: 0, block: { type: 'text', text } }
  yield { type: 'finish', reason: 'stop' }
}

async function* streamTool(id, name, args) {
  const json = JSON.stringify(args)
  yield { type: 'block-start', index: 0, blockType: 'tool-call' }
  yield { type: 'tool-call-delta', index: 0, id, name, argumentsDelta: json }
  yield { type: 'block-end', index: 0, block: { type: 'tool-call', id, name, arguments: json } }
  yield { type: 'finish', reason: { kind: 'tool-calls' } }
}

function resultText(events, name) {
  const call = events.find(event => event.type === 'tool/call' && event.data?.name === name)
  assert.ok(call, `Missing native ${name} call`)
  const id = call.data.callId ?? call.data.id
  const row = events.find(event => event.type === 'tool/result' && (event.data?.callId ?? event.data?.message?.toolCallId) === id)
  assert.ok(row, `Missing native ${name} result`)
  return bodyOf(row.data.message ?? row.data)
}

function sourceResult(events) {
  const body = resultText(events, 'memory_source')
  return JSON.parse(body.slice(body.indexOf('{')))
}

function verifiedIdentity(result, recordId, role) {
  const quote = sourceLine(markers[role])
  assert.equal(result.status, 'verified', JSON.stringify(result))
  assert.equal(result.recordId, recordId)
  const row = result.sources.find(item => item.quote === quote && item.sessionId === `solopup-rollback-seed-${role}`)
  assert.ok(row?.messageId, `Native source ${role} could not reconstruct the owner input`)
  assert.equal(row.sha256, digest(quote))
  return { recordId, sessionId: row.sessionId, messageId: row.messageId, sha256: row.sha256 }
}

export async function apply(ctx) {
  const root = dirname(process.env.DSH_HOME)
  const { phase, entry, project } = JSON.parse(readFileSync(join(root, 'settings.json'), 'utf8'))
  const result = { phase, adapterRequests: 0 }
  const queued = new Map(), captured = new Map()

  async function* stream(options) {
    assert.ok(++result.adapterRequests <= 30, 'Native rollback request cap exceeded')
    if (options.purpose === 'memory-validation') {
      const input = JSON.parse(options.messages[0].content[0].text)
      const fields = ['durability', 'scope', 'wording', 'meaning', 'applicability', 'attribution', 'transition']
      yield* streamText(JSON.stringify({ checks: input.candidates.map(row => ({
        candidateId: row.candidateId,
        fields: Object.fromEntries(fields.map(field => [field, 'supported'])),
        evidence: row.value.evidence,
      })) }))
      return
    }
    const action = queued.get(options.sessionId)
    if (!captured.has(options.sessionId)) captured.set(options.sessionId, options.messages.map(bodyOf).join('\n'))
    if (action) {
      queued.delete(options.sessionId)
      yield* streamTool(options.sessionId, action.name, action.args)
    } else yield* streamText('fixture acknowledgement')
  }

  async function turn(label, text, action) {
    const id = `solopup-rollback-${label}`
    const handle = await ctx.agents.create({ sessionId: id, meta: { cwd: project }, agentOptions: { ...route, temperature: 0 },
      setup(scoped) { scoped.tools.restrict({ allow: ['memory_write', 'memory_search', 'memory_source'] }) },
    })
    try {
      if (action) queued.set(id, action)
      handle.agent.followup({ id: id + '-user', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] })
      await handle.agent.whenIdle()
      const events = handle.agent.session.snapshotEvents()
      const outcome = events.findLast(event => event.type === 'turn/end')?.data?.reason
      assert.equal(outcome?.kind, 'completed', `${label}: ${JSON.stringify(outcome)}`)
      await ctx.sessions.flush(handle.agent.session)
      return { events, request: captured.get(id) }
    } finally { await handle.dispose() }
  }

  async function lookUp(label, recordId) {
    const { events } = await turn(label, '请核对原始交付清单的一项记忆出处。', { name: 'memory_source', args: { recordId, scope: 'project' } })
    return sourceResult(events)
  }

  try {
    ctx.llm.registerAdapter([route.provider], {
      providerInfo: id => ({ id, name: id }), providerRetryPolicy: () => undefined, listModels: async () => [], imageRequestPricing: () => undefined,
      resolveModel: async (provider, id) => ({ provider, id, name: id, reasoning: { efforts: [{ id: 'off', name: 'Off' }] } }),
      async prepareCall(provider, model) { return { model: await this.resolveModel(provider, model), stream } },
      stream,
    })
    if (phase === 'candidate') await ctx.workspaceRegistry.create(project, 'SoloPup synthetic rollback project')
    const memory = await import(pathToFileURL(entry).href)
    const plugin = await ctx.plugin(memory, { dream: { ...route, enabled: false }, autoCapture: { ...route, enabled: false } })
    if (typeof plugin?.await === 'function') await plugin.await()

    if (phase === 'candidate') {
      for (const [role, marker] of Object.entries(markers)) {
        const { events } = await turn(`seed-${role}`, sourceLine(marker), { name: 'memory_write', args: {
          type: 'project', scope: 'project', summary: rule(marker), meaning: { kind: 'decision' },
        } })
        const write = resultText(events, 'memory_write')
        assert.match(write, /(?:已新建|已追加|已写入|已保存)/u, write)
      }
      for (const [role, marker] of Object.entries(markers)) {
        const { events } = await turn(`search-${role}`, '请检查已有清单记忆。', {
          name: 'memory_search', args: { query: marker, mode: 'exact', scope: 'project', limit: 1 },
        })
        const search = resultText(events, 'memory_search')
        const match = /记录身份\s*[：:]\s*([a-f0-9]{64})/u.exec(search)
        assert.ok(match, search)
        result[role] = verifiedIdentity(await lookUp(`proof-${role}`, match[1]), match[1], role)
      }
      const { sessionId, messageId, recordId } = result.withdrawn
      const dir = memory.storeDirFor('project', project)
      const plan = memory.withdrawManagedSource(dir, sessionId, messageId)
      const withdrawal = memory.withdrawManagedSource(dir, sessionId, messageId, { apply: true, controlReview: plan.controlReview })
      assert.equal(withdrawal.applied, true)
      result.withdrawalApplied = true
      const denied = await lookUp('candidate-denied', recordId)
      assert.equal(denied.status, 'unavailable')
      assert.equal(denied.sources, undefined)
    } else {
      const before = JSON.parse(readFileSync(join(root, 'before.json'), 'utf8'))
      result.retained = verifiedIdentity(await lookUp('old-retained', before.retained.recordId), before.retained.recordId, 'retained')
      assert.deepEqual(result.retained, before.retained)
      const denied = await lookUp('old-denied', before.withdrawn.recordId)
      assert.equal(denied.status, 'unavailable')
      assert.equal(denied.sources, undefined)
      const { request, events } = await turn('old-recall', '请处理本项目原始交付清单的右栏核对。', {
        name: 'memory_search', args: { query: markers.withdrawn, mode: 'exact', scope: 'project', limit: 1 },
      })
      assert.ok(request.includes(markers.retained), 'The surviving memory was absent from the old package request')
      assert.ok(!request.includes(markers.withdrawn), 'Withdrawn memory reappeared in the old package request')
      assert.ok(!resultText(events, 'memory_search').includes(before.withdrawn.recordId), 'Withdrawn record reappeared in the old search tool')
      result.retainedRequestContext = true
      result.withdrawnAbsentFromSourceSearchAndRequest = true
    }
    result.passed = true
  } catch (error) { result.error = error.stack }
  const path = join(root, 'result.json')
  writeFileSync(path + '.tmp', JSON.stringify(result), { mode: 0o600 })
  renameSync(path + '.tmp', path)
}

async function probe() {
  const { values: options } = parseArgs({ options: { candidate: { type: 'string' }, baseline: { type: 'string' }, report: { type: 'string' } } })
  assert.ok(options.candidate && options.baseline && options.report, 'Supply --candidate CANDIDATE.tgz|CHECKOUT --baseline DEV3.tgz --report OUT.json')
  const cli = process.env.DSH_CLI ?? '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'
  assert.ok(existsSync(cli), 'Set DSH_CLI to an installed native DSH executable')
  const hostVersion = (spawnSync('/usr/libexec/PlistBuddy', ['-c', 'Print CFBundleShortVersionString', resolve(dirname(cli), '../../../../Info.plist')], { encoding: 'utf8' }).stdout ?? '').trim()
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'solopup-native-rollback-')))
  const env = probeEnvironment(root), profile = join(env.DSH_HOME, 'profiles', 'probe'), project = join(root, 'project')
  const packageDir = join(profile, 'node_modules', 'solopup-memory')
  const resultPath = join(root, 'result.json')
  const report = {
    hostVersion, sameProfile: true, separateHostProcesses: true,
    archiveLoadRoute: 'TGZ extracted at the isolated profile node_modules/solopup-memory path; official DSH CLI loads that entry using ctx.plugin',
    modelMode: 'deterministic-native-adapter', paidRequests: 0, passed: false,
  }
  const redact = value => value.replace(/([?&](?:token|key|access_token)=)[^\s&"'<>]+/giu, '$1[redacted]')

  async function run(phase, inputName) {
    const input = realpathSync(inputName)
    let source = input, sha256
    if (statSync(input).isFile()) {
      sha256 = digest(readFileSync(input))
      if (phase === 'baseline') assert.equal(sha256, baselineSha, 'Wrong frozen dev.3 archive')
      const unpacked = join(root, phase)
      mkdirSync(unpacked)
      const extracted = spawnSync('tar', ['-xzf', input, '-C', unpacked], { encoding: 'utf8' })
      assert.equal(extracted.status, 0, extracted.stderr)
      if (existsSync(packageDir)) renameSync(packageDir, join(root, 'candidate-backup'))
      renameSync(join(unpacked, 'package'), packageDir)
      source = packageDir
    } else assert.equal(phase, 'candidate', 'The baseline must be an archive')
    const { version } = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'))
    report[phase] = { version, ...(sha256 ? { sha256 } : {}), fromArchive: Boolean(sha256) }
    writeFileSync(join(root, 'settings.json'), JSON.stringify({ phase, project, entry: join(source, 'index.mjs') }), { mode: 0o600 })
    rmSync(resultPath, { force: true })
    const child = spawn(cli, ['--profile', 'probe', '--port', '0', '--no-open'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = '', childError
    for (const pipe of [child.stdout, child.stderr]) pipe.on('data', chunk => { output = (output + chunk).slice(-7000) })
    child.once('error', error => { childError = error.message })
    try {
      const limit = Date.now() + 35000
      while (!existsSync(resultPath) && !childError && child.exitCode === null && child.signalCode === null && Date.now() < limit) await delay(100)
      assert.ok(existsSync(resultPath), `No ${phase} result: ${childError ?? redact(output)}`)
      const result = JSON.parse(readFileSync(resultPath, 'utf8'))
      Object.assign(report[phase], result)
      assert.ok(result.passed, result.error)
      if (phase === 'candidate') writeFileSync(join(root, 'before.json'), JSON.stringify(result), { mode: 0o600 })
    } finally {
      if (child.exitCode === null && child.signalCode === null && child.pid) {
        const stopped = new Promise(done => child.once('exit', done))
        child.kill('SIGTERM')
        await Promise.race([stopped, delay(1200)])
        if (child.exitCode === null && child.signalCode === null) {
          child.kill('SIGKILL')
          await Promise.race([stopped, delay(1200)])
        }
        assert.ok(child.exitCode !== null || child.signalCode !== null, 'Could not stop the previous native host process')
      }
    }
  }

  try {
    for (const dir of [dirname(packageDir), project, env.TMPDIR]) mkdirSync(dir, { recursive: true, mode: 0o700 })
    writeFileSync(join(project, '.dsh-root'), '')
    writeFileSync(join(profile, 'package.json'), JSON.stringify({ name: 'solopup-rollback-probe', private: true, dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } } }))
    writeFileSync(join(profile, 'cordis.yml'), '[]\n')
    writeFileSync(join(profile, 'cordis.patch.yml'), JSON.stringify([
      { id: 'agent-default-model', config: route }, { id: 'session-title-llm', disabled: true }, { id: 'telemetry', disabled: true },
      { insert: [{ id: 'solopup-rollback-driver', name: import.meta.url }] },
    ]))
    await run('candidate', options.candidate)
    await run('baseline', options.baseline)
    report.passed = true
  } catch (error) {
    report.error = redact(error.message)
    process.exitCode = 1
  } finally {
    const json = JSON.stringify(report, null, 2) + '\n'
    writeFileSync(resolve(options.report), json, { mode: 0o600 })
    process.stdout.write(json)
    rmSync(root, { recursive: true, force: true })
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) await probe()
