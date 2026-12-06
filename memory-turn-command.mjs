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
  ['paused', '这一轮已暂停自动接话。'],
])
const unavailable = '当前暂无可核对的发送回执。'
const controlUnavailable = Object.freeze({ kind: 'error', text: '当前无法更改自动接话设置。' })
const cancelled = Object.freeze({ kind: 'error', text: '已取消记忆命令。' })

/** In-memory control bound to the receiving session object and its active workspace. */
export function createCompanionSessionPause() {
  const scopes = new WeakMap()
  return Object.freeze({
    isPaused(session, scope) {
      const pausedScope = scopes.get(session)
      if (!pausedScope) return false
      if (pausedScope === scope) return true
      scopes.delete(session)
      return false
    },
    setPaused(session, scope, paused) {
      if (!captureSessionEligible(session) || typeof scope !== 'string' || !scope || typeof paused !== 'boolean') return false
      if (paused) scopes.set(session, scope)
      else scopes.delete(session)
      return true
    },
    clear(session) { scopes.delete(session) },
  })
}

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
export function installMemoryTurnCommand(ctx, receiptFor, { companionPause, companionScopeFor } = {}) {
  const commands = optionalService(ctx, 'commands')
  if (typeof commands?.register !== 'function') return false
  const canControl = typeof companionScopeFor === 'function' && typeof companionPause?.setPaused === 'function'
  const hint = canControl ? '[current | previous | pause | resume]' : '[current | previous]'
  try {
    commands.register({
      name: 'memory-turn',
      description: canControl ? '查看本会话的记忆发送摘要，或暂停和恢复自动接话' : '查看本会话最近一次已核对的记忆发送摘要',
      input: { hint },
      recordInput: false,
      handler({ agent, rawInput, signal }) {
        if (signal?.aborted) return cancelled
        const view = rawInput?.trim()
        const session = agent?.session
        if (canControl && (view === 'pause' || view === 'resume')) {
          if (!captureSessionEligible(session)) return controlUnavailable
          const paused = view === 'pause'
          try {
            const scope = companionScopeFor(session)
            if (signal?.aborted) return cancelled
            if (!companionPause.setPaused(session, scope, paused)) return controlUnavailable
          } catch { return controlUnavailable }
          return { kind: 'success', text: paused ? '本会话已暂停自动接话，项目约定继续生效。' : '本会话已恢复自动接话。' }
        }
        if (view && view !== 'current' && view !== 'previous') {
          return { kind: 'error', text: '用法 /memory-turn ' + hint }
        }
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
