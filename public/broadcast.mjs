import { sign,verify } from './control.mjs'
import { createScore } from './score.mjs'

const bytes = () => crypto.randomUUID()
const frameText = (room,f) => JSON.stringify(['earshot/mix/1',room,f.source,f.seq,f.at,f.leads,f.voice])
// Optional negative hint for a peer who switched from stage to audience while
// a mix was in flight. A relay can suppress its own copy, never authorize it,
// consume another copy's sequence slot or change the signed frame format.
const tag = id => id.slice(-12)
const includesSpeaker = (frame,id) => Array.isArray(frame.omit) && frame.omit.includes(tag(id))

export function broadcast({me,room,audio,send,people}) {
  const self=me.id, ack=new Map(), streams=new Map(), retired=new Map()
  const ledger=createScore({room,self,sign:text=>sign(me,text),verify,branchOf:id=>people.get(id)?.branch})
  let mixer, live=false, stream, seq=0, listeners=[], leads=[], nextElection=0, played=0
  let listening=false, closed=false, routeId=0, captureId=0, speakers=[]
  function forward(id,f) {
    if (id===self || !listeners.includes(id) || includesSpeaker(f,id)) return
    if(send(id,f,true)) ledger.sent({source:f.source,seq:f.seq,to:id})
  }
  function elect() {
    const candidates=listeners.filter(id=>people.get(id)?.relay)
    // Use limited witness credit only as a tiebreaker. Rotate a trial slot.
    const candidatesByScore=candidates.sort((a,b)=>ledger.value(b)-ledger.value(a))
    if (candidates.length>2 && Math.floor(Date.now()/12000)%3===0) {
      const i=1+Math.floor(Math.random()*(candidates.length-1))
      ;[candidatesByScore[1],candidatesByScore[i]]=[candidatesByScore[i],candidatesByScore[1]]
    }
    leads=candidatesByScore.slice(0,2)
    nextElection=Date.now()+12000
  }
  async function emit(voice) {
    if (!live || !listeners.length) return
    if (nextElection<Date.now()) elect()
    const f={kind:'mix',source:stream,seq:seq++,at:Date.now(),leads,voice}
    if (speakers.length>1) f.omit=speakers.filter(id=>id!==self).map(tag)
    const generation=captureId
    const audience=listeners.filter(id=>!f.leads.includes(id))
    f.sig=await sign(me,frameText(room,f))
    if (!live || generation!==captureId) return
    for (const id of f.leads) forward(id,f)
    if (!f.leads.length) {
      for (const id of audience) forward(id,f)
      return
    }
    // A single volunteer gets a delayed duplicate from the origin as backup.
    // With two volunteers, use both, keeping origin fallback for missing reports.
    setTimeout(()=>{
      if (!live || generation!==captureId) return
      for (const id of audience) if (listeners.includes(id) &&
        (f.leads.length<2 || !(Date.now()-ack.get(id)<4500))) forward(id,f)
    },120)
  }
  function route(origin,stage) {
    if (closed) return
    const prev=listeners
    listeners=[...people.keys()].filter(id=>!stage.includes(id)&&id!==self)
    const capture=origin===self && stage.includes(self) && listeners.length>0
    const receive=!!origin && origin!==self && !stage.includes(self)
    if (mixer!==origin || receive!==listening) {
      routeId++
      audio.reset()
      played=0
      ack.clear()
      mixer=origin
      listening=receive
    }
    // A partial encoder block may contain the last words of a departing
    // speaker. Discard it before that person can receive their own mix.
    const departed=speakers.some(id=>!stage.includes(id))
    speakers=[...stage]
    if (capture!==live || (capture && departed)) {
      const generation=++captureId
      if (live) audio.capture(null)
      if (capture!==live) {
        stream=capture ? self+'.'+bytes() : null
        seq=0
      }
      live=capture
      if (live) audio.capture(voice=>generation===captureId && emit(voice))
    }
    if (live && (prev.join()!==listeners.join() || leads.some(id=>!people.get(id)?.relay) ||
        (leads.length<2 && listeners.some(id=>people.get(id)?.relay && !leads.includes(id))))) elect()
  }
  // Each mixer owns one current stream. Keep its replay window across
  // handoffs, including A -> B -> A, and retire superseded stream IDs.
  function firstCopy(origin,f,now) {
    let state=streams.get(origin)
    if (state?.source!==f.source) {
      if (retired.has(f.source)) return false
      // Compare timestamps only within one origin. After a long outage a
      // restarted mixer may have corrected its wall clock backwards.
      if (state && f.at<state.at && now-state.received<2000) return false
      if (state) retired.set(state.source,now)
      for (const [id,time] of retired) if (now-time>60000) retired.delete(id)
      for (const [id,item] of streams) if (now-item.received>60000) streams.delete(id)
      state={source:f.source,high:-1,seen:new Set(),at:f.at}
      streams.set(origin,state)
    }
    if (state.seen.has(f.seq) || f.seq<state.high-8) return false
    state.high=Math.max(state.high,f.seq)
    state.at=Math.max(state.at,f.at)
    state.received=now
    state.seen.add(f.seq)
    for (const seq of state.seen) if (seq<state.high-8) state.seen.delete(seq)
    return true
  }
  async function hear(id,f,stage) {
    const origin=mixer, route=routeId, peer=people.get(id), audience=listeners
    if (!listening || !peer || id===self || stage.includes(self) || f?.kind!=='mix' || typeof f.source!=='string' ||
      !f.source.startsWith(origin+'.') || f.source.length!==124 || !Number.isSafeInteger(f.seq) ||
      f.seq<0 || !Number.isSafeInteger(f.at) || Math.abs(Date.now()-f.at)>30000 ||
      typeof f.voice!=='string' || f.voice.length!==2136 || !Array.isArray(f.leads) || f.leads.length>2 ||
      !f.leads.every(x=>typeof x==='string' && x.length===87) ||
      (id!==origin && !f.leads.includes(id)) || includesSpeaker(f,self)) return
    const known=streams.get(origin)
    if (retired.has(f.source) || (known?.source===f.source &&
        (known.seen.has(f.seq) || f.seq<known.high-8))) return
    if (!await verify(origin,frameText(room,f),f.sig)) return
    // Verification yields. The listener may have taken the stage, or a
    // better copy may already have arrived over a different connection.
    const now=Date.now()
    if (route!==routeId || people.get(id)!==peer || Math.abs(now-f.at)>30000 || !firstCopy(origin,f,now)) return
    if (people.get(self).relay && f.leads.includes(self) && id===origin)
      for (const to of audience) if (!f.leads.includes(to)) forward(to,f)
    if (audio.packet(f.source,f.seq,f.voice,f.at)) {
      played=Date.now()
      ledger.heard({source:f.source,seq:f.seq,via:id,deadline:played+300})
    }
  }
  async function receipt(id,r) {
    if (!await ledger.accept(r,id)) return
    if (r.via===self && mixer && mixer!==self && mixer!==id) send(mixer,r)
    if (live && r.source===stream && r.via===id && leads.includes(id) &&
        r.seqs.some(n=>n>=seq-28)) ack.set(r.by,Date.now())
  }
  const tick=setInterval(async()=>{
    for (const r of await ledger.flush()) send(r.via,r)
  },2100)
  return {route,hear,receipt,value:ledger.value,recent:()=>Date.now()-played<2000,
    close(){
      clearInterval(tick)
      closed=true
      listening=live=false
      routeId++
      captureId++
      audio.capture(null)
      audio.reset()
    }}
}
