/** One bounded review cue when a normal DSH turn is ready to close. */
import { randomUUID } from 'node:crypto'
import { sanitizeForInjection } from './security.mjs'
import { captureSessionEligible } from './capture-inputs.mjs'

const SOURCE = 'solopup-delivery-review'

function hasReviewRules(rows) {
  return Array.isArray(rows) && rows.some(row =>
    typeof row?.id === 'string' && row.id.length > 0 &&
    typeof row.text === 'string' && row.text.length > 0)
}

function reviewMessage({ includeCheckDelivery = true, editedFiles = true, externalCalls = true } = {}) {
  // The notice is persisted. Current rules and any later withdrawals remain
  // owned by the live memory projection rather than being copied here.
  const lines = [
    'SoloPup 交付复核。按现行用户约定。',
  ]
  if (externalCalls) {
    lines.push('成功的外部写入不得重做；核最新值、必含与排除项，勿用旧值；核对参数、必填项与后续动作，及已有返回值或只读查询，无法核实就说明。')
  }
  if (editedFiles) {
    const checkHint = includeCheckDelivery ? '（可用 memory_check_delivery）' : ''
    lines.push(`改文件读回${checkHint}：核对约定交付物与格式，新增示例或脚本须按原文实跑通过，禁旧做法，清临时或调试文件，验边界用例。`)
  }
  lines.push('正确即汇报；授权内补缺；用户当前的明确要求优先。')
  const text = lines.join('\n')
  return {
    id: randomUUID(),
    role: 'user',
    source: { kind: SOURCE, form: 'notice', summary: 'SoloPup 交付复核' },
    content: [{ type: 'text', text }],
  }
}

export function installDeliveryReview(ctx, {
  rulesFor,
  hasAppliedWork,
  hasReferenceContext = () => false,
  hasWorkingState = () => false,
  hasMarkdownRef = () => true,
  workSummaryFor,
  contextOrder = 255,
}) {
  const reviewedTurns = new WeakMap()
  const closing = new WeakSet()
  const clear = value => {
    const session = value?.agent?.session ?? value?.session ?? value
    if (session && typeof session === 'object') closing.delete(session)
  }
  ctx.on?.('turn/end', clear)
  ctx.on?.('session/disposed', clear)
  ctx.systemPrompt?.context?.({
    name: 'memory:closing-checklist', order: contextOrder, required: false, interpolate: false,
    text(context) {
      const session = context?.session ?? context?.agent?.session
      if (!active || !session || !closing.has(session)) return ''
      const lines = []
      for (const row of rulesFor(session) ?? []) {
        if (!row?.id || typeof row.text !== 'string' || row.private || row.withdrawn) continue
        const text = sanitizeForInjection(row.text).replace(/[<>&]/g, ' ').replace(/[\u0000-\u001f\u007f]/g, ' ').trim()
        if (!text) continue
        const next = [...lines, '- ' + text].join('\n')
        if (Buffer.byteLength(next, 'utf8') > 900) continue
        lines.push('- ' + text)
        if (lines.length === 3) break
      }
      return lines.join('\n')
    },
  })
  let active = true
  ctx.effect?.(() => () => { active = false })
  ctx.on?.('agent/turn-stopping', ({ agent, turn, signal } = {}) => {
    const session = agent?.session
    if (!active || signal?.aborted || !Number.isSafeInteger(turn) || turn < 1 ||
        typeof agent?.steer !== 'function' || !captureSessionEligible(session) ||
        session.header?.origin === 'subagent' || (reviewedTurns.get(session) ?? 0) >= turn) return

    try {
      let editedFiles = true
      let externalCalls = true
      if (typeof workSummaryFor === 'function') {
        const summary = workSummaryFor(session, turn)
        if (summary?.applied !== true) return
        editedFiles = Boolean(summary.editedFiles)
        externalCalls = Boolean(summary.externalCalls)
      } else if (hasAppliedWork(session, turn) !== true) {
        return
      }
      const hasRules = hasReviewRules(rulesFor(session))
      const hasContext = !hasRules && !signal?.aborted && hasReferenceContext(session) === true
      const hasWorking = !hasRules && !hasContext && !signal?.aborted && hasWorkingState(session) === true
      if ((!hasRules && !hasContext && !hasWorking) || !active || signal?.aborted) return
      const includeCheckDelivery = hasMarkdownRef(session) === true
      if (!active || signal?.aborted) return

      // Steering may synchronously publish events. Reserve first so another
      // stopping callback for the same turn cannot open a second review step.
      reviewedTurns.set(session, turn)
      closing.add(session)
      agent.steer(reviewMessage({ includeCheckDelivery, editedFiles, externalCalls }))
    } catch {
      // Optional review must never convert a completed turn into an error.
    }
  })
}
