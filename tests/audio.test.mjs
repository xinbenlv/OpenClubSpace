import test from 'node:test'
import assert from 'node:assert/strict'
import { createEncoder } from '../public/processor.mjs'
import { createAudio } from '../public/audio.mjs'

test('one second of 44.1 or 48 kHz audio gives ten 100 ms μ-law frames', () => {
  for (const rate of [44100, 48000]) {
    const frames = []
    const push = createEncoder(rate, frame => frames.push(frame))
    const pcm = Float32Array.from({ length: rate }, (_, i) => [0, 1, -1][Math.floor(i / (rate / 3))])
    for (let i = 0; i < rate; i += 128) push(pcm.subarray(i, i + 128))
    assert.equal(frames.length, 10)
    assert.ok(frames.every(frame => frame.length === 1600))
    assert.deepEqual([frames[0][0], frames[5][0], frames[9][0]], [255, 128, 0])
  }
})

test('reordered, duplicate, lost and late frames keep their slots until source change or reset', t => {
  const starts = []
  const context = {
    currentTime: 0,
    state: 'running',
    sampleRate: 48000,
    createBiquadFilter() { return { frequency: {} } },
    createBuffer(channels, length, rate) {
      assert.deepEqual([channels, length, rate], [1, 1600, 16000])
      const pcm = new Float32Array(length)
      return { getChannelData: () => pcm }
    },
    createBufferSource() {
      return {
        connect() {}, disconnect() {},
        start(at) { this.at = Math.round(at * 1000); starts.push(this) },
        stop() { this.stopped = true }
      }
    },
    close() {}
  }
  const original = globalThis.window
  t.after(() => { if (original) globalThis.window = original; else delete globalThis.window })
  globalThis.window = { AudioContext: class { constructor() { return context } } }
  const audio = createAudio()
  const packet = Buffer.alloc(1600, 128).toString('base64')
  for (const seq of [1, 3, 3, 2, 5]) audio.packet('a', seq, packet)
  assert.deepEqual(starts.map(s => s.at), [300, 500, 400, 700])
  assert.ok(starts[0].buffer.getChannelData(0)[0] > 0.97)
  context.currentTime = 0.65
  audio.packet('a', 4, packet)
  audio.packet('b', 1, 'bad')
  assert.equal(starts.length, 4)
  assert.ok(starts.every(s => !s.stopped))
  audio.packet('b', 1, packet)
  assert.equal(starts[4].at, 950)
  assert.ok(starts.slice(0, 4).every(s => s.stopped))
  audio.reset()
  assert.equal(starts[4].stopped, true)
  audio.close()
})

function audioGraph(t,mediaOutput=false) {
  const previous={window:globalThis.window,Audio:globalThis.Audio,MediaStream:globalThis.MediaStream}
  t.after(()=>{
    for (const [key,value] of Object.entries(previous)) {
      if (value===undefined) delete globalThis[key]
      else globalThis[key]=value
    }
  })
  const media=[], sources=[], processors=[], scheduled=[]
  function node(extra={}) {
    return {outputs:new Set(),connect(out){this.outputs.add(out);return out},disconnect(){this.outputs.clear()},...extra}
  }
  const context={
    sampleRate:48000,state:'running',currentTime:0,destination:node(),close(){},
    createBiquadFilter(){return node({frequency:{}})},
    createGain(){return node({gain:{value:1}})},
    createAnalyser(){return node({getFloatTimeDomainData(data){data.fill(.0625)}})},
    createMediaStreamSource(stream){const source=node({stream});sources.push(source);return source},
    createScriptProcessor(){const processor=node();processors.push(processor);return processor},
    createBuffer(){return {getChannelData:()=>new Float32Array(1600)}},
    createBufferSource(){return node({start(){scheduled.push(this)},stop(){this.stopped=true}})}
  }
  globalThis.window={AudioContext:class {constructor(){return context}}}
  globalThis.Audio=class {
    constructor(){media.push(this)}
    async play(){assert(this.muted && this.defaultMuted && this.volume===0)}
    pause(){this.paused=true}
  }
  globalThis.MediaStream=class {constructor([track]){this.track=track}}
  if (mediaOutput) {
    globalThis.window.HTMLMediaElement=globalThis.Audio
    globalThis.Audio.prototype.setSinkId=async function(id) {
      if (id==='gone') throw Error('unavailable')
      this.sinkId=id
    }
    globalThis.Audio.prototype.play=async function() {this.paused=false}
    context.createMediaStreamDestination=()=>{
      const track={stop(){this.stopped=true}}
      return node({stream:{getTracks:()=>[track]}})
    }
  }
  const audio=createAudio()
  t.after(()=>audio.close())
  return {audio,context,media,sources,processors,scheduled}
}

test('media element fallback switches both listener and stage playback without a second audible path', async t=>{
  const {audio,context,media,sources,scheduled}=audioGraph(t,true)
  const payload=Buffer.alloc(1600,128).toString('base64')
  assert(audio.canSetOutput)
  audio.packet('mix',0,payload)
  const [bus]=scheduled[0].outputs
  assert.deepEqual([...bus.outputs],[context.destination])
  await assert.rejects(audio.setOutput('gone'))
  assert.equal(media[0].srcObject,null)
  assert.deepEqual([...bus.outputs],[context.destination])
  await audio.setOutput('headset')
  const [bridge]=bus.outputs
  const [track]=bridge.stream.getTracks()
  assert.equal(media[1].srcObject,bridge.stream)
  assert.equal(media[1].sinkId,'headset')
  assert.equal(bus.outputs.size,1)
  audio.route(['guest'],[])
  audio.input('guest',{})
  const [meter]=sources[0].outputs
  const [direct]=meter.outputs
  assert.deepEqual([...direct.outputs],[bus])
  assert.equal(media[2].muted,true)
  await assert.rejects(audio.setOutput('gone'))
  assert.deepEqual([...bus.outputs],[bridge])
  await audio.setOutput('')
  assert.equal(track.stopped,true)
  assert.equal(media[1].srcObject,null)
  assert.deepEqual([...bus.outputs],[context.destination])
})

test('one remote monitor per track, no microphone monitor and no mixed playback on stage', t=>{
  const {audio,context,media,sources,scheduled}=audioGraph(t)
  const payload=Buffer.alloc(1600,128).toString('base64')
  const local={enabled:true}, remote={enabled:true}, replacement={enabled:true}
  const audible=()=>sources.filter(source=>[...source.outputs].some(meter=>
    [...meter.outputs].some(gain=>gain.outputs.has(context.destination)&&gain.gain.value>0)))
  assert(audio.packet('mix',0,payload))
  audio.input('me',local,true)
  audio.input('a',remote)
  audio.route(['me','a','b'],['me','a'])
  assert(scheduled[0].stopped && !scheduled[0].outputs.size)
  assert(!audio.packet('mix',1,payload))
  assert.equal(scheduled.length,1)
  assert.equal(audio.level('me'),.5)
  assert.equal(audio.level('absent'),0)
  assert(audio.speaking('me'))
  local.muted=true
  assert.equal(audio.level('me'),0)
  assert(!audio.speaking('me'))
  audio.input('b',local)
  audio.input('a',remote)
  assert.equal(media.length,1)
  assert.deepEqual(audible().map(s=>s.stream.track),[remote])
  audio.input('a',replacement)
  assert(media[0].paused && media[0].srcObject===null)
  audio.input('b',replacement)
  assert(media[1].paused && media[1].srcObject===null)
  assert.deepEqual(audible().map(s=>s.stream.track),[replacement])
  audio.route([],[])
  assert.equal(audible().length,0)
  assert(audio.packet('mix',2,payload))
  audio.close()
  assert(media.every(m=>m.paused && !m.srcObject))
  assert(scheduled.every(n=>n.stopped && !n.outputs.size))
})

test('fallback encoder outputs silence and drops partial audio across capture restarts', async t=>{
  const {audio,processors}=audioGraph(t)
  const heard=[]
  const capture=voice=>heard.push(voice)
  const block=sample=>{
    const data=new Float32Array(2400).fill(sample)
    return {getChannelData:()=>data}
  }
  function push(callback,sample){
    const event={inputBuffer:block(sample),outputBuffer:block(1)}
    callback(event)
    assert(event.outputBuffer.getChannelData().every(n=>n===0))
  }
  await audio.capture(capture)
  const old=processors[0].onaudioprocess
  push(old,1)
  await audio.capture(null)
  await audio.capture(capture)
  push(old,1)
  push(processors[1].onaudioprocess,0)
  assert.deepEqual(heard,[])
  push(processors[1].onaudioprocess,0)
  assert.deepEqual(heard,[Buffer.alloc(1600,255).toString('base64')])
})
