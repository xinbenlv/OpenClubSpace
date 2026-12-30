// Run: PLAYWRIGHT_PATH=/path/to/playwright node tests/debug.cjs [site-root]
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')
const assert = require('node:assert/strict')
const site = process.argv[2] || 'http://localhost:36789'
const panel = '#debug-panel'
const row = panel + ' [data-peer]'
const mic = '#tools [data-action="mic"]'
let step = 'launch'

function observe() {
  Object.defineProperty(navigator, 'share', {value:undefined})
  Object.defineProperty(navigator, 'clipboard', {
    value:{async writeText(text) { window.invitationText = text }}
  })
  const peers = []
  window.RTCPeerConnection = new Proxy(window.RTCPeerConnection, {
    construct(target, args) {
      const pc = new target(...args)
      peers.push(pc)
      return pc
    }
  })
  // Preserve references to the original connection and microphone across translations.
  window.monitorStage = async () => {
    const pc = peers.find(item => item.connectionState === 'connected')
    const track = pc?.getSenders().find(s => s.track?.kind === 'audio')?.track
    if (!track?.enabled || track.readyState !== 'live') return false
    async function received() {
      let bytes = 0
      for (const item of (await pc.getStats()).values()) {
        if (item.type === 'inbound-rtp' && item.kind === 'audio') bytes += item.bytesReceived
      }
      return bytes
    }
    const before = await received()
    if (!(before > 0)) return false
    let disconnected = false
    pc.addEventListener('connectionstatechange', () => {
      if (pc.connectionState !== 'connected') disconnected = true
    })
    window.stillLive = async () => !disconnected && pc.connectionState === 'connected' &&
      track.enabled && track.readyState === 'live' && pc.getSenders().some(s => s.track === track) &&
      await received() > before
    return true
  }
}

async function until(page, fn) {
  const end=Date.now()+6000
  while(Date.now()<end) {
    if(await page.evaluate(fn)) return
    await page.waitForTimeout(100)
  }
  throw Error('Missing audio counters')
}

async function open(page) {
  await page.locator('#debug-toggle').waitFor()
  assert(await page.isHidden(panel))
  await page.click('#debug-toggle')
  await page.locator(panel).waitFor()
  assert.equal(await page.locator('#debug-panel:modal').count(), 0)
  assert.equal(await page.locator(panel).evaluate(node=>getComputedStyle(node).position),'fixed')
  assert(await page.isHidden('#debug-help'))
}

async function readings(page, name, listening = false) {
  const peer = page.locator(row).filter({hasText:name})
  await peer.locator('[data-rtt]').filter({hasText:/\d/}).waitFor()
  assert.equal(await page.locator(row).count(), 1)
  const mix = page.locator(panel + ' [data-mix]')
  const delay = peer.locator('[data-delay]')
  if (listening) {
    await mix.filter({hasText:/\d/}).waitFor()
    assert.doesNotMatch(await delay.innerText(), /\d/)
  } else {
    await peer.locator('.debug-detail').filter({hasText:/Buffer|缓冲/}).waitFor({state:'attached'})
    assert(await mix.isHidden())
  }
}

async function layout(page, lang, name) {
  await page.locator('html[lang="' + lang + '"] ' + panel).waitFor()
  // Both sample nicknames are Latin, so they cannot mask an untranslated label.
  const text = await page.innerText(panel)
  assert.equal(/\p{Script=Han}/u.test(text), lang === 'zh-CN')
  assert(await page.locator(panel).evaluate(async node => {
    await document.fonts.ready
    const {left, right} = node.getBoundingClientRect()
    return left >= 0 && right <= innerWidth && node.scrollWidth <= node.clientWidth + 1 &&
      document.documentElement.scrollWidth <= innerWidth
  }))
  await page.screenshot({
    path:'/private/tmp/earshot-debug-' + name + '.png', animations:'disabled',
    style:'#toast, #panel-toast { visibility:hidden !important }'
  })
}

async function main() {
  const browser = await chromium.launch({headless:true, args:[
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding'
  ]})
  const errors = []
  try {
    const [host, guest] = await Promise.all(['en-US','zh-CN'].map(async (locale, index) => {
      const viewport = index ? {width:320, height:690} : {width:1360, height:920}
      const context = await browser.newContext({locale, viewport, permissions:['microphone']})
      await context.addInitScript(observe)
      const page = await context.newPage()
      page.setDefaultTimeout(20_000)
      page.on('pageerror', () => errors.push(index))
      return page
    }))
    step = 'create room and join from mobile'
    await host.goto(site)
    await host.fill('#name', 'Alice')
    await host.fill('#topic', 'Night Radio')
    await host.click('#submit')
    await host.click(mic)
    await host.click('#top [data-action="share"]')
    await host.waitForFunction(() => Boolean(window.invitationText))
    const invitation = await host.evaluate(() => window.invitationText)
    assert(new URL(invitation).origin === new URL(host.url()).origin)
    await guest.goto(invitation)
    await guest.fill('#name', 'Nina')
    await guest.click('#submit')

    step = 'listener mix, peer RTT and missing individual estimate'
    await open(guest)
    await readings(guest, 'Alice', true)
    await layout(guest, 'zh-CN', 'listener')
    await guest.click('#debug-close')
    await guest.locator(panel).waitFor({state:'hidden'})
    console.log('PASS: listener sees peer RTT and a shared mix estimate')

    step = 'promote listener and open both microphones'
    await guest.click('[data-action="raise"]')
    await host.click('[data-action="hands"]')
    await host.click('#panel .request [data-action="invite"]')
    await host.click('#panel [data-action="close"]')
    await guest.click('#invitation [data-action="accept"]')
    await guest.click(mic)
    step = 'bidirectional direct audio and metrics'
    await Promise.all([open(host), open(guest)])
    await Promise.all([readings(host, 'Nina'), readings(guest, 'Alice')])
    await layout(guest,'zh-CN','floating')
    await Promise.all([host,guest].map(page=>page.click('#debug-more')))
    await layout(host, 'en', 'desktop')
    await layout(guest, 'zh-CN', 'mobile')
    await Promise.all([host, guest].map(page => until(page, () => window.monitorStage())))
    console.log('PASS: both speakers see direct RTT and audio delay for the other participant')

    step = 'switch languages with open overlays and active audio'
    await host.selectOption('#language', 'zh')
    await guest.selectOption('#language', 'en')
    await layout(host, 'zh-CN', 'desktop-zh')
    await layout(guest, 'en', 'mobile-en')
    await Promise.all([readings(host, 'Nina'), readings(guest, 'Alice')])
    await Promise.all([host, guest].map(page => until(page, () => window.stillLive())))
    console.log('PASS: translation retained the panel, microphone and original audio connection')

    step = 'only share when asked, remove the report when stopped'
    const report=host.locator('#debug-panel [data-report]').filter({hasText:'Nina'})
    assert.equal(await report.count(), 0)
    await guest.click('#share-debug')
    await report.filter({hasText:'Alice'}).waitFor()
    await guest.click('#share-debug')
    await report.waitFor({state:'detached'})
    console.log('PASS: receiver sharing starts and stops on request')

    step = 'mute host and confirm stale delay disappears while RTT remains'
    await host.click(mic)
    await guest.locator(row + ' [data-delay]').filter({hasNotText:/\d/}).waitFor()
    await guest.locator(row + ' [data-rtt]').filter({hasText:/\d/}).waitFor()
    step = 'remove departed speaker'
    await guest.click('#debug-close')
    await guest.click('[data-action="exit"]')
    await guest.locator('#home').waitFor()
    await host.locator(row).waitFor({state:'detached'})
    assert(await host.isVisible(panel))
    assert.equal(errors.length, 0)
    console.log('PASS: mute clears audio delay and departure removes the speaker')
  } finally {
    await browser.close()
  }
}

main().catch(error => {
  // Playwright errors can include the room URL and participant identifiers.
  console.error('FAIL at ' + step + (error.name === 'TimeoutError' ? ' (timeout)' : ''))
  process.exitCode = 1
})
