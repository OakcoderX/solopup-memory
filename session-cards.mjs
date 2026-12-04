import { join } from 'node:path'
import { lstatSync } from 'node:fs'
import { cleanNote, observationRoots, observationVisible } from './daily-notes.mjs'
import { assertRegularFile, readSafely, writeSafely, withLock, ensureStoreDir, escapeFraming } from './security.mjs'
import { captureSessionEligible } from './capture-inputs.mjs'
const fileFor = dir => join(dir, '.session-cards.jsonl')
function read(dir) {
  try {
    if (!lstatSync(dir).isDirectory()) return []
    return (readSafely(fileFor(dir), { maxBytes: 48000 }) ?? '').split('\n').filter(Boolean).flatMap(s => {
      try {
        const row = JSON.parse(s)
        return row && typeof row.sessionId === 'string' && typeof row.at === 'string' && Array.isArray(row.topics) ? [row] : []
      } catch { return [] }
    })
  } catch { return [] }
}
export function recordSessionCard(dir, card) {
  try { if (!lstatSync(dir).isDirectory()) throw Error('unsafe-directory') } catch (e) { if (e.code !== 'ENOENT') throw e }
  ensureStoreDir(dir)
  return withLock(dir, () => {
    assertRegularFile(fileFor(dir), 48000)
    const topics = (card.topics ?? []).map((topic, index) => ({
      text: cleanNote(topic), sources: card.topicSources?.[index] ?? [],
    })).filter(topic => topic.text).slice(-2)
    if (!topics.length) return
    const row = { sessionId: String(card.sessionId).slice(0, 200), at: card.at ?? new Date().toISOString(), cwd: cleanNote(card.cwd) || '',
      topics: topics.map(topic => [...topic.text].slice(0, 100).join('')), topicSources: topics.map(topic => topic.sources),
      files: (card.files ?? []).map(cleanNote).filter(Boolean).slice(-8), hasOpenQuestion: !!card.hasOpenQuestion }
    writeSafely(fileFor(dir), [...read(dir).filter(r => r.sessionId !== row.sessionId), row].slice(-10).map(r => JSON.stringify(r)).join('\n') + '\n')
  })
}
export function renderLastSessionBridge(dir, currentSessionId, options = {}) {
  const card = [dir, ...(options.additionalStores ?? [])].flatMap(read)
    .filter(c => c.sessionId !== currentSessionId && Number.isFinite(Date.parse(c.at)))
    .map(c => ({ ...c, topics: c.topics.filter((_, index) => observationVisible(c.topicSources?.[index], options.revoked)) }))
    .filter(c => c.topics.length).sort((a,b) => Date.parse(b.at)-Date.parse(a.at))[0]
  if (!card) return ''
  const minutes = Math.max(0, Math.floor(((options.now ?? Date.now()) - Date.parse(card.at)) / 60000))
  const relative = minutes < 1 ? '刚刚' : minutes < 60 ? `${minutes}分钟前` : minutes < 1440 ? `${Math.floor(minutes/60)}小时前` : minutes < 2880 ? '昨天' : `${Math.floor(minutes/1440)}天前`
  const prefix = `<last-session-bridge>\n${relative}的上一会话：`, suffix = '\n</last-session-bridge>'
  let text = ''
  for (const ch of escapeFraming((card.topics ?? []).map(cleanNote).filter(Boolean).join('；'))) {
    if (Buffer.byteLength(prefix + text + ch + suffix) > Math.min(600, options.maxContextBytes ?? 600)) break
    text += ch
  }
  return text ? prefix + text + suffix : ''
}
export function createSessionCardsTracker({ resolveStoreDir, resolveCwd }) {
  const states = new WeakMap()
  function save(session) {
    const state = states.get(session)
    if (!state) return
    try { const dir = resolveStoreDir(session, true); if (dir === state.dir) recordSessionCard(dir, state) } catch {}
  }
  return {
    observeEvent(session, event) {
      if (!captureSessionEligible(session)) return
      if (event?.type === 'user/message') {
        const m = event.data?.message ?? event.data
        if ((m?.source?.kind !== undefined && m.source.kind !== 'user') || m?.source?.principal !== undefined) return
        const raw = (m?.content ?? []).filter(b => b.type === 'text').map(b => b.text).join('\n')
        if (/^\s*(?:\[(?:cron|schedule|heartbeat|system|plugin|notice)|HEARTBEAT|scheduled_wakeup|cron_wakeup)/i.test(raw)) return
        const text = cleanNote(raw)
        if (!text) return
        const dir = resolveStoreDir(session)
        const old = states.get(session)
        states.set(session, { dir, sessionId: session.id, cwd: resolveCwd?.(session),
          topics: [...(old?.dir === dir ? old.topics : []), text].slice(-2),
          topicSources: [...(old?.dir === dir ? old.topicSources : []), observationRoots(session, event, m)].slice(-2),
          files: raw.match(/(?:\/|\.\/)[\w./-]+/g) ?? [], hasOpenQuestion: /[?？]$|怎么|如何|是否|为什么/.test(text) })
      } else if (event?.type === 'turn/end') save(session)
    },
    disposeSession(session) { save(session); states.delete(session) },
  }
}
