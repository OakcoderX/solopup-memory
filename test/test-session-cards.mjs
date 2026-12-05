import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, mkdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { classifyCasualWorkspace } from '../project-stores.mjs'
import { createSessionCardsTracker, recordSessionCard, renderLastSessionBridge } from '../session-cards.mjs'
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

test('a valid project card takes precedence over a newer shared card', t => {
 const project = workspace(t), casual = workspace(t)
 const ownRoot = 'a'.repeat(64), casualRoot = 'b'.repeat(64)
 recordSessionCard(project, { sessionId: 'project', topics: ['项目试音先保留木门声'], topicSources: [[ownRoot]], at: '2026-06-01T10:00:00Z' })
 recordSessionCard(casual, { sessionId: 'casual', topics: ['今天闲聊改了桌宠名字'], topicSources: [[casualRoot]], at: '2026-06-02T10:00:00Z' })
 const options = { now: Date.parse('2026-06-02T12:00:00Z'), additionalStores: [casual] }

 const local = renderLastSessionBridge(project, 'new', options)
 assert.match(local, /上一会话.*\n?.*木门声/u)
 assert.doesNotMatch(local, /桌宠名字/u)
 const fallback = renderLastSessionBridge(project, 'new', { ...options, revoked: new Set([ownRoot]) })
 assert.match(fallback, /共享闲聊背景.*\n?.*桌宠名字/u)
 assert.doesNotMatch(fallback, /木门声/u)
 assert.equal(renderLastSessionBridge(project, 'new', { ...options, revoked: new Set([ownRoot, casualRoot]) }), '')
})

test('session cards skip companion wakeups and external actors while retaining the owner topic', t => {
 const dir = workspace(t)
 const session = { id: 'owner-session' }
 const tracker = createSessionCardsTracker({ resolveStoreDir: () => dir })
 const message = (text, source = { kind: 'user' }) => ({
   type: 'user/message', data: { source, content: [{ type: 'text', text }] },
 })
 tracker.observeEvent(session, message('请给对白保留背景雨声'))
 tracker.observeEvent(session, message('Heartbeat: Check for new comments.'))
 tracker.observeEvent(session, message('SYSTEM_WAKE_UP: Review the owner diary.'))
 tracker.observeEvent(session, message('[ notice] Review the Bilibili feed.'))
 tracker.observeEvent(session, message('外部用户触发了一次同步', { kind: 'user', principal: 'channel-visitor' }))
 tracker.observeEvent(session, message('插件发起了一次整理', { kind: 'plugin' }))
 tracker.observeEvent(session, { type: 'turn/end' })

 const text = renderLastSessionBridge(dir, 'new')
 assert.match(text, /对白保留背景雨声/u)
 assert.doesNotMatch(text, /comments|owner diary|Bilibili feed|外部用户|插件发起/u)
})

test('pre-upgrade cards with only scheduler text do not displace actual owner history', t => {
 const dir = workspace(t)
 const rows = [
   { sessionId: 'owner', at: '2026-06-01T10:00:00Z', topics: ['留住窗外雨声'] },
   { sessionId: 'scheduler', at: '2026-06-02T10:00:00Z', topics: ['SYSTEM_WAKE_UP: Review the owner diary.'] },
 ]
 writeFileSync(join(dir, '.session-cards.jsonl'), rows.map(row => JSON.stringify(row)).join('\n'))
 const text = renderLastSessionBridge(dir, 'new', { now: Date.parse('2026-06-02T12:00:00Z') })
 assert.match(text, /留住窗外雨声/u)
 assert.doesNotMatch(text, /owner diary/u)
})

test('a scheduler turn and disposal do not refresh a saved owner card', t => {
 const dir = workspace(t)
 const older = { id: 'older' }, latest = { id: 'latest' }
 const tracker = createSessionCardsTracker({ resolveStoreDir: () => dir })
 const observe = (session, text, time) => tracker.observeEvent(session, {
   type: 'user/message', time, data: { source: { kind: 'user' }, content: [{ type: 'text', text }] },
 })
 const finish = session => tracker.observeEvent(session, { type: 'turn/end' })
 const olderAt = Date.parse('2026-06-01T10:00:00Z'), latestAt = Date.parse('2026-06-01T11:00:00Z')
 observe(older, '之前讨论完了蓝色封面', olderAt)
 finish(older)
 observe(latest, '最新确认先交分镜版本', latestAt)
 finish(latest)
 const path = join(dir, '.session-cards.jsonl')
 const before = readFileSync(path, 'utf8')

 observe(older, 'SYSTEM_WAKE_UP: Review the owner diary.', latestAt + 60_000)
 finish(older)
 tracker.disposeSession(older)
 assert.equal(readFileSync(path, 'utf8'), before)
 assert.deepEqual(before.trim().split('\n').map(line => JSON.parse(line).at), [
   new Date(olderAt).toISOString(), new Date(latestAt).toISOString(),
 ])
 assert.match(renderLastSessionBridge(dir, 'next'), /最新确认先交分镜版本/u)
})
