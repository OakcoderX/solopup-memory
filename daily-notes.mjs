/** Short-lived workspace observations, stored separately from source-backed memory. */
import { lstatSync, readdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { assertRegularFile, ensureStoreDir, findSecrets, normalizeText, readSafely, sanitizeForInjection, withLock, writeSafely } from './security.mjs'
import { privateMemory } from './privacy.mjs'
import { normalizeQuery } from './query-normalize.mjs'
import { captureSessionEligible } from './capture-inputs.mjs'
import { rootsFor } from './managed-access.mjs'

export const DEFAULT_DAILY_NOTES = Object.freeze({
  enabled: true, retentionDays: 7, maxDaysInContext: 3, maxEntriesPerDay: 20, maxContextBytes: 1200,
})

const NOTE_FILE = /^(\d{4}-\d{2}-\d{2})\.md$/
const ENTRY = /^- \[([01]\d|2[0-3]):([0-5]\d)\] (.+)$/u
const NOTE_SOURCE = / <!-- src:([a-f0-9]{64}(?:,[a-f0-9]{64})?) -->$/
const DAY_MS = 86_400_000
const MAX_FILE_BYTES = 48 * 1024
const pad = number => String(number).padStart(2, '0')
const dateKey = date => `${String(date.getFullYear()).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
const calendarDay = now => Date.parse(dateKey(new Date(now))) / DAY_MS

const SYNTHETIC_ENVELOPE = /^\[\s*(?:cron|schedule(?:d)?|heartbeat|system|plugin|notice)(?![a-z0-9])/iu
const WAKEUP_MARKER = /^(?:(?:heartbeat[_-](?:ok|wake[_-]?up)|(?:scheduled|cron|system|plugin)[_-]wake[_-]?up)(?![\w-])|heartbeat(?:\s*[:!]|\s*$))/iu

function syntheticObservation(text) {
  const prompt = text.trimStart()
  return SYNTHETIC_ENVELOPE.test(prompt) || WAKEUP_MARKER.test(prompt) || /^HEARTBEAT(?![\w-])/u.test(prompt)
}

export function ownerObservationText(message) {
  const source = message?.source
  if ((message?.role !== undefined && message.role !== 'user') ||
      (source?.kind !== undefined && source.kind !== 'user') || source?.principal !== undefined) return
  const text = Array.isArray(message?.content) ? message.content
    .filter(block => block?.type === 'text' && typeof block.text === 'string')
    .map(block => block.text).join('\n') : ''
  if (!syntheticObservation(normalizeText(text))) return text
}

export function cleanNote(rawText) {
  if (typeof rawText !== 'string') return ''
  const normalized = normalizeText(rawText)
  if (syntheticObservation(normalized)) return ''
  const text = normalized.replace(/\s+/gu, ' ').replace(/[\x00-\x1f\x7f]/g, '').trim()
  if ([...text].length < 4 || findSecrets(text).length || privateMemory(text)) return ''
  if (/^(好的|好|好吧|谢谢|谢了|嗯嗯|嗯|继续|收到|明白|知道了|ok|okay|yes|no|thanks|thank you|continue|got it)$/iu.test(text.replace(/[\p{P}\s]+$/gu, ''))) return ''
  return [...sanitizeForInjection(text)].slice(0, 160).join('').trimEnd()
}

function safeDirectory(dir) {
  try {
    const stat = lstatSync(dir)
    if (!stat.isDirectory()) throw new Error('memory-daily-unsafe-directory')
    return true
  } catch (error) {
    if (error.code === 'ENOENT') return false
    throw error
  }
}

export function observationRoots(session, event, message) {
  if (!Number.isSafeInteger(event.seq) || event.seq < 0) return []
  return rootsFor(session.id, [{ messageId: `${session.id}:${event.seq}` }, { messageId: message?.id }])
}

export function observationVisible(sources, revoked) {
  // Entries written by older versions cannot be matched to a withdrawn message.
  return !revoked?.size || (Array.isArray(sources) && sources.length > 0 &&
    sources.every(source => /^[a-f0-9]{64}$/.test(source) && !revoked.has(source)))
}

function entriesFrom(file) {
  const raw = readSafely(file, { maxBytes: MAX_FILE_BYTES })
  return (raw ?? '').split('\n').flatMap(line => {
    const match = ENTRY.exec(line)
    if (!match) return []
    const source = NOTE_SOURCE.exec(match[3])
    const body = match[3].replace(NOTE_SOURCE, '')
    const sid = / <!-- sid:([a-f0-9]+) -->$/.exec(body)
    const text = cleanNote(body.replace(/ <!-- sid:[a-f0-9]+ -->$/, ''))
    return text ? [{ time: `${match[1]}:${match[2]}`, text,
      ...(sid ? { sessionId: Buffer.from(sid[1], 'hex').toString() } : {}),
      ...(source ? { sources: source[1].split(',') } : {}) }] : []
  })
}

export function recordDailyNote(storeDir, rawText, options = {}) {
  const { enabled, maxEntriesPerDay, now = new Date() } = { ...DEFAULT_DAILY_NOTES, ...options }
  if (!enabled) return false
  const text = cleanNote(rawText)
  if (!text) return false
  const date = new Date(now), day = dateKey(date)
  const dir = join(storeDir, 'daily'), file = join(dir, `${day}.md`)
  safeDirectory(storeDir)
  safeDirectory(dir)
  ensureStoreDir(dir)
  return withLock(dir, () => {
    const entries = entriesFrom(file)
    const sources = options.sources ?? []
    const sourceKey = sources.join(',')
    if (entries.some(entry => entry.text === text && (!sourceKey || entry.sources?.join(',') === sourceKey))) return false
    entries.push({ time: `${pad(date.getHours())}:${pad(date.getMinutes())}`, text, sources, sessionId: typeof options.sessionId === 'string' ? options.sessionId.slice(0, 200) : undefined })
    const lines = entries.slice(-maxEntriesPerDay).map(entry => {
      const session = entry.sessionId ? ` <!-- sid:${Buffer.from(entry.sessionId).toString('hex')} -->` : ''
      const source = entry.sources?.length ? ` <!-- src:${entry.sources.join(',')} -->` : ''
      return `- [${entry.time}] ${entry.text}${session}${source}`
    })
    writeSafely(file, `# ${day}\n\n${lines.join('\n')}\n`)
    return true
  })
}

function dailyFiles(storeDir, now) {
  const dir = join(storeDir, 'daily')
  if (!safeDirectory(storeDir) || !safeDirectory(dir)) return []
  const today = calendarDay(now)
  if (!Number.isFinite(today)) return []
  return readdirSync(dir).flatMap(name => {
    const date = NOTE_FILE.exec(name)?.[1]
    if (!date) return []
    const day = Date.parse(date)
    if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== date) return []
    return [{ date, file: join(dir, name), age: today - day / DAY_MS }]
  })
}

export function pruneExpiredDailyNotes(storeDir, retentionDays = DEFAULT_DAILY_NOTES.retentionDays, now = new Date()) {
  let removed = 0
  for (const { file, age } of dailyFiles(storeDir, now)) {
    if (age <= retentionDays) continue
    try {
      if (assertRegularFile(file, MAX_FILE_BYTES)) {
        rollup(storeDir, file, now)
        unlinkSync(file)
        removed += 1
      }
    } catch { /* Unsafe or concurrently removed. */ }
  }
  return removed
}

export function readRecentDailyNotes(storeDir, options = {}) {
  const { enabled, retentionDays, maxDaysInContext, maxEntriesPerDay, now = new Date() } = { ...DEFAULT_DAILY_NOTES, ...options }
  if (!enabled) return []
  const recent = []
  try {
    const files = dailyFiles(storeDir, now).sort((a, b) => a.age - b.age)
    for (const { date, file, age } of files) {
      if (recent.length >= maxDaysInContext) break
      if (age < 0 || age > retentionDays) continue
      try {
        const entries = entriesFrom(file).filter(entry => observationVisible(entry.sources, options.revoked))
          .slice(-maxEntriesPerDay).reverse()
        if (entries.length) recent.push({ date, entries })
      } catch { /* An unsafe or unavailable file does not consume a day slot. */ }
    }
  } catch { /* An unavailable daily directory is equivalent to an empty one. */ }
  return recent
}

const NOTICE = '近期随记与日常动态（供自然接话与近期参考；与正式长期约定或当前要求冲突时，以正式约定和当前要求为准）'
const SHORT_NOTICE = '近期随记与日常动态（以正式约定和当前要求为准）'
const FOOTER = '\n</recent-daily-notes>'

export function renderRecentDailyNotes(storeDir, options = {}) {
  const now = options.now ?? new Date()
  const days = [...(options.pendingDays ?? []), ...readRecentDailyNotes(storeDir, { ...options, now }), ...weeklyDays(storeDir, now)]
    .map(day => ({ ...day, entries: day.entries.filter(entry => observationVisible(entry.sources, options.revoked)) }))
    .filter(day => day.entries.length)
  if (options.enabled === false || !days.length) return ''
  const today = calendarDay(now)
  const headings = days.map(({ date }) => {
    const age = today - Date.parse(date) / DAY_MS
    const relative = age === 0 ? '今天' : age === 1 ? '昨天' : `${age}天前`
    return `# [${relative} ${date}]\n`
  })
  const { maxContextBytes = DEFAULT_DAILY_NOTES.maxContextBytes } = options
  const prefix = notice => `<recent-daily-notes>\n${notice}\n`
  let output = prefix(NOTICE)
  const firstEntry = `${headings[0]}- [${days[0].entries[0].time}] ${[...days[0].entries[0].text][0]}\n`
  if (Buffer.byteLength(output + firstEntry + FOOTER) > maxContextBytes) output = prefix(SHORT_NOTICE)
  let remaining = maxContextBytes - Buffer.byteLength(output + FOOTER)
  let hasEntry = false
  for (const [index, { entries }] of days.entries()) {
    let heading = headings[index]
    for (const { time, text, sessionId } of entries) {
      const label = `${heading}- [${time}${sessionId && sessionId !== options.sessionId ? " · 上一会话" : ""}] `
      const room = remaining - Buffer.byteLength(label) - 1
      if (room < 1) return hasEntry ? output.trimEnd() + FOOTER : ''
      let excerpt = '', bytes = 0
      for (const char of text) {
        bytes += Buffer.byteLength(char)
        if (bytes > room) break
        excerpt += char
      }
      if (!excerpt) return hasEntry ? output.trimEnd() + FOOTER : ''
      const line = `${label}${excerpt}\n`
      output += line
      remaining -= Buffer.byteLength(line)
      hasEntry = true
      heading = ''
      if (excerpt !== text) return output.trimEnd() + FOOTER
    }
  }
  return hasEntry ? output.trimEnd() + FOOTER : ''
}

export function createDailyNotesTracker({ resolveStoreDir, resolveAdditionalStoreDirs = () => [], config }) {
  const options = { ...DEFAULT_DAILY_NOTES, ...config }
  const pending = new WeakMap()
  const completedTurn = new WeakMap()
  const queued = new Set()
  return {
    observeEvent(session, event) {
      if (!options.enabled || !captureSessionEligible(session)) return
      try {
        if (event?.type === 'user/message') {
          const message = event.data?.message ?? event.data
          const rawText = ownerObservationText(message)
          if (rawText === undefined) return
          pending.delete(session)
          const text = cleanNote(rawText)
          const dir = text && resolveStoreDir(session)
          if (dir) pending.set(session, { dir, text, sources: observationRoots(session, event, message) })
        } else if (event?.type === 'turn/end') {
          const turn = event.data?.turn
          if (Number.isSafeInteger(turn)) {
            if (completedTurn.has(session) && completedTurn.get(session) >= turn) return
            completedTurn.set(session, turn)
          }
          const note = pending.get(session)
          pending.delete(session)
          if (!note || note.dir !== resolveStoreDir(session)) return
          const now = new Date()
          const item = { ...note, now, sessionId: session.id }
          queued.add(item)
          setImmediate(() => {
            try {
              if (note.dir !== resolveStoreDir(session, true)) return
              recordDailyNote(note.dir, note.text, { ...options, now, sessionId: session.id, sources: note.sources })
              pruneExpiredDailyNotes(note.dir, options.retentionDays, now)
            } catch {} finally { queued.delete(item) }
          })
        }
      } catch { /* Observations are optional and must never interrupt a turn. */ }
    },
    render(session, revoked) {
      if (!options.enabled || !captureSessionEligible(session)) return ''
      try {
        const dir = resolveStoreDir(session)
        const extra = resolveAdditionalStoreDirs(session)
        const pendingDays = [...queued].filter(n => n.dir === dir || extra.includes(n.dir)).reverse().map(n => ({
          date: dateKey(n.now),
          entries: [{ time: `${pad(n.now.getHours())}:${pad(n.now.getMinutes())}`, text: n.text, sessionId: n.sessionId, sources: n.sources }],
        }))
        pendingDays.push(...extra.flatMap(d => [...readRecentDailyNotes(d, { ...options, revoked }), ...weeklyDays(d, options.now ?? new Date())]))
        return dir ? renderRecentDailyNotes(dir, { ...options, sessionId: session.id, pendingDays, revoked }) : ''
      } catch { return '' }
    },
    disposeSession(session) { pending.delete(session); completedTurn.delete(session) },
  }
}

function weekKey(date) {
  const d = new Date(date + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7))
  const year = d.getUTCFullYear()
  return `${year}-W${pad(Math.ceil(((d - Date.UTC(year, 0, 1)) / DAY_MS + 1) / 7))}`
}
function weeklyDays(storeDir, now) {
  try {
    const dir = join(storeDir, 'daily', 'weekly')
    if (!safeDirectory(storeDir) || !safeDirectory(join(storeDir, 'daily')) || !safeDirectory(dir)) return []
    return readdirSync(dir).filter(n => /^\d{4}-W\d{2}\.md$/.test(n)).sort().reverse().flatMap(n => {
      try { return JSON.parse(readSafely(join(dir, n), { maxBytes: MAX_FILE_BYTES }) ?? '[]').filter(r => calendarDay(now) - Date.parse(r.date) / DAY_MS <= 30 && calendarDay(now) >= Date.parse(r.date) / DAY_MS).map(r => ({ date: r.date, entries: r.entries.flatMap(e => /^([01]\d|2[0-3]):[0-5]\d$/.test(e.time) && cleanNote(e.text) ? [{ ...e, text: cleanNote(e.text) }] : []) })).filter(r => r.entries.length) } catch { return [] }
    })
  } catch { return [] }
}
function rollup(storeDir, file, now) {
  const date = file.split('/').pop().slice(0, 10)
  const dir = join(storeDir, 'daily', 'weekly')
  safeDirectory(dir); ensureStoreDir(dir)
  withLock(dir, () => {
    for (const name of readdirSync(dir).filter(n => /^\d{4}-W\d{2}\.md$/.test(n))) {
      const path = join(dir, name)
      assertRegularFile(path, MAX_FILE_BYTES)
      const rows = JSON.parse(readSafely(path, { maxBytes: MAX_FILE_BYTES }) ?? '[]').filter(r => calendarDay(now) - Date.parse(r.date) / DAY_MS <= 30)
      if (!rows.length) unlinkSync(path)
      else writeSafely(path, JSON.stringify(rows))
    }
    if (calendarDay(now) - Date.parse(date) / DAY_MS > 30) return
    const target = join(dir, weekKey(date) + '.md')
    assertRegularFile(target, MAX_FILE_BYTES)
    const rows = JSON.parse(readSafely(target, { maxBytes: MAX_FILE_BYTES }) ?? '[]').filter(r => r.date !== date)
    rows.push({ date, entries: entriesFrom(file) })
    while (Buffer.byteLength(JSON.stringify(rows)) > MAX_FILE_BYTES) rows.shift()
    writeSafely(target, JSON.stringify(rows))
  })
}

export function searchRecentNotes(storeDir, query, { revoked, now = new Date() } = {}) {
  const terms = [...new Set(normalizeQuery(query).clauses.map(term => term.toLowerCase()))]
  if (!terms.length) return []
  return [...readRecentDailyNotes(storeDir, {maxDaysInContext:7, revoked, now}).map(day => ({...day,label:'近期随记'})),
    ...weeklyDays(storeDir,now).slice(0,30).map(day => ({...day,label:'周度摘要'}))]
    .flatMap(day => day.entries.filter(entry => observationVisible(entry.sources, revoked) && terms.every(term => entry.text.toLowerCase().includes(term)))
      .map(entry => ({file:'daily/'+day.date, line:1, text:`[${day.label}] ${day.date} ${entry.text}`}))).slice(0,4)
}
