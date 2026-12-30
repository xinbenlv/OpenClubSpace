import test from 'node:test'
import assert from 'node:assert/strict'
import { summarize } from '../public/rtc-stats.mjs'

function report(changes = {}) {
  return new Map([
    ['old', { type: 'candidate-pair', nominated: true, currentRoundTripTime: 3 }],
    ['transport', { type: 'transport', selectedCandidatePairId: 'pair' }],
    ['pair', { type: 'candidate-pair', currentRoundTripTime: 0.012, localCandidateId: 'local', remoteCandidateId: 'remote' }],
    ['local', { protocol: 'udp', candidateType: 'host', address: '192.0.2.1' }],
    ['remote', { candidateType: 'host', address: '192.0.2.2' }],
    ['codec', { mimeType: 'audio/opus' }],
    ['in', { type: 'inbound-rtp', kind: 'audio', transportId: 'transport', codecId: 'codec',
      ssrc: 4, packetsReceived: 100, packetsLost: 20, jitter: 0.005, jitterBufferDelay: 1,
      jitterBufferEmittedCount: 50, ...changes }]
  ])
}

test('selected pair only, no addresses, first poll needs a baseline', () => {
  const r = report()
  const { streams, ...summary } = summarize(r)
  assert.deepEqual(summary, { rtt: 12, path: 'UDP · host ↔ host', jitter: 5,
    codec: 'opus', flow: false, loss: null, buffer: null })
  assert.doesNotMatch(JSON.stringify({ streams, summary }), /192\.0\.2/)
  r.delete('transport')
  assert.equal(summarize(r).rtt, null)
  assert.equal(summarize(r).path, null)
})

test('window deltas use emitted samples and expected packet count, including real zeros', () => {
  const first = summarize(report())
  const r = report({ packetsReceived: 119, packetsLost: 21,
    jitterBufferDelay: 1.5, jitterBufferEmittedCount: 75, jitter: 0 })
  r.get('pair').currentRoundTripTime = 0
  const second = summarize(r, first)
  assert.equal(second.flow, true)
  assert.equal(second.buffer, 20)
  assert.equal(second.loss, 5)
  assert.equal(second.jitter, 0)
  assert.equal(second.rtt, 0)
  const idle = summarize(r, second)
  assert.equal(idle.flow, false)
  assert.equal(idle.loss, null)
  assert.equal(idle.buffer, null)
  r.get('in').packetsReceived++
  r.get('in').jitterBufferEmittedCount++
  const flowing = summarize(r, idle)
  assert.equal(flowing.loss, 0)
  assert.equal(flowing.buffer, 0)
})

test('empty, switched, stale, reset and incomplete streams do not invent audio', () => {
  const first = summarize(report())
  for (const changes of [{ ssrc: 2, packetsReceived: 108 }, { packetsReceived: 0 },
    { packetsReceived: undefined }, { kind: 'video' }]) {
    const next = summarize(report(changes), first)
    assert.equal(next.flow, false)
    assert.equal(next.buffer, null)
    assert.equal(next.loss, null)
  }
  const r = report({ ssrc: 12, packetsReceived: 8 })
  r.set('stale', report().get('in'))
  const baseline = summarize(r, first)
  r.get('in').packetsReceived++
  r.get('in').jitterBufferDelay = NaN
  r.get('in').packetsLost = undefined
  const next = summarize(r, baseline)
  assert.equal(next.flow, true)
  assert.equal(next.buffer, null)
  assert.equal(next.loss, null)
})
