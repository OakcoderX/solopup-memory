import { captureSessionEligible } from './capture-inputs.mjs'
import { optionalService } from './host-services.mjs'

const scopeLabels = new Map([
  ['project', '本项目'],
  ['global', '全局'],
  ['local', '本地接话'],
  ['shared', '共享接话'],
])
const companionReasons = new Map([
  ['selected', '有相关接话背景。'],
  ['no-query', '没有新的话题线索。'],
  ['low-information', '这句无需补充接话背景。'],
  ['no-related', '可见范围内没有相关的接话背景。'],
  ['covered', '相关内容已有现行约定覆盖。'],
  ['budget', '本轮优先保留任务所需的记忆。'],
])
const unavailable = '当前暂无可核对的发送回执。'

function renderSummary(receipt) {
  if (receipt?.status !== 'sent' || !Array.isArray(receipt.entries)) return unavailable
  const scopes = new Set(receipt.entries.map(entry => scopeLabels.get(entry?.scope)))
  scopes.delete(undefined)
  const parts = [`已核对原生请求，包含 ${receipt.entries.length} 条记忆。`]
  if (Number.isSafeInteger(receipt.copies) && receipt.copies > 1) parts.push(`宿主请求包含 ${receipt.copies} 份此记忆段。`)
  if (scopes.size) parts.push(`范围包括${Array.from(scopes).join('、')}。`)
  const reason = companionReasons.get(receipt.reasons?.companion)
  if (reason) parts.push(reason)
  return parts.join('\n')
}

/** Direct DSH slash command. Both its input and private receipt fields stay out of durable command events. */
export function installMemoryTurnCommand(ctx, receiptFor) {
  const commands = optionalService(ctx, 'commands')
  if (typeof commands?.register !== 'function') return false
  try {
    commands.register({
      name: 'memory-turn',
      description: '查看本会话最近一次已核对的记忆发送摘要',
      input: { hint: '[current | previous]' },
      recordInput: false,
      handler({ agent, rawInput, signal }) {
        if (signal?.aborted) return { kind: 'error', text: '已取消查看发送回执。' }
        const view = rawInput?.trim()
        if (view && view !== 'current' && view !== 'previous') {
          return { kind: 'error', text: '用法 /memory-turn [current | previous]' }
        }
        const session = agent?.session
        let receipt
        if (captureSessionEligible(session)) {
          try { receipt = receiptFor(session, view || undefined) } catch { /* Unreadable scope remains unavailable. */ }
        }
        return { kind: 'success', text: renderSummary(receipt) }
      },
    })
    return true
  } catch {
    // A conflicting optional command must not prevent memory reads or writes.
    return false
  }
}
