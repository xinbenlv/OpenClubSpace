// Per-room, in-memory forwarding evidence. The transport authenticates peer IDs
// and validates the source, stream generation, sequence and playout deadline.
const id = s => typeof s === 'string' && s.length > 0 && s.length <= 256 && !/[\u0000-\u001f]/.test(s);
const seqNo = n => Number.isSafeInteger(n) && n >= 0;
const key = (...args) => JSON.stringify(args);
const BATCH = 128, WINDOW = 2000, MAX_AGE = 30000, HALF_LIFE = 90000;
const payload = r => key('earshot/receipt/1', r.room, r.by, r.via, r.source, r.at, r.seqs);
const validSig = sig => typeof sig === 'string' && sig.length > 0 && sig.length <= 1024;
const decay = (entry, time) => entry ? entry.points * 2 ** (-Math.max(0, time-entry.at)/HALF_LIFE) : 0;

export function createScore({room, self, sign, verify, branchOf = () => null, now = Date.now}) {
  if (!id(room) || !id(self) || ![sign,verify,branchOf,now].every(f => typeof f === 'function'))
    throw new TypeError('Invalid receipt configuration');

  const frames = new Map(), pending = new Map(), peers = new Map(), rates = new Map();
  let flushing = false, lastFlush = -Infinity, tick = -1, checks = 0, inFlight = 0;

  function recent(time) {
    for (const [k,frame] of frames) {
      if (time - frame.at < 60000) break;
      frames.delete(k);
    }
  }

  function frameFor(source, seq, time) {
    recent(time);
    const k = key(source, seq);
    if (!frames.has(k) && frames.size < 8192)
      frames.set(k, {at:time, via:null, sent:new Set(), paid:new Set()});
    return frames.get(k);
  }

  // One unit per peer/witness per local two-second window, irrespective of bitrate.
  function credit(peer, witness, time) {
    if (!peers.has(peer)) {
      if (peers.size >= 256) {
        for (const [k,p] of peers) if (time - p.last >= HALF_LIFE*6) peers.delete(k);
        if (peers.size >= 256) return;
      }
      peers.set(peer, {last:time, evidence:new Map()});
    }
    const p = peers.get(peer), old = p.evidence.get(witness);
    if (old && Math.floor(old.at/WINDOW) >= Math.floor(time/WINDOW)) return;
    if (witness !== self && !old && p.evidence.size >= 64) {
      for (const [k,e] of p.evidence) if (decay(e,time)<0.05) p.evidence.delete(k);
      if (p.evidence.size >= 64) return;
    }
    p.last = time;
    p.evidence.set(witness, {at:time, points:Math.min(8,decay(old,time)+1)});
  }

  function heard({source, seq, via, deadline}) {
    const time = now();
    if (!id(source) || !seqNo(seq) || !id(via) || via === self ||
        !Number.isFinite(deadline) || time > deadline) return false;
    const frame = frameFor(source,seq,time);
    if (!frame || frame.via) return false;
    frame.via = via;
    credit(via,self,time);
    const k = key(via,source);
    if (!pending.has(k) && pending.size < 32)
      pending.set(k, {via, source, at:time, seqs:[]});
    const batch = pending.get(k);
    if (batch && batch.seqs.length < BATCH) batch.seqs.push(seq);
    return true;
  }

  function sent({source,seq,to}) {
    if (!id(source) || !seqNo(seq) || !id(to) || to === self) return false;
    const frame = frameFor(source,seq,now());
    if (!frame || frame.sent.size >= 64 || frame.sent.has(to)) return false;
    frame.sent.add(to);
    return true;
  }

  async function flush() {
    const time = now();
    if (flushing || time-lastFlush < WINDOW || !pending.size) return [];
    lastFlush = time;
    flushing = true;
    const queue = [...pending.values()], signed = [];
    pending.clear();
    try {
      for (const batch of queue) {
        if (now()-batch.at > MAX_AGE) continue;
        const receipt = {kind:'receipt', room, by:self, ...batch};
        try {
          const sig = await sign(payload(receipt));
          if (validSig(sig)) signed.push({...receipt,sig});
        } catch {
          // Receipts are best effort. A signer outage must not block playout.
        }
      }
    } finally {
      flushing = false;
    }
    return signed;
  }

  function eligible(frame, by, via) {
    return frame && !frame.paid.has(by) && frame.paid.size < 64 &&
      (via === self ? frame.sent.has(by) : frame.via || frame.sent.size);
  }

  async function accept(r, from) {
    if (!r || r.kind !== 'receipt' || r.room !== room || !id(r.by) || !id(r.via) ||
        r.by === self || r.by === r.via || (from !== r.by && from !== r.via) ||
        !id(r.source) || !seqNo(r.at) || !validSig(r.sig) || !Array.isArray(r.seqs) ||
        !r.seqs.length || r.seqs.length > BATCH || !r.seqs.every(seqNo) ||
        new Set(r.seqs).size !== r.seqs.length) return false;
    const {by,via,source,at,sig} = r, seqs = [...r.seqs], time = now();
    if (at < time-MAX_AGE || at > time+10000) return false;
    recent(time);
    const keys = seqs.map(n=>key(source,n));
    if (!keys.some(k=>eligible(frames.get(k),by,via))) return false;
    // Bound work before invoking the caller's asynchronous authenticator.
    const epoch = Math.floor(time/1000);
    if (tick !== epoch) { tick = epoch; rates.clear(); checks = 0; }
    if (checks >= 64 || inFlight >= 32 || (rates.get(from) || 0) >= 8) return false;
    rates.set(from,(rates.get(from) || 0)+1);
    checks++;
    inFlight++;
    try {
      if (await verify(by,payload({room,by,via,source,at,seqs}),sig) !== true) return false;
    } catch {
      return false;
    } finally {
      inFlight--;
    }
    const end = now();
    if (end-at > MAX_AGE || at-end > 10000) return false;
    recent(end);
    // Recheck after await. Two concurrent copies may have raced to verify.
    let fresh = false;
    for (const k of keys) {
      const f = frames.get(k);
      if (!eligible(f,by,via)) continue;
      f.paid.add(by);
      fresh = true;
    }
    if (fresh) credit(via,by,end);
    return fresh;
  }

  function stats(peer) {
    const time = now(), evidence = peers.get(peer)?.evidence;
    const direct = decay(evidence?.get(self),time);
    const branches = new Map();
    let witnesses = 0;
    const own = branchOf(peer);
    for (const [who,entry] of evidence || []) {
      if (who === self) continue;
      const points = decay(entry,time);
      if (points < 0.05) continue;
      witnesses++;
      const branch = branchOf(who);
      if (!id(own) || !id(branch) || branch === own) continue;
      branches.set(branch,Math.max(branches.get(branch) || 0,points));
    }
    const strongest = [...branches.values()].sort((a,b)=>b-a).slice(0,3);
    const value = 0.85*direct/8 + 0.15*strongest.reduce((a,b)=>a+b,0)/24;
    return {direct, witnesses, branches:branches.size, value};
  }

  return {heard,sent,flush,accept,stats,value:peer=>stats(peer).value};
}
