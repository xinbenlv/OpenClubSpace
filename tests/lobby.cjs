// Run against an empty test lobby: node tests/lobby.cjs [site-root]
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')
const assert = require('node:assert/strict')
const site = process.argv[2] || 'http://localhost:36789'
const mic = '#tools [data-action="mic"]'
const timeout = 25_000
let step = 'launch'

// Observe Chromium's own audio counters. Invitation links never reach the OS clipboard.
function observe() {
  Object.defineProperty(navigator, 'share', {value:undefined})
  Object.defineProperty(navigator, 'clipboard', {
    value:{async writeText(text) { window.copied = text }}
  })
  const getMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
  window.micRequests = 0
  navigator.mediaDevices.getUserMedia = options => {
    if (options.audio) window.micRequests++
    return getMedia(options)
  }
  const peers = new Set()
  window.RTCPeerConnection = new Proxy(window.RTCPeerConnection, {
    construct(target, args) {
      const pc = new target(...args)
      peers.add(pc)
      return pc
    }
  })
  const connected = () => [...peers].filter(pc => pc.connectionState === 'connected')
  const counters = async pc => {
    let sent = 0, received = 0
    for (const item of (await pc.getStats()).values()) {
      if (item.kind !== 'audio') continue
      if (item.type === 'outbound-rtp') sent += item.bytesSent
      if (item.type === 'inbound-rtp') received += item.bytesReceived
    }
    return {sent, received}
  }
  let original
  window.meshReady = async () => {
    const pcs = connected()
    if (pcs.length !== 2) return false
    const streams = await Promise.all(pcs.map(counters))
    if (!streams.every(s => s.received > 0 && s.sent > 0)) return false
    original = pcs
    return true
  }
  // Take the baseline after the departure, on the surviving original connection.
  window.watchPair = async () => {
    const [pc, extra] = connected()
    if (!pc || extra || !original.includes(pc)) return false
    const before = await counters(pc)
    window.pairActive = async () => {
      if (pc.connectionState !== 'connected') return false
      const after = await counters(pc)
      return after.sent > before.sent + 100 && after.received > before.received + 100
    }
    return true
  }
}

async function until(page, fn) {
  const deadline=Date.now()+timeout
  while (Date.now()<deadline) {
    if(await page.evaluate(fn)) return
    await page.waitForTimeout(150)
  }
  throw Error('Missing audio counters')
}

async function share(page) {
  await page.evaluate(() => { window.copied = null })
  await page.click('#top [data-action="share"]')
  await page.waitForFunction(() => Boolean(window.copied))
  const value = await page.evaluate(() => window.copied)
  assert(new URL(value).origin === new URL(page.url()).origin)
  return value
}

async function checkPublic(page, locale) {
  await page.locator(mic).waitFor()
  assert(await page.evaluate(() => location.href === location.origin + '/#lobby'))
  assert.equal(await page.evaluate(() => window.micRequests), 0)
  assert.equal(await page.getAttribute('html', 'lang'), locale)
  assert.equal(/\p{Script=Han}/u.test(await page.innerText(mic)), locale === 'zh-CN')
  assert(await page.isHidden('#invitation'))
  for (const action of ['raise','hands','leave','invite','grant','remove']) {
    assert.equal(await page.locator('[data-action="' + action + '"]:visible').count(), 0)
  }
  assert.equal(await page.locator('#stage .owner, #listeners .tile').count(), 0)
  const query=locale==='zh-CN'?'lang=zh&card=square':'lang=en'
  assert((await share(page)) === new URL('/?'+query+'#lobby', page.url()).href)
}

async function main() {
  const browser = await chromium.launch({headless:true, args:[
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding'
  ]})
  const errors = []
  try {
    const [first, second, third, separate] = await Promise.all(
      ['en-US','zh-CN','en-US','zh-CN'].map(async (locale, index) => {
        const viewport = index === 1 ? {width:360,height:800} : {width:1280,height:850}
        const context = await browser.newContext({locale,viewport,permissions:['microphone']})
        await context.addInitScript(observe)
        const page = await context.newPage()
        page.setDefaultTimeout(timeout)
        page.on('pageerror', () => errors.push(index))
        return page
      })
    )
    step = 'one-click public entry with empty nickname and topic'
    await first.goto(site)
    await first.fill('#name', '')
    await first.fill('#topic', '')
    await first.click('#join-lobby')
    await first.locator('#stage .tile bdi').first().waitFor()
    assert((await first.locator('#stage .tile bdi').first().innerText()).trim())
    await checkPublic(first, 'en')

    step = 'join shared public link from a Chinese browser'
    await second.goto(await share(first))
    await second.locator('#home').waitFor()
    assert(await second.isHidden('#topic'))
    await second.fill('#name', '小满')
    await second.click('#submit')
    await checkPublic(second, 'zh-CN')

    step = 'public entry with supplied nickname'
    await third.goto(site)
    await third.fill('#name', 'Nina')
    await third.click('#join-lobby')
    await checkPublic(third, 'en')
    const lobby = [first,second,third]
    for (const page of lobby) {
      await page.locator('#stage .tile').filter({hasText:'小满'}).waitFor()
      await page.locator('#stage .tile').filter({hasText:'Nina'}).waitFor()
      await page.locator('#stage .tile').nth(2).waitFor()
      assert.equal(await page.locator('#stage .tile').count(), 3)
      assert.equal(await page.locator('#stage .owner, #listeners .tile').count(), 0)
      assert.equal(await page.evaluate(() => window.micRequests), 0)
    }
    console.log('PASS: public entry, stable share link and three initially muted speakers')

    step = 'private room coexists with public lobby'
    await separate.goto(site)
    await separate.fill('#name', '徐川')
    await separate.fill('#topic', 'Private testing')
    await separate.click('#submit')
    await separate.locator('#room-title').filter({hasText:'Private testing'}).waitFor()
    await separate.locator('#stage .owner').waitFor()
    await separate.locator('#tools [data-action="hands"]').waitFor()
    const privateLink = new URL(await share(separate))
    assert.equal(privateLink.search,'?lang=zh&card=square')
    assert(privateLink.hash && privateLink.hash !== '#lobby')

    step = 'verify all direct audio connections'
    await Promise.all(lobby.map(page => page.click(mic)))
    await Promise.all(lobby.map(page => until(page, () => window.meshReady())))
    console.log('PASS: three participants exchanged direct audio RTP on every edge')
    step = 'mute and restore one peer locally'
    await second.locator('#stage .tile').filter({hasText:'Nina'}).click()
    await second.click('#panel [data-action=ignore]')
    await second.locator('#stage .tile').filter({hasText:'本机已静音'}).click()
    await second.click('#panel [data-action=ignore]')
    assert.equal(await second.locator('#stage .tile').filter({hasText:'本机已静音'}).count(),0)
    await second.click('#debug-toggle')
    await second.locator('[data-peer] [data-rtt]').filter({hasText:/\d/}).first().waitFor()
    await second.screenshot({path:'/private/tmp/earshot-lobby.png',animations:'disabled'})
    await second.click('#debug-close')
    step = 'first participant exits without interrupting the remaining pair'
    await first.click('[data-action="exit"]')
    await first.locator('#home').waitFor()
    await Promise.all([second,third].map(async page => {
      await page.locator('#stage .tile').nth(2).waitFor({state:'detached'})
      await until(page, () => window.watchPair())
      await until(page, () => window.pairActive())
      assert.equal(await page.locator('#stage .tile').count(), 2)
      assert.equal(await page.locator('#stage .owner').count(), 0)
    }))
    assert.equal(await separate.locator('#stage .tile').count(), 1)
    assert.equal(await separate.locator('#listeners .tile').count(), 0)
    assert.equal(errors.length, 0)
    console.log('PASS: surviving pair exchanged fresh audio RTP, private room stayed isolated')
  } finally {
    await browser.close()
  }
}

main().catch(error => {
  // Do not print raw Playwright errors: they can contain private URLs or member IDs.
  console.error('FAIL at ' + step + (error.name === 'TimeoutError' ? ' (timeout)' : ''))
  process.exitCode = 1
})
