// Only scalar counters survive a sample. Never retain candidate or report objects.
const finite = n => Number.isFinite(n) ? n : null
const counter = n => n >= 0 ? finite(n) : null
const ms = n => counter(n) === null ? null : finite(n * 1000)
const delta = (now, last) => Number.isFinite(now) && Number.isFinite(last) ? finite(now - last) : null
const types = new Set(['host', 'srflx', 'prflx', 'relay'])

function network(report, transport) {
  const pair = report.get(transport?.selectedCandidatePairId)
  if (pair?.type !== 'candidate-pair') return { rtt: null, path: null }
  const local = report.get(pair.localCandidateId)
  const remote = report.get(pair.remoteCandidateId)
  const protocol = (local?.protocol || remote?.protocol)?.toUpperCase()
  const path = ['UDP', 'TCP'].includes(protocol) &&
    types.has(local?.candidateType) && types.has(remote?.candidateType)
    ? `${protocol} · ${local.candidateType} ↔ ${remote.candidateType}` : null
  return { rtt: ms(pair.currentRoundTripTime), path }
}

export function summarize(report, previous) {
  let transport, audio, current, prior
  const streams = []
  for (const item of report.values()) {
    if (item.type === 'transport' && item.selectedCandidatePairId) transport ??= item
    if (item.type !== 'inbound-rtp' || (item.kind ?? item.mediaType) !== 'audio') continue
    const sample = {
      ssrc: counter(item.ssrc), received: counter(item.packetsReceived),
      lost: finite(item.packetsLost), delay: counter(item.jitterBufferDelay),
      emitted: counter(item.jitterBufferEmittedCount)
    }
    streams.push(sample)
    const last = sample.ssrc === null ? null : previous?.streams?.find(s => s.ssrc === sample.ssrc)
    // A replaced track may still have a stale inbound row in the report.
    if (!audio || delta(sample.received, last?.received) > 0 ||
        (!last && sample.received > 0 && !(delta(current.received, prior?.received) > 0))) {
      audio = item
      current = sample
      prior = last
    }
  }
  if (audio?.transportId) transport = report.get(audio.transportId)
  const received = delta(current?.received, prior?.received)
  const same = received !== null && received >= 0
  const lost = delta(current?.lost, prior?.lost)
  const emitted = delta(current?.emitted, prior?.emitted)
  const delay = delta(current?.delay, prior?.delay)
  // Late arrivals can lower the cumulative loss count. Never display negative loss.
  const missing = lost === null ? null : Math.max(0, lost)
  const codec = report.get(audio?.codecId)?.mimeType?.match(/^audio\/([a-z0-9_-]{1,32})$/i)?.[1] ?? null
  return {
    ...network(report, transport),
    buffer: same && emitted > 0 && delay !== null ? ms(delay / emitted) : null,
    jitter: ms(audio?.jitter),
    loss: same && missing !== null && received + missing > 0
      ? finite(missing / (received + missing) * 100) : null,
    codec, flow: same && received > 0, streams
  }
}
