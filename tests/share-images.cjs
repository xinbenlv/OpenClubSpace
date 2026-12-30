// Regenerate the bilingual Open Graph cards offline with Playwright Chromium.
// Run node tests/share-images.cjs on a machine with Georgia and a CJK serif font.
const assert = require('node:assert/strict')
const { readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')
const root = join(__dirname, '..', 'public')
const read = file => readFileSync(join(root, file), 'utf8')
const viewport = {width:1200, height:630}
const copy = [
  ['en', 'en', 'Open-source', 'voice rooms', 'An alternative to Clubhouse and X Spaces'],
  ['zh', 'zh-CN', '给你的社区', '加个语音房。', 'Clubhouse 和 X Spaces 的开源替代品'],
  ['app', 'en', 'One click.', 'Let’s talk.', 'No download. No signup. Just a link.'],
  ['how-en', 'en', 'Ten voices.', '10,000 seats?', 'WebRTC relays in a simulated audience'],
  ['how-zh', 'zh-CN', '十个人连麦，', '一万人听？', 'WebRTC 语音中继与万人仿真实验']
]

const css = `
  .project {display:block;color:var(--ink)}
  .project .logo {position:absolute;left:64px;top:66px;font-size:44px;gap:10px}
  .project h1 {position:absolute;left:62px;top:195px;margin:0;font-size:86px;line-height:1.08}
  .project h1 span,.project h1 em {display:block;white-space:nowrap}
  html[lang=zh-CN] .project h1 {top:182px;font-size:86px}
  .project .subtitle {position:absolute;left:67px;top:479px;font-size:25px;font-weight:550;letter-spacing:-.025em;white-space:nowrap}
  .project .ensemble {position:absolute;width:554px;right:23px;top:96px}
`

async function generate() {
  const browser = await chromium.launch({headless:true})
  try {
    const page = await browser.newPage({offline:true, reducedMotion:'reduce', viewport, deviceScaleFactor:1})
    const project = read('project.html')
    await page.setContent(`<!doctype html><meta charset="utf-8">
      <style>${read('style.css')}\n${read('project.css')}\n${css}</style>
      <body class="project"><div hidden>${read('art.svg')}</div>
      <h1><span></span><em></em></h1><p class="subtitle"></p></body>`)
    await page.evaluate(markup => {
      const source = new DOMParser().parseFromString(markup, 'text/html')
      for (const selector of ['.logo','.ensemble']) {
        const component = source.querySelector(selector)
        for (const ref of component.querySelectorAll('use')) {
          ref.setAttribute('href', ref.getAttribute('href').replace('/art.svg#','#'))
        }
        document.body.append(component)
      }
    }, project)
    for (const [key,lang,first,second,subtitle] of copy) {
      const fits = await page.evaluate(async ({lang,first,second,subtitle}) => {
        document.documentElement.lang = lang
        document.querySelector('h1 span').textContent = first
        document.querySelector('h1 em').textContent = second
        document.querySelector('.subtitle').textContent = subtitle
        await document.fonts.ready
        const right = document.querySelector('.ensemble').getBoundingClientRect().left
        return ['.logo','h1','.subtitle'].every(selector =>
          document.querySelector(selector).getBoundingClientRect().right < right)
      }, {lang,first,second,subtitle})
      assert(fits, 'Check fonts or text width for '+lang)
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
