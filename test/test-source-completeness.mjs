import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtempSync,realpathSync,mkdirSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {captureMessage,assessCandidate,MAX_OWNER_MESSAGE_BYTES} from '../capture-evidence.mjs'
import {captureInputDescriptor,reconstructCaptureInput,listCaptureInputs} from '../capture-inputs.mjs'
import {extractWithLlm} from '../capture-llm.mjs'
import {apply} from '../index.mjs'
import {candidateSnapshot} from '../candidates.mjs'
import {captureJobStatus,listCaptureJobs} from '../capture-jobs.mjs'
const prefix='甲'.repeat(Math.floor(MAX_OWNER_MESSAGE_BYTES/3))+'a'.repeat(MAX_OWNER_MESSAGE_BYTES%3),long=prefix+'但上述约定只在初稿反馈时适用，正式稿不采用。'
const event=text=>({seq:0,type:'user/message',data:{source:{kind:'user'},content:[{type:'text',text}]}})
const shortMessage=()=>({...captureMessage(event(prefix),'synthetic:0'),seq:0}),longMessage=()=>({...captureMessage(event(long),'synthetic:0'),seq:0})
const options={everyTurns:1,maxEntries:3,maxTokens:800,maxInputBytes:24576,timeoutMs:25000},route={provider:'fixture',model:'fixture'}
const session={id:'synthetic',header:{createdAt:1},surface:{nodes:[0]},isOwnSeq:n=>n===0}
test('the byte boundary distinguishes complete owner messages from clipped prefixes',()=>{
 const short=shortMessage(),clipped=longMessage();assert.equal(short.sourceComplete,undefined);assert.equal(clipped.sourceComplete,false);assert.notEqual(short.hash,clipped.hash)
 const assistant=captureMessage({type:'assistant/message',data:{content:[{type:'text',text:long}]}},'assistant');assert.equal(assistant.sourceComplete,undefined)
})
test('capture truncation preserves Unicode scalars and old UTF-16 budget',()=>{
 const assistant=text=>captureMessage({type:'assistant/message',data:{content:[{type:'text',text}]}},'assistant')
 const split='a'.repeat(1999)+'🐟'+'tail',exact='a'.repeat(1998)+'🐟'+'tail'
 const clipped=assistant(split),whole=assistant(exact)
 assert.equal(clipped.text,'a'.repeat(1999));assert.equal(clipped.text.isWellFormed(),true)
 assert.equal(clipped.hash,createHash('sha256').update(clipped.text).digest('hex'))
 assert.equal(whole.text,exact.slice(0,2000));assert.equal(whole.text.length,2000)
 const longOwner=captureMessage(event(split+'甲'.repeat(3000)),'owner')
 assert.equal(longOwner.text,clipped.text);assert.equal(longOwner.sourceComplete,false)
 const intactOwner=captureMessage(event(split),'owner')
 assert.equal(intactOwner.text,split);assert.equal(intactOwner.sourceComplete,undefined)
})
test('malformed legacy owner evidence is incomplete; assistant preview remains well formed',()=>{
 const raw='前半段\uD83D中间\uDC1F后半段'
 const owner=captureMessage(event(raw),'synthetic:0')
 assert.equal(owner.sourceComplete,false);assert.equal(owner.text.isWellFormed(),true)
 assert.throws(()=>captureInputDescriptor(session,[{...owner,seq:0}],'/synthetic',options,route),/source-incomplete/)
 const assistant=captureMessage({type:'assistant/message',data:{content:[{type:'text',text:raw}]}},'assistant')
 assert.equal(assistant.text.isWellFormed(),true);assert.equal(assistant.text,raw.toWellFormed())
})
test('legacy descriptor with a formerly split assistant prefix fails closed on changed hash',()=>{
 const raw='a'.repeat(1999)+'🐟'+'tail',ev={seq:0,type:'assistant/message',data:{content:[{type:'text',text:raw}]}}
 const historicalText=raw.slice(0,2000),historicalHash=createHash('sha256').update(historicalText).digest('hex')
 const ownerEv={...event('这次仅使用源文件'),seq:1}
 const owner=captureMessage(ownerEv,'synthetic:1'),historySession={...session,surface:{nodes:[0,1]},isOwnSeq:n=>n===0||n===1}
 const oldDescriptor=captureInputDescriptor(historySession,[{id:'synthetic:0',role:'assistant',text:historicalText,hash:historicalHash,seq:0},{...owner,seq:1}],'/synthetic',options,route)
 assert.throws(()=>reconstructCaptureInput(oldDescriptor,historySession,[ev,ownerEv],'/synthetic',options,route),/source-changed/)
})
test('an intact long author message preserves the late correction and exception through durable reconstruction',()=>{
 const correction='第七章采用第二版，保留第一版的结尾。'
 const content='甲'.repeat(2200)+'\n\n'+correction
 const owner={...captureMessage(event(content),'synthetic:0'),seq:0}
 assert.equal(owner.sourceComplete,undefined)
 const descriptor=captureInputDescriptor(session,[owner],'/synthetic',options,route)
 const result=reconstructCaptureInput(descriptor,session,[event(content)],'/synthetic',options,route)
 assert.equal(result[0].text,content)
 assert.equal(assessCandidate({type:'project',scope:'project',basis:'explicit',summary:correction,meaning:{kind:'decision'},evidence:[{messageId:owner.id,quote:correction}]},result,true).status,'eligible')
})
test('a durable automatic source descriptor cannot accept an incomplete owner window',()=>{assert.throws(()=>captureInputDescriptor(session,[longMessage()],'/synthetic',options,route),/source-incomplete/)})
test('reconstruction rejects an over-budget hidden tail',()=>{
 const d=captureInputDescriptor(session,[shortMessage()],'/synthetic',options,route)
 assert.throws(()=>reconstructCaptureInput(d,session,[event(long)],'/synthetic',options,route),/source-incomplete/)
})
test('direct automatic extraction refuses incomplete owner sources before prepareCall',async()=>{
 let calls=0;await assert.rejects(()=>extractWithLlm({messages:[longMessage()],llm:{prepareCall(){calls++;throw Error('must not dispatch')}}}),/source-incomplete/);assert.equal(calls,0)
})
test('a candidate cannot borrow a short unrelated source while hiding an incomplete earlier exception',()=>{
 const own={id:'short',role:'user',text:'跨所有项目，长期反馈先列两处问题再给办法。'},candidate={type:'user',scope:'global',basis:'explicit',summary:own.text,meaning:{kind:'preference',conditions:[{dimension:'task',value:'review'}]},evidence:[{messageId:own.id,quote:own.text}]}
 assert.equal(assessCandidate(candidate,[longMessage(),own],false).reason,'incomplete-user-source')
})
test('automatic pipeline blocks before any model/queue claim and exposes the bounded refusal in status',async()=>{
 const base=realpathSync(mkdtempSync(join(tmpdir(),'complete-source-'))),home=join(base,'home'),cwd=join(base,'project'),previous=process.env.DSH_HOME;mkdirSync(home);mkdirSync(cwd);process.env.DSH_HOME=home
 const handlers=[],effects=[];let calls=0;const root=join(home,'memory')
 try{
  apply({llm:{async listProviders(){return[route]},async prepareCall(){calls++;throw Error('must not dispatch')}},systemPrompt:{context(){}},workingDirectory:{get:()=>cwd},tools:{register(){}},on:(name,fn)=>handlers.push([name,fn]),effect:fn=>{const dispose=fn();if(typeof dispose==='function')effects.push(dispose)}},{autoCapture:{everyTurns:1}})
  const emit=e=>{for(const[name,fn]of handlers)if(name==='session/event')fn({id:'synthetic-long'},e)}
  emit(event(long));emit({type:'step/end',data:{}});await new Promise(r=>setTimeout(r,30))
  const state=JSON.parse(readFileSync(join(root,'.capture-state.json')));assert.equal(state.running,false);assert.equal(state.lastOutcome,'blocked');assert.equal(state.lastError,'capture-input-source-incomplete')
  assert.equal(calls,0);assert.equal(listCaptureInputs(root).inputs.length,0);assert.equal(listCaptureJobs(root).jobs.length,0);assert.equal(candidateSnapshot(root,'global').records.length,0)
  assert.equal(captureJobStatus(root).blockedInput.reason,'source-incomplete');assert.match(readFileSync(join(root,'.audit.jsonl'),'utf8'),/capture-input-blocked/)
 }finally{for(const dispose of effects.reverse())dispose();if(previous===undefined)delete process.env.DSH_HOME;else process.env.DSH_HOME=previous;rmSync(base,{recursive:true,force:true})}
})
