import test from 'node:test'
import assert from 'node:assert/strict'
import {createToolInputTracker} from '../tool-inputs.mjs'
const message=(id,kind='user')=>({id,role:'user',source:{kind},content:[{type:'text',text:'Synthetic owner statement '+id}]})
function fixture(){const tracker=createToolInputTracker(),session={id:'synthetic-session'},agent={session};return{tracker,session,agent,pre:(turn,step,messages)=>tracker.preStep({agent,turn,step,messages}),admit:(m,seq)=>tracker.event(session,{type:'user/message',seq,data:m}),call:(callId,seq,turn=1,step=1)=>tracker.event(session,{type:'tool/call',seq,data:{callId,turn,step}}),exec:callId=>tracker.forExecution({agent,callId})}}
test('native call binds to the admitted owner event sequence and declares context-only basis',()=>{const f=fixture(),m=message('a');f.pre(1,1,[m]);f.admit(m,10);f.call('call',11);const proof=f.exec('call');assert.equal(proof.basis,'tool-context');assert.equal(proof.evidence[0].messageId,'synthetic-session:10');assert.match(proof.evidence[0].hash,/^[a-f0-9]{64}$/);assert.match(proof.evidence[0].quote,/owner statement/);assert.equal(JSON.stringify(proof).includes('Synthetic owner statement a'),true)})
test('a queued or later admitted owner message cannot become evidence for an earlier call',()=>{const f=fixture(),a=message('a'),b=message('b');f.pre(1,1,[a]);f.admit(a,10);f.call('call',11);f.admit(b,12);f.pre(2,1,[b]);assert.deepEqual(f.exec('call').evidence.map(e=>e.messageId),['synthetic-session:10'])})
test('unadmitted, assistant and synthetic sources do not establish owner evidence',()=>{for(const kind of ['plugin','runtime-context']){const f=fixture(),m=message('a',kind);f.pre(1,1,[m]);f.admit(m,10);f.call('call',11);assert.throws(()=>f.exec('call'),/source-unavailable/)}const f=fixture();f.pre(1,1,[message('a')]);f.call('call',11);assert.throws(()=>f.exec('call'),/source-unavailable/)})
test('a remote user principal cannot establish direct author evidence for a native write', () => {
 const f=fixture(), remote=message('rpc')
 remote.source.principal={id:'remote-user'}
 f.pre(1,1,[remote]);f.admit(remote,10);f.call('write',11)
 assert.throws(()=>f.exec('write'),/source-unavailable/)
})
test('later steps retain roots admitted in the same turn and include a claimed steering input only afterwards',()=>{const f=fixture(),a=message('a'),b=message('b');f.pre(1,1,[a]);f.admit(a,10);f.call('first',11);f.pre(1,2,[b]);f.admit(b,12);f.call('second',13,1,2);assert.equal(f.exec('first').evidence.length,1);assert.equal(f.exec('second').evidence.length,2);f.pre(1,3,[]);f.call('third',14,1,3);assert.equal(f.exec('third').evidence.length,2)})
test('nested tool execution binds to its native root call and other sessions cannot borrow it',()=>{const f=fixture(),m=message('a');f.pre(1,1,[m]);f.admit(m,10);f.call('outer',11);assert.equal(f.tracker.forExecution({agent:f.agent,callId:'nested',rootCallId:'outer'}).evidence.length,1);assert.throws(()=>f.tracker.forExecution({agent:{session:{id:f.session.id}},callId:'outer'}),/source-unavailable/)})
test('duplicate native call IDs do not advance the source cutoff',()=>{const f=fixture(),a=message('a'),b=message('b');f.pre(1,1,[a]);f.admit(a,10);f.call('call',11);f.pre(1,2,[b]);f.admit(b,12);f.call('call',13,1,2);assert.deepEqual(f.exec('call').evidence.map(e=>e.messageId),['synthetic-session:10'])})
test('overflow fails closed instead of silently choosing a subset of owner roots',()=>{const f=fixture(),messages=Array.from({length:4},(_,i)=>message('m'+i));f.pre(1,1,messages);messages.forEach((m,i)=>f.admit(m,i+1));f.call('call',10);assert.throws(()=>f.exec('call'),/source-unavailable/);f.pre(2,1,Array.from({length:65},(_,i)=>message('x'+i)));f.call('overflow',100,2,1);assert.throws(()=>f.exec('overflow'),/source-unavailable/)})
test('disposal and cancellation invalidate live write lineage',()=>{const f=fixture(),m=message('a');f.pre(1,1,[m]);f.admit(m,10);f.call('call',11);const abort=new AbortController();abort.abort();assert.throws(()=>f.tracker.forExecution({agent:f.agent,callId:'call',signal:abort.signal}),/abort/i);f.tracker.disposeSession(f.session);assert.throws(()=>f.exec('call'),/source-unavailable/)})

test('native context quote clips only at complete Unicode scalar boundaries',()=>{
 const f=fixture(),m=message('a'),raw='字'.repeat(499)+'🐟'+'尾'
 m.content[0].text=raw;f.pre(1,1,[m]);f.admit(m,10);f.call('call',11)
 const proof=f.exec('call').evidence[0];assert.equal(proof.quote,'字'.repeat(499));assert.equal(proof.quote.isWellFormed(),true)
 assert.equal(raw.startsWith(proof.quote),true)
})
