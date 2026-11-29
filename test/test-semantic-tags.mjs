import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, realpathSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { applyWithOwnerFixture } from '../fixture-host.mjs'
import { searchStore } from '../index.mjs'
import { candidateSnapshot } from '../candidates.mjs'
import { expandConceptSynonyms } from '../query-normalize.mjs'
import { openDerivedIndex, sqliteAvailable } from '../sqlite-index.mjs'

test('native memory_write filters tags, persists them in the source ledger and finds them through search', async t => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'solopup-tags-'))), old = process.env.DSH_HOME
  process.env.DSH_HOME = home
  t.after(() => {
    if (old === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = old
    rmSync(home, { recursive: true, force: true })
  })
  const cwd = join(home, 'workspace'), tools = new Map()
  mkdirSync(cwd)
  applyWithOwnerFixture({
    workingDirectory: { get: () => cwd },
    systemPrompt: { context() {} },
    tools: { register: tool => tools.set(tool.name, tool) },
  })
  const write = tools.get('memory_write')
  assert.equal(write.parameters.properties.tags.maxItems, 8)
  const value = await write.execute({
    type: 'user', scope: 'global', summary: 'Use muted shades on the overview.', meaning: { kind: 'preference' },
    tags: ['  palette ', 'palette', 'home address', 'ghp_' + 'a'.repeat(36), 'x'.repeat(33), 123, 'color\tchoice'],
  })
  assert.equal(value.status, 'recorded')
  const dir = join(home, 'memory')
  assert.deepEqual(candidateSnapshot(dir, 'global').records[0].tags, ['palette', 'color choice'])
  assert.doesNotMatch(readFileSync(join(dir, 'MEMORY.md'), 'utf8'), /palette|color choice/)
  if (sqliteAvailable()) {
    const hits = searchStore(dir, '这次配色怎么定的？').hits
    assert.match(hits[0].text, /Use muted shades/)
    assert.doesNotMatch(hits[0].text, /palette|color choice/)
  }
})

test('the bridge exposes bilingual alternatives without expanding unrelated identifiers', () => {
  assert.ok(expandConceptSynonyms(['我该怎么称呼你']).has('nickname'))
  assert.ok(expandConceptSynonyms(['palettes', 'palette']).has('配色'))
  assert.equal(expandConceptSynonyms(['palette-v3', 'unrelated']).size, 0)
})

test('literal hits outrank paraphrases and tag text stays out of the returned body', { skip: !sqliteAvailable() }, () => {
  const index = openDerivedIndex(':memory:')
  try {
    index.sync('one', [
      { doc_id: 'paraphrase', text: 'The selected amount is 40.', tags: ['budget', 'cost'] },
      { doc_id: 'literal', text: '费用上限为 60。' },
      { doc_id: 'unrelated', text: 'Use the second draft.' },
      { doc_id: 'different-branch', text: '费用上限为 90。', branch: 'other' },
    ])
    const hits = index.search('费用', { expandHops: 0 }).hits
    assert.deepEqual(hits.map(hit => hit.doc_id), ['literal', 'paraphrase'])
    assert.ok(hits[0].score > hits[1].score)
    assert.equal(hits[1].text, 'The selected amount is 40.')
    assert.deepEqual(new Set(index.search('这个价格是多少？').hits.map(hit => hit.doc_id)), new Set(['literal', 'paraphrase']))
    assert.equal(index.search('budget').hits[0].doc_id, 'paraphrase')
  } finally { index.close() }
})
