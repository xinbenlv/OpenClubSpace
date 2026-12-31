// PLAYWRIGHT_PATH=/path/to/playwright JSQR_PATH=/path/to/jsqr node tests/pair.cjs [site-root]
// Use jsqr 1.4.0 locally. No screenshots, OS clipboard access or invitation logging.
const assert = require('node:assert/strict')
const site = process.argv[2] || 'http://localhost:36789'
const tile = (page, id) => page.locator('#room .tile[data-id="'+id+'"]')
let step = 'launch', errors = 0

function observe() {
  // A scanner first leaves the app for about:blank, which lacks Web Crypto.
  if (location.protocol==='about:') return
  window.played=0
  const start=AudioBufferSourceNode.prototype.start
  AudioBufferSourceNode.prototype.start=function(...args) {
    if (this.buffer?.sampleRate===16000 && this.buffer.getChannelData(0).some(x=>Math.abs(x)>.025))
      window.played++
    return start.apply(this,args)
  }
  navigator.mediaDevices.getUserMedia=async()=>{
    const audio=new AudioContext()
    const wave=audio.createOscillator(),gain=audio.createGain(),out=audio.createMediaStreamDestination()
    gain.gain.value=.12
    wave.connect(gain).connect(out)
    wave.start()
    await audio.resume()
    return out.stream
  }
  let safe=true, packets=0
  const inspect=value=>{
    if (/"(?:private[_-]?key|secret[_-]?key|d)"\s*:|BEGIN .*PRIVATE KEY/i.test(value)) safe=false
  }
  const original=SubtleCrypto.prototype.exportKey
  SubtleCrypto.prototype.exportKey=function(format,key) {
    if (key.type!=='public') safe=false
    return original.apply(this,arguments)
  }
  for (const kind of [RTCDataChannel,WebSocket]) {
    const send=kind.prototype.send
    kind.prototype.send=function(value) {
      inspect(value)
      const msg=JSON.parse(value)
      if (msg.kind==='pair') packets++
      if (kind===WebSocket && msg.kind==='pair') safe=false
      return send.apply(this,arguments)
    }
  }
  window.pairSafe=()=>{
    for (const value of Object.values(localStorage)) inspect(value)
    return safe
  }
  window.countGrants=()=>packets
  Object.defineProperty(navigator, 'share', {value:undefined})
  Object.defineProperty(navigator, 'clipboard', {
    value:{async writeText(link) { window.copied = link }}
  })
  // These profiles run on the same host. Exercise real peer connections without STUN.
  window.RTCPeerConnection = new Proxy(window.RTCPeerConnection, {
    construct(target, [options]) { return new target({...options, iceServers:[]}) }
  })
}

async function participant(browser, mobile, locale) {
  const context = await browser.newContext({
    locale, permissions:['microphone'], isMobile:mobile, hasTouch:mobile,
    viewport:mobile ? {width:390,height:844} : {width:1280,height:850}
  })
  await context.addInitScript(observe)
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  page.on('pageerror', () => errors++)
  return page
}

function checkLink(value) {
  const url = new URL(value)
  assert.equal(url.origin, new URL(site).origin)
  assert.notEqual(url.hash, '#lobby')
  assert(!url.username && !url.password)
  return value
}

async function enter(page, link, name, topic) {
  await page.goto(checkLink(link), {waitUntil:'domcontentloaded'})
  await page.locator('#home').waitFor()
  // Following an invitation from the home page can be a hash-only navigation.
  if (topic) await page.fill('#topic', topic)
  else await page.locator('#topic-field').waitFor({state:'hidden'})
  await page.fill('#name', name)
  await page.click('#submit')
  const id = await page.locator('#top .myself').getAttribute('data-id')
  assert(id && await page.locator('#room.lobby').count() === 0)
  return id
}

async function leave(page) {
  await page.click('#room [data-action=exit]')
  await page.locator('#home').waitFor()
}

async function share(page) {
  await page.evaluate(() => { window.copied = null })
  await page.click('#top [data-action=share]')
  await page.waitForFunction(() => Boolean(window.copied))
  const link = checkLink(await page.evaluate(() => window.copied))
  assert(new URL(link).hash)
  return link
}

async function ownerProfile(friend, id, name, follow = false) {
  const owner = tile(friend, id).filter({hasText:name})
  await owner.locator('small.owner').waitFor()
  await owner.click()
  const code = (await friend.locator('#panel code.identity-code').innerText()).trim()
  assert(code)
  const button = friend.locator('#panel [data-action=follow]')
  if (follow) await button.filter({hasText:/^(Follow|关注)$/i}).click()
  else await button.filter({hasText:/^(Following|已关注)$/i}).waitFor()
  if (await friend.isVisible('#panel')) await friend.click('#panel [data-action=close]')
  await owner.locator('.follow-mark').waitFor()
  return code
}

// Read the displayed QR pixels, never a hidden link or the device protocol's state.
async function scan(desktop, jsQR) {
  const canvas = desktop.locator('canvas#device-qr, #device-qr canvas')
  await canvas.waitFor()
  const deadline = Date.now() + 10_000
  do {
    const {width,height,rgba} = await canvas.evaluate(el => {
      const {width,height} = el
      const pixels = el.getContext('2d').getImageData(0,0,width,height).data
      let raw = ''
      for (let i=0; i<pixels.length; i+=8192) raw += String.fromCharCode(...pixels.subarray(i,i+8192))
      return {width,height,rgba:btoa(raw)}
    })
    const result = jsQR(new Uint8ClampedArray(Buffer.from(rgba,'base64')), width, height)
    if (result?.data) return checkLink(result.data)
    await desktop.waitForTimeout(150)
  } while (Date.now() < deadline)
  throw Error('Unreadable QR')
}

async function pair(phone, desktop, jsQR) {
  step = 'desktop pairing QR'
  await desktop.goto(site, {waitUntil:'domcontentloaded'})
  await desktop.click('#device-link')
  const link = await scan(desktop, jsQR)
  step = 'phone opens scanned link'
  // A scanner loads a new document, retaining the original phone browser storage.
  await phone.goto('about:blank')
  await phone.goto(link, {waitUntil:'domcontentloaded'})
  step = 'compare device codes'
  await phone.locator('#device-approve:enabled').waitFor()
  const codes = await Promise.all([phone,desktop].map(async page => {
    const code = page.locator('#device-code').filter({hasText:/\S/})
    await code.waitFor()
    return (await code.innerText()).trim()
  }))
  assert(codes[0] && codes[0] === codes[1])
  step = 'phone approval'
  assert.equal(await phone.evaluate(()=>location.hash), '')
  assert.equal(await phone.evaluate(()=>window.countGrants()),0)
  await phone.click('#device-approve')
  step = 'desktop acceptance'
  await desktop.locator('#device-accept').waitFor()
  assert(await phone.evaluate(()=>window.countGrants()>0 && window.pairSafe()))
  assert.equal(await phone.locator('#device-panel code').innerText(),await desktop.locator('#device-panel code').innerText())
  await desktop.click('#device-accept')
  await desktop.locator('#device-done').waitFor()
  assert(await desktop.evaluate(async()=>{
    const db=await new Promise((resolve,reject)=>{
      const request=indexedDB.open('earshot',1)
      request.onsuccess=()=>resolve(request.result)
      request.onerror=reject
    })
    const record=await new Promise((resolve,reject)=>{
      const read=db.transaction('identity').objectStore('identity').get('linked')
      read.onsuccess=()=>resolve(read.result)
      read.onerror=reject
    })
    db.close()
    return window.pairSafe() && record.active && record.me.id!==record.lobby.id &&
      [record.me,record.lobby].every(({privateKey:key,id,device})=>
        key.type==='private' && !key.extractable && key.usages.join()==='sign' && device!==id)
  }))
  await phone.context().close()
  await desktop.reload({waitUntil:'domcontentloaded'})
  await desktop.locator('#home').waitFor()
  assert.equal(await desktop.inputValue('#name'),'River')
}

async function run(browser, jsQR) {
  const [phone, desktop, friend] = await Promise.all([
    participant(browser, true, 'zh-CN'), participant(browser, false, 'en-US'),
    participant(browser, false, 'zh-CN')
  ])
  step = 'private room on phone'
  const owner = await enter(phone, site, 'River', 'First room')
  const original = await share(phone)
  const guest = await enter(friend, original, '小满')
  assert.notEqual(owner, guest)
  step = 'friend follows phone owner'
  const code = await ownerProfile(friend, owner, 'River', true)
  await leave(phone)
  await tile(friend, owner).waitFor({state:'detached'})
  await pair(phone, desktop, jsQR)

  step = 'desktop returns as original owner after reload'
  assert.equal(await enter(desktop, original, 'Sky'), owner)
  await tile(desktop, owner).locator('small.owner').waitFor()
  assert.equal(await ownerProfile(friend, owner, 'Sky'), code)
  step = 'desktop invites friend onto stage'
  await friend.click('#tools [data-action=raise]')
  await desktop.click('#tools [data-action=hands]')
  await desktop.locator('#panel .request').filter({hasText:'小满'}).locator('[data-action=invite]').click()
  await desktop.click('#panel [data-action=close]')
  await friend.click('#invitation [data-action=accept]')
  for (const page of [desktop,friend]) await page.locator('#stage .tile[data-id="'+guest+'"]').waitFor()
  await leave(friend)
  await leave(desktop)

  step = 'desktop creates another private room'
  assert.equal(await enter(desktop, site, 'Sky', 'Second room'), owner)
  const next = await share(desktop)
  assert.notEqual(next, original)
  step = 'friend joins new room'
  assert.equal(await enter(friend, next, '小满'), guest)
  await friend.locator('#room-title').filter({hasText:'Second room'}).waitFor()
  assert.equal(await ownerProfile(friend, owner, 'Sky'), code)
  await tile(desktop, guest).filter({hasText:'小满'}).waitFor()
  step = 'listener playout from a linked host'
  await desktop.click('#tools [data-action=mic]')
  await friend.waitForFunction(()=>window.played>=6)
  assert(await desktop.evaluate(()=>window.pairSafe()))
  assert.equal(errors, 0)
  console.log('PASS device pairing, original ownership, persistent follow and audible signed mix in new room')
}

async function main() {
  const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')
  const jsQR = require(process.env.JSQR_PATH || 'jsqr')
  assert(!new URL(site).hash)
  const browser = await chromium.launch({headless:true, args:[
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding'
  ]})
  try { await run(browser, jsQR) }
  finally { await browser.close() }
}

main().catch(error => {
  console.error('FAIL at '+step+' ('+error.name+')')
  process.exitCode = 1
})
