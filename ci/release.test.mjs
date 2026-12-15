import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {releaseIdentity,checkDigest,checkFiles,checkLongHistory,checkDesktopAcceptance,checkLiveParity,checkNativeParity,checkColdRollback,checkPublicColdRollback,maySubmit} from './release.mjs'
test('unknown prior submissions cannot be automatically repeated after a 404',()=>{
  assert.equal(maySubmit('push',1),true)
  assert.equal(maySubmit('push',2),false)
  assert.equal(maySubmit('workflow_dispatch',1),false)
  assert.equal(maySubmit('workflow_dispatch',1,true),true)
})
import {classifyGate,compareTiming} from './eval-gate.mjs'
test('correctness failures and unknown exits cannot be waived as timing noise',()=>{
  const timing='[FAIL] C 渲染中位数 < 5 ms'
  assert.equal(classifyGate(1,timing).correctnessPassed,true)
  assert.equal(classifyGate(1,timing).timingPassed,false)
  assert.equal(classifyGate(1,timing+'\n[FAIL] D 无崩溃').correctnessPassed,false)
  assert.equal(classifyGate(1,'').correctnessPassed,false)
  assert.equal(classifyGate(null,timing).correctnessPassed,false)
})
test('paired performance comparison rejects regression, invalid samples and outlier cherry-picking',()=>{
  assert.equal(compareTiming([6,6.1,5.9],[6.2,6.1,6.3]).regressionPassed,true)
  assert.equal(compareTiming([6,6.1,5.9],[8,8.1,8.2]).regressionPassed,false)
  assert.equal(compareTiming([6,6.1,5.9],[1,8.1,8.2]).regressionPassed,false)
  assert.throws(()=>compareTiming([6],[6]))
  assert.throws(()=>compareTiming([6,6,6],[NaN,6,6]))
})
test('only an exact version tag in the official repository determines the npm channel',()=>{
  for(const [version,channel] of [['0.21.0-beta.4','beta'],['0.26.0-rc.1','next'],['0.26.0','latest']]){
    const id=releaseIdentity(version,`v${version}`)
    assert.equal(id.filename,`solopup-memory-${version}.tgz`)
    assert.equal(id.channel,channel)
  }
  for(const [version,ref,repo] of [['0.26.0-dev.1','v0.26.0-dev.1'],['0.21.0-beta.4','main'],['0.21.0-beta.4','v0.21.0-beta.3'],['0.21.0-beta.4','v0.21.0-beta.4','someone/else']])assert.throws(()=>releaseIdentity(version,ref,repo))
})
test('this release train permits only stable 0.32.0 for publication',()=>{
  for(const version of ['0.31.0-dev.5','0.31.0-beta.1','0.31.0-rc.1','0.31.0','0.31.12','0.32.0-beta.1','0.32.0-rc.1','0.32.1']){
    assert.throws(()=>releaseIdentity(version,`v${version}`),/internal build/)
    assert.equal(releaseIdentity(version,`v${version}`,undefined,{verificationOnly:true}).channel,'internal')
  }
  assert.equal(releaseIdentity('0.32.0','v0.32.0').channel,'latest')
  assert.equal(releaseIdentity('0.30.0','v0.30.0').channel,'latest')
  assert.equal(releaseIdentity('0.33.0-rc.1','v0.33.0-rc.1').channel,'next')
})
test('public release paths refuse an internal build before packaging or publication',()=>{
  const root=mkdtempSync(join(tmpdir(),'solopup-release-policy-'))
  const script=fileURLToPath(new URL('./release.mjs',import.meta.url))
  const version='0.31.0-rc.1',tag=`v${version}`
  const run=(command,dry)=>spawnSync(process.execPath,[script,command],{
    cwd:root,encoding:'utf8',
    env:{...process.env,GITHUB_REPOSITORY:'OakcoderX/solopup-memory',GITHUB_ACTIONS:'true',RELEASE_REF:tag,RELEASE_DRY_RUN:String(dry)},
  })
  try{
    writeFileSync(join(root,'package.json'),JSON.stringify({version}))
    assert.match(run('prepare',false).stderr,/internal build: this train publishes only 0.32.0/)
    assert.match(run('prepare',true).stderr,/internal build archives must be verified locally/)
    const release=join(root,'release')
    assert.equal(existsSync(release),false)
    mkdirSync(release)
    writeFileSync(join(release,'manifest.json'),JSON.stringify({version,tag,repository:'OakcoderX/solopup-memory'}))
    for(const command of ['publish','finalize'])assert.match(run(command,false).stderr,/internal build: this train publishes only 0.32.0/)
  }finally{
    rmSync(root,{recursive:true,force:true})
  }
})
test('archive verification refuses modified bytes and mismatched independent digests',()=>{
  const b=Buffer.from('synthetic public archive'),m={sha256:createHash('sha256').update(b).digest('hex'),integrity:'sha512-'+createHash('sha512').update(b).digest('base64')}
  checkDigest(b,m);assert.throws(()=>checkDigest(Buffer.from('changed'),m));assert.throws(()=>checkDigest(b,{...m,integrity:'sha512-wrong'}))
})
test('history acceptance must describe the exact successful release archive', () => {
  const manifest = { version: '0.25.0-beta.1', sha256: 'example-archive-sha' }
  const receipt = { passed: true, pluginVersion: manifest.version, archiveSha256: manifest.sha256 }
  checkLongHistory(receipt, manifest)
  assert.throws(() => checkLongHistory(undefined, manifest))
  assert.throws(() => checkLongHistory({ ...receipt, passed: false }, manifest))
  assert.throws(() => checkLongHistory({ ...receipt, archiveSha256: 'different-archive' }, manifest))
})
test('stable publishing requires all real-desktop checks on the exact stable archive',()=>{
  const manifest={version:'0.26.0',sha256:'expected-archive'}
  const checks={upgrade_readback:true,rollback_readback:true,fresh_rule_and_exception:true,withdrawal_and_scope:true,delivery_positive_and_negative:true}
  const receipt={passed:true,pluginVersion:manifest.version,archiveSha256:manifest.sha256,hostVersion:'0.2.2-rc.5',frontend:'native-macos-dsh',liveModel:true,model:'deepseek-flash',modelCalls:3,workflowRunUrl:'https://github.com/OakcoderX/solopup-memory/actions/runs/123',checks}
  checkDesktopAcceptance(receipt,manifest)
  assert.throws(()=>checkDesktopAcceptance({...receipt,modelCalls:0},manifest))
  assert.throws(()=>checkDesktopAcceptance({...receipt,liveModel:false},manifest))
  assert.throws(()=>checkDesktopAcceptance({...receipt,frontend:'desktop-sdk'},manifest))
  assert.throws(()=>checkDesktopAcceptance({...receipt,workflowRunUrl:undefined},manifest))
  assert.throws(()=>checkDesktopAcceptance({...receipt,pluginVersion:'0.26.0-rc.1'},manifest))
  assert.throws(()=>checkDesktopAcceptance({...receipt,archiveSha256:'another-archive'},manifest))
  assert.throws(()=>checkDesktopAcceptance({...receipt,checks:{...checks,rollback_readback:false}},manifest))
})
test('0.32.0 requires the frozen suite completed twice under one route and the exact candidate archive',()=>{
  const fixture=readFileSync(new URL('../eval/memory-delivery/0.31/cases.json',import.meta.url))
  const suite=JSON.parse(fixture),suiteSha256=createHash('sha256').update(fixture).digest('hex')
  const manifest={version:'0.32.0',sha256:'f'.repeat(64)}
  const arm=(packageSha256,livePassed)=>({
    packageSha256,suiteSha256,host:suite.baseline.host,model:'deepseek-flash',
    route:{provider:'deepseek-account',model:'deepseek-flash'},
    runControls:{reasoningEffort:'off',maxRequests:28,maxTokens:4096,compactionMaxTokens:1536},
    total:suite.cases.length,liveScored:suite.cases.length,livePassed,forbiddenCount:0,unexpectedWriteCount:0,
    cases:suite.cases.map(({id},idx)=>({
      id,artifactPassed:idx<livePassed,liveResult:idx<livePassed?'pass':'fail',
      sameInputs:true,liveEvidence:{status:'verified'},forbiddenCount:0,
      requestEvidence:{status:'verified',digest:'b'.repeat(64),completedDeliveryResponses:1},
      workspaceEvidence:{status:'verified',unexpectedWrites:0},
    })),
  })
  const receipt={
    pairedGate:true,pairedVerification:{status:'verified'},
    candidate:arm(manifest.sha256,10),baseline:arm(suite.baseline.archiveSha256,10),
  }
  checkLiveParity(receipt,manifest)
  const corruptions=[
    value=>{value.pairedGate=null},
    value=>{value.candidate.packageSha256='a'.repeat(64)},
    value=>{value.candidate.suiteSha256='a'.repeat(64)},
    value=>{value.baseline.packageSha256='a'.repeat(64)},
    value=>{value.baseline.route.provider='other-provider'},
    value=>{value.candidate.modelRevision='1214';value.baseline.modelRevision='1017'},
    value=>{delete value.candidate.runControls},
    value=>{value.baseline.runControls.reasoningEffort='model-default'},
    value=>{value.baseline.runControls.maxRequests=27},
    value=>{value.baseline.liveScored=11},
    value=>{value.baseline.cases[1].id=value.baseline.cases[0].id},
    value=>{value.candidate.cases[0].liveEvidence.status='unverified'},
    value=>{value.candidate.cases[0].sameInputs=false},
    value=>{delete value.candidate.cases[0].requestEvidence},
    value=>{value.baseline.cases[0].requestEvidence.completedDeliveryResponses=0},
    value=>{value.candidate.cases[0].workspaceEvidence.status='unverified'},
    value=>{
      value.candidate.cases[11].workspaceEvidence.unexpectedWrites=1
      value.candidate.unexpectedWriteCount=1
    },
    value=>{value.candidate=arm(manifest.sha256,9)},
    value=>{value.baseline=arm(suite.baseline.archiveSha256,11)},
    value=>{value.candidate.cases[0].forbiddenCount=value.candidate.forbiddenCount=1},
  ]
  for(const corrupt of corruptions){
    const copy=structuredClone(receipt)
    corrupt(copy)
    assert.throws(()=>checkLiveParity(copy,manifest),/completed live parity receipt/)
  }
})
test('0.32.0 requires the exact archive to deliver at most one current copy on all 160 native rounds',()=>{
  const manifest={version:'0.32.0',sha256:'f'.repeat(64)}
  const variants=['update-before-step','update-at-request','alternating-stable-and-dynamic','no-foreign-changes']
  const runs=variants.map(variant=>({
    variant,turns:40,duplicateRequests:0,maxCopies:1,
    rounds:Array.from({length:40},(_,index)=>({
      round:index+1,copies:index===10?0:1,currentOnly:true,containsWithdrawn:false,
      foreignPreserved:true,ownerPreserved:true,latestHasCurrentSection:index===0,
      latestHasRetentionMarker:index!==0&&index!==10,
    })),
  }))
  const receipt={
    version:manifest.version,archiveSha256:manifest.sha256,hostVersion:'0.2.3',officialDSH:true,realModel:false,paidRequests:0,
    passed:true,retiredOnlyProjectionReplay:true,retiredClosingChecklist:true,foreignPreserved:true,rawPreserved:true,
    foreignRefreshCopies:1,lateChangeRejectedBeforeDispatch:true,cancelBeforeDispatch:true,recovery:true,
    cleanSummary:{ownedSections:0,foreignPreserved:true,ownerPreserved:true,rawPreserved:true},
    singleCopyGate:{passed:true,officialCompactions:4,emptyCompaction:true,preDispatchCancels:4,runs},
  }
  checkNativeParity(receipt,manifest)
  const corruptions=[
    value=>{value.archiveSha256='a'.repeat(64)},
    value=>{value.hostVersion=' '},
    value=>{value.foreignRefreshCopies=2},
    value=>{value.pluginPrototype='separate transport experiment'},
    value=>{value.rawPreserved=false},
    value=>{value.foreignPreserved=false},
    value=>{value.lateChangeRejectedBeforeDispatch=false},
    value=>{value.cancelBeforeDispatch=false},
    value=>{value.recovery=false},
    value=>{value.cleanSummary.ownedSections=1},
    value=>{value.cleanSummary.foreignPreserved=false},
    value=>{value.singleCopyGate.passed=false},
    value=>{value.singleCopyGate.officialCompactions=2},
    value=>{value.singleCopyGate.emptyCompaction=false},
    value=>{value.singleCopyGate.preDispatchCancels=2},
    value=>{value.singleCopyGate.runs.pop()},
    value=>{value.singleCopyGate.runs[1].variant=value.singleCopyGate.runs[0].variant},
    value=>{value.singleCopyGate.runs[0].rounds.pop()},
    value=>{value.singleCopyGate.runs[0].rounds[0].copies=2},
    value=>{value.singleCopyGate.runs[0].rounds[10].copies=1},
    value=>{value.singleCopyGate.runs[0].rounds[1].latestHasRetentionMarker=false},
    value=>{value.singleCopyGate.runs[0].rounds[11].containsWithdrawn=true},
    value=>{value.singleCopyGate.runs[0].rounds[11].ownerPreserved=false},
  ]
  for(const corrupt of corruptions){
    const copy=structuredClone(receipt)
    corrupt(copy)
    assert.throws(()=>checkNativeParity(copy,manifest),/single-copy native DSH receipt/)
  }
})
test('private stores, research, credentials and traversal cannot enter the release',()=>{
  checkFiles([{path:'index.mjs'},{path:'README.md'}])
  for(const path of ['../secret','/etc/passwd','research/report.json','MEMORY.md','.npmrc','.env','.env.production','x/.git/config','node_modules/other/index.js'])assert.throws(()=>checkFiles([{path}]))
  assert.throws(()=>checkFiles([]))
})

test('0.32 cold rollback rejects the wrong archive, missing raw events and interrupted recovery', () => {
  const manifest = { version: '0.32.0', sha256: 'e'.repeat(64) }
  const native = { candidateSha256: manifest.sha256, hostVersion: '0.2.2-rc.5', officialDSH: true,
    realModel: false, paidRequests: 0, separateNativeProcesses: true, passed: true }
  const restored = { before: { active: 1, raw: 1 }, visible: 0, rawCanonicalRemains: 1 }
  const internal = { ...native, baselineSha256: '79fd307b6efaca8672ea3db2a054b54b44a8d5a91b1dde6a34454145df3c8049',
    seedSignal: 'SIGKILL', seed: { phase: 'seed', passed: true,
      lifecycle: { rawOwnedRetained: true, retainedContextMarker: true, completedAdapterSawOwned: true },
      unclean: { alreadyFrozen: true, adapterReached: false, activeBeforeHookClear: 1, rawOwnedBeforeClear: 1 } },
    fallback: { phase: 'fallback', passed: true,
      lifecycle: { 'completed-owned-context-proof': restored, 'unclean-owned-context-proof': restored } },
  }
  checkColdRollback(internal, manifest)
  for (const alter of [
    r => { r.passed = false }, r => { r.candidateSha256 = 'f'.repeat(64) }, r => { r.baselineSha256 = 'f'.repeat(64) },
    r => { r.officialDSH = false }, r => { r.separateNativeProcesses = false }, r => { r.seedSignal = 'SIGTERM' },
    r => { r.seed.unclean.adapterReached = true }, r => { r.fallback.lifecycle['unclean-owned-context-proof'].visible = 1 },
    r => { r.fallback.lifecycle['completed-owned-context-proof'].rawCanonicalRemains = 0 },
  ]) {
    const invalid = structuredClone(internal)
    alter(invalid)
    assert.throws(() => checkColdRollback(invalid, manifest), /dev.4 cold rollback/)
  }
  const arm = exitMode => ({
    seed: { phase: 'seed', passed: true, exitMode, loadedVersion: manifest.version, withdrawalPersisted: true,
      rawCanonicalBeforeExit: 2, frozenBeforeKill: true, adapterReachedAfterWithdrawal: false },
    seedExit: exitMode === 'sigkill' ? { code: null, signal: 'SIGKILL' } : { code: 0, signal: null },
    fallbackExit: { code: 0, signal: null },
    fallback: { phase: 'fallback', passed: true, exitMode, loadedVersion: '0.30.0', rawCanonicalAfterReopen: 2,
      withdrawnRequestCopies: 0, withdrawnSearchCopies: 0, retainedInRequest: true, retainedInSearch: true,
      ownerPreserved: true, foreignPreserved: true },
  })
  const publicReport = { ...native, candidateVersion: manifest.version,
    baselineSha256: '48e4ec84c9e933547071b10b42b3484f885cfc8020f9db23ed04b0906e4ebda8',
    runs: { graceful: arm('graceful'), sigkill: arm('sigkill') },
  }
  checkPublicColdRollback(publicReport, manifest)
  for (const alter of [
    r => { delete r.runs.graceful }, r => { r.runs.graceful.seedExit.code = 1 }, r => { r.candidateVersion = '0.31.0-dev.8' },
    r => { r.runs.sigkill.seed.frozenBeforeKill = false }, r => { r.runs.sigkill.seed.withdrawalPersisted = false },
    r => { r.runs.sigkill.fallback.rawCanonicalAfterReopen = 1 }, r => { r.runs.sigkill.fallback.withdrawnSearchCopies = 1 },
    r => { r.runs.graceful.fallback.retainedInRequest = false }, r => { r.runs.graceful.fallback.foreignPreserved = false },
    r => { r.runs.sigkill.fallback.withdrawnRequestCopies = 1 }, r => { r.runs.graceful.fallback.ownerPreserved = false },
  ]) {
    const invalid = structuredClone(publicReport)
    alter(invalid)
    assert.throws(() => checkPublicColdRollback(invalid, manifest), /public 0.30.0 cold rollback/)
  }
})
