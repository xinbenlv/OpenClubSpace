// Run against a loopback server only. No microphone, speaker or STUN service needed.
// PLAYWRIGHT_PATH=/path/to/playwright node tests/playback.cjs http://127.0.0.1:36789
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')
const assert = require('node:assert/strict')
const site = new URL(process.argv[2] || 'http://127.0.0.1:36789')
const names = ['Ada','Ben','Cam','Dee']
const tones = [431, 773, 1289]
const action = name => '[data-action="' + name + '"]'
let step = 'launch'

// Runs before the application in each independent browser context.
function observe({tones, index}) {
  Object.defineProperty(navigator, 'share', {value:undefined})
  Object.defineProperty(navigator, 'clipboard', {
    value:{async writeText(link) { window.invitation = link }}
  })
  const seen = new Set()
  window.duplicates = 0
  window.RTCPeerConnection = class extends RTCPeerConnection {
    constructor(options) { super({...options, iceServers:[]}) }
    createDataChannel(label, options) {
      const channel = super.createDataChannel(label, options)
      if (label === 'voice') channel.addEventListener('message', ({data}) => {
        const frame = JSON.parse(data)
        if (frame.kind !== 'mix') return
        const key = frame.source + '/' + frame.seq
        if (seen.has(key)) window.duplicates++
        seen.add(key)
      })
      return channel
    }
  }

  navigator.mediaDevices.getUserMedia = async () => {
    const ctx = new AudioContext()
    await ctx.resume()
    const tone = ctx.createOscillator(), level = ctx.createGain()
    const sink = ctx.createMediaStreamDestination()
    sink.channelCount = 1
    tone.frequency.value = tones[index]
    level.gain.value = .12
    tone.connect(level).connect(sink)
    tone.start()
    return sink.stream
  }

  // Tap only edges that actually reach the speakers. None of the taps connect
  // back to the output. The mic, meters and outgoing mix must never count here.
  function tap(context) {
    const meter = context.createAnalyser()
    meter.fftSize = 2048
    meter.smoothingTimeConstant = 0
    const bins = new Float32Array(meter.frequencyBinCount)
    const centers = tones.map(hz => Math.round(hz * meter.fftSize / context.sampleRate))
    return {meter, read() {
      meter.getFloatFrequencyData(bins)
      return centers.map(i => {
        const db = Math.max(bins[i-1], bins[i], bins[i+1])
        // Blackman window coherent gain = 0.42. Recover sine peak amplitude.
        return 2 * 10**(db/20) / .42
      })
    }}
  }
  let total, mixed, direct
  const connect = AudioNode.prototype.connect
  AudioNode.prototype.connect = function(target, ...ports) {
    const result = connect.call(this, target, ...ports)
    if (target === this.context.destination) {
      total ??= tap(this.context)
      mixed ??= tap(this.context)
      direct ??= tap(this.context)
      connect.call(this, total.meter)
      connect.call(this, (this instanceof AudioBufferSourceNode ? mixed : direct).meter)
    }
    return result
  }

  // A second, unmuted HTML sink would bypass the Web Audio output entirely.
  const media = new Set(), play = HTMLMediaElement.prototype.play
  HTMLMediaElement.prototype.play = function() {
    media.add(this)
    return play.call(this)
  }
  let overlap = 0
  window.fault = ''
  window.outputSamples = []
  setInterval(() => {
    if (!total) return
    const output = total.read(), mix = mixed.read(), live = direct.read()
    if ([...media].some(m => m.srcObject && !m.paused && !m.muted && m.volume > 0))
      window.fault = 'extra HTML audio sink'
    if (output[index] > .015) window.fault = 'own microphone'
    // A single FFT window can span both sides of a clean switch (~43 ms).
    // Sustained overlap indicates two playout paths for the same voice.
    overlap = mix.some((v,i) => v > .02 && live[i] > .02) ? overlap+1 : 0
    if (overlap >= 6) window.fault = 'mix and direct audio overlapped'
    window.outputSamples.push({output, mix, live})
    if (window.outputSamples.length > 30) window.outputSamples.shift()
  }, 20)
}

async function check(page, index, stage) {
  const listener = index >= stage
  // Require a fresh half-second of output after each topology change.
  await page.evaluate(() => { window.outputSamples.length = 0 })
  await page.waitForFunction(({index, stage, listener}) => {
    if (window.fault) return true
    const rows = window.outputSamples
    return rows.length >= 25 && rows.filter(row => row.output.every((value, i) => {
      if (i === index || i >= stage) return value < .015
      const expected = listener ? row.mix[i] : row.live[i]
      const other = listener ? row.live[i] : row.mix[i]
      return expected > .035 && value > .035 && other < .015
    })).length >= 22
  }, {index,stage,listener}, {polling:80})
  const {fault, peaks} = await page.evaluate(() => ({
    fault:window.fault,
    peaks:window.outputSamples[0]?.output.map((_,i) =>
      window.outputSamples.map(row => row.output[i]).sort((a,b) => a-b)[Math.floor(window.outputSamples.length/2)])
  }))
  console.log(names[index], listener ? 'mix' : 'direct', peaks?.map(x => x.toFixed(3)), fault)
  assert.equal(fault, '')
  // Two copies of the same .12 sine would approach .24 even with codec loss.
  assert(peaks.every(v => v < .18))
}

async function main() {
  assert(['127.0.0.1','[::1]','localhost'].includes(site.hostname))
  assert(['http:','https:'].includes(site.protocol))
  const browser = await chromium.launch({args:['--use-fake-device-for-media-stream','--mute-audio',
    '--disable-background-timer-throttling','--disable-renderer-backgrounding']})
  const errors = []
  try {
    const pages = []
    async function enter(index) {
      const context = await browser.newContext({locale:'en-US', permissions:['microphone']})
      await context.route('**/*', route => new URL(route.request().url()).origin === site.origin
        ? route.continue() : route.abort())
      await context.addInitScript(observe, {tones,index})
      const page = pages[index] = await context.newPage()
      page.on('pageerror', () => errors.push(index))
      page.setDefaultTimeout(12000)
      const url = index ? await pages[0].evaluate(() => window.invitation) : site.href
      assert.equal(new URL(url).origin,site.origin)
      await page.goto(url)
      await page.fill('#name',names[index])
      if (!index) await page.fill('#topic','Playback test')
      await page.click('#submit')
      await page.locator('#room-title').filter({hasText:'Playback test'}).waitFor()
      return page
    }
    async function promote(index) {
      await host.locator('#listeners .tile').filter({hasText:names[index]}).click()
      await host.click('#panel '+action('invite'))
      await host.click('#panel '+action('close'))
      await pages[index].click('#invitation '+action('accept'))
      await pages[index].click('#tools '+action('mic'))
    }
    step = 'host and first speaker'
    const host = await enter(0)
    await host.click('#tools '+action('mic'))
    await host.click('#top '+action('share'))
    await host.waitForFunction(() => !!window.invitation)
    await enter(1)
    await promote(1)
    step = 'duplicate mix via volunteer and origin'
    const volunteer = await enter(3)
    await volunteer.click('#connection')
    await volunteer.click('#panel '+action('relay'))
    await volunteer.click('#panel '+action('close'))
    const listener = await enter(2)
    await listener.waitForFunction(() => window.duplicates >= 4)
    await Promise.all(pages.map((p,i) => check(p,i,2)))
    console.log('PASS: duplicate delivery played once, two speakers heard only each other')
    step = 'switch listener to direct voice with queued mix'
    await promote(2)
    await Promise.all(pages.map((p,i) => check(p,i,3)))
    console.log('PASS: three distinct voices, no sidetone or overlapping mix during promotion')
    step = 'return to listener mix with microphone still on'
    // Leave without muting. Keep the continuous fault monitor armed so even a
    // delayed 1289 Hz fragment of Cam's own voice fails the transition.
    await listener.click('#tools '+action('leave'))
    await Promise.all(pages.map(p => p.locator('#listeners .tile').filter({hasText:names[2]}).waitFor()))
    const before = await listener.evaluate(() => window.duplicates)
    await listener.waitForFunction(n => window.duplicates >= n+4, before)
    await Promise.all(pages.map((p,i) => check(p,i,2)))
    assert.deepEqual(errors, [])
    console.log('PASS: after step-down the listener heard both remaining voices once and no self audio')
  } finally {
    await browser.close()
  }
}
main().catch(e => {
  // Browser errors may contain private invitations or member IDs.
  console.error('FAIL at ' + step + ' (' + e.name + ')')
  process.exitCode = 1
})
