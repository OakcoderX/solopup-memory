#!/usr/bin/env node
/** Verify upgraded SoloPup context projection against the installed DSH host with no paid traffic. */
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync, realpathSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { probeEnvironment } from '../scripts/probe-env.mjs'

const { values: options } = parseArgs({ options: { candidate:{type:'string'}, report:{type:'string'}, 'require-unique':{type:'boolean'}, 'require-clean-summary':{type:'boolean'}, 'cold-only':{type:'boolean'} } })
const input = realpathSync(options.candidate ?? fileURLToPath(new URL('..', import.meta.url)))
const dshCli = process.env.DSH_CLI ?? '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'
assert.ok(existsSync(dshCli), 'Set DSH_CLI to the installed native DSH executable')
const root = realpathSync(mkdtempSync(join(tmpdir(), 'solopup-history-upgrade-')))
const env = probeEnvironment(root)
const profile = join(env.HOME, 'profiles', 'probe')
mkdirSync(profile, { recursive: true }); mkdirSync(env.TMPDIR)
let source = input, archiveSha256
if (!statSync(input).isDirectory()) {
  source = join(root, 'package')
  const extracted = spawnSync('tar', ['-xzf', input, '-C', root], { encoding:'utf8' })
  assert.equal(extracted.status, 0, extracted.stderr)
  archiveSha256 = createHash('sha256').update(readFileSync(input)).digest('hex')
}
const { version } = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'))
const detected = spawnSync(dshCli, ['--version'], { env, encoding: 'utf8', timeout: 10000 })
const hostVersion = detected.stdout?.trim()
assert.match(hostVersion ?? '', /^\d+\.\d+\.\d+(-[\w.-]+)?$/u, detected.stderr || 'Unable to identify DSH CLI')
const report = { version, hostVersion, archiveSha256, officialDSH:true, realModel:false, paidRequests:0, passed:false }
const receipt = join(root, 'result.json')
const driver = join(root, 'driver.mjs')
writeFileSync(driver, `
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { createProbeSession } from ${JSON.stringify(new URL('../scripts/probe-env.mjs', import.meta.url).href)}
import * as memoryHistory from ${JSON.stringify(pathToFileURL(join(source, 'context-history.mjs')).href)}
const { memoryContextProjection, setupMemoryHistory, registerMemoryContext, RETAINED_CONTEXT_NAME } = memoryHistory

export const name = 'solopup-history-upgrade'
export const inject = ['agents','llm','sessionProjections','systemPrompt','workingDirectory','tools','compaction','sessions']
export async function apply(ctx) {
  const route = { provider:'solopup-upgrade-fixture', model:'fixture' }
  const output = []
  const summaryRequests = []
  const stress = new Map()
  let firstAdapterAt
  ctx.llm.registerAdapter([route.provider], {
    providerInfo: id => ({ id, name:id }), providerRetryPolicy: () => undefined,
    imageRequestPricing: () => undefined, listModels: async () => [],
    resolveModel: async (provider,id) => ({ provider,id,name:id }),
    async prepareCall(provider, model) {
      return { model:await this.resolveModel(provider,model),stream:options=>this.stream(options) }
    },
    async* stream(request) {
      firstAdapterAt ??= Date.now()
      if (request.purpose === 'compaction') summaryRequests.push(request.messages)
      if (request.sessionId === 'solopup-upgrade-history-fixture' && request.messages.some(message => message.source?.kind === 'user')) output.push(request.messages)
      const run = stress.get(request.sessionId)
      if (run) {
        const sections = request.messages.flatMap(message => message.source?.sections ?? [])
        const latest = request.messages.findLast(message=>message.source?.kind==='runtime-context')?.source.sections ?? []
        const memory = sections.filter(section => section.name === 'memory:index')
        const markers = sections.filter(section=>section.name===RETAINED_CONTEXT_NAME)
        const content = request.messages.flatMap(message => message.content).filter(block => block.type === 'text')
        const owner = request.messages.find(message => message.source?.kind === 'user' && message.id === run.owner.id)
        const contextCosts = request.messages.filter(message=>message.source?.kind==='runtime-context')
          .map(message=>{
            const textBytes=message.content.filter(block=>block.type==='text')
              .reduce((total,block)=>total+Buffer.byteLength(block.text),0)
            const sections=(message.source.sections ?? []).map(section=>({name:section.name,bytes:Buffer.byteLength(section.text)}))
            return { form:message.source.form ?? null, textBytes,
              overheadBytes:textBytes-sections.reduce((total,section)=>total+section.bytes,0), sections }
          })
        run.requests.push({
          contextCosts,
          dispatchMs:performance.now()-run.submitAt,
          copies: memory.length,
          ownedContextBytes: memory.reduce((bytes, section) => bytes + Buffer.byteLength(section.text), 0),
          retainedMarkerCount: markers.length,
          retainedMarkerBytes: markers.reduce((bytes,section)=>bytes+Buffer.byteLength(section.text),0),
          latestHasCurrentSection: latest.some(section=>section.name==='memory:index'),
          latestHasRetentionMarker: latest.some(section=>section.name===RETAINED_CONTEXT_NAME),
          totalTextBytes: content.reduce((bytes, block) => bytes + Buffer.byteLength(block.text), 0),
          currentOnly: memory.every(section => section.text === run.current),
          containsWithdrawn: run.current !== run.previous && content.some(block => block.text.includes(run.previous)),
          foreignPreserved: sections.some(section => section.name === 'fixture:dynamic' && section.text === run.foreign),
          ownerPreserved: owner?.content[0]?.text === run.owner.content[0].text,
        })
      }
      yield {type:'block-start',index:0,blockType:'text'}
      yield {type:'text-delta',index:0,text:'fixture'}
      yield {type:'block-end',index:0,block:{type:'text',text:'fixture'}}
      yield {type:'finish',reason:'stop'}
    },
  })

  let agentHandle
  try {
    const old = await ctx.sessionProjections.register(memoryContextProjection())
    const sessionId = 'solopup-upgrade-history-fixture'
    let current = 'current compact index'
    let foreign = 'foreign initially assembled'
    let initialScope
    agentHandle = await ctx.agents.create({sessionId, agentOptions:route, setup(scope) {
      initialScope = scope
      scope.systemPrompt.context({name:'fixture:dynamic',order:31,required:false,interpolate:false,text:()=>foreign})
      scope.tools.restrict({allow:[]})
    }})
    const {agent} = agentHandle
    const {session} = agent
    const base = 'Current runtime context. This snapshot supersedes earlier runtime-context snapshots.'
    const retired = ['memory:bridge','memory:working','memory:continuity','memory:protocol']
    try {
      memoryContextProjection([...retired, 'memory:closing-checklist'])
      retired.push('memory:closing-checklist')
    } catch (error) {
      if (error.message !== 'memory-context-invalid-retired-section') throw error
    }
    const obsolete = retired.map(name=>({name,text:'obsolete '+name}))
    const foreignSection = {name:'fixture:other',text:'separate provider evidence'}
    const sections = [...obsolete,foreignSection]
    const event = session.append('user/message',{id:'old-snapshot',role:'user',source:{kind:'runtime-context',form:'snapshot',sections},content:[{type:'text',text:base+'\\n\\n'+sections.map(s=>s.text).join('\\n\\n')}]},{surfaceOp:'append'})
    assert.deepEqual(old.stateOf(session).nodes,[])
    await old.dispose()
    const receipts = []
    const history = await setupMemoryHistory(ctx,(_cwd,session,observe)=>{
      observe?.([])
      return stress.get(session.id)?.current ?? current
    },row=>{
      const { copies, ownedContextBytes } = row
      const target = stress.get(row.session.id)?.receipts ?? receipts
      target.push({copies, ownedContextBytes})
    },undefined,{pinSessionPrefix:true,retiredSections:retired,verifyEmptyRequests:true,retainCurrent:true})
    const addOwnedContext = (scope, text) => {
      const definition = {name:'memory:index',order:30,required:true,interpolate:false,text}
      if (typeof registerMemoryContext === 'function') registerMemoryContext(scope,definition,history)
      else scope.systemPrompt.context(definition)
    }
    addOwnedContext(initialScope,()=>current)
    assert.equal(history.available,true)
    const submit = async (id,text, expected='completed')=>{
      agent.followup({id,role:'user',source:{kind:'user'},content:[{type:'text',text}]})
      await agent.whenIdle()
      const outcome = session.snapshotEvents().findLast(e=>e.type==='turn/end').data.reason
      assert.equal(outcome?.kind,expected,JSON.stringify(outcome))
      return outcome
    }
    await submit('first','Come back to the current task.')
    assert.equal(output.length,1)
    for (const {name,text} of obsolete) {
      assert.ok(!JSON.stringify(output[0]).includes(text),name)
      assert.ok(JSON.stringify(event).includes(text),name+' original')
    }
    assert.ok(JSON.stringify(output[0]).includes(foreignSection.text))
    assert.deepEqual(receipts.map(row=>row.copies),[1])
    const coldToFirstAdapterMs = firstAdapterAt - Number(process.env.SOLOPUP_PROBE_SPAWN_AT_MS)
    assert.ok(coldToFirstAdapterMs > 0)
    if (${Boolean(options['cold-only'])}) {
      writeFileSync(${JSON.stringify(receipt)},JSON.stringify({passed:true,coldToFirstAdapterMs}))
      return
    }
    foreign = 'foreign provider changed its contribution'
    await submit('foreign','Still the same task after another provider changed.')
    assert.equal(output.length,2)
    assert.ok(receipts[1].copies >= 1)
    current = ''
    await submit('second','A different task with no memory.')
    assert.equal(output.length,3)
    assert.ok(!JSON.stringify(output[2]).includes('current compact index'))
    const foreignRefreshCopies = receipts[1].copies
    assert.deepEqual(receipts.map(row=>row.copies),[1,foreignRefreshCopies,0])

    let revoked = false
    ctx.on('llm/stream',(request,next)=>{
      if (!revoked && request.sessionId === sessionId && request.messages.some(message=>message.id==='late-revision')) {
        current = ''
        revoked = true
      }
      return next()
    },{prepend:true})
    current = 'synthetic memory whose permission changes after arrangement'
    const rejection = await submit('late-revision','Try a task during a late permission change.','error')
    assert.ok(revoked)
    assert.match(rejection.error?.message ?? '',/memory-context-stale-request/)
    assert.equal(output.length,3)
    assert.equal(receipts.length,3)

    let cancelled = false
    ctx.on('agent/request',(input,next)=>{
      if (input.agent?.session === session && !cancelled) {
        cancelled = true
        agent.cancel({kind:'user'},{keepInbox:true})
      }
      return next()
    })
    await submit('cancelled','Try cancelling before dispatch.','aborted')
    assert.ok(cancelled)
    assert.equal(output.length,3)
    assert.equal(receipts.length,3)
    await submit('recovery','Recover after stopping an attempt.')
    assert.equal(output.length,4)
    assert.deepEqual(receipts.map(row=>row.copies),[1,foreignRefreshCopies,0,0])
    assert.ok(output[3].some(message=>message.source?.kind==='user' && message.id==='recovery'))

    const runs = []
    const engine = ctx.compaction
    const original = engine.summarize
    const compact = session => {
      const signal = new AbortController().signal
      return engine.compactNow({ session, runMaintenance: callback => callback(signal) }, signal)
    }
    const emptyCompaction = await compact(await createProbeSession(ctx, 'solopup-foreign-empty-compaction'))
    assert.equal(emptyCompaction == null,true)
    engine.summarize = async () => ({ summary: [{ type:'text', text:'Synthetic legal summary without project agreements.' }], ...route })
    try {
      for (const variant of ['update-before-step','update-at-request','alternating-stable-and-dynamic','no-foreign-changes']) {
        const id = 'solopup-foreign-stress-'+variant
        const run = { current:'fixed agreed marker before withdrawal', previous:'fixed agreed marker before withdrawal', foreign:'foreign initial marker', requests:[], receipts:[] }
        stress.set(id,run)
        const handle = await ctx.agents.create({ sessionId:id, agentOptions:route, setup(scope) {
          addOwnedContext(scope,()=>run.current)
          scope.systemPrompt.context({name:'fixture:dynamic',order:31,required:false,interpolate:false,text:()=>run.foreign})
          scope.tools.restrict({allow:[]})
        } })
        const subject = handle.agent.session
        let cancel = false
        const disposeRequest = ctx.on('agent/request',(input,next)=>{
          if(input.agent?.session !== subject) return next()
          if(cancel) handle.agent.cancel({kind:'user'},{keepInbox:true})
          if(variant === 'update-at-request') run.foreign = run.nextForeign
          return next()
        })
        const submitStress = async (name,expected) => {
          run.owner = {id:name,role:'user',source:{kind:'user'},content:[{type:'text',text:'Ordinary synthetic owner message '+name}]}
          run.submitAt=performance.now()
          handle.agent.followup(run.owner)
          await handle.agent.whenIdle()
          const result = subject.snapshotEvents().findLast(event=>event.type === 'turn/end').data.reason
          assert.equal(result.kind,expected,JSON.stringify(result))
        }
        try {
          for (let round=1; round<=40; round++) {
            run.nextForeign = 'foreign contribution for round '+round
            if (variant === 'update-before-step' || (variant === 'alternating-stable-and-dynamic' && round % 2 !== 0)) run.foreign = run.nextForeign
            if (round === 11) run.current = ''
            if (round === 12) run.current = 'new agreed marker after withdrawal'
            if (round === 20) assert.ok((await compact(subject))?.shadowedSeqs.length)
            if (round === 30) {
              cancel = true
              await submitStress('cancelled-'+round,'aborted')
              assert.equal(run.requests.length,round-1)
              assert.equal(run.receipts.length,round-1)
              cancel = false
            }
            await submitStress('round-'+round,'completed')
            assert.equal(run.requests.length,round)
            assert.equal(run.receipts.length,round)
            const request = run.requests.at(-1)
            const verified = run.receipts.at(-1)
            assert.ok(request.currentOnly && !request.containsWithdrawn && request.foreignPreserved && request.ownerPreserved,JSON.stringify({variant,round,request}))
            assert.equal(request.copies,verified.copies)
            if (verified.ownedContextBytes !== undefined) assert.equal(verified.ownedContextBytes,request.ownedContextBytes)
            if (run.current) {
              assert.ok(request.copies >= 1)
              if (history.retainsCurrent) assert.ok(request.latestHasCurrentSection || request.latestHasRetentionMarker)
            }
            else assert.equal(request.copies,0)
          }
          runs.push({variant,turns:run.requests.length,duplicateRequests:run.requests.filter(row=>row.copies>1).length,
            maxCopies:Math.max(...run.requests.map(row=>row.copies)),
            firstRequestBytes:run.requests[0].totalTextBytes,lastRequestBytes:run.requests.at(-1).totalTextBytes,
            cumulativeTextBytes:run.requests.reduce((sum,row)=>sum+row.totalTextBytes,0),
            totalRetainedMarkerBytes:run.requests.reduce((total,row)=>total+row.retainedMarkerBytes,0),
            rounds:run.requests.map((row,index)=>({round:index+1,...row}))})
        } finally {
          disposeRequest()
          await handle.dispose()
          stress.delete(id)
        }
      }
    } finally { engine.summarize = original }
    let changedAfterCompaction
    if (history.retainsCurrent) {
      const oldAgreement = 'obsolete synthetic agreement after compacted history'
      current = oldAgreement
      await submit('before-copy-summary','Run a project check prior to compaction.')
      engine.summarize = async () => ({summary:[{type:'text',text:'Historical writing: '+oldAgreement}],...route})
      try { assert.ok((await compact(session))?.shadowedSeqs.length) }
      finally { engine.summarize = original }
      current = 'new explicitly valid agreement after compacted history'
      await submit('after-copy-summary','Do a new project check using the valid agreement.')
      const visible = output.at(-1)
      const owned = visible.flatMap(message => message.source?.sections ?? []).filter(section=>section.name==='memory:index')
      const oldInCheckpoint = visible.some(message=>message.source?.kind==='compact-checkpoint'
        && message.content.some(block=>block.text?.includes(oldAgreement)))
      assert.deepEqual(owned.map(section=>section.text),[current])
      assert.equal(oldInCheckpoint,true)
      changedAfterCompaction = { currentCanonicalCopies:owned.length, staleCanonicalCopies:0,
        deterministicSummaryCopiedOldLiteral:oldInCheckpoint, actualDeliveryModelVerified:false }
    }
    let cleanSummary
    if (${Boolean(options['require-clean-summary'])}) {
      for (let i = 0; i < 4; i++) await submit('summary-owner-'+i,'Ordinary synthetic prompt for the summary prefix. '+i)
      const rawCount = () => session.snapshotEvents().filter(event=>event.data?.source?.sections?.some(section=>section.name==='memory:index')).length
      const before = rawCount()
      assert.ok(before > 0)
      assert.ok((await engine.compactNow(agent,AbortSignal.timeout(10000)))?.shadowedSeqs.length)
      assert.equal(summaryRequests.length,1)
      const messages = summaryRequests[0]
      const context = messages.flatMap(message=>message.source?.sections ?? [])
      assert.ok(context.some(section=>section.name==='fixture:dynamic'))
      assert.ok(messages.some(message=>message.source?.kind==='user'))
      assert.ok(context.every(section=>!['memory:index',RETAINED_CONTEXT_NAME].includes(section.name)))
      assert.equal(rawCount(),before)
      cleanSummary = { ownedSections:0, foreignPreserved:true, ownerPreserved:true, rawPreserved:true }
    }
    const singleCopyGate = { passed: foreignRefreshCopies === 1 && runs.every(run=>run.duplicateRequests===0),
      officialCompactions:runs.length, emptyCompaction:true, preDispatchCancels:runs.length, runs }
    writeFileSync(${JSON.stringify(receipt)},JSON.stringify({passed:true,coldToFirstAdapterMs,retiredOnlyProjectionReplay:true,retiredClosingChecklist:retired.includes('memory:closing-checklist'),foreignPreserved:true,rawPreserved:true,foreignRefreshCopies,lateChangeRejectedBeforeDispatch:true,cancelBeforeDispatch:true,recovery:true,receipts,adapterRequests:output.length,singleCopyGate,changedAfterCompaction,cleanSummary}))
  } catch (error) { writeFileSync(${JSON.stringify(receipt)},JSON.stringify({passed:false,error:error.stack})) }
  finally { await agentHandle?.dispose() }
}
`)
writeFileSync(join(profile, 'package.json'), JSON.stringify({ name:'solopup-history-upgrade-probe', private:true, dependencies:{}, dsh:{profile:{bundles:['@deepseek-ai/dsh-base','@deepseek-ai/dsh-web-app']}} }))
writeFileSync(join(profile, 'cordis.yml'), '[]\n')
writeFileSync(join(profile, 'cordis.patch.yml'), JSON.stringify([
  { id:'session-title-llm', disabled:true }, { id:'telemetry', disabled:true }, { id:'compaction-basic', disabled:false },
  { insert:[{id:'history-upgrade-probe',name:pathToFileURL(driver).href}] },
]))
const child = spawn(dshCli,['--profile','probe','--port','0','--no-open'],{cwd:root,env:{...env,SOLOPUP_PROBE_SPAWN_AT_MS:String(Date.now())},stdio:['ignore','pipe','pipe']})
let log = '', childError
for(const pipe of [child.stdout,child.stderr]) pipe.on('data',chunk=>{log=(log+chunk).slice(-6500)})
child.once('error', error => { childError = error.message })
try {
  const limit = Date.now()+60000
  while(!existsSync(receipt)&&!childError&&child.exitCode===null&&child.signalCode===null&&Date.now()<limit) await delay(100)
  if(!existsSync(receipt)) throw new Error('Probe result unavailable: '+(childError ?? log.replace(/([?&]token=)[^\s&]+/g,'$1[redacted]')))
  const result = JSON.parse(readFileSync(receipt,'utf8'))
  Object.assign(report,result)
  if(!result.passed || (options['require-unique'] && !result.singleCopyGate?.passed)) process.exitCode=1
} catch(error) {
  report.error=error.message
  process.exitCode=1
} finally {
  const json = JSON.stringify(report,null,2) + '\n'
  if(options.report) writeFileSync(resolve(options.report),json,{mode:0o600})
  process.stdout.write(json)
  if(child.exitCode===null&&child.signalCode===null) {
    const exited=new Promise(done=>child.once('exit',done)); child.kill(); await Promise.race([exited,delay(1300)])
    if(child.exitCode===null&&child.signalCode===null) child.kill('SIGKILL')
  }
  rmSync(root,{recursive:true,force:true})
}
