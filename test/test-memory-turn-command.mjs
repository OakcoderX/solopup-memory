import test from 'node:test'
import assert from 'node:assert/strict'
import { createCompanionSessionPause, installMemoryTurnCommand } from '../memory-turn-command.mjs'

function mounted(receiptFor, options) {
  let definition
  const service = { register(value) { definition = value } }
  const ctx = { get: name => name === 'commands' ? service : undefined }
  assert.equal(installMemoryTurnCommand(ctx, receiptFor, options), true)
  assert.equal(definition.name, 'memory-turn')
  assert.equal(definition.recordInput, false)
  assert.notEqual(definition.input.attachments, true)
  return definition.handler
}

test('command uses only receiving session and drops every private receipt field', () => {
  const calls = []
  const session = { id: 'scope-secret-session' }
  const run = mounted((...args) => {
    calls.push(args)
    return {
      status: 'sent',
      contextBytes: 919283,
      sha256: 'digest-secret',
      entries: [
        { kind: 'rule', scope: 'project', recordId: 'row-secret', text: 'private-origin-clause' },
        { kind: 'rule', scope: 'project', recordId: 'second-secret' },
        { kind: 'companion', scope: 'shared', text: 'companion-private-secret' },
        { kind: 'working', scope: 'private-unrecognized-scope' },
      ],
      reasons: { companion: 'selected', extra: 'unrecognized-private-reason' },
    }
  })
  const result = run({ agent: { session }, rawInput: ' previous' })
  assert.deepEqual(calls, [[session, 'previous']])
  assert.deepEqual(result, { kind: 'success', text: '已核对原生请求，包含 4 条记忆。\n范围包括本项目、共享接话。\n有相关接话背景。' })
  run({ agent: { session }, rawInput: 'current' })
  run({ agent: { session }, rawInput: '' })
  assert.deepEqual(calls, [[session, 'previous'], [session, 'current'], [session, undefined]])
})

test('command reports a verified zero-entry request using a fixed reason', () => {
  const run = mounted(() => ({ status: 'sent', reasons: { companion: 'no-related' }, entries: [] }))
  const result = run({ agent: { session: { id: 'sample' } }, rawInput: '' })
  assert.deepEqual(result, { kind: 'success', text: '已核对原生请求，包含 0 条记忆。\n可见范围内没有相关的接话背景。' })
})

test('command rechecks authorization on each invocation and never echoes unavailable details', () => {
  const session = { id: 'sample' }
  let able = true, calls = 0
  const run = mounted(() => {
    calls++
    if (able) return { status: 'sent', entries: [{ scope: 'project' }] }
    throw Error('private-origin-error')
  })
  assert.match(run({ agent: { session }, rawInput: '' }).text, /本项目/)
  able = false
  assert.deepEqual(run({ agent: { session }, rawInput: '' }), { kind: 'success', text: '当前暂无可核对的发送回执。' })
  assert.equal(calls, 2)
})

test('unsupported sessions, invalid input and cancellation never reach receipt lookup', () => {
  const run = mounted(() => { assert.fail('ineligible read') })
  const agent = { session: { id: 'ordinary' } }
  const read = run({ agent: { session: { id: 'child', header: { parentSession: 'root' } } }, rawInput: '' })
  assert.deepEqual(read, { kind: 'success', text: '当前暂无可核对的发送回执。' })
  assert.deepEqual(run({ agent: undefined, rawInput: '' }), read)
  assert.deepEqual(run({ agent, rawInput: 'project private-query' }), { kind: 'error', text: '用法 /memory-turn [current | previous]' })
  assert.deepEqual(run({ agent, rawInput: '', signal: AbortSignal.abort('inactive-secret') }), { kind: 'error', text: '已取消记忆命令。' })
})

test('older hosts or an optional command name collision leave the rest of the plugin usable', () => {
  assert.equal(installMemoryTurnCommand({}, () => {}), false)
  assert.equal(installMemoryTurnCommand({ commands: { register() { throw Error('collision') } } }, () => {}), false)
})

test('command surfaces adapter-observed duplicate packets as a count without including a digest or byte size', () => {
  const run = mounted(() => ({ status: 'sent', entries: [], copies: 2, requestContextBytes: 84561, sha256: 'digest' }))
  const result = run({ agent: { session: { id: 'sample' } }, rawInput: '' })
  assert.equal(result.text, '已核对原生请求，包含 0 条记忆。\n宿主请求包含 2 份此记忆段。')
})

test('pause and resume are scoped to the receiving session and fixed authorization result', () => {
  const primary = { id: 'synthetic-primary' }, other = { id: primary.id }
  const scope = 'private-canonical-path'
  const companionPause = createCompanionSessionPause()
  const lookups = []
  const run = mounted(() => { assert.fail('control must not access the receipt') }, {
    companionPause,
    companionScopeFor(session) { lookups.push(session); return scope },
  })
  const agent = { session: primary }
  const start = run({ agent, rawInput: ' pause ' })
  assert.deepEqual(start, { kind: 'success', text: '本会话已暂停自动接话，项目约定继续生效。' })
  assert.equal(companionPause.isPaused(primary, scope), true)
  assert.equal(companionPause.isPaused(other, scope), false)
  assert.deepEqual(run({ agent, rawInput: 'resume' }), { kind: 'success', text: '本会话已恢复自动接话。' })
  assert.equal(companionPause.isPaused(primary, scope), false)
  assert.deepEqual(lookups, [primary, primary])
})

test('changing workspace or disposing a session clears the temporary pause', () => {
  const session = { id: 'synthetic-session' }
  const companionPause = createCompanionSessionPause()
  assert.equal(companionPause.setPaused(session, 'workspace-a', true), true)
  assert.equal(companionPause.isPaused(session, 'workspace-a'), true)
  assert.equal(companionPause.isPaused(session, 'workspace-b'), false)
  assert.equal(companionPause.isPaused(session, 'workspace-a'), false)
  assert.equal(companionPause.setPaused(session, 'workspace-b', true), true)
  companionPause.clear(session)
  assert.equal(companionPause.isPaused(session, 'workspace-b'), false)
})

test('invalid pause, ineligible session, stale authorization, and cancellation disclose no workspace details', () => {
  const session = { id: 'workspace-member' }
  const agent = { session }
  const companionPause = createCompanionSessionPause()
  const controller = new AbortController()
  let mode = 'deny', readCount = 0
  const run = mounted(() => undefined, { companionPause, companionScopeFor() {
    readCount++
    if (mode === 'throw') throw Error('private-policy-path')
    if (mode === 'cancel') { controller.abort('private-cancellation-reason'); return 'workspace-a' }
  } })
  assert.equal(companionPause.setPaused(session, undefined, true), false)
  const deny = { kind: 'error', text: '当前无法更改自动接话设置。' }
  assert.deepEqual(run({ agent: { session: { id: 'child', header: { delegationDepth: 1 } } }, rawInput: 'pause' }), deny)
  assert.equal(readCount, 0)
  assert.deepEqual(run({ agent, rawInput: 'pause private-other-workspace' }), { kind: 'error', text: '用法 /memory-turn [current | previous | pause | resume]' })
  assert.equal(readCount, 0)
  assert.deepEqual(run({ agent, rawInput: 'pause' }), deny)
  mode = 'throw'
  assert.deepEqual(run({ agent, rawInput: 'pause' }), deny)
  mode = 'cancel'
  assert.deepEqual(run({ agent, rawInput: 'pause', signal: controller.signal }), { kind: 'error', text: '已取消记忆命令。' })
  assert.equal(companionPause.isPaused(session, 'workspace-a'), false)
})
