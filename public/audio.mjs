import { createEncoder, RATE, SAMPLES } from './processor.mjs'

const DURATION = SAMPLES / RATE
const DECODE = Float32Array.from({ length: 256 }, (_, byte) => {
  const code = ~byte & 255
  const magnitude = ((((code & 15) << 3) + 132) << ((code >> 4) & 7)) - 132
  return (code & 128 ? -magnitude : magnitude) / 32768
})

export function createAudio() {
  const context = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' })
  const inputs = new Map()
  const mix = context.createBiquadFilter()
  mix.channelCount = 1
  mix.channelCountMode = 'explicit'
  mix.type = 'lowpass'
  mix.frequency.value = Math.min(7200, context.sampleRate / 2)
  let playing = new Set()
  let mixing = new Set()
  let closed = false

  function resume() {
    if (!closed && context.state !== 'running') return context.resume().catch(() => {})
  }
  resume() // Called synchronously from the join gesture.

  function applyRoute(id, entry) {
    entry.direct.gain.value = !entry.local && playing.has(id) ? 1 : 0
    entry.relay.gain.value = mixing.has(id) ? 1 : 0
  }

  function route(playIds, mixIds) {
    playing = new Set(playIds)
    mixing = new Set(mixIds)
    for (const [id, entry] of inputs) applyRoute(id, entry)
  }

  function input(id, track, local = false) {
    const old = inputs.get(id)
    if (old) {
      if (old.track === track && old.local === local) return
      old.source.disconnect()
      old.meter.disconnect()
      old.direct.disconnect()
      old.relay.disconnect()
      if (old.audio) {
        old.audio.pause()
        old.audio.srcObject = null
      }
      inputs.delete(id)
    }
    if (!track || closed) return
    const stream = new MediaStream([track])
    const source = context.createMediaStreamSource(stream)
    const meter = context.createAnalyser()
    meter.fftSize = 1024
    const entry = {
      track, source, local, meter, samples: new Float32Array(meter.fftSize),
      direct: context.createGain(), relay: context.createGain(), activeUntil: 0
    }
    if (!local) {
      // Keep Chromium's remote WebRTC sink active. Only Web Audio is audible.
      entry.audio = new Audio()
      entry.audio.muted = true
      entry.audio.srcObject = stream
      entry.audio.play().catch(() => {})
    }
    applyRoute(id, entry)
    source.connect(meter)
    meter.connect(entry.direct).connect(context.destination)
    meter.connect(entry.relay).connect(mix)
    inputs.set(id, entry)
  }

  function speaking(id) {
    const entry = inputs.get(id)
    if (!entry || !entry.track.enabled || entry.track.muted || entry.track.readyState === 'ended') return false
    entry.meter.getFloatTimeDomainData(entry.samples)
    let power = 0
    for (const value of entry.samples) power += value * value
    if (power > entry.samples.length * 0.012 ** 2) entry.activeUntil = context.currentTime + 0.2
    return context.currentTime < entry.activeUntil
  }

  let send, sink, worklet
  async function capture(callback) {
    send = closed ? null : callback
    if (!send) {
      if (!sink) return
      mix.disconnect()
      sink.disconnect()
      if (sink.port) {
        sink.port.onmessage = null
        sink.port.postMessage('stop')
      }
      else sink.onaudioprocess = null
      sink = null
      return
    }
    if (sink) return
    const emit = frame => send?.(btoa(String.fromCharCode(...frame)))
    try {
      worklet ??= context.audioWorklet.addModule(new URL('./processor.mjs', import.meta.url))
      await worklet
      if (!send || sink) return
      const node = new AudioWorkletNode(context, 'earshot-mix', { outputChannelCount: [1] })
      node.port.onmessage = event => { if (sink === node) emit(event.data) }
      sink = node
    } catch {
      // Older browsers and non-secure LAN origins may lack AudioWorklet.
      if (!send || sink) return
      const push = createEncoder(context.sampleRate, emit)
      sink = context.createScriptProcessor(1024, 1, 1)
      sink.onaudioprocess = event => push(event.inputBuffer.getChannelData(0))
    }
    mix.connect(sink).connect(context.destination)
  }

  // Each packet owns a 100 ms slot on the audio clock. Gaps play silence.
  const queued = new Map()
  let broadcaster, latest, latestTime, lastFrame
  function reset() {
    for (const node of queued.values()) {
      node.onended = null
      node.stop()
      node.disconnect()
    }
    queued.clear()
    lastFrame=null
    broadcaster = latest = latestTime = undefined
  }

  function packet(source, seq, payload, at) {
    if (closed || !Number.isSafeInteger(seq) || seq < 0 || typeof payload !== 'string'
        || payload.length !== Math.ceil(SAMPLES / 3) * 4) return
    let bytes
    try { bytes = atob(payload) } catch { return }
    if (bytes.length !== SAMPLES) return
    if (source !== broadcaster) reset()
    if (queued.has(seq)) return
    const now = context.currentTime
    let when = latestTime + (seq - latest) * DURATION
    if (latest !== undefined && seq <= latest && when < now) return
    if (latest === undefined || when < now || when > now + 1) {
      // Restart near live after a stall or a large sequence jump.
      reset()
      broadcaster = source
      when = now + 0.3
    }
    if (latest === undefined || seq > latest) {
      latest = seq
      latestTime = when
      lastFrame={source,at,received:Date.now(),wait:(when-now)*1000}
    }
    const buffer = context.createBuffer(1, SAMPLES, RATE)
    const samples = buffer.getChannelData(0)
    for (let i = 0; i < SAMPLES; i++) samples[i] = DECODE[bytes.charCodeAt(i)]
    const node = context.createBufferSource()
    node.buffer = buffer
    node.connect(context.destination)
    queued.set(seq, node)
    node.onended = () => {
      queued.delete(seq)
      node.disconnect()
    }
    node.start(when)
    return true
  }

  function close() {
    if (closed) return
    closed = true
    reset()
    capture(null)
    for (const id of inputs.keys()) input(id, null)
    return context.close()
  }

  function timing() {
    return {running:context.state==='running',frame:lastFrame,
      output:Number.isFinite(context.outputLatency) && Number.isFinite(context.baseLatency)
        ? (context.baseLatency+context.outputLatency)*1000 : null}
  }
  return { resume, input, route, speaking, capture, packet, reset, close, timing }
}
