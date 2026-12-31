// Generate offline with Playwright Chromium and a CJK sans-serif font.
const assert = require('node:assert/strict')
const { readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')
const root = join(__dirname, '..', 'public')
const read = (file, encoding = 'utf8') => readFileSync(join(root, file), encoding)
const viewport = {width:1200, height:630}
const cards = [
  ['en', 'Voice rooms,', 'your way.', 'Open source · MIT OR Apache-2.0', 'No central audio server.'],
  ['zh', '你的社区，', '你的语音房。', '开源可改造 · MIT OR Apache-2.0', '无需中心音频服务器。'],
  ['app', 'One link.', 'Let’s talk.', 'No download or signup.', '免安装，免注册，链接即聊。'],
  ['how-en', 'Ten people talking.', 'Can 10,000 listen?', 'A WebRTC relay simulation', 'with 10,000 listeners.'],
  ['how-zh', '十个人连麦，', '一万人怎么听？', 'WebRTC 语音中继', '与万人离线仿真'],
  ['resources-en', 'Project', 'resources.', 'Engineering notes, setup guides', 'and Open Graph images.'],
  ['resources-zh', '项目', '资料库', '技术文章、开发文档', '与 Open Graph 分享图']
]

function face(index, x, y, size) {
  const left = (index % 7) / 6 * 100
  const top = Math.floor(index / 7) / 3 * 100
  return `<div class="face" style="background-position:${left}% ${top}%;left:${x}px;top:${y}px;width:${size}px"></div>`
}

const relay = `<svg width="500" height="500" viewBox="0 0 500 500" fill="none">
  <path d="M250 65V435M82 153L418 347M82 347L418 153" stroke="var(--accent)" stroke-linecap="round" stroke-width="7"/>
  <path d="M250 65L418 153V347L250 435L82 347V153Z" stroke="var(--second)" stroke-dasharray="6 12" stroke-width="4" stroke-linecap="round"/>
  <circle cx="250" cy="250" r="93" fill="var(--paper)" stroke="var(--second)" stroke-width="5"/>
</svg>${face(3,170,170,160)}${face(0,190,5,120)}${face(13,358,93,120)}${face(17,358,287,120)}
  ${face(24,190,375,120)}${face(19,22,287,120)}${face(5,22,93,120)}`
const portraits = [4,1,9,14,24,3,15,11,26].map((index,i) =>
  face(index, 14+i%3*162, 14+Math.floor(i/3)*162, 148)).join('')

async function generate() {
  const browser = await chromium.launch({headless:true})
  try {
    const page = await browser.newPage({offline:true, reducedMotion:'reduce', viewport, deviceScaleFactor:1})
    await page.setContent(`<!doctype html><meta charset="utf-8">
      <style>
        ${read('base.css')}
        body{white-space:nowrap;width:1200px;height:630px;padding:57px 0 54px 58px;display:flex;flex-direction:column;align-items:flex-start;justify-content:space-between}
        .logo{font-size:34px}
        main{width:510px}
        h1{font:850 90px/1.08 var(--display);letter-spacing:-.016em}
        h1:lang(zh){line-height:1.2;letter-spacing:-.03em}
        h1 em{display:block;font-style:normal;color:var(--accent)}
        p{margin:26px 0 0;font-size:31px;line-height:1.48;font-weight:600;letter-spacing:-.015em}
        p span{display:block}
        footer{font-size:25px;font-weight:700;color:var(--second)}
        aside{position:absolute;right:48px;top:65px;width:500px;height:500px;display:none}
        .face{position:absolute;aspect-ratio:1;border-radius:50%;background:url(data:image/webp;base64,${read('faces.webp','base64')}) 0 0 / 700% 400%;box-shadow:0 0 0 5px var(--paper)}
        .rooftop{width:556px;right:36px;top:83px;height:470px;clip-path:path('M0 78 Q0 0 78 0 H478 Q556 0 556 78 V344 Q556 422 478 422 H170 Q150 449 77 468 Q98 439 94 422 H78 Q0 422 0 344 Z')}
        .rooftop img{width:100%;height:100%;object-fit:cover;object-position:49% 50%}
        .library .face:nth-child(odd){border-radius:34px}
        .library .face:nth-child(5){border-radius:50%}
        .home .rooftop,.how .relay,.resources .library{display:block}
      </style>
      <body>
        <div class="logo">${read('icon.svg')}OpenClubSpace</div>
        <main><h1><span></span><em></em></h1><p><span></span><span></span></p></main>
        <footer></footer>
        <aside class="rooftop"><img src="data:image/webp;base64,${read('lounge.webp','base64')}" alt=""></aside>
        <aside class="relay">${relay}</aside><aside class="library">${portraits}</aside>
      </body>`)
    for (const [key,...lines] of cards) {
      const theme = key==='app' || key.startsWith('how-') ? 'dark' : 'light'
      await page.emulateMedia({colorScheme:theme})
      const fits = await page.evaluate(async ({key,lines,theme}) => {
        const $ = selector => document.querySelector(selector)
        document.documentElement.lang = key.endsWith('zh') ? 'zh-CN' : 'en'
        document.documentElement.dataset.theme = theme
        document.body.className = key.includes('-') ? key.split('-')[0] : 'home'
        document.querySelectorAll('main span, main em').forEach((node,i) => node.textContent = lines[i])
        $('footer').textContent = key==='app' ? 'openclubspace.app' : 'openclubspace.org'
        await document.images[0].decode()
        await document.fonts.ready
        for (const el of [$('h1'),$('p')]) {
          el.style.fontSize = ''
          let size = parseFloat(getComputedStyle(el).fontSize)
          while (el.scrollWidth > el.clientWidth && size > 20) el.style.fontSize = --size+'px'
        }
        const logo = $('.logo').getBoundingClientRect()
        const copy = $('main').getBoundingClientRect()
        const site = $('footer').getBoundingClientRect()
        return logo.left >= 45 && logo.right <= 570 && logo.top >= 35 && copy.top >= logo.bottom + 15 &&
          copy.bottom <= site.top - 15 && site.bottom <= innerHeight - 35 &&
          parseFloat(getComputedStyle($('h1')).fontSize) >= 48 && parseFloat(getComputedStyle($('p')).fontSize) >= 25
      }, {key,lines,theme})
      assert(fits, 'Check fonts or text width for '+key)
      const png = await page.screenshot({type:'png', animations:'disabled'})
      assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[viewport.width,viewport.height])
      const name = 'og-'+key+'.png'
      writeFileSync(join(root,name),png)
      console.log(name,png.length,'bytes')
    }
  } finally {
    await browser.close()
  }
}
generate().catch(error => { console.error(error); process.exitCode = 1 })
