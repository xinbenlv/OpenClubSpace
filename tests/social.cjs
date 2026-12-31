// Run against an empty test lobby: PLAYWRIGHT_PATH=/path/to/playwright node tests/social.cjs [site-root]
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')
const assert = require('node:assert/strict')
const site = process.argv[2] || 'http://localhost:36789'
const tile = (page, name, section='stage') => page.locator('#'+section+' .tile').filter({hasText:name})
const position = face => face.evaluate(el => getComputedStyle(el).backgroundPosition)
let step = 'launch'

// Only substitute the input signal and clipboard. Keep WebRTC, the app's audio
// graph and the room data channels real. No invitations leave this browser.
function observe(frequency) {
  Object.defineProperty(navigator, 'share', {value:undefined})
  Object.defineProperty(navigator, 'clipboard', {
    value:{async writeText(link) { window.copied = link }}
  })
  let requests = 0, microphone
  navigator.mediaDevices.getUserMedia = async () => {
    requests++
    const ctx = new AudioContext()
    const tone = ctx.createOscillator(), gain = ctx.createGain(), dest = ctx.createMediaStreamDestination()
    tone.frequency.value = frequency
    gain.gain.value = .12
    tone.connect(gain).connect(dest)
    tone.start()
    await ctx.resume()
    microphone = dest.stream.getAudioTracks()[0]
    return dest.stream
  }
  const peers = []
  window.RTCPeerConnection = new Proxy(window.RTCPeerConnection, {
    construct(target, [options]) {
      const pc = new target({...options, iceServers:[]})
      peers.push(pc)
      return pc
    }
  })
  async function counters(pc) {
    let sent = 0, received = 0
    for (const row of (await pc.getStats()).values()) {
      if (row.kind !== 'audio') continue
      if (row.type === 'outbound-rtp') sent += row.bytesSent
      if (row.type === 'inbound-rtp') received += row.bytesReceived
    }
    return {sent, received}
  }
  window.watchPair = async () => {
    const pc = peers.find(p => p.connectionState === 'connected')
    if (!pc || !microphone) return false
    const {sent, received} = await counters(pc)
    if (!sent || !received) return false
    let broken = false
    pc.addEventListener('connectionstatechange', () => {
      if (pc.connectionState !== 'connected') broken = true
    })
    // Measure fresh traffic on the original connection, even after a third join.
    window.checkPair = async () => {
      const before = await counters(pc)
      await new Promise(resolve => setTimeout(resolve, 300))
      const after = await counters(pc)
      return !broken && pc.connectionState === 'connected' && requests === 1 &&
        microphone.readyState === 'live' && microphone.enabled &&
        pc.getSenders().some(sender => sender.track === microphone) &&
        after.sent > before.sent + 100 && after.received > before.received + 100
    }
    return true
  }
}

// Await the resolved WebRTC counters, not the promise object returned by getStats.
async function until(page, read) {
  const deadline = Date.now() + 20000
  do {
    if (await page.evaluate(read)) return
    await page.waitForTimeout(150)
  } while (Date.now() < deadline)
  throw Error('Missing live audio')
}

async function enter(page, link, name, create) {
  await page.goto(link, {waitUntil:'domcontentloaded'})
  await page.locator('#home').waitFor()
  await page.fill('#name', name)
  if (create === 'invite') await page.fill('#topic', 'Social test')
  await page.click(create === 'lobby' ? '#join-lobby' : '#submit')
  await page.locator('#top .myself').waitFor()
}

async function edit(host, mode) {
  const oldFace = await position(tile(host, 'Ren').locator('.face'))
  await host.click('#top .myself')
  await host.click('#panel [data-action=edit]')
  const picker = host.locator('#edit-profile [data-action=choose]')
  assert.deepEqual(await picker.evaluateAll(items => items.map(i => Number(i.dataset.id))),
    Array.from({length:28}, (_, i) => i))
  const avatar = oldFace === await position(picker.first().locator('.face')) ? 27 : 0
  const face = await position(picker.nth(avatar).locator('.face'))
  assert.notEqual(face, oldFace)
  await host.fill('#edit-name', '   ')
  await host.click('#edit-profile [type=submit]')
  await host.locator('#edit-name:invalid').waitFor()
  await host.fill('#edit-name', '青竹')
  await picker.nth(avatar).click()
  await host.waitForTimeout(450)
  assert.equal(await host.inputValue('#edit-name'), '青竹')
  await host.click('#edit-profile [type=submit]')
  await host.locator('#panel').waitFor({state:'hidden'})
  const saved = await host.evaluate(() => JSON.parse(localStorage.getItem('earshot.profile')))
  assert.deepEqual(saved, mode === 'invite' ? {name:'青竹',avatar} : {name:'Private',avatar:8})
  return face
}

async function verifyProfile(page, id, face) {
  const updated = tile(page, '青竹')
  await updated.waitFor()
  assert.equal(await updated.getAttribute('data-id'), id)
  assert.equal(await position(updated.locator('.face')), face)
  assert.equal(await tile(page, 'Ren').count(), 0)
}

async function react([host, guest], from, target, symbol) {
  if (from === target) await guest.click('#react')
  else await tile(guest, '青竹').click()
  const items = guest.locator('#panel [data-action=emoji]')
  assert.equal(await items.count(), 12)
  await items.filter({hasText:symbol}).click()
  await guest.locator('#panel').waitFor({state:'hidden'})
  await Promise.all([host,guest].map(page => page.locator('#reactions .reaction[data-from="'+from+'"][data-target="'+target+'"]')
    .filter({hasText:symbol}).waitFor({timeout:5000})))
}

async function run(browser, mode) {
  step = mode + ' create'
  let errors = 0
  const pages = await Promise.all([320,510,670].map(async (hz,i) => {
    const context = await browser.newContext({
      locale:i === 1 ? 'zh-CN' : 'en-US', permissions:['microphone'], colorScheme:'light',
      viewport:i === 1 ? {width:390,height:844} : {width:1280,height:850}
    })
    await context.addInitScript(observe, hz)
    if (!i) await context.addInitScript(() => {
      localStorage.setItem('earshot.profile', JSON.stringify({name:'Private',avatar:8}))
    })
    const page = await context.newPage()
    page.setDefaultTimeout(20_000)
    page.on('pageerror', () => errors++)
    return page
  }))
  const [host, guest, late] = pages, pair = [host,guest]
  await enter(host, site, 'Ren', mode)
  if (mode === 'lobby' && await host.evaluate(() => !!navigator.locks)) {
    step = 'second tab in same lounge'
    const second = await host.context().newPage()
    await second.goto(site)
    await second.click('#join-lobby')
    await second.locator('#entry-error').filter({hasText:'another tab'}).waitFor({timeout:5000})
    await second.close()
  }
  await host.click('#top [data-action=share]')
  await host.waitForFunction(() => Boolean(window.copied))
  const link = await host.evaluate(() => window.copied)
  assert.equal(new URL(link).origin, new URL(host.url()).origin)
  step = mode + ' join and take stage'
  await enter(guest, link, '小满')
  if (mode === 'invite') {
    await tile(host, '小满', 'listeners').waitFor()
    await guest.click('#tools [data-action=raise]')
    await host.click('#tools [data-action=hands]')
    await host.locator('#panel .request').filter({hasText:'小满'}).locator('[data-action=invite]').click()
    await host.click('#panel [data-action=close]')
    await guest.click('#invitation [data-action=accept]')
  }
  await tile(host, '小满').waitFor()
  const hostId = await tile(host, 'Ren').getAttribute('data-id')
  const guestId = await tile(host, '小满').getAttribute('data-id')
  step = mode + ' live duplex audio'
  await Promise.all(pair.map(page => page.click('#tools [data-action=mic]')))
  await Promise.all(pair.map(page => until(page, () => window.watchPair())))
  step = mode + ' simultaneous speakers'
  await Promise.all(pair.map(page => page.locator('#stage .tile:has(canvas.ninja)').nth(1).waitFor()))
  step = mode + ' switch theme'
  for (const theme of ['dark','light']) {
    await guest.click('#theme')
    await guest.locator('html[data-theme='+theme+']').waitFor()
  }
  step = mode + ' change profile'
  const face = await edit(host, mode)
  await Promise.all(pair.map(page => verifyProfile(page, hostId, face)))
  step = mode + ' self reaction'
  await react(pair, guestId, guestId, '👏')
  step = mode + ' directed reaction'
  await react(pair, guestId, hostId, '🔥')
  await Promise.all(pair.map(page => page.locator('#reactions .reaction').first().waitFor({state:'detached',timeout:6000})))
  step = mode + ' late arrival'
  await enter(late, link, 'May')
  await verifyProfile(late, hostId, face)
  assert.equal(await late.locator('#reactions .reaction').count(), 0)
  step = mode + ' original microphone and transport'
  await Promise.all(pair.map(page => until(page, () => window.checkPair())))
  assert.equal(errors, 0)
  await Promise.all(pages.map(page => page.context().close()))
  console.log('PASS', mode, 'profile, reactions, theme, overlapping speech and continuous audio')
}

async function main() {
  const browser = await chromium.launch({headless:true, args:[
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding'
  ]})
  try {
    await run(browser, 'lobby')
    await run(browser, 'invite')
  } finally {
    await browser.close()
  }
}
main().catch(error => {
  console.error('FAIL at '+step+' ('+error.name+')')
  process.exitCode = 1
})
