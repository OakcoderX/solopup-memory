import {test} from 'node:test'
import assert from 'node:assert/strict'
import {memoryContextProjection,reconcileMemoryContext,assertCurrentMemoryRequest,registerMemoryContext,setupMemoryHistory,HISTORY_PROJECTION_KEY,RETAINED_CONTEXT_NAME,RETAINED_CONTEXT_TEXT} from '../context-history.mjs'
const header='Current runtime context. This snapshot supersedes earlier runtime-context snapshots.'
const snapshot=(id,sections)=>({id,role:'user',source:{kind:'runtime-context',form:'snapshot',sections},content:[{type:'text',text:header+'\n\n'+sections.map(s=>s.text).join('\n\n')}]})
const context=(id,text,extra=[])=>snapshot(id,[{name:'memory:index',text},...extra])
const freeze=value=>{if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value)}return value}
function fixture(messages, retiredSections){
 const unit=memoryContextProjection(retiredSections);let state=unit.init();const events=[];const nodes=[]
 const accept=(message,sourceSeq)=>{const event=freeze({type:'user/message',seq:events.length,data:structuredClone(message),...(sourceSeq===undefined?{surfaceOp:'append'}:{surfaceOp:{op:'replace',startSeq:sourceSeq,endSeq:sourceSeq},sourceEventSeqs:[sourceSeq]})});events.push(event);if(sourceSeq===undefined)nodes.push(event.seq);else{const at=nodes.indexOf(sourceSeq);assert.ok(at>=0);nodes.splice(at,1,event.seq)}state=unit.apply(state,event);return event}
 for(const m of messages)accept(m)
 return{events,eventAt:seq=>events[seq],get state(){return state},deriveMessages(){return nodes.map(seq=>events[seq].data)},surface:{nodes},append(type,message,opts){assert.equal(type,'user/message');assert.equal(message.role,'user');assert.deepEqual(opts.surfaceOp,{op:'replace',startSeq:opts.sourceEventSeqs[0],endSeq:opts.sourceEventSeqs[0]});assert.equal(opts.sourceEventSeqs.length,1);return accept(message,opts.sourceEventSeqs[0])},accept}
}

test('历史投影仅保存身份和序号，恢复校验不接受正文、重复身份或非法序号',()=>{
 const f=fixture([context('ctx-one','private synthetic text')]),schema=memoryContextProjection().stateSchema
 assert.deepEqual(f.state,{nodes:[{id:'ctx-one',seq:0}],overflow:false})
 assert.ok(!JSON.stringify(f.state).includes('private'))
 assert.deepEqual(schema.parse(JSON.parse(JSON.stringify(f.state))),f.state)
 for(const value of [{...f.state,prompt:'secret'},{nodes:[{id:'one',seq:-1}],overflow:false},{nodes:[{id:'one',seq:0},{id:'one',seq:1}],overflow:false},{nodes:[{id:'one',seq:0,body:'secret'}],overflow:false}])assert.throws(()=>schema.parse(value),/invalid-checkpoint/)
})
test('一份未变化的记忆快照不重写历史或制造新事件',()=>{
 const f=fixture([context('ctx-one','current')]);assert.deepEqual(reconcileMemoryContext(f,f.state,'current'),{replaced:0});assert.equal(f.events.length,1)
})
test('变更只移除命名记忆节，保留其他插件来源、用户原话及普通消息',()=>{
 const literal='<memory-store>original owner quotation</memory-store>'
 const owner={id:'owner',source:{kind:'user'},content:[{type:'text',text:literal}]}
 const f=fixture([owner,context('old',literal,[{name:'other-provider',text:'preserve {{literal}} exactly'}])])
 const original=JSON.stringify(f.events)
 assert.equal(reconcileMemoryContext(f,f.state,'new').replaced,1)
 const active=f.deriveMessages();assert.deepEqual(active[0],owner)
 assert.deepEqual(active[1].source.sections,[{name:'other-provider',text:'preserve {{literal}} exactly'}])
 assert.equal(active[1].content[0].text,header+'\n\npreserve {{literal}} exactly')
 assert.equal(JSON.stringify(f.events.slice(0,2)),original)
 assert.equal(f.state.nodes.length,0)
})
test('整个记忆节变空仍从旧活动快照移除，保留审计原事件',()=>{
 const f=fixture([context('old','withdraw me')]);reconcileMemoryContext(f,f.state,'')
 assert.ok(!JSON.stringify(f.deriveMessages()).includes('withdraw me'))
 assert.ok(JSON.stringify(f.events[0]).includes('withdraw me'))
 assert.equal(f.deriveMessages()[0].source.kind,'runtime-context')
})
test('多个旧快照全部处理，不能只清最后一份；普通同文对话不动',()=>{
 const f=fixture([context('a','old'),{id:'assistant-quote',source:{kind:'user'},content:[{type:'text',text:'old'}]},context('b','old',[{name:'second',text:'also keep'}])])
 assert.equal(reconcileMemoryContext(f,f.state,'current').replaced,2)
 const active=f.deriveMessages();assert.equal(active[1].content[0].text,'old')
 assert.ok(active[2].content[0].text.includes('also keep'))
 assert.ok(!active[0].content[0].text.includes('\n\nold'))
})
test('无来源旧框架不猜测删除，明确拒绝；原用户引用框架不冒充可删记忆',()=>{
 const m={id:'legacy',source:{kind:'runtime-context'},content:[{type:'text',text:'<memory-store>legacy</memory-store>'}]}
 const f=fixture([m]);assert.throws(()=>reconcileMemoryContext(f,f.state,''),/unattributed-history/);assert.equal(f.events.length,1)
 assert.doesNotThrow(()=>assertCurrentMemoryRequest([{...m,source:{kind:'user'}}],''))
})
test('来源节与渲染正文不一致时在第一笔改写之前拒绝，防误删其他内容',()=>{
 const a=context('valid','old'),b=context('tampered','old');b.content[0].text+=' unrelated prose'
 const f=fixture([a,b]);assert.throws(()=>reconcileMemoryContext(f,f.state,'new'),/render-mismatch/);assert.equal(f.events.length,2)
})
test('DSH 0.2.2-rc.3 首次与刷新包装可回放，撤换旧记忆时保留宿主包装与其他节',()=>{
 const first='The following information describes your current session:'
 const refresh='The following information describes your current session. It replaces earlier versions of this context, including any retained in conversation summaries.'
 const other={name:'other-provider',text:'keep </SYSTEM-REMINDER > exactly'}
 const renderedOther='keep <\\/SYSTEM-REMINDER > exactly'
 const old=context('legacy','legacy memory'), initial=context('initial','first memory',[other]), updated=context('updated','current memory',[other])
 initial.content[0].text=`<system-reminder>\n${first}\n\nfirst memory\n\n${renderedOther}\n</system-reminder>`
 updated.content[0].text=`<system-reminder>\n${refresh}\n\ncurrent memory\n\n${renderedOther}\n</system-reminder>`
 assert.doesNotThrow(()=>assertCurrentMemoryRequest([updated],'current memory'))
 assert.throws(()=>assertCurrentMemoryRequest([initial],'current memory'),/stale-request/)
 const f=fixture([old,initial,updated]);const original=JSON.stringify(f.events)
 assert.deepEqual(reconcileMemoryContext(f,f.state,'current memory'),{replaced:3})
 assert.equal(JSON.stringify(f.events.slice(0,3)),original)
 assert.deepEqual(f.deriveMessages().slice(1).map(m=>m.source.sections),[[other],[other]])
 assert.deepEqual(f.deriveMessages().slice(1).map(m=>m.content[0].text),[first,refresh].map(intro=>`<system-reminder>\n${intro}\n\n${renderedOther}\n</system-reminder>`))
 assert.doesNotThrow(()=>assertCurrentMemoryRequest(f.deriveMessages(),'current memory'))
 const tampered=structuredClone(updated);tampered.content[0].text=tampered.content[0].text.replace(renderedOther,other.text)
 assert.throws(()=>assertCurrentMemoryRequest([tampered],'current memory'),/render-mismatch/)
})
test('映射缺失、非活动序号或超限状态不能猜位置改写',()=>{
 for(const state of [undefined,{nodes:[],overflow:false},{nodes:[{id:'old',seq:5}],overflow:false},{nodes:[{id:'old',seq:0}],overflow:true}]){
  const f=fixture([context('old','old')]);assert.throws(()=>reconcileMemoryContext(f,state,'new'),/history-unavailable|unmapped-history|history-limit/);assert.equal(f.events.length,1)
 }
})
test('替换失败显式阻断，不吞掉错误继续携带旧快照',()=>{
 const f=fixture([context('old','old')]);f.append=()=>{throw new Error('synthetic failure')}
 assert.throws(()=>reconcileMemoryContext(f,f.state,'new'),/rewrite-failed/)
})
test('已冻结请求只作检查；任一旧正文被拒绝，同文当前快照不因其他来源更新而误阻断',()=>{
 const messages=freeze([context('old','old')]),before=JSON.stringify(messages)
 assert.throws(()=>assertCurrentMemoryRequest(messages,'new'),/stale-request/)
 assert.equal(JSON.stringify(messages),before)
 assert.doesNotThrow(()=>assertCurrentMemoryRequest(messages,'old'))
 assert.doesNotThrow(()=>assertCurrentMemoryRequest([context('a','same'),context('b','same')],'same'))
 assert.throws(()=>assertCurrentMemoryRequest([context('a','old'),context('b','same')],'same'),/stale-request/)
})
test('压缩替换使相关投影身份退场；无关事件复用状态引用',()=>{
 const unit=memoryContextProjection(),f=fixture([context('one','x'),context('two','y')])
 const old=f.state;assert.equal(unit.apply(old,{type:'step/end'}),old)
 const next=unit.apply(old,{type:'user/message',data:{source:{kind:'user'}},surfaceOp:{op:'replace',startSeq:0,endSeq:0},sourceEventSeqs:[0]})
 assert.deepEqual(next.nodes,[{id:'two',seq:1}])
})
test('投影超过4096个仍活跃节点时保留有界状态并明确标超限',()=>{
 const unit=memoryContextProjection();let state=unit.init()
 for(let i=0;i<4097;i++)state=unit.apply(state,{type:'user/message',seq:i,data:context('id-'+i,'old')})
 assert.equal(state.nodes.length,4096);assert.equal(state.overflow,true)
})
test('宿主缺历史服务时不伪造能力；未声明服务的反射错误不会破坏旧六工具',()=>{
 const ctx={reflect:{get(){return undefined}},get sessionProjections(){throw new Error('undeclared service')}}
 const history=setupMemoryHistory(ctx,()=> '');assert.equal(history.available,false);assert.doesNotThrow(()=>history.observe({id:'x'}))
})
test('请求边界改写后继续宿主流程，发送前变更则阻断本地模型调用',()=>{
 const f=fixture([context('old','old')]);f.id='fixture-session'
 const handlers=new Map(), observed=[];let current='current';let calls=0;let unit
 const ctx={sessionProjections:{register(d){unit=d},stateOf(session,key){assert.equal(session,f);assert.equal(key,HISTORY_PROJECTION_KEY);return f.state}},workingDirectory:{get:()=>'/synthetic'},on(name,fn){handlers.set(name,fn)}}
 const rules=[{id:'a'.repeat(64),scope:'project',applicability:'applicable'}]
 const history=setupMemoryHistory(ctx,(_cwd,_session,observe)=>{observe?.(rules);return current},event=>observed.push(event))
 assert.equal(history.available,true);assert.equal(unit.wire,undefined)
 history.observe(f,'/synthetic')
 const result=handlers.get('agent/request')({agent:{session:f}},()=> 'continued')
 assert.equal(result,'continued');assert.ok(!JSON.stringify(f.deriveMessages()).includes('"text":"old"'))
 assert.equal(observed.length,0)
 f.accept(context('new','current'))
 assert.equal(handlers.get('llm/stream')({sessionId:f.id,messages:f.deriveMessages()},()=>{calls++;return'local-stream'}),'local-stream')
 assert.equal(observed.length,1)
 assert.equal(observed[0].session,f)
 assert.equal(observed[0].rules,rules)
 assert.match(observed[0].sha256,/^[a-f0-9]{64}$/u)
 current='withdrawn'
 assert.throws(()=>handlers.get('llm/stream')({sessionId:f.id,messages:f.deriveMessages()},()=>{calls++;}),/stale-request/)
 assert.equal(calls,1)
 assert.equal(observed.length,1)
 handlers.get('session/disposed')(f)
 assert.throws(()=>handlers.get('llm/stream')({sessionId:f.id,messages:f.deriveMessages()},()=>{}),/session-unavailable/)
})

test('prefix pin retains additive daily changes but reconciles withdrawal and formal changes', () => {
  const make = () => fixture([context('pin', 'formal', [{name:'memory:daily', text:'old'}])])
  let f = make()
  assert.equal(reconcileMemoryContext(f, f.state, 'formal', () => 'old plus new', true).replaced, 0)
  for (const [formal, daily] of [['changed','old plus new'], ['', 'old'], ['formal','']]) {
    f = make()
    assert.equal(reconcileMemoryContext(f, f.state, formal, () => daily, true).replaced, 1)
  }
})

test('upgrading refolds retired-only snapshots and strips exactly their owned sections', () => {
  const retired = ['memory:bridge', 'memory:continuity', 'memory:working', 'memory:protocol', 'memory:closing-checklist']
  const obsolete = retired.map(name => ({name,text:`obsolete ${name}`}))
  const foreign = {name:'memory:another-plugin',text:'unrelated plugin content'}
  const untracked = snapshot('previously-untracked',[obsolete[0],foreign])
  const ordinary = {...snapshot('ordinary',obsolete),source:{kind:'user'}}
  const old = fixture([untracked])
  assert.equal(old.state.nodes.length,0)
  assert.notEqual(memoryContextProjection(retired).stateVersion,memoryContextProjection().stateVersion)
  const f = fixture([untracked,ordinary,context('current','kept current',[...obsolete.slice(1),foreign])],retired)
  assert.deepEqual(f.state.nodes,[{id:'previously-untracked',seq:0},{id:'current',seq:2}])
  assert.throws(()=>assertCurrentMemoryRequest(f.deriveMessages(),'kept current',undefined,retired),/stale-request/)
  assert.deepEqual(reconcileMemoryContext(f,f.state,'kept current',undefined,true,retired),{replaced:2})
  const active = f.deriveMessages()
  assert.deepEqual(active[0].source.sections,[foreign])
  assert.deepEqual(active[1],ordinary)
  assert.deepEqual(active[2].source.sections,[{name:'memory:index',text:'kept current'},foreign])
  assert.deepEqual(f.events[0].data,untracked)
  assert.equal(assertCurrentMemoryRequest(active,'kept current',undefined,retired),1)
  assert.throws(()=>memoryContextProjection([foreign.name]),/invalid-retired-section/)
})

test('opt-in receipts require a paired native request even when a background call carries the same text', () => {
  const session = fixture([])
  session.id = 'empty'
  const handlers = new Map(), observed = []
  const ctx = {sessionProjections:{register(){return {stateOf:()=>session.state}}},on(name,fn){handlers.set(name,fn)}}
  let current = ''
  setupMemoryHistory(ctx,(_cwd,_session,observe)=>{observe?.([]);return current},event=>observed.push(event),undefined,{verifyEmptyRequests:true})
  const send = request => handlers.get('llm/stream')(request,()=> 'continued')
  const setup = signal => handlers.get('agent/request')({agent:{session},signal},()=>{})
  const foreground = new AbortController(), cancelled = new AbortController()
  const request = {sessionId:session.id,messages:[],signal:foreground.signal}
  setup(foreground.signal)
  send({...request,signal:new AbortController().signal})
  send({messages:[],signal:new AbortController().signal})
  assert.equal(observed.length,0)
  assert.equal(send(request),'continued')
  assert.equal(observed.length,1)
  assert.equal(observed[0].copies,0)
  assert.equal(observed[0].ownedContextBytes,0)
  assert.deepEqual(observed[0].rules,[])
  assert.match(observed[0].sha256,/^[a-f0-9]{64}$/u)
  send(request)
  setup(cancelled.signal)
  cancelled.abort()
  send({...request,signal:cancelled.signal})
  assert.equal(observed.length,1)

  current = 'current'
  const modelMessages = [context('current',current)]
  const nextForeground = new AbortController()
  setup(nextForeground.signal)
  send({...request,messages:modelMessages,signal:new AbortController().signal})
  assert.equal(observed.length,1)
  send({...request,messages:modelMessages,signal:nextForeground.signal})
  const duplicate = new AbortController()
  setup(duplicate.signal)
  const foreign = [{name:'foreign',text:'preserved extra context'}]
  send({...request,messages:[...modelMessages,context('current-repeated',current,foreign)],signal:duplicate.signal})
  assert.deepEqual(observed.map(event=>event.copies),[0,1,2])
  assert.deepEqual(observed.map(event=>event.ownedContextBytes),[0,7,14])
})

test('only an attributable current section can use a data-free continuation in a fresh reminder', () => {
  const session = fixture([context('same-body','current')])
  session.id = 'retained'
  const handlers = new Map(), providers = new Map(), observed = []
  const ctx = {
    sessionProjections: { register() { return { stateOf: () => session.state } } },
    systemPrompt: { context: definition => providers.set(definition.name,definition) },
    on: (name,callback) => handlers.set(name,callback),
  }
  let current = 'current', reads = 0
  const history = setupMemoryHistory(ctx,(_cwd,_session,observe)=>{observe?.([]);return current},event=>observed.push(event),
    undefined,{pinSessionPrefix:true,verifyEmptyRequests:true,retainCurrent:true})
  registerMemoryContext(ctx,{name:'memory:index',order:12,required:true, text:()=>{reads++;return current}},history)
  const pair = {agent:{session}}
  const index = providers.get('memory:index'), marker = providers.get(RETAINED_CONTEXT_NAME)
  assert.equal(marker.required,true)
  assert.equal(marker.text(pair),RETAINED_CONTEXT_TEXT)
  assert.equal(index.text(pair),'')
  assert.equal(reads,1)
  const foreign = {name:'foreign:fixture',text:'foreign value'}
  const memory = context('same-body','current')
  const continued = snapshot('continuation',[foreign,{name:RETAINED_CONTEXT_NAME,text:RETAINED_CONTEXT_TEXT}])
  const send = messages => {
    const {signal} = new AbortController()
    handlers.get('agent/request')({agent:{session},signal},()=>{})
    return handlers.get('llm/stream')({sessionId:session.id,messages,signal},()=> 'continued')
  }
  assert.equal(send([memory,continued]),'continued')
  assert.equal(observed[0].copies,1)
  assert.equal(observed[0].ownedContextBytes,Buffer.byteLength('current'))
  assert.throws(()=>send([memory,snapshot('no-marker',[foreign])]),/memory-context-retention-invalid/)
  assert.throws(()=>send([memory,context('duplicate','current',[foreign])]),/memory-context-retention-invalid/)
  assert.throws(()=>send([continued]),/memory-context-retention-invalid/)
  current = 'replacement'
  assert.equal(index.text(pair),'replacement')
  assert.equal(marker.text(pair),'')
  assert.equal(reads,2)
  assert.throws(()=>send([memory,continued]),/memory-context-stale-request/)
  assert.equal(send([context('latest','replacement',[foreign])]),'continued')
  assert.deepEqual(observed.map(event=>event.copies),[1,1])
})

test('stable retention trims exact repeated sections only and reaffirms the newest snapshot once', () => {
  const marker = { name: RETAINED_CONTEXT_NAME, text: RETAINED_CONTEXT_TEXT }
  const shared = { name: 'fixture:foreign', text: 'unchanged provider text' }
  const owner = { id: 'owner', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'current' }] }
  for (const same of [true, false]) {
    const newer = snapshot('later', [marker, same ? shared : { ...shared, text: 'changed provider text' }])
    const initial = [context('earlier', 'current', [shared]), owner, newer]
    const session = fixture(initial)
    const handlers = new Map()
    const ctx = { sessionProjections: { register: () => ({ stateOf: () => session.state }) },
      on: (event, handler) => handlers.set(event, handler) }
    setupMemoryHistory(ctx, () => 'current', undefined, undefined, { pinSessionPrefix: true, retainCurrent: true })
    const prepare = () => handlers.get('agent/request')({ agent: { session } }, () => {})
    const cancelled = AbortSignal.abort()
    handlers.get('agent/request')({ agent: { session }, signal: cancelled }, () => {})
    assert.equal(session.events.length, 3)
    prepare()
    prepare()
    assert.equal(session.events.length, same ? 5 : 3)
    assert.deepEqual(session.events.slice(0, 3).map(event => event.data), initial)
    const [earlier, ordinary, latest] = session.deriveMessages()
    assert.deepEqual(earlier.source.sections, same ? [{ name: 'memory:index', text: 'current' }] : initial[0].source.sections)
    assert.deepEqual(ordinary, owner)
    assert.deepEqual(latest.source, newer.source)
    assert.equal(assertCurrentMemoryRequest(session.deriveMessages(), 'current'), 1)
    if (same) assert.deepEqual(session.events.slice(3).map(event => event.sourceEventSeqs), [[0], [2]])
  }
})
