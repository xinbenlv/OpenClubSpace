// Run against an empty loopback lobby. PLAYWRIGHT_PATH can point to a local installation.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')
const assert = require('node:assert/strict')
const site = new URL(process.argv[2] || 'http://127.0.0.1:36789')
const mic = '#tools [data-action="mic"]'
const close = '#panel [data-action="close"]'
let step = 'launch'

// Use synthetic microphones and outputs, but let Chromium send real WebRTC audio.
function devices() {
  const media = navigator.mediaDevices
  const kit = window.kit = {pcs:[], tracks:[], requests:[], broken:false, output:''}
  const list = [
    ['audioinput','mic-a','Desk microphone'], ['audioinput','mic-b','USB microphone'],
    ['audiooutput','out-a','Headphones'], ['audiooutput','out-b','USB speakers']
  ].map(([kind,deviceId,label]) => ({kind,deviceId,label,groupId:deviceId}))
  media.enumerateDevices = async () => kit.hidden ? [] : list.filter(d => d.deviceId !== kit.missing)
  kit.change = id => {
    kit.missing = id
    media.dispatchEvent(new Event('devicechange'))
  }
  let tone
  media.getUserMedia = async ({audio}) => {
    const id = audio.deviceId === undefined ? '' : audio.deviceId.exact
    kit.requests.push(id)
    if (id === kit.fail) throw new DOMException('Device busy', 'NotReadableError')
    kit.hidden = false
    const input = list.find(d => d.kind === 'audioinput' && d.deviceId === (id || 'mic-a'))
    if (!input || input.deviceId === kit.missing) throw new DOMException('Unplugged', 'NotFoundError')
    if (kit.hold) await new Promise(resolve => { kit.release = resolve })
    if (!tone) {
      tone = new AudioContext().createOscillator()
      tone.start()
    }
    await tone.context.resume()
    const dest = tone.context.createMediaStreamDestination()
    tone.connect(dest)
    const track = dest.stream.getAudioTracks()[0]
    const settings = track.getSettings.bind(track)
    track.getSettings = () => ({...settings(), deviceId:input.deviceId})
    kit.tracks.push(track)
    return dest.stream
  }
  AudioContext.prototype.setSinkId = async function(id) {
    if (typeof id !== 'string') throw new TypeError('Expected a device ID')
    if (kit.outputFail === id) throw new DOMException('Speaker denied', 'NotAllowedError')
    this.output = kit.output = id
  }
  Object.defineProperty(AudioContext.prototype, 'sinkId', {get() { return this.output || '' }})
  window.RTCPeerConnection = class extends RTCPeerConnection {
    constructor(options) {
      super({...options, iceServers:[]})
      kit.pcs.push(this)
      this.addEventListener('connectionstatechange', () => {
        if (['failed','closed','disconnected'].includes(this.connectionState)) kit.broken = true
      })
    }
  }
  kit.connected = () => !kit.broken && kit.pcs.length === 1 && kit.pcs[0].connectionState === 'connected'
  kit.live = i => kit.connected() && kit.tracks[i]?.readyState === 'live' && kit.tracks[i].enabled &&
    kit.pcs[0].getSenders().some(s => s.track === kit.tracks[i])
  kit.stopped = n => kit.connected() && kit.tracks.length === n &&
    kit.tracks.every(t => t.readyState === 'ended') && kit.pcs[0].getSenders().every(s => !s.track)
  kit.received = async () => {
    for (const s of (await kit.pcs[0].getStats()).values()) {
      if (s.type === 'inbound-rtp' && s.kind === 'audio') return s.bytesReceived
    }
    return 0
  }
}

async function join(page, name) {
  await page.fill('#name', name)
  await page.click('#submit')
  await page.locator(mic).waitFor()
}
async function output(page, id) {
  await page.selectOption('#speaker-device', id)
  await page.waitForFunction(id => window.kit.output === id, id)
  assert.equal(await page.inputValue('#speaker-device'), id)
}

async function main() {
  assert(['127.0.0.1','localhost','[::1]'].includes(site.hostname) && /^https?:$/.test(site.protocol))
  const browser = await chromium.launch({headless:true, args:[
    '--mute-audio', '--use-fake-device-for-media-stream',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding'
  ]})
  const errors = []
  try {
    step = 'join with two independent identities'
    const [page, peer] = await Promise.all(['Ada','Ben'].map(async name => {
      const context = await browser.newContext({locale:'en-US',permissions:['microphone']})
      await context.route('**/*', route => new URL(route.request().url()).origin === site.origin
        ? route.continue() : route.abort())
      await context.addInitScript(devices)
      const page = await context.newPage()
      page.setDefaultTimeout(15_000)
      page.on('pageerror', () => errors.push(name))
      await page.goto(site.origin + '/#lobby')
      await join(page, name)
      await page.locator('#stage .tile').nth(1).waitFor()
      return page
    }))
    await peer.click(mic)
    await peer.waitForFunction(() => window.kit.live(0))

    step = 'choose devices while muted'
    await page.click('#connection')
    await page.selectOption('#mic-device', 'mic-a')
    await output(page, 'out-a')
    await page.click(close)
    assert.deepEqual(await page.evaluate(() => window.kit.requests), [])

    step = 'unmute and replace the live track on the original connection'
    await page.click(mic)
    await page.waitForFunction(() => window.kit.live(0))
    await peer.waitForFunction(async () => await window.kit.received() > 0)
    await page.click('#connection')
    await page.selectOption('#mic-device', 'mic-b')
    await page.waitForFunction(() => window.kit.live(1) && window.kit.tracks[0].readyState === 'ended')
    const before = await peer.evaluate(() => window.kit.received())
    await peer.waitForFunction(async n => await window.kit.received() > n, before)
    assert(await peer.evaluate(() => window.kit.live(0)))

    step = 'failed input switch and independent output changes'
    await page.evaluate(() => { window.kit.fail = 'mic-a' })
    await page.selectOption('#mic-device', 'mic-a')
    await page.waitForFunction(() => window.kit.requests.length === 3 && document.querySelector('#mic-device')?.value === 'mic-b')
    await output(page, '')
    await output(page, 'out-b')
    await page.evaluate(() => { window.kit.outputFail = 'out-a' })
    await page.selectOption('#speaker-device','out-a')
    await page.waitForFunction(() => document.querySelector('#speaker-device')?.value === 'out-b')
    assert.equal(await page.evaluate(() => window.kit.output),'out-b')
    assert.deepEqual(await page.evaluate(() => window.kit.requests), ['mic-a','mic-b','mic-a'])
    assert(await page.evaluate(() => window.kit.live(1)))
    await page.click(close)
    console.log('PASS: live microphone swap, busy device rollback and output changes preserved the call')

    step = 'mute while a replacement microphone is pending'
    await page.evaluate(() => { window.kit.fail = null; window.kit.hold = true })
    await page.click('#connection')
    await page.selectOption('#mic-device', 'mic-a')
    await page.waitForFunction(() => !!window.kit.release && window.kit.live(1))
    await page.click(close)
    await page.click(mic)
    await page.waitForFunction(() => window.kit.stopped(2))
    await page.evaluate(() => window.kit.release())
    await page.waitForFunction(() => window.kit.stopped(3))

    step = 'rejoin with saved devices and a muted microphone'
    await page.reload()
    await join(page, 'Ada')
    await page.locator('#stage .tile').nth(1).waitFor()
    await page.waitForFunction(() => window.kit.output === 'out-b' && window.kit.stopped(0))
    await page.click('#connection')
    assert.equal(await page.inputValue('#mic-device'), 'mic-b')
    assert.equal(await page.inputValue('#speaker-device'), 'out-b')
    assert.deepEqual(await page.evaluate(() => window.kit.requests), [])
    await page.click(close)
    await page.click(mic)
    await page.waitForFunction(() => window.kit.live(0))

    step = 'disconnect and restore the selected microphone without automatic capture'
    await page.evaluate(() => window.kit.change('mic-b'))
    await page.waitForFunction(() => window.kit.stopped(1))
    await page.click('#connection')
    await page.evaluate(() => window.kit.change(''))
    await page.waitForFunction(() => document.querySelector('#mic-device option[value="mic-b"]:enabled'))
    await page.click(close)
    assert.equal((await page.innerText(mic)).trim(), 'Unmute')
    assert(await page.evaluate(() => window.kit.stopped(1) && window.kit.output === 'out-b'))
    assert.deepEqual(await page.evaluate(() => window.kit.requests), ['mic-b'])
    console.log('PASS: late capture stopped, preferences survived reload and device loss kept the room muted')

    step = 'reconnect preferred headphones without opening the microphone'
    await page.evaluate(() => window.kit.change('out-b'))
    await page.waitForFunction(() => window.kit.output === '')
    await page.evaluate(() => window.kit.change(''))
    await page.waitForFunction(() => window.kit.output === 'out-b')
    assert(await page.evaluate(() => window.kit.stopped(1)))
    console.log('PASS: missing output used the system default and restored the saved device on reconnect')

    step = 'request device names explicitly on a browser with system-only output'
    await peer.addInitScript(() => {
      delete AudioContext.prototype.setSinkId
      delete HTMLMediaElement.prototype.setSinkId
    })
    await peer.reload()
    await peer.evaluate(() => { window.kit.hidden = true })
    await join(peer,'Ben')
    await peer.click('#audio-status button')
    await peer.waitForSelector('[data-action=reveal-audio]')
    assert.deepEqual(await peer.evaluate(() => window.kit.requests),[])
    assert(await peer.isDisabled('#speaker-device'))
    await peer.click('[data-action=reveal-audio]')
    await peer.waitForFunction(() => document.querySelector('#mic-device')?.options.length===3 && window.kit.stopped(1))
    assert.deepEqual(await peer.evaluate(() => window.kit.requests),[''])
    assert.deepEqual(errors, [])
    console.log('PASS: explicit permission check released its track without sending audio, unsupported outputs use system settings')
  } finally {
    await browser.close()
  }
}

main().catch(error => {
  // Do not print browser errors that might contain participant or device IDs.
  console.error('FAIL at ' + step + (error.name === 'TimeoutError' ? ' (timeout)' : ''))
  process.exitCode = 1
})
