/**
 * Session-scoped ephemeral working memory for cross-source reconciliation.
 * Stored strictly in memory (WeakMap keyed by session); never persisted to disk.
 */
import { captureSessionEligible } from './capture-inputs.mjs'
import { privateMemory } from './privacy.mjs'
import {
  escapeFraming,
  findSecrets,
  frameIntegrity,
  normalizeText,
  sanitizeForInjection,
} from './security.mjs'

const MAX_FACTS = 12
const MAX_ITEMS = 10
const MAX_KEY_LEN = 48
const MAX_VALUE_LEN = 140
const MAX_SOURCE_LEN = 48
const MAX_ITEM_LEN = 120
const MAX_RENDER_BYTES = 1800

const HEADER = '本会话临时工作记忆（仅当前会话有效，不写入长期库；仍以原始来源与用户最新要求为准）'
const UPDATE_FIELDS = [
  'facts',
  'requirements',
  'exclusions',
  'actions',
  'removeFacts',
  'removeRequirements',
  'removeExclusions',
]

function isEligibleSession(session) {
  return Boolean(session && typeof session === 'object' && captureSessionEligible(session))
}

function escapeWorkingMemoryTags(text) {
  return text
    .replace(/<\s*(\/?)\s*working-memory\s*>/gi, (_m, slash) => `‹${slash}working-memory›`)
    .replace(/<\s*(\/?)\s*working-memory\b/gi, (_m, slash) => `‹${slash}working-memory`)
    .replace(/＜\s*(\/?)\s*working-memory\s*＞/gi, (_m, slash) => `‹${slash}working-memory›`)
    .replace(/＜\s*(\/?)\s*working-memory\b/gi, (_m, slash) => `‹${slash}working-memory`)
}

function hasUnsafeSecurityOrPrivacy(raw) {
  if (typeof raw !== 'string') return null
  const normalized = normalizeText(raw)
  if (findSecrets(raw).length > 0 || findSecrets(normalized).length > 0) return 'rejected-secret'
  if (privateMemory(raw) || privateMemory(normalized)) return 'rejected-private'
  return null
}

function cleanText(raw, maxLen) {
  if (typeof raw !== 'string') return ''
  const normalized = normalizeText(raw)
  const sanitized = escapeWorkingMemoryTags(escapeFraming(sanitizeForInjection(normalized)))
  const collapsed = sanitized.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!collapsed) return ''
  const chars = Array.from(collapsed)
  return chars.length <= maxLen ? collapsed : chars.slice(0, maxLen).join('').trim()
}

function createEmptyState() {
  return {
    facts: new Map(),
    requirements: [],
    exclusions: [],
    actions: new Map(),
  }
}

function computeCounts(state) {
  if (!state) return { facts: 0, requirements: 0, exclusions: 0, openActions: 0 }
  let openActions = 0
  for (const action of state.actions.values()) {
    if (action.status === 'open') openActions += 1
  }
  return {
    facts: state.facts.size,
    requirements: state.requirements.length,
    exclusions: state.exclusions.length,
    openActions,
  }
}

function formatSummary(prefix, counts, rejectedCount = 0) {
  const base = `${prefix}：当前确认值 ${counts.facts} 项、必含项 ${counts.requirements} 项、排除项 ${counts.exclusions} 项、待办动作 ${counts.openActions} 项。`
  return rejectedCount > 0 ? `${base} 已拒绝 ${rejectedCount} 项敏感或受限内容。` : base
}

function formatFactLine(entry) {
  const superseded = entry.supersedes ? `（替代旧值: ${entry.supersedes}）` : ''
  const source = entry.source ? `${entry.supersedes ? '' : ' '}[来源: ${entry.source}]` : ''
  return `- ${entry.key}: ${entry.value}${superseded}${source}`
}

function assembleRendered(factLines, reqLines, exclLines, actionLines) {
  const sections = []
  if (factLines.length > 0) sections.push(['当前确认值:', ...factLines].join('\n'))
  if (reqLines.length > 0) sections.push(['必含项:', ...reqLines].join('\n'))
  if (exclLines.length > 0) sections.push(['排除项:', ...exclLines].join('\n'))
  if (actionLines.length > 0) sections.push(['待办动作:', ...actionLines].join('\n'))
  if (sections.length === 0) return ''
  return `<working-memory>\n${HEADER}\n\n${sections.join('\n\n')}\n</working-memory>`
}

function truncateUtf8ToBytes(text, maxBytes) {
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return text
  const chars = Array.from(text)
  let lo = 0
  let hi = chars.length
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    const candidate = chars.slice(0, mid).join('')
    if (Buffer.byteLength(candidate, 'utf8') <= maxBytes) lo = mid
    else hi = mid - 1
  }
  return chars.slice(0, lo).join('').trimEnd()
}

export function createWorkingMemory() {
  const sessions = new WeakMap()

  function getOrCreate(session) {
    let state = sessions.get(session)
    if (!state) {
      state = createEmptyState()
      sessions.set(session, state)
    }
    return state
  }

  function hasState(session) {
    if (!isEligibleSession(session)) return false
    const state = sessions.get(session)
    if (!state) return false
    return (
      state.facts.size > 0 ||
      state.requirements.length > 0 ||
      state.exclusions.length > 0 ||
      state.actions.size > 0
    )
  }

  function disposeSession(session) {
    if (session && typeof session === 'object') {
      sessions.delete(session)
    }
  }

  function read(session) {
    if (!isEligibleSession(session)) {
      return { facts: [], requirements: [], exclusions: [], actions: [] }
    }
    const state = sessions.get(session)
    if (!state) {
      return { facts: [], requirements: [], exclusions: [], actions: [] }
    }
    const facts = [...state.facts.values()].map(entry => ({
      key: entry.key,
      value: entry.value,
      ...(entry.source ? { source: entry.source } : {}),
      ...(entry.supersedes ? { supersedes: entry.supersedes } : {}),
      updatedAt: entry.updatedAt,
    }))
    const actions = [...state.actions.values()].map(entry => ({
      id: entry.id,
      summary: entry.summary,
      status: entry.status,
    }))
    return {
      facts,
      requirements: [...state.requirements],
      exclusions: [...state.exclusions],
      actions,
    }
  }

  function clear(session) {
    if (session && typeof session === 'object') {
      sessions.delete(session)
    }
    const counts = { facts: 0, requirements: 0, exclusions: 0, openActions: 0 }
    return {
      status: 'cleared',
      summary: '已清空本会话临时工作记忆。',
      counts,
    }
  }

  function update(session, input = {}) {
    if (!isEligibleSession(session)) {
      return {
        status: 'unavailable',
        summary: '当前会话不支持工作记忆。',
        counts: { facts: 0, requirements: 0, exclusions: 0, openActions: 0 },
      }
    }

    const state = getOrCreate(session)
    const rejected = []

    if (Array.isArray(input.removeFacts)) {
      for (const rawKey of input.removeFacts) {
        if (typeof rawKey !== 'string') continue
        const cleaned = cleanText(rawKey, MAX_KEY_LEN).toLowerCase()
        if (cleaned) state.facts.delete(cleaned)
      }
    }

    if (Array.isArray(input.removeRequirements)) {
      const targets = new Set()
      for (const item of input.removeRequirements) {
        if (typeof item !== 'string') continue
        const cleaned = cleanText(item, MAX_ITEM_LEN)
        if (cleaned) targets.add(cleaned)
      }
      if (targets.size > 0) {
        state.requirements = state.requirements.filter(entry => !targets.has(entry))
      }
    }

    if (Array.isArray(input.removeExclusions)) {
      const targets = new Set()
      for (const item of input.removeExclusions) {
        if (typeof item !== 'string') continue
        const cleaned = cleanText(item, MAX_ITEM_LEN)
        if (cleaned) targets.add(cleaned)
      }
      if (targets.size > 0) {
        state.exclusions = state.exclusions.filter(entry => !targets.has(entry))
      }
    }

    if (Array.isArray(input.facts)) {
      for (const item of input.facts) {
        if (!item || typeof item !== 'object' || typeof item.key !== 'string' || typeof item.value !== 'string') {
          rejected.push('fact:rejected-invalid')
          continue
        }
        const keyViolation = hasUnsafeSecurityOrPrivacy(item.key)
        if (keyViolation) {
          rejected.push(`fact:${keyViolation}`)
          continue
        }
        const key = cleanText(item.key, MAX_KEY_LEN)
        if (!key) {
          rejected.push('fact:rejected-empty')
          continue
        }
        const valueViolation =
          hasUnsafeSecurityOrPrivacy(item.value) ??
          (typeof item.source === 'string' ? hasUnsafeSecurityOrPrivacy(item.source) : null) ??
          (typeof item.supersedes === 'string' ? hasUnsafeSecurityOrPrivacy(item.supersedes) : null)
        if (valueViolation) {
          rejected.push(`fact:${key}:${valueViolation}`)
          continue
        }
        const value = cleanText(item.value, MAX_VALUE_LEN)
        if (!value) {
          rejected.push(`fact:${key}:rejected-empty`)
          continue
        }
        const source = typeof item.source === 'string' ? cleanText(item.source, MAX_SOURCE_LEN) : ''
        const explicitSupersedes = typeof item.supersedes === 'string' ? cleanText(item.supersedes, MAX_VALUE_LEN) : ''
        const normKey = key.toLowerCase()
        const previous = state.facts.get(normKey)

        let supersedes = ''
        if (explicitSupersedes) {
          supersedes = explicitSupersedes
        } else if (previous && previous.value !== value) {
          supersedes = previous.value
        } else if (previous?.supersedes) {
          supersedes = previous.supersedes
        }

        if (previous) {
          state.facts.delete(normKey)
        } else if (state.facts.size >= MAX_FACTS) {
          const oldestKey = state.facts.keys().next().value
          if (oldestKey !== undefined) state.facts.delete(oldestKey)
        }

        const entry = {
          key,
          value,
          ...(source ? { source } : {}),
          ...(supersedes ? { supersedes } : {}),
          updatedAt: Date.now(),
        }
        if (!frameIntegrity(formatFactLine(entry)).ok) {
          rejected.push(`fact:${key}:rejected-framing`)
          continue
        }
        state.facts.set(normKey, entry)
      }
    }

    if (Array.isArray(input.requirements)) {
      for (const rawItem of input.requirements) {
        if (typeof rawItem !== 'string') {
          rejected.push('requirement:rejected-invalid')
          continue
        }
        const violation = hasUnsafeSecurityOrPrivacy(rawItem)
        if (violation) {
          rejected.push(`requirement:${violation}`)
          continue
        }
        const cleaned = cleanText(rawItem, MAX_ITEM_LEN)
        if (!cleaned) continue
        if (!frameIntegrity(cleaned).ok) {
          rejected.push('requirement:rejected-framing')
          continue
        }
        if (!state.requirements.includes(cleaned)) {
          while (state.requirements.length >= MAX_ITEMS) state.requirements.shift()
          state.requirements.push(cleaned)
        }
      }
    }

    if (Array.isArray(input.exclusions)) {
      for (const rawItem of input.exclusions) {
        if (typeof rawItem !== 'string') {
          rejected.push('exclusion:rejected-invalid')
          continue
        }
        const violation = hasUnsafeSecurityOrPrivacy(rawItem)
        if (violation) {
          rejected.push(`exclusion:${violation}`)
          continue
        }
        const cleaned = cleanText(rawItem, MAX_ITEM_LEN)
        if (!cleaned) continue
        if (!frameIntegrity(cleaned).ok) {
          rejected.push('exclusion:rejected-framing')
          continue
        }
        if (!state.exclusions.includes(cleaned)) {
          while (state.exclusions.length >= MAX_ITEMS) state.exclusions.shift()
          state.exclusions.push(cleaned)
        }
      }
    }

    if (Array.isArray(input.actions)) {
      for (const item of input.actions) {
        if (!item || typeof item !== 'object' || typeof item.id !== 'string' || typeof item.summary !== 'string') {
          rejected.push('action:rejected-invalid')
          continue
        }
        const idViolation = hasUnsafeSecurityOrPrivacy(item.id)
        if (idViolation) {
          rejected.push(`action:${idViolation}`)
          continue
        }
        const id = cleanText(item.id, MAX_KEY_LEN)
        if (!id) {
          rejected.push('action:rejected-empty')
          continue
        }
        const summaryViolation = hasUnsafeSecurityOrPrivacy(item.summary)
        if (summaryViolation) {
          rejected.push(`action:${id}:${summaryViolation}`)
          continue
        }
        const summary = cleanText(item.summary, MAX_ITEM_LEN)
        if (!summary) {
          rejected.push(`action:${id}:rejected-empty`)
          continue
        }
        if (!frameIntegrity(`${id}: ${summary}`).ok) {
          rejected.push(`action:${id}:rejected-framing`)
          continue
        }
        const normId = id.toLowerCase()
        const status = item.status === 'done' ? 'done' : 'open'
        if (state.actions.has(normId)) {
          state.actions.delete(normId)
        } else if (state.actions.size >= MAX_ITEMS) {
          const oldestId = state.actions.keys().next().value
          if (oldestId !== undefined) state.actions.delete(oldestId)
        }
        state.actions.set(normId, { id, summary, status })
      }
    }

    const counts = computeCounts(state)
    return {
      status: 'updated',
      summary: formatSummary('已更新本会话临时工作记忆', counts, rejected.length),
      counts,
      ...(rejected.length ? { rejected } : {}),
    }
  }

  function render(session, { includeSuperseded = true } = {}) {
    if (!hasState(session)) return ''
    const state = sessions.get(session)
    const factLines = [...state.facts.values()].map(entry => formatFactLine(includeSuperseded ? entry : { ...entry, supersedes: undefined }))
    const reqLines = state.requirements.map(item => `- ${item}`)
    const exclLines = state.exclusions.map(item => `- ${item}`)
    const actionLines = [...state.actions.values()].map(
      action => `- [${action.status === 'done' ? 'x' : ' '}] ${action.id}: ${action.summary}`,
    )

    const buckets = [factLines, reqLines, exclLines, actionLines]
    let rendered = assembleRendered(factLines, reqLines, exclLines, actionLines)

    // Trim oldest entries from the largest non-empty section first to preserve
    // recent state across sections while staying strictly <= 1800 UTF-8 bytes.
    while (rendered && Buffer.byteLength(rendered, 'utf8') > MAX_RENDER_BYTES) {
      let target = null
      for (const bucket of buckets) {
        if (bucket.length > (target?.length ?? 0)) target = bucket
      }
      if (!target || target.length === 0) break
      if (target.length > 1) {
        target.shift()
      } else {
        // When every remaining section has at most 1 line, drop from the tail section.
        let dropped = false
        for (let i = buckets.length - 1; i >= 0; i -= 1) {
          if (buckets[i].length > 0) {
            buckets[i].pop()
            dropped = true
            break
          }
        }
        if (!dropped) break
      }
      rendered = assembleRendered(factLines, reqLines, exclLines, actionLines)
    }

    if (rendered && Buffer.byteLength(rendered, 'utf8') > MAX_RENDER_BYTES) {
      const overhead = Buffer.byteLength(`<working-memory>\n${HEADER}\n\n\n</working-memory>`, 'utf8')
      const budget = Math.max(0, MAX_RENDER_BYTES - overhead)
      const body = truncateUtf8ToBytes(
        [...factLines, ...reqLines, ...exclLines, ...actionLines].join('\n'),
        budget,
      )
      rendered = body ? `<working-memory>\n${HEADER}\n\n${body}\n</working-memory>` : ''
    }

    if (rendered && !frameIntegrity(rendered).ok) return ''
    return rendered
  }

  return {
    hasState,
    disposeSession,
    read,
    clear,
    update,
    render,
  }
}

export function defineWorkingMemoryTool(workingMemory) {
  return {
    name: 'memory_working_state',
    description:
      '记录或查看当前会话的临时工作记忆（仅当前会话有效，不写入长期记忆库）：用于在多来源核对或连续操作中记录最新确认值（自动标记被替代的旧值）、必含项、排除项与待办/已完成动作。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ['update', 'read', 'clear'] },
        facts: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['key', 'value'],
            properties: {
              key: { type: 'string' },
              value: { type: 'string' },
              source: { type: 'string' },
              supersedes: { type: 'string' },
            },
          },
        },
        requirements: { type: 'array', items: { type: 'string' } },
        exclusions: { type: 'array', items: { type: 'string' } },
        actions: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['id', 'summary'],
            properties: {
              id: { type: 'string' },
              summary: { type: 'string' },
              status: { type: 'string', enum: ['open', 'done'] },
            },
          },
        },
        removeFacts: { type: 'array', items: { type: 'string' } },
        removeRequirements: { type: 'array', items: { type: 'string' } },
        removeExclusions: { type: 'array', items: { type: 'string' } },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['status', 'summary', 'counts'],
        properties: {
          status: { type: 'string' },
          summary: { type: 'string' },
          counts: {
            type: 'object',
            additionalProperties: false,
            required: ['facts', 'requirements', 'exclusions', 'openActions'],
            properties: {
              facts: { type: 'integer' },
              requirements: { type: 'integer' },
              exclusions: { type: 'integer' },
              openActions: { type: 'integer' },
            },
          },
          rejected: { type: 'array', items: { type: 'string' } },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.summary }],
    },
    async execute(args = {}, exec) {
      const session = exec?.agent?.session
      if (!isEligibleSession(session)) {
        return {
          status: 'unavailable',
          summary: '当前会话不支持工作记忆。',
          counts: { facts: 0, requirements: 0, exclusions: 0, openActions: 0 },
        }
      }
      const hasUpdateFields = UPDATE_FIELDS.some(field => Array.isArray(args?.[field]))
      const action = args?.action ?? (hasUpdateFields ? 'update' : 'read')
      if (action === 'clear') return workingMemory.clear(session)
      if (action === 'read') {
        const snapshot = workingMemory.read(session)
        const counts = {
          facts: snapshot.facts.length,
          requirements: snapshot.requirements.length,
          exclusions: snapshot.exclusions.length,
          openActions: snapshot.actions.filter(item => item.status === 'open').length,
        }
        const rendered = workingMemory.render(session)
        return {
          status: 'read',
          summary: rendered || '当前会话暂无临时工作记忆。',
          counts,
        }
      }
      return workingMemory.update(session, args)
    },
  }
}
