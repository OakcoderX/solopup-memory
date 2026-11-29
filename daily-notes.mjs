/** Short-lived workspace observations, stored separately from source-backed memory. */
import { lstatSync, readdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { assertRegularFile, ensureStoreDir, findSecrets, normalizeText, readSafely, sanitizeForInjection, withLock, writeSafely } from './security.mjs'
import { privateMemory } from './privacy.mjs'
import { captureSessionEligible } from './capture-inputs.mjs'

export const DEFAULT_DAILY_NOTES = Object.freeze({
  enabled: true, retentionDays: 7, maxDaysInContext: 3, maxEntriesPerDay: 20, maxContextBytes: 1200,
})

const NOTE_FILE = /^(\d{4}-\d{2}-\d{2})\.md$/
const ENTRY = /^- \[([01]\d|2[0-3]):([0-5]\d)\] (.+)$/u
const DAY_MS = 86_400_000
const MAX_FILE_BYTES = 48 * 1024
const pad = number => String(number).padStart(2, '0')
const dateKey = date => `${String(date.getFullYear()).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
const calendarDay = now => Date.parse(dateKey(new Date(now))) / DAY_MS

const SYNTHETIC_ENVELOPE = /^\[\s*(?:cron|schedule(?:d)?|heartbeat|system|plugin|notice)(?![a-z0-9])/iu
const WAKEUP_MARKER = /^(?:(?:heartbeat[_-](?:ok|wake[_-]?up)|(?:scheduled|cron|system|plugin)[_-]wake[_-]?up)(?![\w-])|heartbeat(?:\s*[:!]|\s*$))/iu

function cleanNote(rawText) {
  if (typeof rawText !== 'string') return ''
  const text = normalizeText(rawText).replace(/\s+/gu, ' ').replace(/[\x00-\x1f\x7f]/g, '').trim()
  if ([...text].length < 8 || findSecrets(text).length || privateMemory(text)) return ''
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

function entriesFrom(file) {
  const raw = readSafely(file, { maxBytes: MAX_FILE_BYTES })
  return (raw ?? '').split('\n').flatMap(line => {
    const match = ENTRY.exec(line)
    if (!match) return []
    const text = cleanNote(match[3])
    return text ? [{ time: `${match[1]}:${match[2]}`, text }] : []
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
    if (entries.some(entry => entry.text === text)) return false
    entries.push({ time: `${pad(date.getHours())}:${pad(date.getMinutes())}`, text })
    const lines = entries.slice(-maxEntriesPerDay).map(entry => `- [${entry.time}] ${entry.text}`)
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
        const entries = entriesFrom(file).slice(-maxEntriesPerDay).reverse()
        if (entries.length) recent.push({ date, entries })
      } catch { /* An unsafe or unavailable file does not consume a day slot. */ }
    }
  } catch { /* An unavailable daily directory is equivalent to an empty one. */ }
  return recent
}

const NOTICE = '近期工作区观察纪要（自动记录、低权威、到期自动衰减；仅作近期上下文参考，与正式记忆或用户当前明确要求冲突时以正式记忆和当前要求为准）'
const SHORT_NOTICE = '近期工作区观察（自动记录、低权威、到期衰减。以正式记忆和用户当前要求为准。）'
const FOOTER = '\n</recent-daily-notes>'

export function renderRecentDailyNotes(storeDir, options = {}) {
  const now = options.now ?? new Date()
  const days = readRecentDailyNotes(storeDir, { ...options, now })
  if (!days.length) return ''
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
    for (const { time, text } of entries) {
      const label = `${heading}- [${time}] `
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

export function createDailyNotesTracker({ resolveStoreDir, config }) {
  const options = { ...DEFAULT_DAILY_NOTES, ...config }
  const pending = new WeakMap()
  const completedTurn = new WeakMap()
  return {
    observeEvent(session, event) {
      if (!options.enabled || !captureSessionEligible(session)) return
      try {
        if (event?.type === 'user/message') {
          const message = event.data?.message ?? event.data
          const source = message?.source
          if ((source?.kind !== undefined && source.kind !== 'user') || source?.principal !== undefined) return
          const rawText = Array.isArray(message?.content) ? message.content
            .filter(block => block?.type === 'text' && typeof block.text === 'string')
            .map(block => block.text).join('\n') : ''
          const prompt = normalizeText(rawText).trimStart()
          if (SYNTHETIC_ENVELOPE.test(prompt) || WAKEUP_MARKER.test(prompt) || /^HEARTBEAT(?![\w-])/u.test(prompt)) return
          pending.delete(session)
          const text = cleanNote(rawText)
          const dir = text && resolveStoreDir(session)
          if (dir) pending.set(session, { dir, text })
        } else if (event?.type === 'turn/end') {
          const turn = event.data?.turn
          if (Number.isSafeInteger(turn)) {
            if (completedTurn.has(session) && completedTurn.get(session) >= turn) return
            completedTurn.set(session, turn)
          }
          const note = pending.get(session)
          pending.delete(session)
          if (!note || note.dir !== resolveStoreDir(session) || note.dir !== resolveStoreDir(session, true)) return
          const now = new Date()
          recordDailyNote(note.dir, note.text, { ...options, now })
          pruneExpiredDailyNotes(note.dir, options.retentionDays, now)
        }
      } catch { /* Observations are optional and must never interrupt a turn. */ }
    },
    render(session) {
      if (!options.enabled || !captureSessionEligible(session)) return ''
      try {
        const dir = resolveStoreDir(session)
        return dir ? renderRecentDailyNotes(dir, options) : ''
      } catch { return '' }
    },
    disposeSession(session) { pending.delete(session); completedTurn.delete(session) },
  }
}
