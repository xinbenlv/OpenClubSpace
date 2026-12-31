// Run: PLAYWRIGHT_PATH=/path/to/playwright node tests/language.cjs [site-root]
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')
const assert = require('node:assert/strict')
const site = process.argv[2] || 'http://localhost:36789'
const topic = '夜谈 · Night Radio'
const picker = 'select#language'
const mic = '#tools [data-action="mic"]'
const raise = '#tools [data-action="raise"]'
let step = 'launch'

function observe() {
  Object.defineProperty(navigator, 'share', {value:undefined})
  Object.defineProperty(navigator, 'clipboard', {
    value:{async writeText(text) { window.invitationText = text }}
  })
  const getMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
  navigator.mediaDevices.getUserMedia = async options => {
    const stream = await getMedia(options)
    window.firstMic ??= stream.getAudioTracks()[0]
    return stream
  }
  const peers = []
  window.RTCPeerConnection = new Proxy(window.RTCPeerConnection, {
    construct(target, args) {
      const pc = new target(...args)
      peers.push(pc)
      return pc
    }
  })
  // Retain the actual connection across language changes, including any disconnect.
  window.watchConnection = () => {
    const pc = peers.find(p => p.connectionState === 'connected')
    if (!pc) return false
    let broken = false
    pc.addEventListener('connectionstatechange', () => {
      if (pc.connectionState !== 'connected') broken = true
    })
    window.intact = () => !broken && pc.connectionState === 'connected'
    return true
  }
}

async function check(page, lang, selectors) {
  const tag = lang === 'zh' ? 'zh-CN' : 'en'
  await page.locator('html[lang="' + tag + '"] ' + picker).waitFor()
  assert.equal(await page.inputValue(picker), lang)
  for (const selector of selectors) {
    const text = await page.locator(selector).textContent()
    assert.equal(/\p{Script=Han}/u.test(text), lang === 'zh', selector)
    if (lang === 'en') assert.match(text, /[A-Za-z]/, selector)
  }
  const fits = await page.evaluate(async () => {
    await document.fonts.ready
    const {left, right} = document.querySelector('#language').getBoundingClientRect()
    return left >= 0 && right <= innerWidth && document.documentElement.scrollWidth <= innerWidth
  })
  assert(fits)
}

const home = ['#form-title', '#subtitle', 'label[for="name"]', '#submit', '.privacy']
const room = ['#status', '#stage small', '#tools', '[data-action="exit"]']
const shot = (page, name) => page.screenshot({
  path:'/private/tmp/earshot-language-' + name + '.png', animations:'disabled',
  style:'#toast, #panel-toast { visibility:hidden !important }'
})

async function main() {
  const browser = await chromium.launch({headless:true, args:[
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding'
  ]})
  const errors = []
  try {
    const [host, guest] = await Promise.all(['en-US','zh-CN'].map(async (locale, index) => {
      const context = await browser.newContext({
        locale, viewport:{width:index ? 360 : 375, height:812}, permissions:['microphone']
      })
      await context.addInitScript(observe)
      const page = await context.newPage()
      page.setDefaultTimeout(20_000)
      page.on('pageerror', () => errors.push(index))
      return page
    }))
    step = 'English home and mobile layout'
    await host.goto(site)
    await host.locator('#home').waitFor()
    await check(host, 'en', [...home, 'label[for="topic"]'])
    await shot(host, 'home-en')
    await host.click('[data-action="help"]')
    assert.match(await host.innerText('#panel-body'),/Share room/)
    await host.click('[data-action="close"]')
    await host.setViewportSize({width:1280,height:850})
    await check(host,'en',home)
    await shot(host,'desktop')
    await host.setViewportSize({width:375,height:812})
    step = 'preserve unfinished form'
    await host.fill('#name', 'Alice')
    await host.fill('#topic', topic)
    await host.selectOption(picker, 'zh')
    await check(host, 'zh', [...home, 'label[for="topic"]'])
    assert.equal(await host.inputValue('#name'), 'Alice')
    assert.equal(await host.inputValue('#topic'), topic)
    step = 'persist explicit preference over browser language'
    await host.reload()
    await host.locator('#home').waitFor()
    await check(host, 'zh', home)
    await host.selectOption(picker, 'en')
    await host.fill('#name', 'Alice')
    await host.fill('#topic', topic)
    console.log('PASS: bilingual home, mobile width, draft preservation and reload')

    step = 'create room and enable microphone'
    await host.click('#submit')
    await host.click(mic)
    await host.waitForFunction(() => window.firstMic?.readyState === 'live')
    await host.click('#top [data-action="share"]')
    await host.waitForFunction(() => Boolean(window.invitationText))
    const invitation = await host.evaluate(() => window.invitationText)
    assert(new URL(invitation).origin === new URL(host.url()).origin)
    assert.equal(new URL(invitation).search,'?lang=en')
    await host.selectOption(picker,'zh')
    await host.evaluate(() => {window.invitationText = ''})
    await host.click('#top [data-action="share"]')
    await host.waitForFunction(() => Boolean(window.invitationText))
    assert(await host.evaluate(() => new URL(window.invitationText).search==='?lang=zh&card=square' && !location.search))
    await host.selectOption(picker,'en')
    step = 'Chinese invitation in independent browser'
    await guest.goto(invitation)
    await guest.locator('#home').waitFor()
    await check(guest, 'zh', home)
    assert.equal(await guest.isVisible('#topic'), false)
    await guest.fill('#name', '小满')
    await guest.click('#submit')
    await guest.click(raise)
    await host.locator('[data-action="hands"] strong').filter({hasText:'1'}).waitFor()
    await Promise.all([host,guest].map(page => page.waitForFunction(() => window.watchConnection())))
    await check(host, 'en', room)
    await check(guest, 'zh', room)
    await shot(host, 'room-en')
    await shot(guest, 'room-zh')
    console.log('PASS: independent languages in the same room')

    step = 'switch both languages in the live room'
    await host.selectOption(picker, 'zh')
    await guest.selectOption(picker, 'en')
    await check(host, 'zh', room)
    await check(guest, 'en', room)
    for (const page of [host,guest]) {
      assert.equal(await page.textContent('#room-title'), topic)
      await page.locator('#stage .tile').filter({hasText:'Alice'}).waitFor()
      await page.locator('#listeners .tile').filter({hasText:'小满'}).waitFor()
    }
    await guest.click('#connection')
    assert.match(await guest.innerText('#panel-body'),/Resume audio/)
    await guest.click('[data-action="close"]')
    await guest.click('#find')
    assert.match(await guest.getAttribute('#query','placeholder'),/Search/)
    await guest.click('[data-action="close"]')
    await guest.setViewportSize({width:320,height:670})
    await check(guest,'en',room)
    await shot(guest,'small')
    step = 'verify raised hand and active microphone'
    await host.click('[data-action="hands"]')
    await host.locator('#panel .request').filter({hasText:'小满'}).waitFor()
    await host.click('[data-action="close"]')
    assert(await host.evaluate(() => window.firstMic.readyState === 'live' && window.firstMic.enabled))
    // Cancel the same hand in English and verify propagation on the original connection.
    await guest.click(raise)
    await host.locator('[data-action="hands"] strong').filter({hasText:'0'}).waitFor()
    for (const page of [host,guest]) assert(await page.evaluate(() => window.intact()))
    assert.equal(errors.length, 0)
    console.log('PASS: live language changes preserved microphone, raised hand and peer connection')
  } finally {
    await browser.close()
  }
}

main().catch(error => {
  // Raw browser errors may include a private invitation URL.
  console.error('FAIL at ' + step + (error.name === 'TimeoutError' ? ' (timeout)' : ''))
  process.exitCode = 1
})
