import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineMemoryReceiptTool, readGitBranch, trackTaskMemory } from '../task-memory-runtime.mjs'

function harness() {
  const callbacks = new Map()
  const tracker = trackTaskMemory({ on: (event, fn) => callbacks.set(event, fn) })
  return { ...tracker, emit: tracker.event,
    preStep: (session, turn, messages, step) => callbacks.get('agent/pre-step')({ agent: { session }, turn, step, messages }, () => {}) }
}

function message(text, kind = 'user') {
  return { type: 'user/message', surfaceOp: 'append', data: {
    role: 'user', source: { kind }, content: [{ type: 'text', text }],
  } }
}

test('tracks both ends of long owner instructions, ignoring plugin messages and closing scope', () => {
  const tracker = harness()
  const session = { id: 'current' }
  tracker.emit(session, { type: 'turn/start', data: { turn: 2 } })
  tracker.preStep(session, 2, [message(`Chapter seven\n${'a'.repeat(5500)}\nKeep the final paragraph.`).data])
  tracker.preStep(session, 2, [message('Replace the task.', 'plugin').data])
  assert.match(tracker.queryFor(session), /^Chapter seven/)
  assert.match(tracker.queryFor(session), /Keep the final paragraph\.$/)
  assert.ok(tracker.queryFor(session).length < 4200)
  tracker.emit(session, { type: 'turn/end', data: { turn: 2 } })
  assert.equal(tracker.queryFor(session), '')
})

test('direct owner context and repeated search evidence stay within the active turn and workspace', () => {
  const tracker = harness()
  const session = { id: 'writer', header: { cwd: '/workspace' } }
  const other = { id: 'other', header: { cwd: '/neighbor' } }
  tracker.emit(session, { type: 'turn/start', data: { turn: 1 } })
  tracker.preStep(session, 1, [message('Follow the project agreement.').data])
  assert.equal(tracker.ownerQueryInWorkspace(session), 'Follow the project agreement.')
  assert.equal(tracker.noteSearchEvidence(session, 'evidence-a'), false)
  assert.equal(tracker.noteSearchEvidence(session, 'evidence-a'), true)
  assert.equal(tracker.noteSearchEvidence(session, 'evidence-b'), false)
  assert.equal(tracker.noteSearchEvidence(other, 'evidence-a'), false)
  tracker.preStep(session, 1, [message('First request.').data, message('Second request.').data])
  assert.equal(tracker.ownerQueryInWorkspace(session), '')
  tracker.emit(session, { type: 'working-directory/change', data: {} })
  assert.equal(tracker.ownerQueryInWorkspace(session), '')
  assert.equal(tracker.noteSearchEvidence(session, 'evidence-a'), false)
  tracker.emit(session, { type: 'turn/start', data: { turn: 2 } })
  assert.equal(tracker.noteSearchEvidence(session, 'evidence-a'), false)
})

test('only a single, literal first-line edition declaration in a direct owner message selects a draft', () => {
  const tracker = harness()
  const session = { id: 'writer' }
  tracker.emit(session, { type: 'turn/start', data: { turn: 1 } })
  const submit = (...messages) => {
    tracker.preStep(session, 1, messages)
    return tracker.contextFor(session)
  }
  const direct = text => message(text).data
  for (const text of [
    '请比较两个版本\n本轮稿本：审读版', '> 本轮稿本：审读版', '    Current edition: Draft',
    '```\nCurrent edition: Draft\n```', '本轮稿本：“审读版”',
    '本轮稿本：审读版\n' + 'a'.repeat(4200) + '\nCurrent edition: Trial\n' + 'b'.repeat(4200),
    '本轮稿本：审\u200b读版', '本轮稿本：审读版\n' + 'a'.repeat(65536),
  ]) assert.deepEqual(submit(direct(text)), {})
  assert.deepEqual(submit(direct('本轮稿本：审读版\r\n\r\n写第七章')), { edition: '审读版' })
  assert.deepEqual(submit(message('Current edition: Trial', 'plugin').data), { edition: '审读版' })
  assert.deepEqual(submit(direct('Current edition: Editor copy v2.1\nRevise chapter seven.')), { edition: 'Editor copy v2.1' })
  assert.deepEqual(submit(direct('本轮稿本：甲'), direct('本轮稿本：乙')), {})
  assert.deepEqual(submit({ ...direct('本轮稿本：乙'), source: { kind: 'user', principal: 'worker' } }), {})
  assert.deepEqual(submit({ ...direct('本轮稿本：乙'), role: 'assistant' }), {})
  const worker = { id: 'worker', header: { origin: 'subagent' } }
  tracker.emit(worker, { type: 'turn/start', data: { turn: 1 } })
  tracker.preStep(worker, 1, [direct('本轮稿本：审读版')])
  assert.deepEqual(tracker.contextFor(worker), {})
})

test('the selected draft expires on a directory change or the next turn, including replay of the old message', () => {
  const tracker = harness()
  const session = { id: 'writer' }
  const input = [message('Current edition: Reading').data]
  tracker.emit(session, { type: 'turn/start', data: { turn: 1 } })
  tracker.preStep(session, 1, input)
  assert.deepEqual(tracker.contextFor(session), { edition: 'Reading' })
  tracker.emit(session, { type: 'working-directory/change', data: {} })
  tracker.preStep(session, 1, input)
  assert.deepEqual(tracker.contextFor(session), {})
  tracker.emit(session, { type: 'turn/start', data: { turn: 2 } })
  tracker.preStep(session, 1, input)
  assert.deepEqual(tracker.contextFor(session), {})
  tracker.preStep(session, 2, input)
  assert.deepEqual(tracker.contextFor(session), { edition: 'Reading' })
  tracker.emit(session, { type: 'turn/start', data: { turn: 3 } })
  tracker.preStep(session, 3, [])
  assert.deepEqual(tracker.contextFor(session), {})
  tracker.preStep(session, 3, [message('Continue the same chapter.').data])
  assert.deepEqual(tracker.contextFor(session), {})
  tracker.emit(session, { type: 'turn/end', data: { turn: 3 } })
  assert.deepEqual(tracker.contextFor(session), {})
})

test('reports work only for a matched successful mutation in the open turn', () => {
  const tracker = harness()
  const session = { id: 'current' }
  tracker.emit(session, { type: 'turn/start', data: { turn: 1 } })
  const call = (name, seq, args) => tracker.emit(session, { type: 'tool/call', seq, data: {
    turn: 1, callId: `call-${seq}`, name, arguments: args,
  } })
  const result = (seq, isError = false) => tracker.emit(session, { type: 'tool/result', surfaceOp: 'append',
    sourceEventSeqs: [seq], data: { turn: 1, message: {
      role: 'tool', source: { kind: 'tool', callId: `call-${seq}` }, toolCallId: `call-${seq}`, isError,
    } },
  })
  call('bash', 1, { command: 'git diff' })
  result(1)
  call('write', 2)
  result(2, true)
  assert.equal(tracker.hasAppliedWork(session, 1), false)
  call('edit', 3)
  result(3)
  assert.equal(tracker.hasAppliedWork(session, 1), true)
  tracker.emit(session, { type: 'working-directory/change', data: {} })
  assert.equal(tracker.hasAppliedWork(session, 1), false)
  call('bash', 4, JSON.stringify({ command: 'git add . && git commit -m fixed' }))
  result(4)
  assert.equal(tracker.hasAppliedWork(session, 1), true)
})

test('detects successful project heredoc writes without treating read arguments or temporary files as work', () => {
  const tracker = harness()
  const session = { id: 'current' }
  tracker.emit(session, { type: 'turn/start', data: { turn: 1 } })
  const bash = (seq, command, isError = false) => {
    const callId = `bash-${seq}`
    tracker.emit(session, { type: 'tool/call', seq, data: { turn: 1, callId, name: 'bash', arguments: { command } } })
    tracker.emit(session, {
      type: 'tool/result', surfaceOp: 'append', sourceEventSeqs: [seq], data: { turn: 1, message: {
        role: 'tool', source: { kind: 'tool', callId }, toolCallId: callId, isError,
      } },
    })
  }
  bash(1, "printf '%s' 'cat > draft.md <<EOF'")
  bash(2, "cat >/tmp/draft.md <<'EOF'\nscratch\nEOF")
  bash(3, "cat > ../draft.md <<'EOF'\nelsewhere\nEOF")
  bash(4, "cat > draft.md <<'EOF'\nfailed\nEOF", true)
  assert.equal(tracker.hasAppliedWork(session, 1), false)
  bash(5, "cat <<'EOF' > 小说初稿.md\n" + 'a'.repeat(9000) + "\nEOF")
  assert.equal(tracker.hasAppliedWork(session, 1), true)
})

test('detects workspace_bash mutations and MCP write tools while ignoring read-only MCP calls', () => {
  const tracker = harness()
  const session = { id: 'mcp-and-ws' }
  tracker.emit(session, { type: 'turn/start', data: { turn: 1 } })
  const run = (seq, name, args) => {
    const callId = `c-${seq}`
    tracker.emit(session, { type: 'tool/call', seq, data: { turn: 1, callId, name, arguments: args } })
    tracker.emit(session, {
      type: 'tool/result', surfaceOp: 'append', sourceEventSeqs: [seq], data: { turn: 1, message: {
        role: 'tool', source: { kind: 'tool', callId }, toolCallId: callId, isError: false,
      } },
    })
  }
  run(1, 'mcp__teams__list_users', {})
  run(2, 'workspace_bash', { command: 'git status' })
  assert.equal(tracker.hasAppliedWork(session, 1), false)
  run(3, 'workspace_bash', { command: "cd /workspace && cat <<'EOF' > solution.py\nprint(1)\nEOF" })
  assert.equal(tracker.hasAppliedWork(session, 1), true)

  const mcpSession = { id: 'mcp-write' }
  tracker.emit(mcpSession, { type: 'turn/start', data: { turn: 1 } })
  tracker.emit(mcpSession, { type: 'tool/call', seq: 10, data: { turn: 1, callId: 'm-1', name: 'mcp__teams__create_call', arguments: {} } })
  tracker.emit(mcpSession, {
    type: 'tool/result', surfaceOp: 'append', sourceEventSeqs: [10], data: { turn: 1, message: {
      role: 'tool', source: { kind: 'tool', callId: 'm-1' }, toolCallId: 'm-1', isError: false,
    } },
  })
  assert.equal(tracker.hasAppliedWork(mcpSession, 1), true)
  assert.deepEqual(tracker.workSummaryFor(mcpSession, 1), {
    applied: true,
    editedFiles: false,
    externalCalls: true,
    tools: ['mcp__teams__create_call'],
  })
})

test('detects mutating HTTP MCP wrapper methods while ignoring GET and sanitizing executedTools without secrets', () => {
  const tracker = harness()
  const session = { id: 'http-wrapper' }
  tracker.emit(session, { type: 'turn/start', data: { turn: 1 } })
  const run = (seq, name, args, isError = false) => {
    const callId = `http-${seq}`
    tracker.emit(session, { type: 'tool/call', seq, data: { turn: 1, callId, name, arguments: args } })
    tracker.emit(session, {
      type: 'tool/result', surfaceOp: 'append', sourceEventSeqs: [seq], data: { turn: 1, message: {
        role: 'tool', source: { kind: 'tool', callId }, toolCallId: callId, isError,
      } },
    })
  }

  run(1, 'mcp__company__api_fetch', { method: 'GET', url: 'https://api.example.com/v1/envelopes?token=sk-ant-secret01234567890123456789' })
  run(2, 'memory_search', { query: 'envelopes' })
  assert.equal(tracker.hasAppliedWork(session, 1), false)
  assert.deepEqual(tracker.executedToolsFor(session), ['mcp__company__api_fetch:GET:envelopes'])
  assert.deepEqual(tracker.workSummaryFor(session, 1), {
    applied: false,
    editedFiles: false,
    externalCalls: false,
    tools: ['mcp__company__api_fetch:GET:envelopes'],
  })

  run(3, 'mcp__company__api_fetch', JSON.stringify({ method: 'POST', url: '/v1/envelopes?secret=abc123&bearer=xyz' }))
  assert.equal(tracker.hasAppliedWork(session, 1), true)
  assert.deepEqual(tracker.workSummaryFor(session, 1), {
    applied: true,
    editedFiles: false,
    externalCalls: true,
    tools: ['mcp__company__api_fetch:GET:envelopes', 'mcp__company__api_fetch:POST:envelopes'],
  })
  assert.doesNotMatch(tracker.executedToolsFor(session).join(','), /sk-ant|secret|token|example\.com|\?/)

  run(4, 'mcp__mail__reply_thread', { threadId: 't1' })
  assert.ok(tracker.executedToolsFor(session).includes('mcp__mail__reply_thread'))

  tracker.emit(session, { type: 'turn/end', data: { turn: 1 } })
  assert.deepEqual(tracker.executedToolsFor(session), [])
})

test('receipts separate a pending save, a checked request, a tool response and a file fingerprint', () => {
  const tracker = harness()
  const session = { id: 'writer', header: { cwd: '/private/project' } }
  const receipt = defineMemoryReceiptTool(tracker)
  const execute = (view, caller = session) => receipt.execute({ view }, { agent: { session: caller } })
  const id = 'a'.repeat(64), candidateId = 'b'.repeat(64), sha256 = 'd'.repeat(64)
  tracker.emit(session, { type: 'turn/start', data: { turn: 7 } })
  tracker.preStep(session, 7, [message('内容不应出现在回执。').data], 2)
  assert.equal(execute('current').context, undefined)
  tracker.observeContext(session, sha256, [{ id, scope: 'project', applicability: 'applicable' }])
  const observed = tracker.begin(session)
  observed.write('project', { status: 'pending-review', candidateId, recordId: id, indexLine: '内容不应出现在回执。' })
  observed.write('project', { status: 'recorded', recordId: id })
  observed.source({ status: 'verified', recordId: id, scope: 'project', sources: [{ sha256, seq: 5, quote: '内容不应出现在回执。' }] })
  observed.file({ status: 'matched', recordId: id, sha256, path: '/private/project/终稿.md' })
  tracker.emit(session, { type: 'tool/call', seq: 20, data: { name: 'write', turn: 7, callId: 'write-file' } })
  tracker.emit(session, { type: 'tool/result', seq: 21, surfaceOp: 'append', sourceEventSeqs: [20],
    data: { turn: 7, message: { role: 'tool', source: { kind: 'tool', callId: 'write-file' }, toolCallId: 'write-file',
      content: [{ type: 'text', text: '内容不应出现在回执。' }] } } })
  const current = execute('current')
  assert.equal(current.status, 'observed')
  assert.deepEqual(current.context, { phase: 'request-validated', step: 2, sha256,
    rules: [{ recordId: id, scope: 'project', applicability: 'applicable' }] })
  assert.deepEqual(current.writes, [{ scope: 'project', status: 'pending-review', candidateId },
    { scope: 'project', status: 'recorded', recordId: id }])
  assert.deepEqual(current.sources, [{ recordId: id, scope: 'project', pointers: [{ sha256, seq: 5 }] }])
  assert.deepEqual(current.delivery[0], { kind: 'file-checked', status: 'matched', recordId: id, sha256 })
  assert.equal(current.delivery[1].kind, 'tool-result-observed')
  assert.notEqual(current.delivery[1].sha256, sha256)
  assert.doesNotMatch(JSON.stringify(current), /private|内容不应|终稿/u)
  assert.deepEqual(execute('current', { id: session.id, header: session.header }), { status: 'unavailable' })
  tracker.emit(session, { type: 'turn/end', data: { turn: 7 } })
  tracker.emit(session, { type: 'turn/start', data: { turn: 8 } })
  observed.file({ status: 'mismatch', recordId: id, sha256 })
  assert.deepEqual(execute('previous'), { ...current, view: 'previous' })
  assert.deepEqual(execute('current').delivery, [])
  session.header.cwd = '/private/other'
  tracker.emit(session, { type: 'working-directory/change' })
  assert.deepEqual(execute('previous'), { status: 'unavailable' })
  assert.equal(execute('current').context, undefined)
})

test('six most recent entries per phase bound the receipt deterministically', () => {
  const tracker = harness(), session = { id: 'writer', header: { cwd: '/workspace' } }
  tracker.emit(session, { type: 'turn/start', data: { turn: 1 } })
  const record = tracker.begin(session)
  for (let seq = 0; seq < 10; seq++) {
    record.file({ status: 'matched', recordId: 'a'.repeat(64), sha256: seq.toString().padStart(64, '0') })
  }
  const receipt = tracker.receiptFor(session, 'current')
  assert.equal(receipt.truncated, true)
  assert.equal(receipt.delivery.length, 6)
  assert.deepEqual(receipt.delivery.map(item => Number(item.sha256)), [4, 5, 6, 7, 8, 9])
})

test('compact receipt distinguishes context, saving and file readback without inventing a revision', () => {
  const tracker = harness(), session = { id: 'compact', header: { cwd: '/workspace' } }
  const id = 'a'.repeat(64), sha = 'b'.repeat(64), changedSha = 'c'.repeat(64)
  tracker.emit(session, { type: 'turn/start', data: { turn: 1 } })
  tracker.preStep(session, 1, [message('Task').data], 2)
  tracker.observeContext(session, sha, [{ id, scope: 'project', applicability: 'applicable' }])
  const read = () => tracker.receiptFor(session, 'current').summary
  assert.deepEqual(read(), { request: { status: 'request-validated', step: 2, sha256: sha },
    save: { status: 'unavailable' }, file: { status: 'unavailable' },
    source: { recordId: id, scope: 'project' }, incomplete: true })
  const observer = tracker.begin(session)
  observer.write('project', { status: 'recorded', recordId: id })
  observer.file({ status: 'matched', recordId: id, sha256: sha })
  assert.deepEqual(read().save, { status: 'recorded' })
  assert.deepEqual(read().file, { status: 'matched', observedTurn: 1, sha256: sha })
  assert.equal(read().incomplete, false)
  observer.file({ status: 'mismatch', recordId: id, sha256: changedSha })
  assert.equal(read().file.status, 'mismatch')
  assert.equal(read().file.sha256, changedSha)
  tracker.emit(session, { type: 'turn/start', data: { turn: 2 } })
  tracker.begin(session).write('project', { status: 'rejected' })
  assert.deepEqual(read().save, { status: 'rejected' })
  assert.equal(read().source, undefined)
  assert.equal(read().incomplete, true)
})

test('reads git branch from .git/HEAD, parent directories, detached HEAD, and worktree .git files without subprocesses', () => {
  const root = mkdtempSync(join(tmpdir(), 'solopup-git-branch-'))
  try {
    const repo = join(root, 'repo')
    const nested = join(repo, 'src', 'nested')
    mkdirSync(join(repo, '.git'), { recursive: true })
    mkdirSync(nested, { recursive: true })
    writeFileSync(join(repo, '.git', 'HEAD'), 'ref: refs/heads/feature/auth\n')
    assert.equal(readGitBranch(repo), 'feature/auth')
    assert.equal(readGitBranch(nested), 'feature/auth')

    const tracker = harness()
    const session = { id: 'git-session', header: { cwd: nested } }
    tracker.emit(session, { type: 'turn/start', data: { turn: 1 } })
    tracker.preStep(session, 1, [message('本轮稿本：审读版').data])
    assert.deepEqual(tracker.contextFor(session), { edition: '审读版' })
    assert.deepEqual(tracker.contextFor(session, { includeBranch: true }), { edition: '审读版', branch: 'feature/auth' })

    // Detached HEAD yields no branch
    writeFileSync(join(repo, '.git', 'HEAD'), '0123456789abcdef0123456789abcdef01234567\n')
    assert.equal(readGitBranch(repo), undefined)
    assert.deepEqual(tracker.contextFor(session, { includeBranch: true }), { edition: '审读版' })

    // Worktree .git file pointing to gitdir
    const worktree = join(root, 'worktree')
    const gitdir = join(repo, '.git', 'worktrees', 'auth-wt')
    mkdirSync(worktree, { recursive: true })
    mkdirSync(gitdir, { recursive: true })
    writeFileSync(join(worktree, '.git'), `gitdir: ${gitdir}\n`)
    writeFileSync(join(gitdir, 'HEAD'), 'ref: refs/heads/hotfix/worktree-1\n')
    assert.equal(readGitBranch(worktree), 'hotfix/worktree-1')

    const customTracker = trackTaskMemory(
      { on: () => {} },
      { resolveCwd: () => worktree },
    )
    assert.deepEqual(customTracker.contextFor({ id: 'wt' }), {})
    assert.deepEqual(customTracker.contextFor({ id: 'wt' }, { includeBranch: true }), { branch: 'hotfix/worktree-1' })

    assert.equal(readGitBranch(join(root, 'missing')), undefined)
    assert.equal(readGitBranch('relative/path'), undefined)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('detects universal shell file mutations while rejecting read-only commands and transient/parent targets', () => {
  const runShell = (command, name = 'workspace_bash') => {
    const tracker = harness()
    const session = { id: 'shell-test' }
    tracker.emit(session, { type: 'turn/start', data: { turn: 1 } })
    tracker.emit(session, { type: 'tool/call', seq: 1, data: { turn: 1, callId: 'c1', name, arguments: { command } } })
    tracker.emit(session, {
      type: 'tool/result',
      surfaceOp: 'append',
      sourceEventSeqs: [1],
      data: { turn: 1, message: { role: 'tool', source: { kind: 'tool', callId: 'c1' }, toolCallId: 'c1', isError: false } },
    })
    return {
      applied: tracker.hasAppliedWork(session, 1),
      summary: tracker.workSummaryFor(session, 1),
    }
  }

  const mutatingCommands = [
    "python3 - <<'PY'\nfrom pathlib import Path\nPath('src/app.py').write_text('print(1)')\nPY",
    "python3 - <<'PY'\nwith open('out.txt', 'w') as f:\n    f.write('ok')\nPY",
    "node -e \"import('node:fs').then(fs => fs.writeFileSync('out.js', '1'))\"",
    "sed -i 's/old/new/' foo.py",
    "perl -pi -e 's/old/new/g' foo.py",
    'echo ok | tee foo.py',
    'echo ok | tee -a foo.py',
    'git apply fix.patch',
    'patch -p1 < fix.patch',
    'cat a.txt > b.txt',
    'echo line >> notes.md',
  ]
  for (const cmd of mutatingCommands) {
    const res = runShell(cmd)
    assert.equal(res.applied, true, `Expected hasAppliedWork=true for: ${cmd}`)
    assert.equal(res.summary.editedFiles, true, `Expected editedFiles=true for: ${cmd}`)
  }

  const nonMutatingCommands = [
    'pytest -q',
    "sed -n '1,20p' foo.py",
    'cat foo.py',
    'ls -la',
    'grep -rn pattern src/',
    'git status',
    'git diff',
    'echo hi | tee /tmp/out.txt',
    'echo hi | tee /dev/null',
    "python3 -c \"from pathlib import Path; Path('/tmp/x').write_text('hi')\"",
    "python3 -c \"from pathlib import Path; Path('/private/tmp/x').write_text('hi')\"",
    "python3 - <<'PY'\nwith open('/tmp/out.txt', 'w') as f:\n    f.write('no')\nPY",
    "python3 - <<'PY'\nwith open('../escape.txt', 'w') as f:\n    f.write('no')\nPY",
    'git apply --check fix.patch',
    'patch --dry-run -p1 < fix.patch',
    "sed -i 's/a/b/' /tmp/foo.py",
    "sed -i 's/a/b/' ../foo.py",
    "# sed -i 's/a/b/' foo.py\ngit status",
    "python3 -c \"print(open('foo.py').read())\"",
  ]
  for (const cmd of nonMutatingCommands) {
    const res = runShell(cmd)
    assert.equal(res.applied, false, `Expected hasAppliedWork=false for: ${cmd}`)
    assert.equal(res.summary.editedFiles, false, `Expected editedFiles=false for: ${cmd}`)
  }
})
