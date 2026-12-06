import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { authorizationFile, prepareProfile } from './run.mjs'

function isolated(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'solopup-delivery-auth-test-')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

test('a shared native credentials path does not change the per-case profile or copy its contents', t => {
  const root = isolated(t)
  const authHome = join(root, 'auth'), file = join(authHome, '.credentials.yaml')
  mkdirSync(authHome)
  writeFileSync(file, 'synthetic-grant-canary', { mode: 0o600 })
  assert.equal(authorizationFile(authHome), file)
  const route = { provider: 'deepseek-account', model: 'deepseek-flash' }
  for (const name of ['case-1', 'case-2']) {
    const home = join(root, name)
    const profile = join(home, 'profiles', 'memory-delivery-test')
    mkdirSync(profile, { recursive: true })
    prepareProfile(profile, route, join(home, 'settings.json'), file)
    const patch = readFileSync(join(profile, 'cordis.patch.yml'), 'utf8')
    assert.deepEqual(JSON.parse(patch).find(entry => entry.id === 'credentials'),
      { id: 'credentials', config: { path: file, watch: false } })
    assert.ok(!patch.includes('synthetic-grant-canary'))
    assert.ok(!existsSync(join(home, '.credentials.yaml')))
  }
  const legacyProfile = join(root, 'separate-profile')
  mkdirSync(legacyProfile)
  prepareProfile(legacyProfile, route, join(root, 'legacy-settings.json'))
  assert.ok(!JSON.parse(readFileSync(join(legacyProfile, 'cordis.patch.yml'), 'utf8')).some(entry => entry.id === 'credentials'))
})

test('authorization rejects personal, missing, public, symlinked and hard-linked stores', t => {
  const root = isolated(t)
  assert.throws(() => authorizationFile(userInfo().homedir), /only isolated/)
  assert.throws(() => authorizationFile(root), /already have/)
  const file = join(root, '.credentials.yaml')
  writeFileSync(file, 'plain fixture', { mode: 0o600 })
  chmodSync(file, 0o644)
  assert.throws(() => authorizationFile(root), /owner-only/)
  rmSync(file)
  const original = join(root, 'fixture')
  writeFileSync(original, 'plain fixture', { mode: 0o600 })
  symlinkSync(original, file)
  assert.throws(() => authorizationFile(root), /no links/)
  rmSync(file)
  linkSync(original, file)
  assert.throws(() => authorizationFile(root), /no links/)
})

test('the live CLI requires exactly one authorization source and synthetic mode rejects account input', t => {
  const root = isolated(t)
  const archive = join(root, 'dummy.tgz')
  writeFileSync(archive, 'not an archive')
  const common = [
    fileURLToPath(new URL('./run.mjs', import.meta.url)), '--package', archive, '--sha256',
    createHash('sha256').update(readFileSync(archive)).digest('hex'), '--out', join(root, 'out'),
  ]
  for (const [mode, options, expected] of [
    ['--live', ['--preflight', 'unused'], /exactly one authorization/],
    ['--live', ['--preflight', 'unused', '--home-map', 'unused', '--authorization-home', root], /exactly one authorization/],
    ['--synthetic', ['--authorization-home', root], /does not take live authorization/],
  ]) {
    const result = spawnSync(process.execPath, [...common, mode, ...options], { encoding: 'utf8' })
    assert.equal(result.status, 1)
    assert.match(result.stderr, expected)
    assert.ok(!existsSync(join(root, 'out')))
  }
})
