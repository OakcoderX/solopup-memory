import { test } from 'node:test'
import assert from 'node:assert/strict'
import { realpathSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, statSync, symlinkSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { searchEcosystemBridge } from '../ecosystem-bridge.mjs'

test('public diary and fish copies remain bounded, private, and read-only', () => {
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'bridge-'))
  const put = (name, text) => { const path = join(home, name); mkdirSync(join(path, '..'), {recursive:true}); writeFileSync(path,text); return path }
  try {
    put('whale-life/one/whale-diary.md', '今天研究动画制作，喜欢水彩。')
    put('whale-life/one/whale-diary-private.md', '动画绝不公开的内容')
    put('whale-life/one/other.md', '动画其他文件')
    const fish = put('dsh-fish-memory/notes.json', JSON.stringify([{content:'动画使用水彩',updatedAt:'2026-12-03'}]))
    const before = statSync(fish).mtimeMs, content = readFileSync(fish)
    const hits = searchEcosystemBridge(home, '动画')
    assert.equal(hits.length, 2)
    assert.match(hits[0].text, /串门笔记/)
    assert.match(hits[1].text, /记忆镜像/)
    assert.doesNotMatch(JSON.stringify(hits), /绝不公开|其他文件/)
    assert.equal(statSync(fish).mtimeMs, before)
    assert.deepEqual(readFileSync(fish), content)
    put('fish-memory/private.md', '[private]\n\n动画隐私')
    put('fish-memory/secret.md', '动画 api_key=sk-abcdefghijklmnopqrstuvwxyz1234567890')
    symlinkSync(fish, join(home,'fish-memory/link.json'))
    mkdirSync(join(home,'whale-life/two'))
    symlinkSync(join(home,'whale-life/one/whale-diary-private.md'),join(home,'whale-life/two/whale-diary.md'))
    symlinkSync(join(home,'whale-life/one'), join(home,'whale-life/three'))
    assert.equal(searchEcosystemBridge(home,'动画').length,2)
    put('fish-memory/huge.md', '动画'.repeat(24000))
    put('fish-memory/broken.json', '{动画')
    assert.equal(searchEcosystemBridge(home,'动画').length,2)
    assert.equal(searchEcosystemBridge(home,'').length,0)
    assert.equal(searchEcosystemBridge(home,'动画',{limit:1}).length,1)
  } finally { rmSync(home,{recursive:true,force:true}) }
})

test('JSONL and Markdown lists are tolerant and sanitized', () => {
  const home = mkdtempSync(join(realpathSync(tmpdir()),'bridge-'))
  try {
    mkdirSync(join(home,'fish-memory'))
    writeFileSync(join(home,'fish-memory/a.jsonl'), 'broken\n'+JSON.stringify({summary:'animation watercolor'})+'\n'+JSON.stringify({text:'animation paper'}))
    writeFileSync(join(home,'fish-memory/b.md'), '- animation ink\n- animation pencil')
    assert.equal(searchEcosystemBridge(home,'animation').length,3)
  } finally { rmSync(home,{recursive:true,force:true}) }
})
