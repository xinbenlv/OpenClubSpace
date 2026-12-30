// Local receiver diagnostics. Optional reports go directly to the pinned owner.
// Never forward RTCStatsReport, ICE addresses, audio, or transcripts.
import {summarize} from './rtc-stats.mjs'

const validTime = n => Number.isSafeInteger(n) && n > 0
const finite = Number.isFinite
function ms(n) { return finite(n) && n >= 0 && n < 60000 ? Math.round(n) : null }

// Four timestamps remove time spent processing the echo at the other end.
export function clockSample(start, received, sent, end) {
  if (![start,received,sent,end].every(validTime) || sent<received || end-start>5000) return null
  const rtt=end-start-(sent-received)
  if(rtt<0) return null
  return {at:end,rtt,offset:((received-start)+(sent-end))/2}
}

export function duration(ms) {
  if(!finite(ms) || ms<0) return '—'
  const rounded=Number(ms.toPrecision(2))
  return rounded>=1000 ? (rounded/1000)+' s' : rounded+' ms'
}

export function mixTiming(frame,sync,now) {
  if (!frame || now-frame.received > 2000 || now<frame.received) return null
  const queue=ms(frame.wait)
  if (!sync || now-sync.at>5000) return {queue,transit:null,delay:null}
  const transit=frame.received-frame.at+sync.offset
  if (transit < -sync.rtt/2-5 || transit>30000) return {queue,transit:null,delay:null}
  return {queue,transit:ms(Math.max(0,transit)),delay:ms(Math.max(0,transit)+frame.wait)}
}

export function diagnostics({self,owner,send,stats,audio,refresh}) {
  const peers=new Map(), answers=new Map(), edges=new Map()
  const reports=new Map()
  let sharing=false
  let enabled=false, onStage=false, mutedSelf=true, mixer=null, timer, sampler, serial=0

  function clearVoice(p) {
    p.starts=[]
    p.heard=p.onset=p.stats=null
    p.generation++
  }
  function forget(id) {
    reports.delete(id)
    if(id===owner) sharing=false
    peers.delete(id)
    edges.delete(id)
    answers.delete(id)
  }
  function poll(id,p) {
    const now=Date.now()
    for(const [seq,start] of p.pending) if(now-start>5000) p.pending.delete(seq)
    const seq=++serial
    p.pending.set(seq,now)
    send(id,{kind:'probe',seq,edge:onStage})
    if(p.busy) return
    const gen=p.generation
    p.busy=true
    stats(id).then(report=>{
      if(!enabled || peers.get(id)!==p || p.generation!==gen || !report) return
      p.stats=summarize(report,p.stats)
      p.updated=Date.now()
    }).catch(()=>{p.stats=null}).finally(()=>{p.busy=false})
  }
  function sync(people,stage,source) {
    const muted=people.get(self)?.muted!==false
    if(mutedSelf!==muted || onStage!==stage.includes(self)) {
      for(const p of peers.values()) {p.sent=[];p.returned=null}
      edges.delete(self)
      mutedSelf=muted
    }
    if(onStage!==stage.includes(self)) edges.clear()
    onStage=stage.includes(self)
    mixer=source
    if(!enabled) return
    for(const id of peers.keys()) if(!stage.includes(id)||!people.has(id)) forget(id)
    for(const id of stage) {
      if(id===self||!people.has(id)) continue
      const muted=!onStage||people.get(id).muted
      let p=peers.get(id)
      if(!p) {
        p={pending:new Map(),clocks:[],starts:[],sent:[],generation:0,muted}
        peers.set(id,p)
        poll(id,p)
      } else if(p.muted!==muted) {
        p.muted=muted
        clearVoice(p)
        edges.delete(id)
      }
    }
  }
  function best(p,now) {
    return p?.clocks.filter(c=>now>=c.at && now-c.at<5000)
      .sort((a,b)=>a.rtt-b.rtt)[0]
  }
  function match(id,p) {
    if(!p.heard || !p.starts.length) return
    const {at,output}=p.heard
    // A second word can be in flight while a delayed first word is playing.
    while(p.starts.length && at-p.starts[0].local>5000) p.starts.shift()
    const first=p.starts[0]
    if(!first || at<first.local) return
    p.starts.shift()
    const delay=Math.round(at-first.local)+(output??0)
    p.onset={at,delay,playout:output!==null}
    p.heard=null
    send(id,{kind:'heard',at:first.remote,delay,playout:output!==null})
    refresh?.()
  }
  let firstSample=0
  function sample() {
    if(!enabled || !onStage || !peers.size || !audio.timing().running) return
    const now=Date.now()
    for (const id of [self,...peers.keys()]) {
      const p=peers.get(id)
      if(p?.muted || !audio.speaking(id)) continue
      const last=edges.get(id)??firstSample
      edges.set(id,now)
      // Only a distinct new onset after a pause can be matched.
      if (last==null || now-last<800) continue
      if(id===self) {
        for(const [to,peer] of peers) if(!mutedSelf && now-peer.request<2400) {
          peer.returned=null
          peer.sent=[now,...peer.sent.slice(0,6)]
          send(to,{kind:'edge',at:now})
        }
      } else {
        p.onset=null
        p.heard={at:now,output:ms(audio.timing().output)}
        match(id,p)
      }
    }
  }
  function receive(id,m) {
    const now=Date.now()
    if(m.kind==='readings') {
      if(self!==owner || !enabled || !Array.isArray(m.rows) || m.rows.length>10) return
      if(!m.rows.length) {reports.delete(id);return}
      if(now-(reports.get(id)?.at??0)<600) return
      const rows=[]
      for(const item of m.rows) {
        if(!item || typeof item.id!=='string' || item.id===id || (item.id!==self && !peers.has(item.id))) continue
        rows.push({id:item.id,ping:ms(item.ping),delay:ms(item.delay),onset:item.onset===true,playout:item.playout===true})
      }
      reports.set(id,{at:now,rows,mix:ms(m.mix),output:ms(m.output)})
      return
    }
    if(m.kind==='probe') {
      if(!onStage || !Number.isSafeInteger(m.seq) || now-(answers.get(id)||0)<350) return
      answers.set(id,now)
      const peer=peers.get(id)
      if(peer && m.edge===true) peer.request=now
      send(id,{kind:'echo',seq:m.seq,received:now,at:Date.now()})
      return
    }
    const p=peers.get(id)
    if(!enabled || !p || !validTime(m.at)) return
    if(m.kind==='echo') {
      const t=p.pending.get(m.seq)
      p.pending.delete(m.seq)
      const c=clockSample(t,m.received,m.at,now)
      if(!c) return
      const old=best(p,now)
      if(old && Math.abs(c.offset-old.offset)>(old.rtt+c.rtt)/2+20) {
        p.clocks=[]
        clearVoice(p)
        p.sent=[]
        p.returned=null
      }
      p.clocks=[c,...p.clocks.slice(0,4)]
    } else if(m.kind==='heard' && onStage && !mutedSelf) {
      const index=p.sent.indexOf(m.at)
      if(index<0 || now-m.at>6500 || ms(m.delay)===null || m.delay>10000) return
      p.sent.splice(index)
      p.returned={at:now,delay:ms(m.delay),playout:m.playout===true}
    } else if(m.kind==='edge' && onStage && !p.muted) {
      const clock=best(p,now)
      if(!clock || clock.rtt>500 || now-(p.lastEdge||0)<600) return
      const at=m.at-clock.offset
      if(at>now+10 || now-at>5000) return
      p.lastEdge=now
      p.onset=null
      p.starts.push({local:at,remote:m.at})
      p.starts=p.starts.slice(-7)
      match(id,p)
    }
  }
  function share(open=!sharing) {
    if(!enabled || self===owner || !peers.has(owner)) return
    sharing=open
    if(!open) send(owner,{kind:'readings',rows:[]})
    else report()
  }
  function report() {
    if(!sharing) return
    const d=snapshot()
    const rows=Array.from(d.rows,([id,r])=>({id,ping:r.rtt,delay:r.onset?r.delay:null,onset:r.onset,playout:r.playout}))
    send(owner,{kind:'readings',rows,mix:d.mix?.delay,output:d.output})
  }
  function toggle(open=!enabled) {
    if(enabled===open) return
    if(!open && sharing) share(false)
    enabled=open
    if(open) {
      firstSample=Date.now()
      timer=setInterval(()=>{for(const [id,p] of peers) poll(id,p);report()},1000)
      sampler=setInterval(sample,20)
    } else {
      clearInterval(timer);clearInterval(sampler)
      peers.clear();edges.clear();reports.clear();sharing=false
    }
  }
  function snapshot() {
    if(!enabled) return null
    const now=Date.now()
    const {output,frame,running}=audio.timing()
    const rows=new Map()
    for (const [id,p] of peers) {
      const s=now-p.updated<2500?p.stats:null
      const latest=p.clocks[0]
      const ping=latest && now-latest.at<2500 ? latest.rtt : null
      const rtt=s?.rtt??ping
      const valid=onStage&&!p.muted&&running
      const buffer=valid&&s?.flow?ms(s.buffer):null
      const fresh=v=>v && now>=v.at && now-v.at<10000 && best(p,now)
      const onset=valid&&fresh(p.onset)?p.onset:null
      const back=onStage&&!mutedSelf&&fresh(p.returned)?p.returned:null
      const estimate=finite(buffer)&&finite(rtt)?ms(rtt/2+buffer):null
      rows.set(id,{rtt:ms(ping??rtt),ice:ms(s?.rtt),buffer,delay:onset?.delay??estimate,onset:!!onset,playout:onset?.playout??false,
        back,paired:now-p.request<2500,active:onset && (now-onset.at<2500 || now-edges.get(id)<250),
        jitter:valid&&s?.flow?ms(s.jitter):null,loss:valid&&s?.flow?s.loss:null,
        path:s?.path,codec:valid?s?.codec:null})
    }
    const mix=!onStage && running && frame?.source.startsWith(mixer+'.')
      ? mixTiming(frame,best(peers.get(mixer),now),now) : null
    for(const [id,r] of reports) if(now-r.at>3500) reports.delete(id)
    return {rows,output:ms(output),mix,running,reports,sharing,canShare:peers.has(owner)}
  }
  return {sync,receive,forget,snapshot,toggle,share,close:()=>toggle(false)}
}
