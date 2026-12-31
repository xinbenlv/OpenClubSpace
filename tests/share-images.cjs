// Generate offline with Playwright Chromium and a CJK sans-serif font.
const assert = require('node:assert/strict')
const { readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')
const root = join(__dirname, '..', 'public')
const read = (file, encoding = 'utf8') => readFileSync(join(root, file), encoding)
const viewport = {width:1200, height:630}
const cards = [
  ['en', 'Voice rooms,', 'your way.', 'MIT OR Apache-2.0', 'No central audio server.'],
  ['zh', '你的社区，', '你的语音房。', 'MIT OR Apache-2.0', '无需中心音频服务器。'],
  ['app', 'One link.', 'Let’s talk.', 'No download or signup.', '免安装，免注册，链接即聊。'],
  ['app-zh', '一个链接，', '一起聊聊。', '免安装，免注册。', '打开网页就能开聊。'],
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
        body{white-space:nowrap;width:1200px;height:630px;padding:52px 58px 39px;display:flex;flex-direction:column;align-items:flex-start;justify-content:space-between}
        .logo{font-size:34px}
        main{width:510px}
        h1{font:850 90px/1.08 var(--display);letter-spacing:-.016em}
        h1:lang(zh){line-height:1.2;letter-spacing:-.03em}
        h1 em{display:block;font-style:normal;color:var(--accent)}
        p{margin:26px 0 0;font-size:31px;line-height:1.48;font-weight:600;letter-spacing:-.015em}
        p span{display:block}
        footer{width:100%;display:flex;align-items:center;gap:20px;border-top:2px solid var(--thin);padding-top:24px;font-size:30px;font-weight:700}
        footer b{display:flex;align-items:center;gap:8px;font-weight:700;font-size:25px;color:var(--second)}
        footer small{margin-left:auto;font-size:22px;color:var(--muted);font-weight:600}
        aside{position:absolute;right:48px;top:18px;width:500px;height:500px;display:none;transform:scale(.92)}
        .face{position:absolute;aspect-ratio:1;border-radius:50%;background:url(data:image/webp;base64,${read('faces.webp','base64')}) 0 0 / 700% 400%;box-shadow:0 0 0 5px var(--paper)}
        .rooftop{width:556px;right:45px;top:41px;height:470px;transform:scale(.96);clip-path:path('M0 78 Q0 0 78 0 H478 Q556 0 556 78 V344 Q556 422 478 422 H170 Q150 449 77 468 Q98 439 94 422 H78 Q0 422 0 344 Z')}
        .rooftop img{width:100%;height:100%;object-fit:cover;object-position:49% 50%}
        .library .face:nth-child(odd){border-radius:34px}
        .library .face:nth-child(5){border-radius:50%}
        .home .rooftop,.how .relay,.resources .library{display:block}
      </style>
      <body>
        <div class="logo">${read('icon.svg')}OpenClubSpace</div>
        <main><h1><span></span><em></em></h1><p><span></span><span></span></p></main>
        <footer>
          <b><svg class="i" width="32" height="32" viewBox="0 0 24 24"><circle cx="6" cy="5" r="2.5"/><circle cx="18" cy="5" r="2.5"/><circle cx="12" cy="19" r="2.5"/><path d="M6 8v1q0 3 3 3h6q3 0 3-3V8m-6 4v4"/></svg><span></span></b>
          <span>github.com/xinbenlv/OpenClubSpace</span>
          <small></small>
        </footer>
        <aside class="rooftop"><img src="data:image/webp;base64,${read('lounge.webp','base64')}" alt=""></aside>
        <aside class="relay">${relay}</aside><aside class="library">${portraits}</aside>
      </body>`)
    for (const [key,...lines] of cards) {
      const theme = key.startsWith('app') || key.startsWith('how-') ? 'dark' : 'light'
      await page.emulateMedia({colorScheme:theme})
      const fits = await page.evaluate(async ({key,lines,theme}) => {
        const $ = selector => document.querySelector(selector)
        document.documentElement.lang = key.endsWith('zh') ? 'zh-CN' : 'en'
        document.documentElement.dataset.theme = theme
        document.body.className = key.startsWith('app') || !key.includes('-') ? 'home' : key.split('-')[0]
        document.querySelectorAll('main span, main em').forEach((node,i) => node.textContent = lines[i])
        $('footer b span').textContent = key==='app' ? 'Open source · 开源' : key.endsWith('zh') ? '开源项目' : 'Open source'
        $('footer small').textContent = key.startsWith('app') ? 'openclubspace.app' : 'openclubspace.org'
        await document.images[0].decode()
        await document.fonts.ready
        for (const el of [$('h1'),$('p')]) {
          el.style.fontSize = ''
          let size = parseFloat(getComputedStyle(el).fontSize)
          while (el.scrollWidth > el.clientWidth && size > 20) el.style.fontSize = --size+'px'
        }
        const logo = $('.logo').getBoundingClientRect()
        const copy = $('main').getBoundingClientRect()
        const footer = $('footer').getBoundingClientRect()
        const art = [...document.querySelectorAll('aside')].find(el => el.offsetWidth).getBoundingClientRect()
        return logo.left >= 45 && logo.right <= 570 && logo.top >= 35 && copy.top >= logo.bottom + 15 &&
          copy.bottom <= footer.top - 15 && footer.bottom <= innerHeight - 35 &&
          art.bottom <= footer.top - 5 && art.left >= copy.right + 10 &&
          $('footer').scrollWidth <= $('footer').clientWidth &&
          $('footer > span').textContent === 'github.com/xinbenlv/OpenClubSpace' &&
          /开源|Open source/.test($('footer b').textContent) &&
          parseFloat(getComputedStyle($('h1')).fontSize) >= 48 && parseFloat(getComputedStyle($('p')).fontSize) >= 25
      }, {key,lines,theme})
      assert(fits, 'Check fonts or text width for '+key)
      const png = await page.screenshot({type:'png', animations:'disabled'})
      assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[viewport.width,viewport.height])
      const name = 'og-'+key+'.png'
      writeFileSync(join(root,name),png)
      console.log(name,png.length,'bytes')
    }
    // Chat thumbnails are tiny. Compose a square around both faces, independently of the wide artwork.
    await page.setViewportSize({width:800,height:800})
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>
      ${read('base.css')}
      body{width:800px;text-align:center;white-space:nowrap}
      img{display:block;width:800px;height:552px;object-fit:cover;object-position:50% 48%}
      h1{font:850 124px/1.4 var(--display);letter-spacing:-.03em}
      h1:lang(zh){letter-spacing:.04em}
      footer{font-size:27px;font-weight:700;color:var(--second)}
    </style><body><img src="data:image/webp;base64,${read('lounge.webp','base64')}" alt="">
    <h1></h1><footer><b></b> · github.com/xinbenlv/OpenClubSpace</footer></body>`)
    for(const lang of ['zh','en']) {
      assert(await page.evaluate(async lang=>{
        document.documentElement.lang=lang
        document.querySelector('h1').textContent=lang==='zh'?'一起聊聊':'Let’s talk.'
        document.querySelector('b').textContent=lang==='zh'?'开源':'Open source'
        await document.images[0].decode()
        await document.fonts.ready
        return document.body.scrollWidth<=800 && document.querySelector('footer').getBoundingClientRect().bottom<=780
      }, lang))
      const name='og-app-square-'+lang+'.jpg'
      const jpg=await page.screenshot({type:'jpeg',quality:89,animations:'disabled'})
      writeFileSync(join(root,name),jpg)
      console.log(name,jpg.length,'bytes')
    }
  } finally {
    await browser.close()
  }
}
generate().catch(error => { console.error(error); process.exitCode = 1 })
