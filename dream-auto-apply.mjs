/** Deterministic admission for a single owner-authored value correction. */
import { createHash } from 'node:crypto'
import { compileValueRevision, inheritedRoots } from './field-lineage.mjs'
import { privateMemory } from './privacy.mjs'
import { escapeFraming, findSecrets, normalizeText } from './security.mjs'

const hash = text => createHash('sha256').update(text).digest('hex')
const digest = value => hash(JSON.stringify(value))
const nonFinal = /(?:暂不|暂勿|暂定|先试|试行|试用|试跑|试试|试验阶段|试点|演练|假设|临时|待确认|未确认|未批准|不要记|不用记|别记|禁止写入|不要写入|只供|仅供|仅这次|仅本次|只限本次|\b(?:trial|tentative|provisional|hypothetical|draft only|one[- ]time|do not|don't|unapproved|pending approval)\b)/iu
const applicability = /[，,；;：:！？!?。\n\r]|\.(?!\d)|(?:如若|如果|只在|仅在|只对|仅对|除非|否则|若[是需要]|之前|之后|以前|以后|前提|例外|范围|签字|签批|签署|审批|批准|核准|同意|授权|放行|许可|门槛|阈值|审核通过|\b(?:if|unless|until|except|before|after|approval|approved|scope|permission|authorized|threshold|only)\b)/iu
const valuePrefix = /(?:为|用|采用|使用|设为|选定|定为|\b(?:is|are|use|uses|set to|defaults? to)) *$/iu
// The primary value can have units or an unchanged trailing clause. A change
// inside a trailing clause fails because its prefix contains the delimiter.
const valueSuffix = /^ *(?:集|章|分钟|秒|帧|页|字|个|份|条|天|小时|倍|%|px|ms|s|min|episodes?|pages?|frames?|minutes?|hours?)? *(?:[，,；;] *\S.*|[.。])?$/iu
const scalars = [
  /(?<![\w./-])v\d+(?:\.\d+){0,3}(?![\w/-]|\.\w)/giu,
  /(?<![\w./+-])\d+(?:\.\d+)?(?![\w/-]|\.\w)/gu,
  /中文|英文|日文|法文|德文|(?<![\w.-])(?:Chinese|English|Japanese|French|German)(?![\w/-]|\.\w)/gu,
  /(?<![\w.-])(?:PDF|DOCX|PPTX|XLSX|TXT|CSV|JSON|PNG|JPG|MP4|WAV)(?![\w/-]|\.\w)/gu,
]

// This is intentionally a small allowlist, not a general scalar-change parser.
// Anything with scope, numbers outside the version, or an unfamiliar clause
// remains a report for human review.
function clearDeliveryValue(slot) {
  const { prefix, suffix, oldValue, newValue } = slot
  const language = /^(?:中文|英文|日文|法文|德文|Chinese|English|Japanese|French|German)$/iu
  const format = /^(?:PDF|DOCX|PPTX|XLSX|TXT|CSV|JSON|PNG|JPG|MP4|WAV)$/iu
  const version = /^v\d+(?:\.\d+){0,3}$/iu
  const plainEnd = /^ *(?:[.。])?$/u.test(suffix)
  const languageEnd = plainEnd || /^，内部审片批注用(?:中文|英文|日文|法文|德文)。?$/u.test(suffix)
  return (language.test(oldValue) && language.test(newValue) && languageEnd &&
      /^(?:(?:本项目的)?(?:正式)?交付说明(?:默认)?(?:使用|用)|(?:Delivery|Deliverable) language (?:is|defaults? to) )$/iu.test(prefix)) ||
    (format.test(oldValue) && format.test(newValue) && plainEnd &&
      /^(?:(?:本项目的)?(?:交付|导出)格式(?:为|用|采用|使用|设为)|(?:Export|Delivery|Deliverable) format (?:is|defaults? to|set to) )$/iu.test(prefix)) ||
    (version.test(oldValue) && version.test(newValue) && plainEnd &&
      /^(?:(?:本项目的)?交付模板版本(?:为|用|采用|使用|设为) *|(?:Delivery|Deliverable) template version (?:is|defaults? to|set to) )$/iu.test(prefix))
}

export function oralCorrection(text, before) {
  if (typeof text !== 'string' || nonFinal.test(text) || privateMemory(text) || findSecrets(text).length ||
      normalizeText(text).trim() !== text || escapeFraming(text) !== text) return
  let oldValue, newValue, kind
  let match = /^(?:以后)?别叫(?:我)?([^，,。\s]{1,12})了[，,]改叫([^，,。\s]{1,12})[。]?$/u.exec(text)
  if (match) { [, oldValue, newValue] = match; kind = 'name' }
  match = /^把(?:这里的)?称呼改成([^，,。\s]{1,12})[，,]替换(?:原来的([^，,。\s]{1,12})|旧称呼)[。]?$/u.exec(text)
  if (match) { newValue = match[1]; oldValue = match[2]; kind = 'name' }
  match = /^(以后|交付说明|导出格式)改用 *(英文|中文|PDF|DOCX)(?:交付)?[，,](?:不再用|不用) *(英文|中文|PDF|DOCX) *了?[。]?$/u.exec(text)
  if (match) { newValue = match[2]; oldValue = match[3]; kind = match[1] === '导出格式' ? 'format' : 'language' }
  if (!kind) return
  if (before === undefined) return { kind }
  if (typeof before !== 'string') return
  const name = /^(?:(?:用户|我的|本项目的)?称呼(?:为|用|是)|叫我)([^，,。\s]{1,12})[。]?$/u.exec(before)
  if (kind === 'name') {
    if (!name || oldValue && name[1] !== oldValue) return
    oldValue = name[1]
  }
  if (!oldValue || oldValue === newValue || before.split(oldValue).length !== 2) return
  const after = before.replace(oldValue, newValue)
  if (kind !== 'name') {
    const slot = changedValueSlot(before, after)
    if (!slot || !clearDeliveryValue(slot)) return
  }
  return { before, after }
}

function explicitCorrection(text, beforeSummary) {
  if (typeof text !== 'string' || text.length > 500 || /[\r\n\u2028\u2029]/u.test(text) || nonFinal.test(text) ||
      normalizeText(text).trim() !== text || escapeFraming(text) !== text || privateMemory(text) || findSecrets(text).length) return
  const match = /^(?:更正)[：:]? *「([^「」]{2,200})」 *(?:→|->) *「([^「」]{2,200})」$/u.exec(text) ??
    /^Correction: *"([^"\n]{2,200})" *-> *"([^"\n]{2,200})"$/iu.exec(text)
  if (!match) return oralCorrection(text, beforeSummary)
  const [, before, after] = match
  const slot = changedValueSlot(before, after)
  if (before.trim() !== before || after.trim() !== after || !slot || !valuePrefix.test(slot.prefix) ||
      !valueSuffix.test(slot.suffix) || applicability.test(slot.prefix) || !clearDeliveryValue(slot)) return
  return { before, after }
}

function changedValueSlot(before, after) {
  const namePattern = /^(?:(?:用户|我的|本项目的)?称呼(?:为|用|是)|叫我)([^，,。\s]{1,12})(。?)$/u
  const a = namePattern.exec(before), b = namePattern.exec(after)
  if (a && b && a[1] !== b[1]) {
    const prefix = before.slice(0, before.length - a[1].length - a[2].length)
    if (after === prefix + b[1] + a[2]) return { prefix, suffix: a[2], oldValue: a[1], newValue: b[1] }
  }
  for (const pattern of scalars) {
    const left = [...before.matchAll(pattern)], right = [...after.matchAll(pattern)]
    for (const old of left) {
      const prefix = before.slice(0, old.index), suffix = before.slice(old.index + old[0].length)
      const next = right.find(next => old.index === next.index && old[0] !== next[0] &&
        prefix === after.slice(0, next.index) && suffix === after.slice(next.index + next[0].length))
      if (next) return { prefix, suffix, oldValue: old[0], newValue: next[0] }
    }
  }
}

export const sameDreamValueSlot = (before, after) => Boolean(changedValueSlot(before, after))

/** The proposal must agree with the source verbatim. Neither generates the other's authority. */
export function planDreamCorrection({ report, input, proof }) {
  const corrections = report.items.filter(row => row.verdict === 'propose-correction')
  if (corrections.length !== 1) return
  const [row] = corrections
  const item = input.items.find(candidate => candidate.id === row.id)
  const pointers = proof.pointers[row.id] ?? []
  const sources = proof.additionalEvidenceByTarget?.[row.id] ?? []
  if (!item || item.incompleteEvidence || row.evidenceDigest !== digest(item) || row.pointerDigest !== digest(pointers) ||
      pointers.length !== 1 || sources.length !== 1 || !item.recordedAt || !item.meaning ||
      item.sources.some(source => source.kind === 'related-record' || !row.sourceIds.includes(source.id)) ||
      row.sourceIds.length !== item.sources.length) return
  const [source] = sources, [pointer] = pointers
  if (source.wholeOwnerMessage !== true || !Number.isSafeInteger(source.liveCursor) ||
      source.projectId !== report.projectId || source.role !== 'user' || !source.sourceComplete ||
      source.sessionId !== pointer.sessionId || source.messageId !== `${pointer.sessionId}:${pointer.seq}` ||
      source.text !== source.quote || source.hash !== pointer.hash || source.hash !== hash(source.text) ||
      !(Date.parse(source.occurredAt) > Date.parse(item.recordedAt))) return
  const correction = explicitCorrection(source.text, item.summary)
  const sourceId = digest([source.sessionId, source.messageId])
  if (!correction || correction.before !== item.summary ||
      !item.sources.some(entry => entry.kind === 'additional-user-message' && entry.id === sourceId && entry.hash === source.hash) ||
      !item.sources.some(entry => entry.kind === 'original') ||
      item.sources.some(entry => entry.kind === 'original' && nonFinal.test(entry.quote))) return
  // Permit only a verbatim, complete restatement of one inherited exception.
  // The actual replacement remains the owner's quoted text. Recheck against
  // the current parent at write time, so an old evidence packet cannot relax it.
  let restatedException
  if (correction.after !== row.proposedSummary) {
    const exceptions = item.meaning.except
    if (!Array.isArray(exceptions) || exceptions.length !== 1 ||
        !/^\p{Script=Han}{1,40}$/u.test(exceptions[0].value) ||
        row.proposedSummary !== `${correction.after}${correction.after.endsWith('。') ? '' : '。'}例外：${exceptions[0].value}。`) return
    restatedException = digest(exceptions)
  }
  return {
    targetId: row.id, projectId: report.projectId, storeRevision: report.storeRevision,
    operationId: digest(['solopup-dream-owner-value-correction-v1', report.projectId, row.id, sourceId, source.hash]),
    sourceId, source, ...correction, ...(restatedException ? { restatedException } : {}),
  }
}

export function prepareDreamCorrection(plan, parent) {
  if (!parent || parent.id !== plan.targetId || parent.scope !== 'project' || parent.summary !== plan.before ||
      !parent.indexLine || parent.detail !== undefined || parent.sources.includes(plan.sourceId)) return
  try {
    const compiled = compileValueRevision(parent, parent.meaning, parent.scope, parent.expires)
    if ((plan.restatedException && digest(compiled.meaning.except) !== plan.restatedException) ||
        new Set([plan.sourceId, ...inheritedRoots(compiled.fieldLineage)]).size > 3) return
    const slot = changedValueSlot(plan.before, plan.after)
    if (!slot || [...compiled.meaning.conditions, ...compiled.meaning.except].some(({ dimension, value }) =>
      [slot.oldValue, slot.newValue].some(scalar => `${dimension} ${value}`.toLowerCase().includes(scalar.toLowerCase())))) return
    return compiled
  } catch (error) {
    if (!error?.code?.startsWith('memory-revision-')) throw error
  }
}
