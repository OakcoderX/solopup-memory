import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { installGoStar } from '../ui/star-go.mjs'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))

test('support is declared only in DSH Go panels that open on demand', () => {
  assert.equal(pkg.dsh.client, undefined)
  assert.equal(pkg.dshGo.wants, undefined)
  assert.deepEqual(Object.keys(pkg.dshGo.contributes), ['panels'])
  assert.equal(pkg.dshGo.contributes.panels.length, 1)
  assert.deepEqual(pkg.dshGo.contributes.panels[0].placement, ['plugin', 'features'])
})

test('support panel works in both languages and offers only a confirmed GitHub link', () => {
  let panel
  installGoStar({
    inject(names, apply) {
      assert.deepEqual(names, ['dshGo'])
      apply({
        dshGo: { panel(id, definition) {
          assert.equal(id, pkg.dshGo.contributes.panels[0].id)
          panel = definition
        } },
      })
    },
  })
  for (const [locale, title, label] of [
    ['zh-CN', '支持 SoloPup', '去 GitHub 点 Star'],
    ['en-US', 'Support SoloPup', 'Star on GitHub'],
  ]) {
    const view = panel.view({}, { locale })
    const [image, heading, , actions] = view.children
    assert.equal(heading.text, title)
    const asset = new URL('../' + pkg.dshGo.assets + '/' + image.src.slice('asset:'.length), import.meta.url)
    assert.equal(readFileSync(asset).toString('ascii', 8, 12), 'WEBP')
    assert.deepEqual(actions.items, [{ label, action: 'visit', icon: 'star' }])
    assert.deepEqual(panel.actions.visit(), {
      type: 'link', url: pkg.repository.url.replace(/\.git$/, ''),
    })
  }
  assert.doesNotThrow(() => installGoStar({}))
  assert.doesNotThrow(() => installGoStar({ inject(_names, apply) { apply({}) } }))
})
