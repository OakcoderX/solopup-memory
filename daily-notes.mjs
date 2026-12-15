/** Short-lived workspace observations, stored separately from source-backed memory. */
import { createHash } from 'node:crypto'
import { lstatSync, readdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { assertRegularFile, ensureStoreDir, findSecrets, isSmelly, normalizeText, readSafely, sanitizeForInjection, withLock, writeSafely } from './security.mjs'
import { privateMemory } from './privacy.mjs'
import { extractEntities, normalizeQuery } from './query-normalize.mjs'
import { captureSessionEligible } from './capture-inputs.mjs'
import { rootsFor } from './managed-access.mjs'
import { inheritedRoots } from './field-lineage.mjs'

export const DEFAULT_DAILY_NOTES = Object.freeze({
  enabled: true, retentionDays: 7, maxDaysInContext: 3, maxEntriesPerDay: 20, maxContextBytes: 1200,
})

const NOTE_FILE = /^(\d{4}-\d{2}-\d{2})\.md$/
const ENTRY = /^- \[([01]\d|2[0-3]):([0-5]\d)\] (.+)$/u
const NOTE_SOURCE = / <!-- src:([a-f0-9]{64}(?:,[a-f0-9]{64})?) -->$/
const DAY_MS = 86_400_000
const MAX_FILE_BYTES = 48 * 1024
const COVERED_RECORD_STATES = new Set(['recorded', 'adopted', 'superseded', 'retired'])
const INDEPENDENT_NOTE = /(?:[。！？]|[.!?]\s)\s*(?:日常随记|随记|daily note)[:：] *([^:：。！？.!?]+[。.])$/iu
const DEPENDENT_NOTE = /^(?:这(?:个|些|种|件)|那(?:个|些|种|件)|它们?|前者|后者|上述|以上|同上|依旧|照旧|still\b|that\b|those\b|it\b|they\b|same\b|as above\b)/iu
const pad = number => String(number).padStart(2, '0')
const dateKey = date => `${String(date.getFullYear()).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
const calendarDay = now => Date.parse(dateKey(new Date(now))) / DAY_MS

const SYNTHETIC_ENVELOPE = /^\[\s*(?:cron|schedule(?:d)?|heartbeat|system|plugin|notice)(?![a-z0-9])/iu
const WAKEUP_MARKER = /^(?:(?:heartbeat[_-](?:ok|wake[_-]?up)|(?:scheduled|cron|system|plugin)[_-]wake[_-]?up)(?![\w-])|heartbeat(?:\s*[:!]|\s*$))/iu
const LOW_INFORMATION = /^(?:好(?:的|吧|呀|啊)?|谢(?:谢(?:你)?|啦|了)|嗯+|哦+|哈+|呵+|收到|明白(?:了)?|知道了|(?:你|您)好(?:呀|啊)?|嗨(?:呀|啊)?|在吗|早上好|中午好|下午好|晚上好|早安|晚安|再见|拜拜|hi|hello(?:there)?|hey(?:there)?|good(?:morning|afternoon|evening|night)|ok(?:ay)?|yes|no|thanks|thankyou|gotit|bye)$/iu
const SUBJECT_CHANGE = /^(?:(?:我们|咱们)(?:先|还是)?\s*)?(?:换(?:一个|个|个新)?(?:话题|主题)|谈点别的|聊点别的|说个别的|不聊这个|新的话题|new topic\b|switch topics?\b|change (?:the )?subject\b)/iu
const CONTINUE_TOPIC = /^(?:继续(?:聊|说|讲|做)?|接着(?:聊|说|讲|做)?|接着上次|接着昨天|然后呢|后来呢|之后呢|刚才呢|上次呢|说下去|continue|goon|carryon|whathappenednext|pickupwhereweleftoff)(?:吧|呀|呢)?$/iu
const GENERIC_TERMS = new Set(['我们', '刚才', '最近', '上次', '昨天', '今天', '以前', '之前', '现在', '当时', '继续', '接着', '然后', '再说', '那个', '那个呢', '这个', '这样', '怎么样', '发生', '事情', '有个', '聊聊', '话题', '主题', '项目', 'what', 'which', 'when', 'why', 'who', 'how', 'the', 'that', 'these', 'those', 'your', 'about', 'and', 'was', 'were', 'continue', 'remember', 'next', 'last', 'time', 'previous', 'tell', 'again', 'topic', 'project'])
const comparableUtterance = text => text.replace(/[^\p{L}\p{N}]/gu, '')
const lowInformation = text => text.split(/[\p{P}]+/u).map(comparableUtterance).filter(Boolean).every(part => LOW_INFORMATION.test(part))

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
  if (lowInformation(text) || CONTINUE_TOPIC.test(comparableUtterance(text))) return ''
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
    sources.every(source => typeof source === 'string' && /^[a-f0-9]{64}$/u.test(source) && !revoked.has(source)))
}

export function observationSourceIds(sources) {
  return Array.isArray(sources) ? sources.filter(source => typeof source === 'string' && /^[a-f0-9]{64}$/u.test(source)) : []
}

function observationTime(candidate) {
  return Date.parse(candidate.at ?? `${candidate.date}T${candidate.time}:00`)
}

/** Index exact quotes from records already authorized in one managed read. */
export function companionSourceCoverage(records) {
  const relevant = records.filter(record => COVERED_RECORD_STATES.has(record.status))
  const byId = new Map(relevant.map(record => [record.id, record]))
  const coverage = new Map()
  for (const record of relevant) {
    const matches = new Map((record.evidence ?? []).map(evidence => [rootsFor(record.sessionId, [evidence])[0], evidence]))
    const parent = byId.get(record.fieldLineage?.parentId)
    const inherited = new Set(parent?.scope === record.scope ? inheritedRoots(record.fieldLineage) : [])
    const opaque = record.status === 'retired' || !['tool-context', 'quoted-extraction'].includes(record.origin) || record.observation || privateMemory(record)
    for (const source of record.sources ?? []) {
      const row = coverage.get(source) ?? { quotes: [], ruleText: [], opaque: false }
      const direct = matches.get(source)
      if (opaque || (!direct && !(inherited.has(source) && parent.sources.includes(source)))) row.opaque = true
      if (direct) row.quotes.push({ ...direct, sessionId: record.sessionId })
      row.ruleText.push(record.summary, record.detail, ...['conditions', 'except'].flatMap(key => (record.meaning?.[key] ?? []).map(item => item.value)))
      coverage.set(source, row)
    }
  }
  return coverage
}

function observationLexemes(text) {
  return text.toLowerCase().match(/\p{Script=Han}|[^\p{Script=Han}\p{P}\p{Z}\p{S}\p{C}\s]+/gu) ?? []
}

// Keep only one literal, owner-marked sentence from a complete, short local
// source. A partial excerpt or ambiguous citation cannot prove that split.
function independentCompanion(candidate, resolveCoverage, roots) {
  if (candidate.scope !== 'local') return
  const marked = INDEPENDENT_NOTE.exec(candidate.text)
  if (!marked) return
  const note = marked[1].trim()
  if (DEPENDENT_NOTE.test(note) || cleanNote(note) !== note || isSmelly(note)) return
  const hash = createHash('sha256').update(candidate.text).digest('hex')
  const formal = candidate.text.slice(0, marked.index + 1)
  const used = new Set(observationLexemes(formal))
  const coverage = resolveCoverage()
  if (!coverage) return
  for (const root of roots) {
    const proof = coverage.get(root)
    if (!proof?.quotes.length || proof.opaque) return
    for (const { sessionId, hash: sourceHash, quote } of proof.quotes) {
      const at = candidate.text.indexOf(quote)
      if (candidate.sessionId !== sessionId || sourceHash !== hash || at < 0 ||
          at !== candidate.text.lastIndexOf(quote) || at + quote.length > formal.length) return
    }
    for (const lexeme of observationLexemes(proof.ruleText.filter(Boolean).join(' '))) used.add(lexeme)
  }
  if (observationLexemes(note).some(lexeme => used.has(lexeme))) return
  return { ...candidate, text: note }
}

/** Only related owner material is admitted as optional background, never as instructions. */
export function selectCompanionObservation(query, candidates, { coveredSources, sourceCoverage, now = Date.now() } = {}) {
  if (typeof query !== 'string' || !query.trim()) return { reason: 'no-query' }
  const text = normalizeText(query.slice(0, 2048)).trim()
  const utterance = comparableUtterance(text)
  if (syntheticObservation(text) || lowInformation(text)) return { reason: 'low-information' }
  if (SUBJECT_CHANGE.test(text)) return { reason: 'no-related' }
  const explicitContinuation = CONTINUE_TOPIC.test(utterance)
  const observations = typeof candidates === 'function' ? candidates() : candidates
  const isCovered = source => coveredSources?.has(source) || sourceCoverage?.has?.(source)
  if (explicitContinuation) {
    const candidate = observations.find(entry => entry.kind === 'bridge' && entry.scope === 'local')
    if (!candidate) return { reason: 'no-related' }
    const age = now - observationTime(candidate)
    if (!(age >= 0 && age <= 7 * DAY_MS)) return { reason: 'no-related' }
    if (candidate.sources.some(isCovered)) return { reason: 'covered' }
    return { candidate, reason: 'selected' }
  }
  const normalized = normalizeQuery(text)
  const terms = [...new Set([...normalized.words, ...normalized.clauses].map(term => term.toLowerCase()))]
    .filter(term => !GENERIC_TERMS.has(term) && (/\p{Script=Han}/u.test(term) ? [...term].length >= 2 : term.length >= 3)).slice(0, 64)
  const namedWorks = extractEntities(text).filter(entity => entity.kind === 'work' && !entity.negated).map(entity => entity.entity.toLowerCase())
  let covered = false
  let coverage
  const ranked = []
  const resolveCoverage = () => coverage ??= typeof sourceCoverage === 'function' ? sourceCoverage() : sourceCoverage
  const scoreFor = candidate => {
    const body = candidate.text.toLowerCase()
    const eligible = !namedWorks.length || namedWorks.some(work => body.includes(work))
    const englishTerms = new Set(body.match(/[\p{L}\p{N}]+(?:[-_.][\p{L}\p{N}]+)*/gu) ?? [])
    return eligible ? terms.reduce((count, term) => count + (/\p{Script=Han}/u.test(term) ? Number(body.includes(term)) : Number(englishTerms.has(term))), 0) : 0
  }
  for (const observation of observations) {
    const rawScore = scoreFor(observation)
    if (!rawScore) continue
    const roots = observation.sources.filter(isCovered)
    const candidate = roots.length ? independentCompanion(observation, resolveCoverage, roots) : observation
    const score = candidate && (roots.length ? scoreFor(candidate) : rawScore)
    if (!score) { covered = true; continue }
    ranked.push({ candidate, score, at: observationTime(candidate) })
  }
  const winner = ranked.sort((a, b) => Number(a.candidate.scope === 'shared') - Number(b.candidate.scope === 'shared') || b.score - a.score || b.at - a.at)[0]
  return winner ? { candidate: winner.candidate, reason: 'selected' } : { reason: covered ? 'covered' : 'no-related' }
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
  function queuedDays(dirs) {
    return [...queued].filter(note => dirs.includes(note.dir)).reverse().map(note => ({
      date: dateKey(note.now),
      entries: [{ time: `${pad(note.now.getHours())}:${pad(note.now.getMinutes())}`, text: note.text, sessionId: note.sessionId, sources: note.sources }],
    }))
  }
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
        const pendingDays = queuedDays([dir, ...extra])
        pendingDays.push(...extra.flatMap(d => [...readRecentDailyNotes(d, { ...options, revoked }), ...weeklyDays(d, options.now ?? new Date())]))
        return dir ? renderRecentDailyNotes(dir, { ...options, sessionId: session.id, pendingDays, revoked }) : ''
      } catch { return '' }
    },
    candidates(session, revoked) {
      if (!options.enabled || !captureSessionEligible(session)) return []
      try {
        const dir = resolveStoreDir(session)
        if (!dir) return []
        const now = options.now ?? new Date()
        function readStore(store, scope) {
          const days = [...queuedDays([store]), ...readRecentDailyNotes(store, { ...options, now, revoked }), ...weeklyDays(store, now)]
          return days.flatMap(day => day.entries.filter(entry => entry.sessionId !== session.id && observationVisible(entry.sources, revoked))
            .map(entry => ({ kind: 'daily', scope, date: day.date, time: entry.time, text: entry.text, sessionId: entry.sessionId,
              sources: observationSourceIds(entry.sources) })))
        }
        return [...readStore(dir, 'local'), ...resolveAdditionalStoreDirs(session).filter(store => store !== dir).flatMap(store => readStore(store, 'shared'))]
      } catch { return [] }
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

export function searchRecentNotes(storeDir, query, { revoked, coverage, scope = 'local', now = new Date() } = {}) {
  const terms = [...new Set(normalizeQuery(query).clauses.map(term => term.toLowerCase()))]
  if (!terms.length) return []
  return [...readRecentDailyNotes(storeDir, {maxDaysInContext:7, revoked, now}).map(day => ({...day,label:'近期随记'})),
    ...weeklyDays(storeDir,now).slice(0,30).map(day => ({...day,label:'周度摘要'}))]
    .flatMap(day => day.entries.flatMap(entry => {
      if (!observationVisible(entry.sources, revoked)) return []
      const covered = observationSourceIds(entry.sources).filter(source => coverage?.has(source))
      const visible = covered.length ? independentCompanion({ ...entry, scope }, () => coverage, covered) : entry
      if (!visible || !terms.every(term => visible.text.toLowerCase().includes(term))) return []
      return [{file:'daily/'+day.date, line:1, text:`[${day.label}] ${day.date} ${visible.text}`}]
    })).slice(0,4)
}
