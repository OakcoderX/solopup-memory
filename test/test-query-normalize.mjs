import { test } from 'node:test'
import assert from 'node:assert/strict'
import { expandConceptSynonyms, extractEntities, normalizeQuery, tokenizeDocument } from '../query-normalize.mjs'

test('normalizeQuery: 自然中文问句去填充词、去标点并保留核心词组与二三元组', () => {
  const res = normalizeQuery('院线版最后定了哪套调色预设？')
  assert.equal(res.raw, '院线版最后定了哪套调色预设？')
  assert.equal(res.hasQuestionMark, true)
  assert.equal(res.cleaned, '院线版 调色预设')
  assert.deepEqual(res.clauses, ['院线版', '调色预设'])
  for (const bg of ['院线', '线版', '调色', '色预', '预设']) {
    assert.ok(res.bigrams.has(bg), `expected bigram ${bg}`)
  }
  for (const tg of ['院线版', '调色预', '色预设']) {
    assert.ok(res.trigrams.has(tg), `expected trigram ${tg}`)
  }
})

test('normalizeQuery: 保留内部标识符 (- _ .) 与中英/数字混合词元', () => {
  const res = normalizeQuery('请问《青岚计划》E01-Final 和 v2.1 的 create_call 用的是砂岩709还是玉桥log？')
  assert.equal(res.hasQuestionMark, true)
  assert.ok(res.clauses.includes('青岚计划'))
  assert.ok(res.clauses.includes('E01-Final'))
  assert.ok(res.clauses.includes('v2.1'))
  assert.ok(res.clauses.includes('create_call'))
  assert.ok(res.clauses.includes('砂岩709'))
  assert.ok(res.clauses.includes('玉桥log'))

  assert.ok(res.bigrams.has('e01-final'))
  assert.ok(res.bigrams.has('v2.1'))
  assert.ok(res.bigrams.has('create_call'))
  assert.ok(res.bigrams.has('砂岩709'))
  assert.ok(res.bigrams.has('砂岩'))
  assert.ok(res.bigrams.has('709'))
  assert.ok(res.bigrams.has('玉桥log'))
  assert.ok(res.bigrams.has('玉桥'))
  assert.ok(res.bigrams.has('log'))
  assert.ok(res.trigrams.has('砂岩7'))
  assert.ok(res.trigrams.has('岩70'))
  assert.ok(res.trigrams.has('709'))
})

test('normalizeQuery: 全填充词不清空实质词；词首「了」与二字「目的」不误删', () => {
  const onlyFillers = normalizeQuery('有没有到底是什么？')
  assert.ok(onlyFillers.cleaned.length > 0)
  assert.ok(onlyFillers.clauses.length > 0)

  const leadLe = normalizeQuery('了解情况了吗？')
  assert.ok(leadLe.clauses.includes('了解情况'))

  const muDi = normalizeQuery('项目的目的是什么？')
  assert.ok(muDi.clauses.includes('项目'))
  assert.ok(muDi.clauses.includes('目的'))
})

test('normalizeQuery: 英文词形折叠、不可见字符归一化与空查询处理', () => {
  const en = normalizeQuery('rendered previews?')
  assert.equal(en.hasQuestionMark, true)
  assert.ok(en.bigrams.has('render'))
  assert.ok(en.bigrams.has('preview'))

  const invis = normalizeQuery('砂\u200B岩709\u00AD')
  assert.deepEqual(invis.clauses, ['砂岩709'])
  assert.equal(invis.hasQuestionMark, false)

  const empty = normalizeQuery('   ？！ ')
  assert.equal(empty.cleaned, '')
  assert.deepEqual(empty.clauses, [])
  assert.equal(empty.bigrams.size, 0)
  assert.equal(empty.trigrams.size, 0)
  assert.equal(empty.hasQuestionMark, true)
})

test('tokenizeDocument: 索引文档时不剥离内容停用词并生成完整特征', () => {
  const doc = tokenizeDocument('《青岚计划》院线版最终敲定采用砂岩709调色预设。')
  assert.ok(doc.bigrams.has('青岚'))
  assert.ok(doc.bigrams.has('院线'))
  assert.ok(doc.bigrams.has('砂岩709'))
  assert.ok(doc.bigrams.has('调色'))
  assert.ok(doc.bigrams.has('预设'))
  assert.ok(doc.trigrams.has('调色预'))
})

test('Chinese word segmentation adds colloquial compounds alongside character grams and identifiers', () => {
  const query = normalizeQuery('请问附近有没有洗手间，能不能玩捉迷藏？')
  assert.equal(query.cleaned, '附近 洗手间 玩捉迷藏')
  assert.deepEqual(query.words, new Set(['附近', '洗手间', '捉迷藏']))
  assert.ok(query.bigrams.has('捉迷'))
  assert.ok(query.trigrams.has('玩捉迷'))

  const doc = tokenizeDocument('孩子们围在一起玩捉迷藏，洗手间开放，旧版要弃用。详见 notes.md。')
  const terms = new Set(doc.tokenString.split(' '))
  for (const term of ['捉迷藏', '洗手间', '捉迷', 'notes.md']) assert.ok(terms.has(term), term)
  assert.ok(doc.trigrams.has('玩捉迷'))
  assert.ok(expandConceptSynonyms(doc.concepts).has('deprecated'))
})

test('normalization retains character grams when Intl.Segmenter is unavailable', async () => {
  const original = Intl.Segmenter
  try {
    Intl.Segmenter = undefined
    const fallback = await import('../query-normalize.mjs?without-segmenter')
    const query = fallback.normalizeQuery('能不能玩捉迷藏？')
    assert.equal(query.words.size, 0)
    assert.ok(query.bigrams.has('捉迷'))
    assert.ok(query.trigrams.has('捉迷藏'))
    const doc = fallback.tokenizeDocument('大家玩捉迷藏。')
    assert.ok(doc.tokenString.split(' ').includes('捉迷'))
  } finally {
    Intl.Segmenter = original
  }
})

test('extractEntities: 提取作品、预设/ID、文件、符号并去重限流至 12 条', () => {
  const text = [
    '《青岚计划》使用砂岩709与玉桥Log，版本 v2.1 和 12.1.0，预设 CUT_A / E01-Final。',
    '参考 docs/reference.md、run.py、app.ts、lib.js、cfg.json、note.txt、a.pdf、b.docx。',
    '调用 create_call 与 rankLines 处理 Moonstage。',
  ].join(' ')
  const entities = extractEntities(text)
  assert.ok(entities.length <= 12)

  const simple = extractEntities('《青岚计划》暂定采用砂岩709调色，改用玉桥Log，脚本 create_call 与 rankLines，文档 docs/ref.md，版本 v2.1 / 12.1.0，档 CUT_A / E01-Final')
  const byEntity = new Map(simple.map((e) => [e.entity, e.kind]))
  assert.equal(byEntity.get('青岚计划'), 'work')
  assert.equal(byEntity.get('砂岩709'), 'preset_or_id')
  assert.equal(byEntity.get('玉桥Log'), 'preset_or_id')
  assert.equal(byEntity.get('CUT_A'), 'preset_or_id')
  assert.equal(byEntity.get('E01-Final'), 'preset_or_id')
  assert.equal(byEntity.get('v2.1'), 'preset_or_id')
  assert.equal(byEntity.get('12.1.0'), 'preset_or_id')
  assert.equal(byEntity.get('docs/ref.md'), 'file')
  assert.equal(byEntity.get('create_call'), 'symbol')
  assert.equal(byEntity.get('rankLines'), 'symbol')

  // Case-insensitive deduplication
  const dedup = extractEntities('使用 CUT_A 与 cut_a，以及 玉桥Log 和 玉桥log')
  assert.equal(dedup.filter((e) => e.entity.toLowerCase() === 'cut_a').length, 1)
  assert.equal(dedup.filter((e) => e.entity.toLowerCase() === '玉桥log').length, 1)
  assert.equal(dedup.find((e) => e.entity.toLowerCase() === 'cut_a').negated, false)
})

test('extractEntities: 中英文子句级否定识别与正负同时出现时保留 negated: false', () => {
  const zh = extractEntities('《青岚计划》现行版本改用玉桥Log，不再使用砂岩709；不用CUT_A，docs/old.md 已废弃，《月台》已下线。')
  const zhNeg = new Map(zh.map((e) => [e.entity, e.negated]))
  assert.equal(zhNeg.get('青岚计划'), false)
  assert.equal(zhNeg.get('玉桥Log'), false)
  assert.equal(zhNeg.get('砂岩709'), true)
  assert.equal(zhNeg.get('CUT_A'), true)
  assert.equal(zhNeg.get('docs/old.md'), true)
  assert.equal(zhNeg.get('月台'), true)

  const en = extractEntities('No longer use v1.0; use v2.0 instead of v1.2; rather than legacy_fn, call modern_fn; old_hook was replaced by new_hook; E01-Final is deprecated.')
  const enNeg = new Map(en.map((e) => [e.entity, e.negated]))
  assert.equal(enNeg.get('v1.0'), true)
  assert.equal(enNeg.get('v2.0'), false)
  assert.equal(enNeg.get('v1.2'), true)
  assert.equal(enNeg.get('legacy_fn'), true)
  assert.equal(enNeg.get('modern_fn'), false)
  assert.equal(enNeg.get('old_hook'), true)
  assert.equal(enNeg.get('new_hook'), false)
  assert.equal(enNeg.get('E01-Final'), true)

  const both1 = extractEntities('不再使用砂岩709，后来还是恢复使用砂岩709。')
  assert.equal(both1.find((e) => e.entity === '砂岩709')?.negated, false)

  const both2 = extractEntities('使用砂岩709，后来不再使用砂岩709。')
  assert.equal(both2.find((e) => e.entity === '砂岩709')?.negated, false)
})

test('normalizeQuery: 扩展后的通用中文疑问填充词不干扰实质词提取', () => {
  const q1 = normalizeQuery('《青岚计划》到底还要不要用砂岩709，原本打算怎么处理的？')
  assert.ok(q1.clauses.includes('青岚计划'))
  assert.ok(q1.clauses.includes('砂岩709'))
  assert.ok(!q1.clauses.includes('还要不要'))
  assert.ok(!q1.clauses.includes('怎么处理'))
})
