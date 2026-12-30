// 只用仓库里的模板和固定文案生成两份 HTML，不使用请求参数或房间数据。
const template = await Bun.file(import.meta.dir + '/public/project.html').text()
const home = 'https://openclubspace.org/'

async function render(zh) {
  const url = zh ? home + 'zh/' : home
  const title = zh
    ? 'OpenClubSpace｜Clubhouse 和 X Spaces 的开源替代品'
    : 'OpenClubSpace – Open-source alternative to Clubhouse and X Spaces'
  const description = zh
    ? '打开链接就能参加公共语音厅，也可以邀请朋友开房聊天。OpenClubSpace 是 Clubhouse 和 X Spaces 的开源替代品。浏览器通过 WebRTC 直接传送语音，无需音频服务器。开源许可任选 MIT 或 Apache 2.0。'
    : 'An open-source alternative to Clubhouse and X Spaces. Start a voice room in your browser with fully serverless WebRTC audio. Choose MIT or Apache 2.0.'
  const image = home + (zh ? 'og-zh.png' : 'og-en.png')
  const lang = zh ? 'zh-CN' : 'en'
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'WebPage', url, name:title, description, inLanguage:lang, image,
    mainEntity: {
      '@type':'WebApplication', name:'OpenClubSpace', url:'https://openclubspace.app/',
      applicationCategory:'CommunicationApplication', operatingSystem:'Any',
      inLanguage:['en','zh-Hans'], isAccessibleForFree:true,
      license:'https://github.com/xinbenlv/OpenClubSpace/blob/main/LICENSE',
      sameAs:'https://github.com/xinbenlv/OpenClubSpace'
    }
  }
  const copy = {
    title, description, image, lang, url, schema:JSON.stringify(schema).replaceAll('<', '\\u003c'),
    imageAlt:zh ? 'OpenClubSpace 开源语音房' : 'OpenClubSpace open-source voice rooms',
    locale:zh ? 'zh_CN' : 'en_US', alternate:zh ? 'en_US' : 'zh_CN',
    picker:zh ? '语言' : 'Language', selected:zh ? ' selected' : '',
    otherPath:zh ? '/' : '/zh/', otherLang:zh ? 'en' : 'zh-Hans', otherLabel:zh ? 'English' : '简体中文'
  }
  const html = template.replace(/{{(\w+)}}/g, (_, key) => {
    if (!Object.hasOwn(copy,key)) throw new Error('Missing project field ' + key)
    if (key==='schema') return copy.schema
    return copy[key].replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;')
  })
  const page = new HTMLRewriter().on('[data-zh]', {element(node) {
    if (zh) node.setInnerContent(node.getAttribute('data-zh'))
    node.removeAttribute('data-zh')
  }})
  return page.transform(new Response(html)).text()
}

// 仅启动时渲染一次。抓取器不必运行 JavaScript。
export const projectPages = new Map([
  ['/project.html', await render(false)],
  ['/project-zh.html', await render(true)]
])
