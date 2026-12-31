// Run: PLAYWRIGHT_PATH=/path/to/playwright node tests/landing.cjs [base]
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')
const assert = require('node:assert/strict')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const base = new URL(process.argv[2] || 'http://127.0.0.1:36789')
const landing = new URL(base.hostname.endsWith('.org') ? '/' : '/project.html', base)
const app = 'https://openclubspace.app/'
const entry = new URL(landing.pathname === '/' ? app : '/', base)
const repo = 'https://github.com/xinbenlv/OpenClubSpace'
const sizes = [['desktop',1440,960], ['tablet',851,768], ['mobile',390,844], ['small',320,568]]
let step = 'launch'

// Prevent any attempt to open a real microphone or a signaling connection.
function guard() {
  window.attempts = {media:0, sockets:0}
  if (navigator.mediaDevices) {
    navigator.mediaDevices.getUserMedia = async () => {
      window.attempts.media++
      throw new DOMException('Not allowed', 'NotAllowedError')
    }
  }
  window.WebSocket = new Proxy(window.WebSocket, {
    construct() {
      window.attempts.sockets++
      throw new DOMException('Not allowed', 'SecurityError')
    }
  })
}

async function checkRepo(page, lang) {
  const link = page.locator('main a[href="' + repo + '"]:visible')
  await link.waitFor()
  assert.match(await link.innerText(), lang === 'zh' ? /GitHub.*仓库/ : /GitHub/)
  assert(await link.evaluate(async el => {
    await document.fonts.ready
    const box = el.getBoundingClientRect()
    return box.height >= 44 && box.top >= 0 && box.bottom <= innerHeight &&
      box.left >= 0 && box.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth &&
      el.contains(document.elementFromPoint(box.x + box.width/2, box.y + box.height/2))
  }), 'GitHub link must fit the first screen and accept clicks')
  await link.click({trial:true})
}

async function check(page, lang, size) {
  const tag = lang === 'en' ? 'en' : 'zh-CN'
  const label = lang === 'en' ? 'Start app' : '启动应用'
  await page.selectOption('select#language', lang)
  await page.locator('html[lang="' + tag + '"] #start-app').filter({hasText:label}).waitFor()
  assert.equal(await page.inputValue('#language'), lang)
  const pathName = landing.pathname === '/' ? (lang === 'zh' ? '/zh/' : '/') :
    (lang === 'zh' ? '/project-zh.html' : '/project.html')
  assert.equal(new URL(page.url()).pathname, pathName)
  const scene = page.locator('img.scene')
  assert(await scene.evaluate(async img => { await img.decode(); return img.naturalWidth > 0 }))
  const wave = page.locator('img[src="/clubhouse-wave.svg"]')
  assert(await wave.evaluate(async img => {await img.decode(); return img.naturalWidth > 0}))
  assert.equal(await page.getAttribute('a#start-app', 'href'), app)
  assert((await page.innerText('#start-app')).replace(/\s+/g, ' ').includes(label))
  await checkRepo(page,lang)
  const fits = await page.evaluate(async () => {
    await document.fonts.ready
    return document.documentElement.scrollWidth <= innerWidth &&
      document.body.scrollWidth <= innerWidth &&
      ['#language', '#start-app'].every(selector => {
        const rect = document.querySelector(selector).getBoundingClientRect()
        return rect.left >= -0.5 && rect.right <= innerWidth + 0.5 && rect.width > 0
      })
  })
  assert(fits, 'Horizontal overflow or clipped controls')
  const path = join(tmpdir(), 'openclubspace-landing-' + size + '-' + lang + '.png')
  await page.screenshot({path, fullPage:true, animations:'disabled'})
  assert.deepEqual(await page.evaluate(() => window.attempts), {media:0, sockets:0})
  console.log('PASS:', step, path)
}

async function main() {
  const browser = await chromium.launch({headless:true})
  try {
    const context = await browser.newContext({locale:'en-US', serviceWorkers:'block'})
    await context.addInitScript(guard)
    await context.route('**/*', route => {
      const request = new URL(route.request().url())
      return [landing.origin,entry.origin].includes(request.origin) ? route.continue() : route.abort()
    })
    const page = await context.newPage()
    page.setDefaultTimeout(15_000)
    let errors = 0
    page.on('pageerror', () => errors++)
    page.on('websocket', () => errors++)
    step = 'open landing page'
    // The first language change can arrive before the deferred module executes.
    let release
    const pending = new Promise(resolve => { release=resolve })
    await page.route('**/project.mjs', async route => {
      await pending
      await route.continue()
    }, {times:1})
    const response = await page.goto(landing.href,{waitUntil:'commit'})
    assert(response?.ok())
    const picker = page.locator('select#language')
    await picker.waitFor()
    assert(await picker.isDisabled())
    release()
    await page.locator('#language:enabled').waitFor()
    for (const [size, width, height] of sizes) {
      await page.setViewportSize({width,height})
      for (const lang of ['en','zh']) {
        step = size + ' ' + lang
        await check(page,lang,size)
        assert.equal(errors, 0)
      }
    }
    step = 'open app'
    assert((await page.goto(entry.href)).ok())
    await page.locator('#join-lobby').waitFor()
    for (const [size,width,height] of sizes) {
      await page.setViewportSize({width,height})
      for (const lang of ['en','zh']) {
        step = 'app ' + size + ' ' + lang
        await picker.selectOption(lang)
        await checkRepo(page,lang)
        assert.equal(errors, 0)
        assert.deepEqual(await page.evaluate(() => window.attempts), {media:0, sockets:0})
        console.log('PASS:', step)
      }
    }
    console.log('PASS: links verified without following them, no media, sockets or page errors')
  } finally {
    await browser.close()
  }
}

main().catch(error => {
  console.error('FAIL at ' + step + ' (' + error.name + ')')
  process.exitCode = 1
})
