// Render fixed repository templates. Request parameters can select a variant but never supply page content.
const read = name => Bun.file(import.meta.dir + '/public/' + name).text()
const home = 'https://openclubspace.org'
const mark = await read('icon.svg')
const theme = await read('theme.html')
// The tiny theme bootstrap runs before first paint without another HTTP round trip.
const bootstrap = (await read('theme.mjs')).replaceAll('\r\n','\n')
export const themeHash = new Bun.CryptoHasher('sha256').update(bootstrap).digest('base64')
const base = '<script>' + bootstrap + '</script><style>' + await read('base.css') + '</style>'
const branded = html => html.replace('{{mark}}',mark).replace('{{theme}}',theme)
const metadata = (await read('metadata.html')).replace('{{base}}',base)
// Inline only the SVG symbols the project site uses.
const art = await read('art.svg')
function withArt(html, sheet) {
  const svg = sheet.replace('<svg ', '<svg id="room-art" width="0" height="0" aria-hidden="true" style="position:absolute" ')
  return html.replaceAll('/art.svg#','#').replace(/<body[^>]*>/, body => body + svg)
}
const project = branded(await read('project.html'))
const app = branded(await read('index.html')).replace('{{base}}',base)
// Render only fixed, public metadata at startup. Never interpolate user input or room data.
function appPreview(zh, square) {
  const root='https://openclubspace.app/'
  const lang=zh?'zh':'en'
  const wide=root+(zh?'og-app-zh.png':'og-app.png')
  const wideAlt=zh?'两位小忍者在屋顶聊天。一个链接，一起聊聊。免安装，免注册。开源 · github.com/xinbenlv/OpenClubSpace'
    :'Two little ninjas chatting on a rooftop. One link. Let’s talk. No download or signup. Open source · 开源 · github.com/xinbenlv/OpenClubSpace'
  const squareAlt=zh?'屋顶上的两位小忍者。一起聊聊。开源 · github.com/xinbenlv/OpenClubSpace'
    :'Two ninjas chatting on a rooftop. Let’s talk. Open source · github.com/xinbenlv/OpenClubSpace'
  const values={
    appLanguage:zh?'zh-CN':'en',locale:zh?'zh_CN':'en_US',
    appTitle:zh?'OpenClubSpace · 免安装、免注册的网页语音房':'OpenClubSpace · Voice rooms without downloads or signup',
    title:zh?'OpenClubSpace · 一个链接，一起聊聊':'OpenClubSpace · Join a voice room',
    summary:zh?'免安装，免注册。点开链接就能和朋友语音聊天。免费开源，支持自建。'
      :'Open the link to talk with friends in your browser. No account or download required.',
    url:root+(square?'?lang='+lang+'&amp;card=square':zh?'?lang=zh':''),
    image:square?root+'og-app-square-'+lang+'.jpg':wide, alt:square?squareAlt:wideAlt,
    width:square?800:1200,height:square?800:630,mime:square?'image/jpeg':'image/png',wide,wideAlt
  }
  return withArt(app.replace(/{{(\w+)}}/g,(_,key)=>{
    if(!Object.hasOwn(values,key)) throw Error('Missing app field '+key)
    return values[key]
  }),art)
}
export const appPages=new Map([
  ['en',appPreview(false,false)],['zh',appPreview(true,false)],
  ['en-square',appPreview(false,true)],['zh-square',appPreview(true,true)]
])
const subset = new HTMLRewriter().on('symbol', {element(node) {
  if (!project.includes('/art.svg#' + node.getAttribute('id') + '"')) node.remove()
}})
const icons = await subset.transform(new Response(art)).text()
const landing = withArt(project,icons).replace('{{metadata}}',metadata)
const library = branded(await read('resources.html')).replace('{{metadata}}',metadata)
const article = branded(await read('story.html')).replace('{{metadata}}',metadata)
const experiment = await read('experiment.html')
const revision = 'e513b9bd4cf904a95992a99ec9efed79a9bc7692'
const sources = [
  ["voice","public/app.mjs#L187-L224","音频采集和台上路由","Microphone and stage routing"],
  ["mesh","public/mesh.mjs#L6-L13","STUN 和连接协商","STUN and connection setup"],
  ["server","server.mjs#L94-L110","房间成员和人数上限","Room membership and limits"],
  ["delay","public/diagnostics.mjs#L90-L132","起音延迟测量","Speech onset estimates"],
  ["mix","public/processor.mjs#L1-L37","混音编码","Mix encoding"],
  ["play","public/audio.mjs#L119-L154","播放缓冲","Playout buffer"],
  ["relay","public/broadcast.mjs#L13-L91","中继选举、去重和签收","Relay selection, deduplication and receipts"],
  ["model","lab/broadcast.md","两组实验的假设","Assumptions for both models"],
  ["churn","lab/broadcast.csv#L26-L37","上游数量实验原始结果","Raw results by upstream count"],
  ["join","lab/joined.csv#L14-L19","混合网络接入实验","Connection and delivery data"],
  ["reproduce","lab/README.md","实验复现步骤","Reproduction guide"]
]

function references(zh) {
  const date = zh ? '查阅于 2026-12-30' : 'fetched 2026-12-30'
  return sources.map(([id,path,cn,en]) => {
    const href = 'https://github.com/xinbenlv/OpenClubSpace/blob/' + revision + '/' + path
    return '<li id="ref-' + id + '"><a href="' + href + '">' + (zh ? cn : en) +
      '</a> · <time datetime="2026-12-30">' + date + '</time></li>'
  }).join('\n')
}

function experimentCopy(zh) {
  return zh ? {
    experimentTitle:'同一批音频，允许多等五秒会怎样？',
    five:'5 秒内', ten:'10 秒内', paths:'上游数', delivery:'按时送达', late:'超时或丢失',
    conditions:'合成网络，三轮各 10,000 名已接通听众，每轮 45 秒。每个中继有 10% 的概率停转 15 秒。模型按每路 40 kbps、每块 250 毫秒计算，采用的编码与线上版本不同。', source:'实验数据'
  } : {
    experimentTitle:'What do five extra seconds buy?',
    five:'5 seconds', ten:'10 seconds', paths:'Upstreams', delivery:'On time', late:'Late or lost',
    conditions:'Three 45-second runs with 10,000 connected listeners each. Each relay had a 10% chance of pausing for 15 seconds. The model uses 40 kbps streams and 250 ms blocks, a different format from the live app.', source:'Raw data'
  }
}

async function render(zh, page='home') {
  const story = page === 'article'
  const resources = page === 'resources'
  const lang = zh ? 'zh-CN' : 'en'
  const root = zh ? '/zh/' : '/'
  const suffix = story ? 'how-it-works/' : resources ? 'resources/' : ''
  const url = home + root + suffix
  const title = resources
    ? (zh ? 'OpenClubSpace 资料库｜技术文章、开发文档与分享图'
          : 'OpenClubSpace resources – Engineering, documentation and Open Graph images')
    : story
    ? (zh ? '十个人连麦，一万人怎么听？OpenClubSpace 的 WebRTC 中继设计'
          : 'Ten people talking. Can 10,000 listen? WebRTC relays in OpenClubSpace')
    : (zh ? 'OpenClubSpace｜Clubhouse 和 X Spaces 的开源替代品'
          : 'OpenClubSpace – Open-source alternative to Clubhouse and X Spaces')
  const description = resources
    ? (zh ? '阅读 WebRTC 语音房技术文章，查看部署指南、万人仿真数据和 SEO 策略，下载 OpenClubSpace 的中英文分享图。'
          : 'Read the WebRTC engineering notes, run a voice room locally, reproduce the relay experiments and download OpenClubSpace share images.')
    : story
    ? (zh ? '台上通过 WebRTC 直连，听众转发混音。看看语音房如何减少延迟，为什么需要备用上游，以及一万名模拟听众的十秒送达率。'
          : 'Explore direct WebRTC audio, browser mixing and volunteer relays. Compare delivery times in a simulation with 10,000 listeners.')
    : (zh ? '为你的社区加个语音房。OpenClubSpace 是 Clubhouse 和 X Spaces 的开源替代品。浏览器通过 WebRTC 直接传送语音，无需搭建音频服务器。欢迎改造，许可任选 MIT 或 Apache 2.0。'
          : 'An open-source alternative to Clubhouse and X Spaces. Add voice rooms to your community with WebRTC. Browsers handle audio. Self-host the site and signaling under MIT or Apache 2.0.')
  const image = home + '/og-' + (story ? 'how-' : resources ? 'resources-' : '') + (zh ? 'zh.png' : 'en.png')
  const schema = {
    '@context':'https://schema.org', '@type':story ? 'TechArticle' : resources ? 'CollectionPage' : 'WebPage',
    url, name:title, description, inLanguage:lang, image,
    ...(resources ? {
      hasPart:{'@type':'TechArticle', url:home + root + 'how-it-works/', inLanguage:lang}
    } : story ? {
      headline:title, datePublished:'2026-12-30', mainEntityOfPage:url,
      author:{'@type':'Organization', name:'OpenClubSpace', url:home+'/'}
    } : {mainEntity:{
      '@type':'WebApplication', name:'OpenClubSpace', url:'https://openclubspace.app/',
      applicationCategory:'CommunicationApplication', operatingSystem:'Any',
      inLanguage:['en','zh-Hans'], isAccessibleForFree:true,
      license:'https://github.com/xinbenlv/OpenClubSpace/blob/main/LICENSE',
      sameAs:'https://github.com/xinbenlv/OpenClubSpace'
    }})
  }
  const copy = {
    title, description, image, lang, url, schema:JSON.stringify(schema).replaceAll('<', '\\u003c'),
    kind:story ? 'article' : 'website', enURL:home+'/'+suffix, zhURL:home+'/zh/'+suffix,
    imageAlt:(resources
      ? (zh ? '项目资料库。技术文章、开发文档与 Open Graph 分享图。八张漫画头像围绕一只忍者狐狸。'
            : 'Project resources. Engineering notes, setup guides and Open Graph images. A fox ninja sits at the center of a portrait grid.')
      : story
      ? (zh ? '十个人连麦，一万人怎么听？WebRTC 语音中继与万人离线仿真。'
            : 'Ten people talking. Can 10,000 listen? A WebRTC relay simulation with 10,000 listeners.')
      : (zh ? '你的社区，你的语音房。两位小忍者在屋顶聊天。无需中心音频服务器，许可为 MIT OR Apache-2.0。'
            : 'Voice rooms, your way. Two ninjas chat on a rooftop. No central audio server. MIT OR Apache-2.0.')) +
      (zh ? '开源项目 · ' : ' Open source · ') + 'github.com/xinbenlv/OpenClubSpace',
    locale:zh ? 'zh_CN' : 'en_US', alternate:zh ? 'en_US' : 'zh_CN',
    picker:zh ? '语言' : 'Language', selected:zh ? ' selected' : '',
    otherPath:(zh ? '/' : '/zh/')+suffix, otherLang:zh ? 'en' : 'zh-Hans', otherLabel:zh ? 'English' : '简体中文',
    articlePath:root+'how-it-works/', homePath:root, resourcesPath:root+'resources/',
    resourcesLabel:zh ? '资料库' : 'Resources',
    guide:zh ? 'README.zh-CN.md' : 'DEVELOPMENT.md',
    back:zh ? '项目主页' : 'Project home', start:zh ? '启动应用' : 'Start app',
    sourcesTitle:zh ? '资料与源码' : 'Sources and further reading',
    ...experimentCopy(zh)
  }
  let template = resources ? library : landing
  if (story) {
    const content = await read(zh ? 'story-zh.html' : 'story-en.html')
    template = article.replace('{{story}}',content)
      .replace('{{experiment}}',experiment).replace('{{references}}',references(zh))
  }
  const html = template.replace(/{{(\w+)}}/g, (_, key) => {
    if (!Object.hasOwn(copy,key)) throw new Error('Missing project field ' + key)
    if (key==='schema') return copy.schema
    return copy[key].replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;')
  })
  if (story) return html
  const localized = new HTMLRewriter().on('[data-zh]', {element(node) {
    if (zh) node.setInnerContent(node.getAttribute('data-zh'))
    node.removeAttribute('data-zh')
  }})
  return localized.transform(new Response(html)).text()
}

// Render once at startup so crawlers can read the pages without JavaScript.
export const projectPages = new Map([
  ['/project.html', await render(false)],
  ['/project-zh.html', await render(true)],
  ['/how-it-works/', await render(false,'article')],
  ['/zh/how-it-works/', await render(true,'article')],
  ['/resources/', await render(false,'resources')],
  ['/zh/resources/', await render(true,'resources')]
])
