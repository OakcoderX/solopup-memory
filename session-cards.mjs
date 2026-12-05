import { join } from 'node:path'
import { lstatSync } from 'node:fs'
import { cleanNote, observationRoots, observationSourceIds, observationVisible, ownerObservationText } from './daily-notes.mjs'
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
function visibleCards(dirs, currentSessionId, revoked) {
  return dirs.flatMap(read)
    .filter(c => c.sessionId !== currentSessionId && Number.isFinite(Date.parse(c.at)))
    .map(c => ({ ...c, topics: c.topics
      .flatMap((topic, index) => {
        const text = cleanNote(topic), sources = c.topicSources?.[index]
        return text && observationVisible(sources, revoked) ? [{ text, sources: observationSourceIds(sources) }] : []
      }) }))
    .filter(c => c.topics.length).sort((a,b) => Date.parse(b.at)-Date.parse(a.at))
}

export function readSessionCardCandidates(dir, currentSessionId, { revoked, additionalStores = [] } = {}) {
  const candidates = (dirs, scope) => visibleCards(dirs, currentSessionId, revoked).flatMap(card =>
    card.topics.toReversed().map(topic => ({ kind: 'bridge', scope, sessionId: card.sessionId, at: card.at, ...topic })))
  return [...candidates([dir], 'local'), ...candidates(additionalStores.filter(store => store !== dir), 'shared')]
}

export function renderLastSessionBridge(dir, currentSessionId, options = {}) {
  const local = visibleCards([dir], currentSessionId, options.revoked)[0]
  const card = local ?? visibleCards(options.additionalStores ?? [], currentSessionId, options.revoked)[0]
  if (!card) return ''
  const minutes = Math.max(0, Math.floor(((options.now ?? Date.now()) - Date.parse(card.at)) / 60000))
  const relative = minutes < 1 ? '刚刚' : minutes < 60 ? `${minutes}分钟前` : minutes < 1440 ? `${Math.floor(minutes/60)}小时前` : minutes < 2880 ? '昨天' : `${Math.floor(minutes/1440)}天前`
  const label = local ? '上一会话' : '共享闲聊背景（仅供接话）'
  const prefix = `<last-session-bridge>\n${relative}的${label}：`, suffix = '\n</last-session-bridge>'
  let text = ''
  for (const ch of escapeFraming(card.topics.map(topic => topic.text).join('；'))) {
    if (Buffer.byteLength(prefix + text + ch + suffix) > Math.min(600, options.maxContextBytes ?? 600)) break
    text += ch
  }
  return text ? prefix + text + suffix : ''
}
export function createSessionCardsTracker({ resolveStoreDir, resolveCwd }) {
  const states = new WeakMap()
  function save(session) {
    const state = states.get(session)
    if (!state?.pending) return
    try {
      const dir = resolveStoreDir(session, true)
      if (dir !== state.dir) return
      recordSessionCard(dir, state)
      state.pending = false
    } catch {}
  }
  return {
    observeEvent(session, event) {
      if (!captureSessionEligible(session)) return
      if (event?.type === 'user/message') {
        const m = event.data?.message ?? event.data
        const raw = ownerObservationText(m)
        if (raw === undefined) return
        const text = cleanNote(raw)
        if (!text) return
        const dir = resolveStoreDir(session)
        const old = states.get(session)
        const observedAt = Number.isSafeInteger(event.time) && event.time >= 0 && event.time <= 8_640_000_000_000_000
          ? new Date(event.time) : new Date()
        states.set(session, { dir, sessionId: session.id, cwd: resolveCwd?.(session), at: observedAt.toISOString(), pending: true,
          topics: [...(old?.dir === dir ? old.topics : []), text].slice(-2),
          topicSources: [...(old?.dir === dir ? old.topicSources : []), observationRoots(session, event, m)].slice(-2),
          files: raw.match(/(?:\/|\.\/)[\w./-]+/g) ?? [], hasOpenQuestion: /[?？]$|怎么|如何|是否|为什么/.test(text) })
      } else if (event?.type === 'turn/end') save(session)
    },
    disposeSession(session) { save(session); states.delete(session) },
  }
}
