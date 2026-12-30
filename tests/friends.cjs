// Four isolated browser profiles with Chromium's synthetic microphone.
// Run: PLAYWRIGHT_PATH=/path/to/playwright node tests/friends.cjs [site-root]
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')
const assert = require('node:assert/strict')
const site = process.argv[2] || 'http://localhost:36789'
const topic = '互联网还会有小镇吗？'
const mode=process.argv[3]
const crowded=mode==='full'||mode==='hot'
const timeout = 25_000
const action = name => '[data-action="' + name + '"]'
const tile = (page, section, name) => page.locator('#' + section + ' .tile').filter({hasText:name})
const snapshot = (page, name) => page.screenshot({
  path: '/private/tmp/earshot-' + name + '.png', animations:'disabled',
  style:'#toast, #panel-toast { visibility:hidden !important }'
})

// Observe the browser's real transports and decoded relay audio without touching
// the app's state. Never pass an invitation through the machine's clipboard.
function observe() {
  Object.defineProperty(navigator, 'share', { value:undefined })
  Object.defineProperty(navigator, 'clipboard', {
    value: { async writeText(text) { window.copiedInvitation = text } }
  })
  const peers = new Set()
  window.RTCPeerConnection = new Proxy(window.RTCPeerConnection, {
    construct(target, args) {
      const pc = new target(...args)
      peers.add(pc)
      pc.addEventListener('connectionstatechange', () => {
        if (pc.connectionState === 'closed') peers.delete(pc)
      })
      return pc
    }
  })
  const live=new Set(),orig=AudioContext.prototype.createMediaStreamSource
  AudioContext.prototype.createMediaStreamSource=function(stream){
    const source=orig.call(this,stream)
    const track=stream.getAudioTracks()[0]
    if([...peers].some(pc=>pc.getReceivers().some(r=>r.track===track))) {
      const analyser=this.createAnalyser()
      source.connect(analyser)
      const out=new Float32Array(analyser.fftSize)
      const id=setInterval(()=>{
        analyser.getFloatTimeDomainData(out)
        if(out.some(x=>Math.abs(x)>0.005)) {live.add(track); clearInterval(id)}
      },30)
    }
    return source
  }
  window.traffic = async () => {
    const stats = { received:0, sent:0, data:0, decoded:live.size }
    for (const pc of peers) {
      if (pc.connectionState !== 'connected') continue
      for (const item of (await pc.getStats()).values()) {
        if (item.type === 'data-channel') stats.data += item.bytesReceived || 0
        if (item.kind !== 'audio') continue
        if (item.type === 'inbound-rtp') stats.received += item.bytesReceived || 0
        if (item.type === 'outbound-rtp') stats.sent += item.bytesSent || 0
      }
    }
    return stats
  }
  window.framesSent = 0
  window.receiptsSent = 0
  const send = RTCDataChannel.prototype.send
  RTCDataChannel.prototype.send = function(data) {
    const kind=JSON.parse(data)?.kind
    if(kind==='mix') window.framesSent++
    if(kind==='receipt') window.receiptsSent++
    return send.call(this,data)
  }
  window.playedFrames = 0
  const start = AudioBufferSourceNode.prototype.start
  AudioBufferSourceNode.prototype.start = function (...args) {
    if (this.buffer?.getChannelData(0).some(value => Math.abs(value) > 0.002)) {
      this.addEventListener('ended', () => { window.playedFrames++ }, {once:true})
    }
    return start.apply(this, args)
  }
}

async function checkRtp(page) {
  const before = await page.evaluate(() => window.traffic())
  await page.waitForFunction(async baseline => {
    const now = await window.traffic()
    return now.received > baseline.received + 100 && now.sent > baseline.sent + 100
  }, before, {polling:250, timeout})
}

async function checkBroadcast(page) {
  const before = await page.evaluate(async () => ({...(await window.traffic()), played:window.playedFrames}))
  await page.waitForFunction(async baseline => {
    const now = await window.traffic()
    return now.data > baseline.data + 3000 && window.playedFrames >= baseline.played + 3
  }, before, {polling:250, timeout})
}

async function enter(page, url, name, creating = false) {
  await page.goto(url, { waitUntil:'domcontentloaded' })
  await page.locator('#home').waitFor()
  if (creating) {
    await snapshot(page, 'home')
    await page.fill('#topic', topic)
  } else {
    await page.locator('#form-title').filter({hasText:'加入房间'}).waitFor()
  }
  await page.fill('#name', name)
  await page.click('#submit')
  await page.locator('#room-title').filter({hasText:topic}).waitFor()
  await tile(page, creating ? 'stage' : 'listeners', name).waitFor()
}

async function enableMic(page) {
  const mic = page.locator('#tools ' + action('mic'))
  await mic.waitFor()
  if ((await mic.innerText()).includes('打开麦克风')) await mic.click()
  await mic.filter({hasText:'静音'}).waitFor()
}

async function invite(host, guest, name) {
  step='raise'; await guest.click(action('raise'))
  step='view requests'; await host.click(action('hands'))
  step='select request'; await host.locator('#panel .request').filter({hasText:name}).locator(action('invite')).click()
  await host.click(action('close'))
  step='accept'; await guest.click('#invitation ' + action('accept'))
  step='wait for role'; await tile(host, 'stage', name).waitFor()
  step='mic'; await enableMic(guest)
  step='RTP'; await Promise.all([checkRtp(host), checkRtp(guest)])
}

let step = 'launch'
async function main() {
  const browser = await chromium.launch({headless:true, args:[
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding'
  ]})
  const watchdog=setTimeout(()=>browser.close().catch(()=>{}),55000)
  const errors = []
  try {
    const pages = await Promise.all(Array.from({length:crowded?11:4},async (_,i) => {
      const viewport = i === 2 ? {width:390,height:844} : {width:1360,height:920}
      const context = await browser.newContext({viewport, locale:'zh-CN', permissions:['microphone']})
      await context.addInitScript(observe)
      const page = await context.newPage()
      page.setDefaultTimeout(timeout)
      page.on('pageerror', () => errors.push(i))
      return page
    }))
    const [host,second,third,fourth]=pages
    step = 'create room and open host microphone'
    await enter(host, site, '徐川', true)
    await enableMic(host)
    step = 'capture private invitation'
    await host.click('#top ' + action('share'))
    await host.waitForFunction(() => Boolean(window.copiedInvitation))
    const link = await host.evaluate(() => window.copiedInvitation)
    assert(new URL(link).origin === new URL(host.url()).origin)
    if(crowded) {
      for(let i=1;i<=9;i++) {
        step='stage seat '+(i+1)
        const name='嘉宾'+i
        await enter(pages[i],link,name)
        await invite(host,pages[i],name)
      }
      step='ten active mics'
      const stage=pages.slice(0,10)
      await Promise.all(stage.map(page=>page.waitForFunction(async()=>(await window.traffic()).decoded===9,null,{timeout})))
      const before=await Promise.all(stage.map(p=>p.evaluate(()=>window.traffic())))
      await new Promise(resolve=>setTimeout(resolve,1200))
      const after=await Promise.all(stage.map(p=>p.evaluate(()=>window.traffic())))
      assert.ok(after.every((s,i)=>s.received>before[i].received && s.sent>before[i].sent && s.decoded===9))
      console.log('PASS: ten speakers, every page received nine non-silent RTP streams')
      // Drop CPU load after the concurrent media check. Keep all ten seats
      // occupied, as in a moderated room with a single active speaker.
      step='mute nine guests'
      if(mode==='full') await Promise.all(stage.slice(1).map(p=>p.click('#tools '+action('mic'))))
      if(mode==='full') await Promise.all(stage.slice(1).map(p=>p.locator('#tools '+action('mic')).filter({hasText:'打开麦克风'}).waitFor()))
      step='seat limit'
      await enter(pages[10],link,'台下小赵')
      step='eleventh listener mix'
      await checkBroadcast(pages[10])
      step='eleventh seat blocked'
      await tile(host,'listeners','台下小赵').click()
      await host.locator('#panel button:disabled').filter({hasText:'台上已满'}).waitFor()
      await host.click(action('close'))
      if(mode==='hot') {
        await new Promise(resolve=>setTimeout(resolve,2500))
        await checkBroadcast(pages[10])
        const fresh=await Promise.all(stage.map(p=>p.evaluate(()=>window.traffic())))
        assert.ok(fresh.every((s,i)=>s.received>after[i].received&&s.sent>after[i].sent))
      }
      await snapshot(host,'ten')
      assert.equal(errors.length,0)
      console.log('PASS: eleventh participant heard mix and could not take an eleventh seat')
      return
    }
    if(mode==='indirect') {
      step='unreachable owner'
      await enter(second,link,'苏青')
      await second.click('#connection')
      await second.click('#panel '+action('relay'))
      await second.click(action('close'))
      const owner=await host.locator('#stage .tile').getAttribute('data-id')
      // Model one incompatible path by withholding its signaling in this test page only.
      await third.addInitScript(blocked=>{
        const WS=window.WebSocket
        window.WebSocket=class extends WS {
          constructor(...args) {
            super(...args)
            this.addEventListener('message',e=>{
              const m=JSON.parse(e.data)
              if(m.t==='rtc'&&m.from===blocked)e.stopImmediatePropagation()
            })
          }
        }
      },owner)
      await enter(third,link,'小满')
      await checkBroadcast(third)
      await third.locator('#status').filter({hasText:'正在通过听众转发收听'}).waitFor()
      assert.equal(await third.locator('#connection').innerText(),'直连 1 人')
      console.log('PASS: no direct owner connection, listener played authenticated audio via volunteer')
      step='host rejoin with same identity'
      await host.reload()
      await host.click('#submit')
      await tile(host,'stage','徐川').waitFor()
      await enableMic(host)
      await checkBroadcast(second)
      await checkBroadcast(third)
      assert.equal(errors.length,0)
      console.log('PASS: owner rejoined with same identity and indirect playback resumed')
      return
    }
    step = 'join two listeners'
    await Promise.all([enter(second, link, '苏青'), enter(third, link, '小满')])
    await tile(host, 'listeners', '小满').waitFor()
    step = 'verify listener data and non-silent playback'
    await Promise.all([checkBroadcast(second), checkBroadcast(third)])
    console.log('PASS: two independent listeners received a live mix')
    step='dual-volunteer routing'
    await enter(fourth,link,'清河')
    for(const relay of [second,fourth]) {
      await relay.click('#connection')
      await relay.click('#panel '+action('relay'))
      await relay.click(action('close'))
    }
    for(const relay of [second,fourth]) await relay.waitForFunction(()=>window.framesSent>=4)
    await third.waitForFunction(()=>window.receiptsSent>0)
    await checkBroadcast(third)
    await fourth.context().close()
    await checkBroadcast(third)
    console.log('PASS: two volunteer relays delivered audio, playback continued after one left')
    step = 'raise hand, invite, accept and verify bidirectional audio RTP'
    await invite(host, second, '苏青')
    console.log('PASS: host and invited speaker exchanged audio RTP')
    step='remote audio energy'
    await new Promise(resolve=>setTimeout(resolve,2500))
    await Promise.all([host,second].map(page=>page.waitForFunction(async()=>(await window.traffic()).decoded>=1)))
    await host.click('#tools '+action('mic'))
    await new Promise(resolve=>setTimeout(resolve,1400))
    await checkBroadcast(third)
    console.log('PASS: guest alone audible to audience with host muted')
    await enableMic(host)
    step = 'grant co-host'
    await tile(host, 'stage', '苏青').click()
    await host.click('#panel ' + action('grant'))
    await Promise.all([host,second,third].map(p =>
      tile(p, 'stage', '苏青').filter({hasText:'联席主持'}).waitFor()))
    await checkBroadcast(third)
    await snapshot(host, 'room')
    await snapshot(third, 'mobile')
    step = 'disconnect owner and confirm successor is mixing'
    await host.context().close()
    await tile(second, 'stage', '徐川').waitFor({state:'detached'})
    await tile(third, 'stage', '苏青').click()
    await third.locator('#panel-body').filter({hasText:'正在混音'}).waitFor()
    await third.click(action('close'))
    step = 'verify live mix after handoff'
    await checkBroadcast(third)
    console.log('PASS: co-host took over the listener mix')
    step = 'invite second listener and verify audio RTP after handoff'
    await invite(second, third, '小满')
    await snapshot(second, 'handoff')
    step = 'check uncaught page errors'
    assert.equal(errors.length, 0)
    console.log('PASS: successor invited a new speaker, bidirectional audio RTP continued')
  } catch(error) {
    if(crowded) throw error
    for(const [idx,ctx] of browser.contexts().entries()) for (const page of ctx.pages()) {
      await snapshot(page,'issue'+idx).catch(()=>{})
      console.log(idx,await page.evaluate(async()=>[document.querySelector('#status')?.innerText,document.querySelector('#seats')?.innerText,await window.traffic()]).catch(()=>{}))
    }
    throw error
  } finally {
    clearTimeout(watchdog)
    await browser.close()
  }
}

main().catch(error => {
  // Playwright errors can contain private room URLs and member identifiers.
  console.error('FAIL at ' + step + (error.name === 'TimeoutError' ? ' (timeout)' : ''))
  process.exitCode = 1
})
