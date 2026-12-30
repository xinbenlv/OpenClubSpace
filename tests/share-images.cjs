// Generate offline with Playwright Chromium and a CJK sans-serif font.
const assert = require('node:assert/strict')
const { readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')
const root = join(__dirname, '..', 'public')
const read = (file, encoding = 'utf8') => readFileSync(join(root, file), encoding)
const viewport = {width:1200, height:630}
const cards = [
  ['en', 'en', 'Voice rooms, your way.', 'Open source  ·  No central audio server  ·  MIT OR Apache-2.0'],
  ['zh', 'zh-CN', '你的社区，你的语音房。', '开源可改造  ·  无需中心音频服务器  ·  MIT OR Apache-2.0'],
  ['app', 'en', 'One link. Let’s talk.', 'No download or signup.   免安装，免注册，链接即聊。'],
  ['how-en', 'en', 'Can 10,000 listen?', 'Ten people talking in a WebRTC relay simulation'],
  ['how-zh', 'zh-CN', '十个人连麦，一万人怎么听？', 'WebRTC 语音中继与万人离线仿真'],
  ['resources-en', 'en', 'Project resources.', 'Engineering notes, setup guides and share images'],
  ['resources-zh', 'zh-CN', '项目资料库', '技术文章、开发文档与分享图']
]

async function generate() {
  const browser = await chromium.launch({headless:true})
  try {
    const page = await browser.newPage({offline:true, reducedMotion:'reduce', viewport, deviceScaleFactor:1})
    const base = read('base.css').replace('/club.woff2','data:font/woff2;base64,' + read('club.woff2','base64'))
    await page.setContent(`<!doctype html><meta charset="utf-8">
      <style>
        ${base}
        body {text-align:center;white-space:nowrap;padding-top:30px}
        .logo {font-size:32px;justify-content:center}
        h1 {font:700 69px/1.2 var(--display);text-shadow:0 5px #72375b;margin:14px auto 11px}
        h1:lang(zh) {font-size:63px;line-height:1.31}
        p {font-size:29px;font-weight:600;color:var(--accent)}
        .scene {height:385px;object-fit:cover;object-position:50% 52%;mask-image:linear-gradient(transparent,black 12%);position:absolute;bottom:0}
      </style>
      <body><div class="logo">${read('icon.svg')}OpenClubSpace</div>
      <h1></h1><p></p><img class="scene" src="data:image/webp;base64,${read('lounge.webp','base64')}" alt=""></body>`)
    for (const [key,lang,title,subtitle] of cards) {
      const fits = await page.evaluate(async ({lang,title,subtitle}) => {
        document.documentElement.lang = lang
        document.querySelector('h1').textContent = title
        document.querySelector('p').textContent = subtitle
        await document.images[0].decode()
        await document.fonts.ready
        const frame = document.createRange()
        return ['.logo','h1','p'].every(selector => {
          frame.selectNodeContents(document.querySelector(selector))
          const box = frame.getBoundingClientRect()
          return box.left >= 45 && box.right <= innerWidth - 45 && box.top >= 16 &&
            box.bottom <= document.images[0].getBoundingClientRect().top
        })
      }, {lang,title,subtitle})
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
