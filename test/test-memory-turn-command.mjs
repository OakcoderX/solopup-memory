import test from 'node:test'
import assert from 'node:assert/strict'
import { installMemoryTurnCommand } from '../memory-turn-command.mjs'

function mounted(receiptFor) {
  let definition
  const service = { register(value) { definition = value } }
  const ctx = { get: name => name === 'commands' ? service : undefined }
  assert.equal(installMemoryTurnCommand(ctx, receiptFor), true)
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
  assert.deepEqual(run({ agent, rawInput: '', signal: AbortSignal.abort('inactive-secret') }), { kind: 'error', text: '已取消查看发送回执。' })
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
