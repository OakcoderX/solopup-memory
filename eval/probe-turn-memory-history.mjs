#!/usr/bin/env node
/** Verify upgraded SoloPup context projection against the installed DSH host with no paid traffic. */
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync, realpathSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { probeEnvironment } from '../scripts/probe-env.mjs'

const { values: options } = parseArgs({ options: { candidate:{type:'string'}, report:{type:'string'} } })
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
const hostVersion = (spawnSync('/usr/libexec/PlistBuddy', ['-c', 'Print CFBundleShortVersionString', resolve(dirname(dshCli), '../../../../Info.plist')], { encoding:'utf8' }).stdout ?? '').trim()
const report = { version, hostVersion, archiveSha256, officialDSH:true, realModel:false, paidRequests:0, passed:false }
const receipt = join(root, 'result.json')
const driver = join(root, 'driver.mjs')
writeFileSync(driver, `
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { memoryContextProjection, setupMemoryHistory } from ${JSON.stringify(pathToFileURL(join(source, 'context-history.mjs')).href)}

export const name = 'solopup-history-upgrade'
export const inject = ['agents','llm','sessionProjections','systemPrompt','workingDirectory','tools']
export async function apply(ctx) {
  const route = { provider:'solopup-upgrade-fixture', model:'fixture' }
  const output = []
  ctx.llm.registerAdapter([route.provider], {
    providerInfo: id => ({ id, name:id }), providerRetryPolicy: () => undefined,
    imageRequestPricing: () => undefined, listModels: async () => [],
    resolveModel: async (provider,id) => ({ provider,id,name:id }),
    async prepareCall(provider, model) {
      return { model:await this.resolveModel(provider,model),stream:options=>this.stream(options) }
    },
    async* stream(request) {
      if (request.sessionId === 'solopup-upgrade-history-fixture' && request.messages.some(message => message.source?.kind === 'user')) output.push(request.messages)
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
    agentHandle = await ctx.agents.create({sessionId, agentOptions:route, setup(scope) {
      scope.systemPrompt.context({name:'memory:index',order:30,required:false,interpolate:false,text:()=>current})
      scope.systemPrompt.context({name:'fixture:dynamic',order:31,required:false,interpolate:false,text:()=>foreign})
      scope.tools.restrict({allow:[]})
    }})
    const {agent} = agentHandle
    const {session} = agent
    const base = 'Current runtime context. This snapshot supersedes earlier runtime-context snapshots.'
    const retired = ['memory:bridge','memory:working','memory:continuity','memory:protocol']
    const obsolete = retired.map(name=>({name,text:'obsolete '+name}))
    const foreignSection = {name:'fixture:other',text:'separate provider evidence'}
    const sections = [...obsolete,foreignSection]
    const event = session.append('user/message',{id:'old-snapshot',role:'user',source:{kind:'runtime-context',form:'snapshot',sections},content:[{type:'text',text:base+'\\n\\n'+sections.map(s=>s.text).join('\\n\\n')}]},{surfaceOp:'append'})
    assert.deepEqual(old.stateOf(session).nodes,[])
    await old.dispose()
    const receipts = []
    const history = await setupMemoryHistory(ctx,(_cwd,_session,observe)=>{observe?.([]);return current},row=>receipts.push({copies:row.copies}),undefined,{pinSessionPrefix:true,retiredSections:retired,verifyEmptyRequests:true})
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
    assert.deepEqual(receipts,[{copies:1}])
    foreign = 'foreign provider changed its contribution'
    await submit('foreign','Still the same task after another provider changed.')
    assert.equal(output.length,2)
    assert.deepEqual(receipts,[{copies:1},{copies:2}])
    current = ''
    await submit('second','A different task with no memory.')
    assert.equal(output.length,3)
    assert.ok(!JSON.stringify(output[2]).includes('current compact index'))
    assert.deepEqual(receipts,[{copies:1},{copies:2},{copies:0}])

    let revoked = false
    ctx.on('llm/stream',(request,next)=>{
      if (request.sessionId === sessionId && request.messages.some(message=>message.id==='late-revision')) {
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
    assert.deepEqual(receipts,[{copies:1},{copies:2},{copies:0},{copies:0}])
    assert.ok(output[3].some(message=>message.source?.kind==='user' && message.id==='recovery'))
    writeFileSync(${JSON.stringify(receipt)},JSON.stringify({passed:true,retiredOnlyProjectionReplay:true,foreignPreserved:true,rawPreserved:true,foreignRefreshCopies:receipts[1].copies,lateChangeRejectedBeforeDispatch:true,cancelBeforeDispatch:true,recovery:true,receipts,adapterRequests:output.length}))
  } catch (error) { writeFileSync(${JSON.stringify(receipt)},JSON.stringify({passed:false,error:error.stack})) }
  finally { await agentHandle?.dispose() }
}
`)
writeFileSync(join(profile, 'package.json'), JSON.stringify({ name:'solopup-history-upgrade-probe', private:true, dependencies:{}, dsh:{profile:{bundles:['@deepseek-ai/dsh-base','@deepseek-ai/dsh-web-app']}} }))
writeFileSync(join(profile, 'cordis.yml'), '[]\n')
writeFileSync(join(profile, 'cordis.patch.yml'), JSON.stringify([
  { id:'session-title-llm', disabled:true }, { id:'telemetry', disabled:true },
  { insert:[{id:'history-upgrade-probe',name:pathToFileURL(driver).href}] },
]))
const child = spawn(dshCli,['--profile','probe','--port','0','--no-open'],{cwd:root,env,stdio:['ignore','pipe','pipe']})
let log = '', childError
for(const pipe of [child.stdout,child.stderr]) pipe.on('data',chunk=>{log=(log+chunk).slice(-6500)})
child.once('error', error => { childError = error.message })
try {
  const limit = Date.now()+30000
  while(!existsSync(receipt)&&!childError&&child.exitCode===null&&child.signalCode===null&&Date.now()<limit) await delay(100)
  if(!existsSync(receipt)) throw new Error('Probe result unavailable: '+(childError ?? log.replace(/([?&]token=)[^\s&]+/g,'$1[redacted]')))
  const result = JSON.parse(readFileSync(receipt,'utf8'))
  Object.assign(report,result)
  if(!result.passed) process.exitCode=1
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
