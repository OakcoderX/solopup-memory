import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, mkdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { classifyCasualWorkspace } from '../project-stores.mjs'
import { recordSessionCard, renderLastSessionBridge } from '../session-cards.mjs'
import { recordDailyNote, pruneExpiredDailyNotes, renderRecentDailyNotes, cleanNote } from '../daily-notes.mjs'
const workspace = t => { const p = mkdtempSync(join(tmpdir(), 'cards-')); t.after(() => rmSync(p, { recursive: true, force: true })); return p }
test('scatter roots are shared; named folders and marker ancestors stay isolated', t => {
 const p = workspace(t)
 assert.equal(classifyCasualWorkspace(undefined), 2)
 assert.equal(classifyCasualWorkspace(tmpdir()), 2)
 assert.equal(classifyCasualWorkspace(p), 3)
 mkdirSync(join(p, '.git')); mkdirSync(join(p, 'child'))
 assert.equal(classifyCasualWorkspace(join(p, 'child')), 1)
})
test('short facts survive day eight and weekly digest expires after thirty days', t => {
 const p = workspace(t)
 assert.equal(cleanNote('THANK YOU!'), '')
 assert.equal(cleanNote('okay。'), '')
 recordDailyNote(p, '猫换渴望粮了', { now: new Date('2026-01-01T12:00:00'), sessionId: 'old' })
 assert.equal(pruneExpiredDailyNotes(p, 7, new Date('2026-01-09T12:00:00')), 1)
 assert.match(renderRecentDailyNotes(p, { now: new Date('2026-01-09T12:00:00'), sessionId: 'new' }), /猫换渴望粮了/)
 assert.equal(renderRecentDailyNotes(p, { now: new Date('2026-02-02T12:00:00') }), '')
})
test('cards are private bounded and skip current session; refuse symlinks', t => {
 const p = workspace(t)
 for (let i = 0; i < 15; i++) recordSessionCard(p, { sessionId: String(i), topics: ['叫我阿鲸就行', '怎么继续？'], at: new Date(Date.now() + i).toISOString() })
 const text = renderLastSessionBridge(p, '14')
 assert.match(text, /叫我阿鲸/)
 assert.ok(Buffer.byteLength(text) <= 600)
 assert.equal(statSync(join(p, '.session-cards.jsonl')).mode & 0o777, 0o600)
 const other = join(p, 'other'); mkdirSync(other); symlinkSync(join(p, '.session-cards.jsonl'), join(other, '.session-cards.jsonl'))
 assert.throws(() => recordSessionCard(other, { sessionId: 'x', topics: ['不要覆盖文件'] }))
})

test('damaged card rows do not break context or hide valid cards', t => {
 const p = workspace(t)
 const row = {sessionId:'old', at:new Date().toISOString(), topics:['继续完成项目交付']}
 writeFileSync(join(p, '.session-cards.jsonl'), [JSON.stringify(row), 'null', '{', JSON.stringify({...row, topics:42})].join('\n'))
 assert.match(renderLastSessionBridge(p, 'new'), /继续完成项目交付/)
})
