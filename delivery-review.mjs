/** One bounded review cue when a normal DSH turn is ready to close. */
import { randomUUID } from 'node:crypto'
import { sanitizeForInjection } from './security.mjs'
import { captureSessionEligible } from './capture-inputs.mjs'

const SOURCE = 'solopup-delivery-review'

function hasReviewRules(rows) {
  return Array.isArray(rows) && rows.some(isReviewRule)
}

const isReviewRule = row => typeof row?.id === 'string' && row.id.length > 0 &&
  typeof row.text === 'string' && row.text.length > 0 && !row.private && !row.withdrawn

function reviewMessage({ includeCheckDelivery = true, editedFiles = true, externalCalls = true } = {}) {
  // The notice is persisted. Current rules and any later withdrawals remain
  // owned by the live memory projection rather than being copied here.
  const lines = [
    '本轮交付复核。按现行用户约定。',
  ]
  if (externalCalls) {
    lines.push('成功的外部写入不得重做；核最新值、必含与排除项，勿用旧值；核对参数、必填项与后续动作，及已有返回值或只读查询，无法核实就说明。')
  }
  if (editedFiles) {
    lines.push('按提交回执或只读核对本轮目标文件。仅修正目标文件，勿写探针。')
    lines.push('无新反证则保留已核值。')
    if (includeCheckDelivery) lines.push('已有 Markdown 末行规则可用 memory_check_delivery。')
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
  unifiedRules = false,
}) {
  const reviewedTurns = new WeakMap()
  let active = true
  // The unified view owns rule content. Only hosts using the legacy split
  // path need a separate ephemeral checklist.
  const closing = unifiedRules ? undefined : new WeakMap()
  if (closing) {
    const clearTurn = (session, turn) => {
      if (turn === undefined || closing.get(session) === turn) closing.delete(session)
    }
    ctx.on?.('session/event', (session, event) => {
      if (event?.type === 'turn/end') clearTurn(session, event.data?.turn)
      if (event?.type === 'turn/start' || event?.type === 'working-directory/change') closing.delete(session)
    })
    ctx.on?.('turn/end', value => clearTurn(value?.agent?.session ?? value?.session ?? value, value?.turn))
    ctx.on?.('session/disposed', session => closing.delete(session))
    ctx.systemPrompt?.context?.({
      name: 'memory:closing-checklist', order: contextOrder, required: false, interpolate: false,
      text(context) {
        const session = context?.session ?? context?.agent?.session
        if (!active || !session || !closing.has(session)) return ''
        const lines = []
        let bytes = 0
        for (const row of rulesFor(session) ?? []) {
          if (!isReviewRule(row)) continue
          const text = sanitizeForInjection(row.text).replace(/[<>&]/g, ' ').replace(/[\u0000-\u001f\u007f]/g, ' ').trim()
          if (!text) continue
          const line = '- ' + text
          const size = Buffer.byteLength(line) + (lines.length ? 1 : 0)
          if (bytes + size > 900) continue
          bytes += size
          lines.push(line)
          if (lines.length === 3) break
        }
        return lines.join('\n')
      },
    })
  }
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
      closing?.set(session, turn)
      agent.steer(reviewMessage({ includeCheckDelivery, editedFiles, externalCalls }))
    } catch {
      if (closing?.get(session) === turn) closing?.delete(session)
      // Optional review must never convert a completed turn into an error.
    }
  })
}
