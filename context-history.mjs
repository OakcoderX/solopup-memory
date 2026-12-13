/** Remove this plugin's superseded context sections, never ordinary conversation. */
import { createHash, randomUUID } from 'node:crypto'
import { optionalService } from './host-services.mjs'

export const MEMORY_CONTEXT_NAME = 'memory:index'
export const DAILY_CONTEXT_NAME = 'memory:daily'
export const RETAINED_CONTEXT_NAME = 'memory:retained-version'
export const RETAINED_CONTEXT_TEXT = 'SoloPup 本空间可见记忆仍有效。'
const ownedName = name => name === MEMORY_CONTEXT_NAME || name === DAILY_CONTEXT_NAME
const RETIRABLE_CONTEXTS = ['memory:bridge', 'memory:continuity', 'memory:working', 'memory:protocol', 'memory:closing-checklist']
const noRetiredSections = Object.freeze([])
export const HISTORY_PROJECTION_KEY = 'dsh-memory:context-history'
const MAX_TRACKED = 4096
const SNAPSHOT_HEADER = 'Current runtime context. This snapshot supersedes earlier runtime-context snapshots.'
const REMINDER_HEADERS = [
  'The following information describes your current session:',
  'The following information describes your current session. It replaces earlier versions of this context, including any retained in conversation summaries.',
]
const CLEARED = '[dsh-memory] The memory:index section of this historical snapshot has been removed.'
const fail = (code) => { throw new Error(code) }
const sectionOwned = (message, retiredSections) => message?.source?.kind === 'runtime-context' &&
  Array.isArray(message.source.sections) && message.source.sections.some(s => ownedName(s?.name) || retiredSections.includes(s?.name))
const framed = (message) => message?.source?.kind === 'runtime-context' &&
  message.content?.some(b => b?.type === 'text' && typeof b.text === 'string' && ['<memory-store>', '<recent-daily-notes>'].some(tag => b.text.includes(tag)))

function joinSections(sections, header) {
  if (!sections.length) return CLEARED
  const body = sections.map(section => section.text).join('\n\n')
  if (header === SNAPSHOT_HEADER) return `${header}\n\n${body}`
  // The newer DSH projection escapes closing tags within the reminder body.
  const escaped = body.replace(/<\/system-reminder\s*>/gi, tag => `<\\${tag.slice(1)}`)
  return `<system-reminder>\n${header}\n\n${escaped}\n</system-reminder>`
}

export function memoryContextProjection(retiredSections = noRetiredSections) {
  const retired = [...retiredSections]
  // The host refolds older checkpoints when a version changes. Each subset has
  // a distinct version because it may recognize previously untracked events.
  const stateVersion = 1 + RETIRABLE_CONTEXTS.reduce((mask, name, index) =>
    mask + (retired.includes(name) ? 2 ** index : 0), 0)
  if (retired.some(name => !RETIRABLE_CONTEXTS.includes(name))) fail('memory-context-invalid-retired-section')
  return {
    key: HISTORY_PROJECTION_KEY, stateVersion,
    // Host-only checkpoints contain identities, not copies of memory text.
    stateSchema: { parse(value) {
      if (!value || Object.keys(value).some(k=>!['nodes','overflow'].includes(k)) || typeof value.overflow !== 'boolean' ||
        !Array.isArray(value.nodes) || value.nodes.length > MAX_TRACKED) fail('memory-context-invalid-checkpoint')
      const ids=new Set(),seqs=new Set()
      for(const row of value.nodes){
        if(!row || Object.keys(row).some(k=>!['id','seq'].includes(k)) || typeof row.id!=='string' || !row.id.length || row.id.length>128 ||
          !Number.isSafeInteger(row.seq) || row.seq<0 || ids.has(row.id) || seqs.has(row.seq)) fail('memory-context-invalid-checkpoint')
        ids.add(row.id);seqs.add(row.seq)
      }
      return {nodes:value.nodes.map(r=>({...r})),overflow:value.overflow}
    } },
    init:()=>({nodes:[],overflow:false}),
    apply(state,event){
      const removed=event?.surfaceOp?.op==='replace'?new Set(event.sourceEventSeqs??[]):new Set()
      let nodes=removed.size?state.nodes.filter(row=>!removed.has(row.seq)):state.nodes
      const message=event?.type==='user/message'?event.data:undefined
      if(sectionOwned(message, retired)||framed(message)){
        if(nodes.length===MAX_TRACKED)return{nodes,overflow:true}
        nodes=[...nodes,{id:message.id,seq:event.seq}]
      }
      return nodes===state.nodes?state:{nodes,overflow:state.overflow}
    },
  }
}

/** A section's recorded provenance must reproduce its exact rendered snapshot. */
function ownedSnapshot(message, retiredSections) {
  if(!sectionOwned(message, retiredSections)){
    if(framed(message))fail('memory-context-unattributed-history')
    return undefined
  }
  const sections=message.source.sections
  if(message.role!=='user' || message.content?.length!==1 || message.content[0]?.type!=='text' ||
    sections.some(s=>!s || typeof s.name!=='string' || typeof s.text!=='string') ||
    [MEMORY_CONTEXT_NAME, DAILY_CONTEXT_NAME, ...retiredSections].some(name => sections.filter(s => s.name === name).length > 1)) fail('memory-context-render-mismatch')
  const text = message.content[0].text
  const header = [SNAPSHOT_HEADER, ...REMINDER_HEADERS].find(candidate => text === joinSections(sections, candidate))
  if (!header) fail('memory-context-render-mismatch')
  const memory = sections.find(section => section.name === MEMORY_CONTEXT_NAME)
  const daily = sections.find(section => section.name === DAILY_CONTEXT_NAME)
  const retired = sections.some(section => retiredSections.includes(section.name))
  return { header, memory, daily, retired }
}

export function reconcileMemoryContext(session, state, currentText, renderDaily = () => '', pinSessionPrefix = false, retiredSections = noRetiredSections) {
  if(typeof session?.deriveMessages!=='function')return{replaced:0}
  const visible=session.deriveMessages().map(message=>({message,owned:ownedSnapshot(message, retiredSections)})).filter(row=>row.owned!==undefined)
  if(!visible.length)return{replaced:0}
  const currentDaily = visible.some(row => row.owned.daily) ? renderDaily(session) : ''
  const indexCount = visible.filter(row => row.owned.memory).length
  const dailyCount = visible.filter(row => row.owned.daily).length
  if (pinSessionPrefix && currentText && indexCount === 1 && dailyCount <= 1 &&
      visible.every(({owned}) => !owned.retired) &&
      visible.every(({owned}) => !owned.memory || owned.memory.text === currentText) &&
      visible.every(({owned}) => !owned.daily || (owned.daily.text && currentDaily.includes(owned.daily.text)))) {
    return { replaced: 0 }
  }
  const staleCurrent = ({owned}) =>
    (owned.memory && (indexCount > 1 || owned.memory.text !== currentText)) ||
    (owned.daily && (dailyCount > 1 || owned.daily.text !== currentDaily))
  const stale = visible.filter(row => row.owned.retired || staleCurrent(row))
  if (!stale.length) return { replaced: 0 }
  if(!state || state.overflow)fail(state?.overflow?'memory-context-history-limit':'memory-context-history-unavailable')
  const byId=new Map(state.nodes.map(row=>[row.id,row.seq])), active=new Set(session.surface?.nodes??[])
  // Validate every replacement before the first append; never guess a source seq.
  const plans=stale.map(row=>{
    const {message,owned}=row
    const seq=byId.get(message.id)
    if(!Number.isSafeInteger(seq)||!active.has(seq))fail('memory-context-unmapped-history')
    const replaceCurrent = staleCurrent(row)
    const sections=message.source.sections.filter(s => !(replaceCurrent && ownedName(s.name)) && !retiredSections.includes(s.name)).map(s=>({...s}))
    const replacement={id:randomUUID(),role:'user',content:[{type:'text',text:joinSections(sections,owned.header)}],
      source:sections.length?{...message.source,sections}:{kind:'runtime-context'}}
    return{seq,replacement}
  })
  for(const plan of plans){
    try{session.append('user/message',plan.replacement,{surfaceOp:{op:'replace',startSeq:plan.seq,endSeq:plan.seq},sourceEventSeqs:[plan.seq]})}
    catch{fail('memory-context-rewrite-failed')}
  }
  return{replaced:plans.length}
}

/** Requests are frozen by the host: reject stale inputs instead of editing them. */
export function assertCurrentMemoryRequest(messages,currentText, renderDaily = () => '', retiredSections = noRetiredSections) {
  const contexts=(messages??[]).map(message => ownedSnapshot(message, retiredSections)).filter(context=>context!==undefined)
  // Other providers may change after our boundary check and cause the host to
  // append an otherwise identical memory section. Duplication alone is safe;
  // every retained copy must still equal the current memory view.
  if(contexts.some(context=>context.retired || (context.memory && context.memory.text!==currentText)))fail('memory-context-stale-request')
  const daily = contexts.filter(context => context.daily)
  if (daily.length) {
    const currentDaily = renderDaily()
    if (daily.some(context => context.daily.text !== currentDaily)) fail('memory-context-stale-request')
  }
  return contexts.filter(context => context.memory).length
}

/** One native slot for the payload and a data-free continuation across shared reminders. */
export function registerMemoryContext(ctx, definition, history) {
  if (typeof history?.retainsCurrent !== 'function') return ctx.systemPrompt.context(definition)
  const assemblies = new WeakMap()
  const slots = (assembly, slot) => {
    const scoped = typeof assembly === 'object' && assembly !== null
    const cached = scoped ? assemblies.get(assembly) : undefined
    if (cached && cached.slot !== slot) {
      assemblies.delete(assembly)
      return cached.current[slot]
    }
    const text = definition.text(assembly)
    const retained = history.retainsCurrent(assembly?.agent?.session, text)
    const current = { payload: retained ? '' : text, marker: retained ? RETAINED_CONTEXT_TEXT : '' }
    if (scoped) assemblies.set(assembly,{slot,current})
    return current[slot]
  }
  ctx.systemPrompt.context({ ...definition, text: assembly => slots(assembly,'payload') })
  ctx.systemPrompt.context({ ...definition, name: RETAINED_CONTEXT_NAME, order: definition.order + 0.1,
    interpolate: false, text: assembly => slots(assembly,'marker') })
}

function hasRetainedCurrent(session, currentText, retiredSections, stateOf) {
  if (!currentText || typeof session?.deriveMessages !== 'function') return false
  const state = stateOf(session)
  if (!state || state.overflow) return false
  // The projection tracks active native section events, including replacements and compaction.
  const messages = typeof session.eventAt === 'function'
    ? state.nodes.map(row=>session.eventAt(row.seq)?.data)
    : session.deriveMessages()
  let existing = false
  for (const message of messages) {
    const snapshot = ownedSnapshot(message, retiredSections)
    if (!snapshot?.memory) continue
    if (existing || snapshot.retired || snapshot.memory.text !== currentText) return false
    existing = true
  }
  return existing
}

function assertRetainedContext(messages, currentText, copies) {
  const latest = messages.findLast(message => message.source?.kind === 'runtime-context')
  const sections = latest?.source.sections
  const acknowledged = sections?.some(section =>
    (section.name === MEMORY_CONTEXT_NAME && section.text === currentText) ||
    (section.name === RETAINED_CONTEXT_NAME && section.text === RETAINED_CONTEXT_TEXT))
  if (copies !== 1 || !acknowledged) fail('memory-context-retention-invalid')
}

/**
 * DSH refreshes the entire shared snapshot when the retention marker first
 * appears. If the newer snapshot carries the exact same adjacent sections,
 * keep those sections there and retain only memory in the earlier snapshot.
 * Both originals stay in the log. Reaffirm the latest snapshot last because
 * rc.5 follows committed runtime-context events when deciding whether to refresh.
 */
function trimRepeatedContext(session, currentText, retiredSections) {
  if (!currentText || typeof session.eventAt !== 'function') return
  const snapshots = session.surface.nodes.map(seq => ({ seq, event: session.eventAt(seq) }))
    .filter(({ event }) => event?.type === 'user/message' && event.data?.source?.kind === 'runtime-context')
  const latest = snapshots.at(-1)
  const current = latest?.event.data
  if (!current?.source.sections?.some(section => section.name === RETAINED_CONTEXT_NAME && section.text === RETAINED_CONTEXT_TEXT)) return
  const marker = ownedSnapshot(current, [...retiredSections, RETAINED_CONTEXT_NAME])
  if (!marker || marker.memory || marker.daily ||
      current.source.sections.some(section => retiredSections.includes(section.name))) return
  const earlier = snapshots.slice(0, -1).filter(({ event }) =>
    event.data.source.sections?.some(section => section.name === MEMORY_CONTEXT_NAME))
  if (earlier.length !== 1) return
  const prior = earlier[0]
  const original = prior.event.data
  const owned = ownedSnapshot(original, retiredSections)
  if (owned?.memory?.text !== currentText || owned.daily || owned.retired) return
  const adjacent = original.source.sections.filter(section => section.name !== MEMORY_CONTEXT_NAME)
  const repeated = current.source.sections.filter(section => section.name !== RETAINED_CONTEXT_NAME)
  if (!adjacent.length || adjacent.length !== repeated.length || !adjacent.every((section, index) =>
    section.name === repeated[index].name && section.text === repeated[index].text)) return
  const replace = (seq, message, sections, header) => {
    session.append('user/message', { ...message, id: randomUUID(), source: { ...message.source, sections },
      content: [{ type: 'text', text: joinSections(sections, header) }],
    }, { surfaceOp: { op: 'replace', startSeq: seq, endSeq: seq }, sourceEventSeqs: [seq] })
  }
  replace(prior.seq, original, [owned.memory], SNAPSHOT_HEADER)
  replace(latest.seq, current, current.source.sections, marker.header)
}

/** Stock DSH compaction passes a mutable copy of the replay prefix to the LLM. */
function omitMemoryFromSummary(messages, retiredSections) {
  const excluded = [...retiredSections, RETAINED_CONTEXT_NAME]
  let changed = false
  const replay = messages.flatMap(message => {
    const snapshot = ownedSnapshot(message, excluded)
    if (!snapshot) return [message]
    changed = true
    const sections = message.source.sections.filter(section => !ownedName(section.name) && !excluded.includes(section.name))
    return sections.length ? [{ ...message, source: { ...message.source, sections },
      content: [{ type: 'text', text: joinSections(sections, snapshot.header) }] }] : []
  })
  if (changed) {
    if (Object.isFrozen(messages) || Object.isSealed(messages)) fail('memory-compaction-prefix-immutable')
    for (let index = 0; index < replay.length; index++) messages[index] = replay[index]
    messages.length = replay.length
  }
}

export function setupMemoryHistory(ctx,render,onVerifiedRequest,renderDaily, {
  pinSessionPrefix = false, retiredSections = noRetiredSections, verifyEmptyRequests = false, retainCurrent = false,
} = {}) {
  const projections = optionalService(ctx, 'sessionProjections')
  if(typeof projections?.register!=='function')return{available:false,observe:()=>{}}
  const retired = [...retiredSections]
  const registration=projections.register(memoryContextProjection(retired))
  // DSH 0.2.2 returns a callable thenable. Await it before publishing hooks,
  // while retaining synchronous support for the older registry API.
  const ready=handle=>{
    // Disposal can win after the host resolves registration but before this
    // continuation runs. The owning fiber already releases its registration.
    if(ctx.fiber?.uid===null)return{available:false,observe:()=>{}}
    return installMemoryHistory(ctx,render,typeof handle?.stateOf==='function'
      ? session=>handle.stateOf(session)
      : typeof projections.stateOf==='function'
        ? session=>projections.stateOf(session,HISTORY_PROJECTION_KEY)
        : undefined, onVerifiedRequest,renderDaily,{pinSessionPrefix, retiredSections:retired, verifyEmptyRequests, retainCurrent})
  }
  return typeof registration?.then==='function'?Promise.resolve(registration).then(ready):ready(registration)
}

function installMemoryHistory(ctx,render,stateOf,onVerifiedRequest,renderDaily,{pinSessionPrefix, retiredSections, verifyEmptyRequests, retainCurrent}) {
  if(!stateOf)fail('memory-context-reader-unavailable')
  const sessions=new Map()
  const foregroundSignals=new WeakMap()
  const cwdFor=(session,fallback)=>typeof ctx.workingDirectory?.get==='function'?ctx.workingDirectory.get(session):fallback
  const refresh=(input,next)=>{
    const session=input.agent?.session
    if(!session)fail('memory-context-session-unavailable')
    const cwd=cwdFor(session)
    sessions.set(session.id,{ref:new WeakRef(session),cwd})
    const text=render(cwd,session)
    reconcileMemoryContext(session,stateOf(session),text,renderDaily,pinSessionPrefix,retiredSections)
    if (retainCurrent && !input.signal?.aborted) trimRepeatedContext(session,text,retiredSections)
    return next()
  }
  // Run before pre-step consumers (including summarizers), then recheck at
  // request preparation because other pre-step work may have changed history.
  ctx.on('agent/pre-step',refresh,{prepend:true})
  ctx.on('agent/request',(input,next)=>refresh(input,()=>{
    if (verifyEmptyRequests && input.signal) foregroundSignals.set(input.signal, input.agent.session.id)
    return next()
  }))
  ctx.on('session/disposed',session=>sessions.delete(session.id))
  ctx.on('llm/stream',(request,next)=>{
    if (retainCurrent && request.purpose === 'compaction') {
      omitMemoryFromSummary(request.messages ?? [], retiredSections)
      return next()
    }
    const foreground = verifyEmptyRequests && request.signal && typeof request.sessionId === 'string' &&
      foregroundSignals.get(request.signal) === request.sessionId
    if (foreground) foregroundSignals.delete(request.signal)
    const owned=(request.messages??[]).some(m=>sectionOwned(m,retiredSections)||framed(m))
    if(owned || foreground){
      const stored=sessions.get(request.sessionId),session=stored?.ref.deref()
      if(!session)fail('memory-context-session-unavailable')
      let rules
      const text = render(cwdFor(session, stored.cwd), session, currentRules => { rules = currentRules })
      const copies = assertCurrentMemoryRequest(request.messages, text, () => {
        const daily = renderDaily?.(session) ?? ''
        const snapshots = request.messages.map(message => ownedSnapshot(message, retiredSections)).filter(Boolean)
        const old = snapshots.find(snapshot => snapshot.daily)?.daily.text
        return pinSessionPrefix && text && old && snapshots.every(snapshot => !snapshot.memory || snapshot.memory.text === text) && daily.includes(old) ? old : daily
      }, retiredSections)
      if (retainCurrent && foreground && text) assertRetainedContext(request.messages, text, copies)
      const verified = (copies && text && rules) || (foreground && !text)
      if (verified && (!verifyEmptyRequests || foreground) && !request.signal?.aborted) {
        const sha256 = createHash('sha256').update(text).digest('hex')
        const ownedContextBytes = copies * Buffer.byteLength(text)
        onVerifiedRequest?.({ session, sha256, rules: rules ?? [], copies, ownedContextBytes })
      }
    }
    return next()
  })
  return{available:true,...(retainCurrent ? {retainsCurrent:(session,text)=>hasRetainedCurrent(session,text,retiredSections,stateOf)} : {}),observe(session,cwd){
    if(!session)return
    sessions.set(session.id,{ref:new WeakRef(session),cwd})
  }}
}
