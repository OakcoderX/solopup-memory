const repository = 'https://github.com/OakcoderX/solopup-memory'
const artwork = 'puppy-f8114ad2f825.webp'

const copy = {
  zh: {
    title: '支持 SoloPup',
    body: '如果 SoloPup Memory 帮到了你，欢迎给项目点一颗 Star。',
    visit: '去 GitHub 点 Star',
  },
  en: {
    title: 'Support SoloPup',
    body: 'If SoloPup Memory helps, you can give the project a star.',
    visit: 'Star on GitHub',
  },
}

export function installGoStar(ctx) {
  ctx.inject?.(['dshGo'], scope => {
    const bridge = scope.dshGo
    if (typeof bridge?.panel !== 'function') return
    bridge.panel('star', {
      view(_context, caps) {
        const locale = /^zh(?:[-_]|$)/i.test(caps?.locale ?? '') ? 'zh' : 'en'
        const content = copy[locale]
        return {
          v: 2, type: 'stack', style: { gap: 'M', padding: 'M' },
          children: [
            { type: 'image', src: 'asset:' + artwork, aspect: 1.5, alt: 'SoloPup Memory' },
            { type: 'text', text: content.title, style: { size: 'title', weight: 'bold', align: 'center' } },
            { type: 'text', text: content.body, style: { align: 'center' } },
            { type: 'actions', items: [{ label: content.visit, action: 'visit', icon: 'star' }] },
          ],
        }
      },
      actions: { visit: () => ({ type: 'link', url: repository }) },
    })
  })
}
