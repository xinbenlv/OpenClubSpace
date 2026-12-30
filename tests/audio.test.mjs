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
