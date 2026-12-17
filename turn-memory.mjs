import { createHash } from 'node:crypto'
import { captureSessionEligible } from './capture-inputs.mjs'
import { renderEffectiveRule } from './effective-memory.mjs'
import { frameIntegrity, normalizeText, sanitizeForInjection } from './security.mjs'

const OPEN = '<memory-store>\n'
const CLOSE = '\n</memory-store>'
const MAX_BYTES = 2550
const EXCEPTION_HINT = '例外情形另查适用约定。'
const REVISION_REQUEST = /(?:修订|更正|替换|改成|改为|更新(?:为|到)|\b(?:revise|replace|correct|update)\b)/iu

export function composeTurnMemory({ protocol, rules, references, companion, working, continuity, unavailable, deliveryStarted = false, query = '' }) {
  if (deliveryStarted) protocol += '\n若目标已写对，直接汇报。需要修正时仅改目标文件；勿写探针。'
  const showRevisionIds = REVISION_REQUEST.test(query)
  const lines = [], entries = [], sentRules = []
  let bytes = Buffer.byteLength(protocol + '\n\n' + OPEN + CLOSE) - 1
  const append = (line, entry) => {
    const size = Buffer.byteLength(line) + 1
    if (!line || bytes + size > MAX_BYTES || !frameIntegrity(line).ok) return false
    lines.push(line)
    if (entry) entries.push(entry)
    bytes += size
    return true
  }
  if (rules.some(rule => rule.except.length)) append(EXCEPTION_HINT)
  if (rules.some(rule => rule.applicability === 'unknown')) {
    append('条件待核对表示尚无完整结构化情境。按本轮已明确的对象、阶段与听众核对；明确满足的用现行值，其余保留未知。')
  }
  for (const rule of rules) {
    const entry = { kind: 'rule', scope: rule.scope, recordId: rule.id, applicability: rule.applicability }
    const render = current => renderEffectiveRule(current, { compact: true })
      + (showRevisionIds ? '（现行 recordId: ' + current.id + '）' : '')
    const line = render(rule)
    if (append(line, { ...entry, text: line.slice(2) })) sentRules.push(rule)
    else if (rule.detail) {
      const brief = render({ ...rule, detail: undefined })
      if (append(brief, { ...entry, text: brief.slice(2) })) sentRules.push(rule)
    }
  }
  if (unavailable) append(unavailable)
  if (working) append(working, { kind: 'working' })
  if (continuity) append(continuity, { kind: 'continuity' })
  for (const { text, scope } of references) append(`- [${scope === 'project' ? '本项目参考' : '全局参考'}] ${text}`, { kind: 'reference', scope, text })
  const selected = companion?.candidate
  let companionReason = companion?.reason ?? 'no-related'
  if (selected) {
    const title = selected.scope === 'shared' ? '共享闲聊背景' : '近期接话背景'
    const text = sanitizeForInjection(normalizeText(selected.text)).replace(/\s+/gu, ' ').trim()
    if (append(`- [${title}，仅供参考] ${text}`, { kind: 'companion', scope: selected.scope, text })) companionReason = 'selected'
    else companionReason = 'budget'
  }
  const text = lines.length ? protocol + '\n\n' + OPEN + lines.join('\n') + CLOSE : protocol
  return { text, rules: sentRules, entries, reasons: { companion: companionReason }, contextBytes: Buffer.byteLength(text),
    sha256: createHash('sha256').update(text).digest('hex') }
}

const labels = {
  selected: '选入一条相关的接话背景。',
  'no-query': '没有可用于匹配的用户新话题。',
  'low-information': '这一句不需要额外陪伴背景。',
  'no-related': '当前可见范围内没有合适的接话背景。',
  covered: '相关内容已有现行约定覆盖。',
  budget: '本轮预算优先保留任务所需的记忆。',
  paused: '本会话的陪伴接话已暂停。',
}

/** A single receipt for the last native dispatch, bounded to this session and live scope. */
export function defineTurnMemoryTool(receiptFor) {
  return {
    name: 'memory_turn',
    description: '查看本会话最近一次核对到原生模型请求的记忆及选取理由。项目约定原话仍须通过 memory_source 核验。',
    parameters: { type: 'object', additionalProperties: false, properties: {
      view: { type: 'string', enum: ['current', 'previous'], description: '明确查看本轮或上一轮。默认先看已有的上一轮，否则看本轮。' },
    } },
    output: { schema: { type: 'object', required: ['status'], additionalProperties: false, properties: {
      status: { type: 'string', enum: ['sent', 'unavailable'] },
      sha256: { type: 'string' }, contextBytes: { type: 'integer' }, copies: { type: 'integer' }, requestContextBytes: { type: 'integer' },
      reasons: { type: 'object', additionalProperties: false, required: ['companion'], properties: { companion: { type: 'string' } } },
      entries: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['kind'], properties: {
        kind: { type: 'string', enum: ['rule', 'companion', 'continuity', 'reference', 'working'] },
        scope: { type: 'string', enum: ['project', 'global', 'local', 'shared'] }, recordId: { type: 'string' },
        applicability: { type: 'string', enum: ['applicable', 'unknown'] }, text: { type: 'string' },
      } } },
    } }, render: (_args, value) => [{ type: 'text', text: value.status === 'unavailable'
      ? '当前暂无可核对的发送回执。' : `${labels[value.reasons.companion] ?? labels['no-related']}\n${JSON.stringify(value)}` }] },
    async execute(args, exec) {
      const session = exec?.agent?.session
      return (captureSessionEligible(session) ? receiptFor(session, args?.view) : undefined) ?? { status: 'unavailable' }
    },
  }
}
