import { sign,verify } from './control.mjs'
import { createScore } from './score.mjs'

const bytes = () => crypto.randomUUID()
const frameText = (room,f) => JSON.stringify(['earshot/mix/1',room,f.source,f.seq,f.at,f.leads,f.voice])
export function broadcast({me,room,audio,send,people}) {
  const self=me.id, seen=new Set(), ack=new Map(), last=new Map()
  const ledger=createScore({room,self,sign:text=>sign(me,text),verify,branchOf:id=>people.get(id)?.branch})
  let mixer, live=false, stream, seq=0, listeners=[], leads=[], nextElection=0, played=0
  function forward(id,f) {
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
    f.sig=await sign(me,frameText(room,f))
    if (!live || f.source!==stream) return
    const audience=listeners.filter(id=>!f.leads.includes(id))
    for (const id of f.leads) forward(id,f)
    if (!f.leads.length) {
      for (const id of audience) forward(id,f)
      return
    }
    // A single volunteer gets a delayed duplicate from the origin as backup.
    // With two volunteers, use both, keeping origin fallback for missing reports.
    setTimeout(()=>{
      if (!live || stream!==f.source) return
      for (const id of audience) if (listeners.includes(id) &&
        (f.leads.length<2 || !(Date.now()-ack.get(id)<4500))) forward(id,f)
    },120)
  }
  function route(origin,stage) {
    const prev=listeners
    listeners=[...people.keys()].filter(id=>!stage.includes(id)&&id!==self)
    const capture=origin===self && listeners.length>0
    if (mixer!==origin) {
      seen.clear(); audio.reset(); played=0; ack.clear(); last.clear()
      mixer=origin
    }
    if (capture!==live) {
      live=capture
      stream=live ? self+'.'+bytes() : null
      seq=0
      audio.capture(live ? emit : null)
    }
    if (live && (prev.join()!==listeners.join() || leads.some(id=>!people.get(id)?.relay) ||
        (leads.length<2 && listeners.some(id=>people.get(id)?.relay && !leads.includes(id))))) elect()
  }
  async function hear(id,f,stage) {
    const origin=mixer
    if (!origin || stage.includes(self) || f?.kind!=='mix' || typeof f.source!=='string' ||
      !f.source.startsWith(origin+'.') || f.source.length!==124 || !Number.isSafeInteger(f.seq) ||
      f.seq<0 || !Number.isSafeInteger(f.at) || Math.abs(Date.now()-f.at)>30000 ||
      typeof f.voice!=='string' || f.voice.length!==2136 || !Array.isArray(f.leads) || f.leads.length>2 ||
      !f.leads.every(x=>typeof x==='string' && x.length===87) ||
      (id!==origin && !f.leads.includes(id))) return
    const key=f.source+'/'+f.seq
    if (seen.has(key) || !await verify(origin,frameText(room,f),f.sig) || mixer!==origin || seen.has(key)) return
    const high=last.get(f.source)??-1
    if (f.seq<high-8 || last.size>=16 && !last.has(f.source)) return
    last.set(f.source,Math.max(high,f.seq))
    seen.add(key)
    if (seen.size>512) seen.delete(seen.values().next().value)
    if (people.get(self).relay && f.leads.includes(self) && id===origin)
      for (const to of listeners) if (!f.leads.includes(to)) forward(to,f)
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
    close(){clearInterval(tick);live=false;audio.capture(null)}}
}
