// Exercise both the local onset detector and clock correction. No microphone access.
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright')
const {setTimeout:wait}=require('node:timers/promises')
const assert=require('node:assert/strict')
const site=process.argv[2]||'http://127.0.0.1:36789'
function instrument(skew) {
  Object.defineProperty(navigator,'share',{value:undefined})
  Object.defineProperty(navigator,'clipboard',{value:{async writeText(link){window.testLink=link}}})
  const clock=Date.now.bind(Date)
  Date.now=()=>clock()+skew
  // Independent measurement on one machine, outside the application's analyzers.
  const watch=node=>{
    window.audio=node.context
    const meter=node.context.createAnalyser()
    meter.fftSize=512
    node.connect(meter)
    const buffer=new Float32Array(meter.fftSize)
    setInterval(()=>{
      meter.getFloatTimeDomainData(buffer)
      if(!window.firstTone && buffer.some(x=>Math.abs(x)>.035))
        window.firstTone=performance.timeOrigin+performance.now()
    },4)
  }
  const attach=AudioContext.prototype.createMediaStreamSource
  AudioContext.prototype.createMediaStreamSource=function(stream) {
    let node=attach.call(this,stream)
    if(skew && stream.getAudioTracks()[0]!==window.localTrack) {
      window.lag=this.createDelay(3)
      node=node.connect(window.lag)
    }
    watch(node)
    return node
  }
  navigator.mediaDevices.getUserMedia=async()=>{
    const ctx=new AudioContext({latencyHint:'interactive'})
    await ctx.resume()
    const out=ctx.createMediaStreamDestination(),tone=ctx.createOscillator(),gate=ctx.createGain()
    gate.gain.value=0
    tone.frequency.value=730
    tone.connect(gate).connect(out)
    tone.start()
    window.pulse=()=>{
      gate.gain.setValueAtTime(.4,ctx.currentTime+.08)
      gate.gain.setValueAtTime(0,ctx.currentTime+.33)
    }
    window.localTrack=out.stream.getAudioTracks()[0]
    return out.stream
  }
}
let step='launch'
async function main() {
  const browser=await chromium.launch({headless:true,args:['--use-fake-device-for-media-stream','--mute-audio',
    '--disable-background-timer-throttling','--disable-renderer-backgrounding']})
  try {
    async function open(url,host) {
      const ctx=await browser.newContext({locale:'en-US',permissions:['microphone'],viewport:{width:320,height:690}})
      await ctx.addInitScript(instrument,host ? 0 : 1800)
      const p=await ctx.newPage()
      p.setDefaultTimeout(12000)
      await p.goto(url)
      await p.fill('#name',host?'One':'Two')
      if(host) await p.fill('#topic','Audio test')
      await p.click('#submit')
      return p
    }
    const a=await open(site,true)
    await a.click('#top [data-action=share]')
    await a.waitForFunction(()=>!!window.testLink)
    const b=await open(await a.evaluate(()=>window.testLink),false)
    step='stage invitation'
    await a.click('#listeners .tile')
    await a.click('#panel [data-action=invite]')
    await a.click('#panel [data-action=close]')
    await b.click('#invitation [data-action=accept]')
    await a.click('#tools [data-action=mic]')
    await a.waitForFunction(()=>!!window.pulse)
    await Promise.all([a,b].map(p=>p.click('#debug-toggle')))
    step='clock alignment'
    await b.locator('[data-rtt]').filter({hasText:/\d/}).waitFor()
    await wait(1450)
    await b.click('#share-debug')
    async function compare(from,to,lag) {
      step='compare audio onset and avatar with independent tap, delay '+lag
      await Promise.all([a,b].map(p=>p.evaluate(()=>{window.firstTone=null})))
      await from.evaluate(()=>window.pulse())
      const badge=to.locator('#stage [data-latency]')
      await badge.waitFor({timeout:6500})
      const reading=Number(await badge.getAttribute('data-latency'))
      const label=await badge.innerText()
      const [start,end]=await Promise.all([from,to].map(p=>p.evaluate(()=>window.firstTone)))
      const field=to.locator('[data-peer] [data-delay][data-onset=true]')
      assert.equal(Number(await field.getAttribute('data-ms')),reading)
      const output=await to.evaluate(()=>{
        return Math.round(1000*(window.audio.baseLatency+window.audio.outputLatency))||0
      })
      console.log(JSON.stringify({clockSkewMs:1800,addedMs:lag,label,unroundedMs:reading,referenceMs:Math.round(end-start),outputMs:output}))
      assert(Number.isFinite(start)&&Number.isFinite(end)&&Math.abs(reading-output-(end-start))<50)
      assert(Math.abs(end-start-lag)<400)
      assert.match(label,lag ? /^2(?:\.\d)? s$/ : /^\d{1,3} ms$/)
      await from.locator('[data-reverse="'+reading+'"]').waitFor()
      if(to===b) await from.locator('[data-report] [data-ms="'+reading+'"]').waitFor()
      if(lag) {
        await to.screenshot({path:'/private/tmp/earshot-debug-onset.png',animations:'disabled'})
        assert(await badge.evaluate(node=>{
          const a=node.getBoundingClientRect(),d=document.querySelector('#debug-panel').getBoundingClientRect()
          const face=node.closest('.portrait').getBoundingClientRect()
          return a.left>=0 && a.right<=innerWidth && a.bottom<=d.top &&
            a.top<face.top && a.right>=face.right && a.left+a.width/2>face.left+face.width/2
        }))
      }
    }
    await compare(a,b,0)
    await b.locator('#stage [data-latency]').waitFor({state:'detached'})
    await b.evaluate(()=>{window.lag.delayTime.value=2})
    await compare(a,b,2000)
    await b.click('#tools [data-action=mic]')
    await b.waitForFunction(()=>!!window.pulse)
    await wait(1550)
    await compare(b,a,0)
    await b.click('#debug-close')
    await a.locator('[data-report]').waitFor({state:'detached'})
    console.log('PASS: bidirectional onset, two-second delay, receiver report, avatar and clock correction')
  } finally {await browser.close()}
}
main().catch(e=>{console.error('FAIL',step,e.name);process.exitCode=1})
