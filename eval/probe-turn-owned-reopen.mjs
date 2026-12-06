#!/usr/bin/env node
/** Synthetic proof that an interrupted owned recall requires managed retirement before rollback. */
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { probeEnvironment } from '../scripts/probe-env.mjs'

export const name = 'solopup-owned-cold-proof'
export const inject = ['agentLoop','agents','llm','sessions','tools','sessionProjections','systemPrompt','workingDirectory']
const route = { provider:'solopup-owned-cold-fixture', model:'fixture' }
const label = 'Synthetic native rule marker 428153'
const completed = 'completed-owned-context-proof'
const unclean = 'unclean-owned-context-proof'
const baselineSha = '79fd307b6efaca8672ea3db2a054b54b44a8d5a91b1dde6a34454145df3c8049'
const marker = {kind:'solopup:turn-memory',form:'recall'}
const owns = message => message?.source?.kind===marker.kind && message.source.form===marker.form
const shows = message => owns(message) && message.content[0].text===label
const active = session => session.deriveMessages().filter(shows).length
const retained = session => session.snapshotEvents().filter(event=>event.type==='user/message' && shows(event.data)).length
function retire(session) {
  const old = session.surface.nodes.map(seq=>({seq,event:session.eventAt(seq)}))
    .filter(row=>row.event?.type==='user/message' && owns(row.event.data))
  for (const {seq} of old) session.append('user/message',{
    id:randomUUID(),role:'user',source:{kind:marker.kind,form:'notice'},
    content:[{type:'text',text:'An earlier recall was retired.'}],
  },{surfaceOp:{op:'replace',startSeq:seq,endSeq:seq},sourceEventSeqs:[seq]})
}
function submit(agent,id) {
  agent.followup({id,role:'user',source:{kind:'user'},content:[{type:'text',text:'Run a synthetic project check.'}]})
  return agent.whenIdle()
}
export async function apply(ctx) {
  const root=dirname(process.env.DSH_HOME)
  const {phase,project,baselineEntry}=JSON.parse(readFileSync(join(root,'settings.json'),'utf8'))
  const observations=new Map(), lifecycle={}
  const save = result => writeFileSync(join(root,'result.json'),JSON.stringify(result),{mode:0o600})
  try {
    await sleep(250)
    ctx.llm.registerAdapter([route.provider],{
      providerInfo:id=>({id,name:id}),providerRetryPolicy:()=>undefined,imageRequestPricing:()=>undefined,listModels:async()=>[],
      resolveModel:async(provider,id)=>({provider,id,name:id}),
      async prepareCall(provider,model){return {model:await this.resolveModel(provider,model),stream:options=>this.stream(options)}},
      async* stream(request) {
        observations.set(request.sessionId,{visible:request.messages.filter(shows).length, adapterReached:true})
        yield {type:'block-start',index:0,blockType:'text'}
        yield {type:'text-delta',index:0,text:'fixture'}
        yield {type:'block-end',index:0,block:{type:'text',text:'fixture'}}
        yield {type:'finish',reason:'stop'}
      },
    })
    const agents=new Map()
    const settings = {agentOptions:route,setup(scoped){scoped.tools.restrict({allow:[]})}}
    if (phase==='seed') {
      ctx.on('agent/pre-step',async(input,next)=>{
        const decision=await next()
        if (decision.kind!=='enter'||!agents.has(input.agent.session.id)||input.signal.aborted||!input.messages.some(message=>message.source.kind==='user')) return decision
        return {...decision,messages:[...decision.messages,{id:randomUUID(),role:'user',source:marker,content:[{type:'text',text:label}]}]}
      })
      ctx.on('llm/stream',(request,next)=>{
        const handle=agents.get(request.sessionId)
        if (!handle || !request.messages.some(shows)) return next()
        return (async function*(){
          const session=handle.agent.session
          assert.equal(active(session),1)
          assert.equal(retained(session),1)
          if(request.sessionId===unclean){
            await ctx.sessions.flush(session)
            save({phase,passed:true,lifecycle,unclean:{activeBeforeHookClear:active(session),rawOwnedBeforeClear:retained(session),
              alreadyFrozen:true, adapterReached:observations.has(unclean)}})
            await new Promise(()=>{})
            return
          }
          retire(session)
          await ctx.sessions.flush(session)
          lifecycle.clearedBeforeAdapter = active(session)===0 && request.messages.some(shows)
          lifecycle.rawOwnedRetained = retained(session)===1
          yield* next()
        })()
      })
      for(const sessionId of [completed,unclean]){
        const handle=await ctx.agents.create({...settings,sessionId,meta:{cwd:project}})
        agents.set(sessionId,handle)
        await submit(handle.agent,sessionId+'-initial')
        if(sessionId===completed){
          assert.equal(observations.get(completed)?.visible,1)
          assert.equal(active(handle.agent.session),0)
          lifecycle.completedAdapterSawOwned=observations.get(completed).visible===1
          await ctx.sessions.flush(handle.agent.session)
        }
      }
    } else {
      const fallback = await ctx.plugin(await import(pathToFileURL(baselineEntry).href),{dream:{enabled:false},autoCapture:{enabled:false}})
      if (typeof fallback?.await==='function') await fallback.await()
      for(const sessionId of [completed,unclean]){
        const handle=await ctx.agents.resume({...settings,resumeSessionId:sessionId})
        const session=handle.agent.session
        const before={active:active(session),raw:retained(session)}
        try {
          await submit(handle.agent,sessionId+'-cold')
          const visible = observations.get(sessionId)?.visible
          assert.equal(visible,sessionId===unclean?1:0)
          lifecycle[sessionId]={before,visible}
          if(sessionId===unclean){
            retire(session)
            await ctx.sessions.flush(session)
            await submit(handle.agent,sessionId+'-after-retirement')
            assert.equal(observations.get(sessionId)?.visible,0)
            lifecycle[sessionId].visibleAfterManagedRetirement=observations.get(sessionId).visible
            lifecycle[sessionId].rawRetainedAfterManagement=retained(session)
          }
        } finally { await handle.dispose() }
      }
      save({phase,lifecycle,passed:true})
    }
  } catch(error){save({phase,passed:false,error:error.stack})}
}
async function main() {
  const {values} = parseArgs({options:{baseline:{type:'string'},report:{type:'string'}}})
  assert.ok(values.baseline && values.report, 'Supply --baseline DEV4.tgz --report PATH.json')
  const baseline = realpathSync(values.baseline)
  assert.equal(createHash('sha256').update(readFileSync(baseline)).digest('hex'),baselineSha,'Expected the frozen dev.4 archive')
  const dsh=process.env.DSH_CLI??'/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'
  const hostVersion=(spawnSync('/usr/libexec/PlistBuddy',['-c','Print CFBundleShortVersionString',resolve(dirname(dsh),'../../../../Info.plist')],{encoding:'utf8'}).stdout??'').trim()
  assert.equal(hostVersion,'0.2.2-rc.5','Expected the same official DSH host as the normal parity fixture')
  const here=fileURLToPath(import.meta.url)
  const root=mkdtempSync(join(tmpdir(),'solopup-owned-cold-'))
  const home=join(root,'home'), tmp=join(root,'tmp'), project=join(root,'project'), profile=join(home,'profiles','probe')
  const labelPath=join(root,'result.json')
  for(const dir of [tmp,profile,project]) mkdirSync(dir,{recursive:true})
  writeFileSync(join(project,'.dsh-root'),'')
  const unpack = spawnSync('tar',['-xzf',baseline,'-C',root],{encoding:'utf8'})
  assert.equal(unpack.status,0,unpack.stderr)
  const baselineEntry=join(root,'package','index.mjs')
  writeFileSync(join(profile,'package.json'),JSON.stringify({name,private:true,dependencies:{},dsh:{profile:{bundles:['@deepseek-ai/dsh-base','@deepseek-ai/dsh-web-app']}}}))
  writeFileSync(join(profile,'cordis.yml'),'[]\n')
  writeFileSync(join(profile,'cordis.patch.yml'),JSON.stringify([
    {id:'session-title-llm',disabled:true},{id:'telemetry',disabled:true},{insert:[{id:name,name:pathToFileURL(here).href}]},
  ]))
  const env=probeEnvironment(root)
  const report={hostVersion,baselineSha256:baselineSha,officialDSH:true,realModel:false,paidRequests:0,separateNativeProcesses:true,passed:false}
  try {
    for(const phase of ['seed','fallback']){
      if(existsSync(labelPath)) rmSync(labelPath)
      writeFileSync(join(root,'settings.json'),JSON.stringify({phase,project,baselineEntry}))
      const child=spawn(dsh,['--profile','probe','--port','0','--no-open'],{env,cwd:root,stdio:['ignore','pipe','pipe']})
      let logs=''
      for(const pipe of [child.stdout,child.stderr]) pipe.on('data',chunk=>{logs=(logs+chunk).slice(-4500)})
      try{
        const expires=Date.now()+22000
        while(!existsSync(labelPath)&&child.exitCode===null&&child.signalCode===null&&Date.now()<expires) await sleep(100)
        assert.ok(existsSync(labelPath),logs.replace(/([?&]token=)[^\s&]+/g,'$1[redacted]'))
        report[phase]=JSON.parse(readFileSync(labelPath,'utf8'))
        assert.ok(report[phase].passed,report[phase].error)
      } finally {
        if(child.exitCode===null&&child.signalCode===null){
          const exited=new Promise(done=>child.once('exit',done))
          child.kill(phase==='seed'?'SIGKILL':'SIGTERM')
          await Promise.race([exited,sleep(1500)])
        }
        report[phase+'Signal']=child.signalCode
      }
    }
    assert.equal(report.seedSignal,'SIGKILL')
    report.passed=true
  } catch(error){report.error=error.message}
  finally{
    writeFileSync(resolve(values.report),JSON.stringify(report,null,2)+'\n',{mode:0o600})
    console.log(JSON.stringify(report,null,2))
    rmSync(root,{recursive:true,force:true})
  }
  if(!report.passed) process.exitCode=1
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===realpathSync(process.argv[1])) await main()
