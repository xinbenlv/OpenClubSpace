import { lobby } from './lobby.mjs'
import { sign, verify } from './control.mjs'
import { validate, branch } from './ticket.mjs'

const fingerprint = desc => desc.sdp.match(/^a=fingerprint:(.+)$/m)?.[1]
const iceServers = [
  {urls:'stun:stun.cloudflare.com:3478'},
  {urls:'stun:stun.l.google.com:19302'}
]

// The WebSocket is only for discovery and negotiation. Admit media after a
// mutual proof of both DTLS fingerprints, room secret and signing identity.
export function mesh({ticket, me, ready, dropped, message, track, status, fatal, dataOnly=false}) {
  const {room, n} = ticket
  const peers = new Map(), members = new Set(), queues = new Map()
  let ws, stopped = false, online = false, delay = 800, alive, reconnect
  function tell(o) {
    if (ws?.readyState === 1) ws.send(JSON.stringify(o))
  }
  const signal = (to,data) => tell({t:'rtc',to,data})
  function send(id,obj,voice=false) {
    const p = peers.get(id)
    const channel = voice ? p?.voice : p?.events
    if (!p?.auth || channel?.readyState !== 'open' || channel.bufferedAmount > (voice ? 32768 : 256000)) return false
    try { channel.send(JSON.stringify(obj)); return true } catch { return false }
  }
  function closePeer(id) {
    const p = peers.get(id)
    if (!p) return
    peers.delete(id)
    p.pc.close()
    if (p.auth) dropped(id)
  }
  function bind(p,local) {
    const a = fingerprint(p.pc.localDescription), b = fingerprint(p.pc.remoteDescription)
    if (!a || !b) throw Error('DTLS')
    return JSON.stringify(['earshot/connect/1',room,n,...(local?[me.id,p.id,a,b]:[p.id,me.id,b,a])])
  }
  function attach(p) {
    const {pc,id,events,voice} = p
    const current = () => peers.get(id) === p
    const reject = () => { if (current()) closePeer(id) }
    const advance = () => {
      if (!current() || !p.remoteProof || !p.localProof || p.introduced) return
      p.introduced = true
      events.send(JSON.stringify(ticket===lobby ? {kind:'lobby'} : {kind:'ticket',ticket}))
    }
    events.onopen = async () => {
      try {
        const sig = await sign(me,bind(p,true))
        if (!current()) return
        events.send(JSON.stringify({kind:'proof',sig}))
        p.localProof = true
        advance()
      } catch { reject() }
    }
    async function receive(raw) {
      if (!current()) return
      const data = JSON.parse(raw)
      if (!p.remoteProof) {
        if (data.kind !== 'proof' || !await verify(id,bind(p,false),data.sig)) return reject()
        p.remoteProof = true
        advance()
      } else if (!p.auth) {
        const t = data.ticket
        if (ticket===lobby) {
          if(data.kind!=='lobby') return reject()
        } else if (data.kind !== 'ticket' || t?.room !== room || t.owner !== ticket.owner || !await validate(t)) return reject()
        if (!current()) return
        p.auth = true
        ready(id, ticket===lobby ? id : branch(t))
        if (p.audio) track(id,p.audio)
      } else await message(id,data,false)
    }
    let chain = Promise.resolve(), waiting = 0
    function budget(raw,vl) {
      if (!current() || typeof raw !== 'string' || raw.length > (vl?4096:18000)) return false
      const now = performance.now()
      if (now - p.tick > 1000) { p.tick=now; p.count=0; p.bytes=0 }
      p.bytes += raw.length
      return ++p.count <= 80 && p.bytes <= 256000
    }
    events.onmessage = ({data}) => {
      if (!budget(data,false) || waiting > 40) return reject()
      waiting++
      chain = chain.then(()=>receive(data)).catch(reject).finally(()=>waiting--)
    }
    voice.onmessage = ({data}) => {
      if (!p.auth || !budget(data,true)) return
      try { message(id,JSON.parse(data),true).catch(()=>{}) } catch {}
    }
    events.onclose = reject
    pc.onicecandidate = e => {
      if (!current() || !e.candidate) return
      if (p.described) signal(id,{ice:e.candidate.toJSON()})
      else p.candidates.push(e.candidate.toJSON())
    }
    pc.ontrack = e => {
      if (!current() || e.track.kind !== 'audio') return
      p.audio = e.track
      if (p.auth) track(id,e.track)
    }
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') reject()
      p.stale = pc.connectionState === 'disconnected' ? performance.now() : null
    }
  }
  async function open(id,offer) {
    closePeer(id)
    const pc = new RTCPeerConnection({iceServers, bundlePolicy:'max-bundle'})
    const p = {pc,id, started:performance.now(), candidates:[], tick:0, count:0, bytes:0,
      events:pc.createDataChannel('events',{negotiated:true,id:0}),
      voice:pc.createDataChannel('voice',{negotiated:true,id:1,ordered:false,maxRetransmits:0})}
    peers.set(id,p)
    attach(p)
    if (offer) await pc.setRemoteDescription(offer)
    if (!dataOnly) {
      const trans = offer ? pc.getTransceivers().find(t=>t.receiver.track.kind==='audio') :
        pc.addTransceiver('audio',{direction:'sendrecv'})
      trans.direction = 'sendrecv'
      p.sender = trans.sender
    }
    await pc.setLocalDescription(offer ? await pc.createAnswer() : await pc.createOffer())
    if (peers.get(id) !== p) return
    signal(id,{sdp:pc.localDescription.toJSON()})
    p.described = true
    for (const ice of p.candidates) signal(id,{ice})
    p.candidates.length = 0
  }
  function negotiate(id,data={}) {
    if (stopped || !members.has(id)) return
    const job = (queues.get(id) || Promise.resolve()).then(async()=>{
      if (stopped || !members.has(id)) return
      const p = peers.get(id)
      if (data.sdp?.type==='offer' && me.id > id) return open(id,data.sdp)
      if (data.sdp?.type==='answer' && p?.pc.signalingState==='have-local-offer')
        return p.pc.setRemoteDescription(data.sdp)
      if (data.ice && p) return p.pc.addIceCandidate(data.ice).catch(()=>{})
      if (me.id < id && !data.sdp && !('ice' in data) && (!p || (data.retry && performance.now()-p.started>5000)))
        await open(id)
    }).catch(()=>closePeer(id))
    queues.set(id,job)
    job.finally(()=>{ if (queues.get(id)===job) queues.delete(id) })
  }
  function remove(id) {
    members.delete(id)
    closePeer(id)
    status(online,[...members])
  }
  function connect() {
    if (stopped) return
    const s = ws = new WebSocket(location.origin.replace(/^http/,'ws')+'/signal')
    alive = Date.now()
    s.onmessage = async e => {
      if (stopped || ws!==s) return
      alive = Date.now()
      const m = JSON.parse(e.data)
      if (m.t==='challenge') {
        const sig=await sign(me,JSON.stringify(['join',m.nonce,room,me.id]))
        if (ws===s) tell({t:'join',room,id:me.id,sig})
      } else if (m.t==='ready') {
        online=true
        delay=800
        for (const id of members) if (!m.peers.includes(id)) remove(id)
        for (const id of m.peers) { members.add(id);negotiate(id) }
        status(true,[...members])
      } else if (m.t==='add') {
        members.add(m.id)
        negotiate(m.id)
        status(true,[...members])
      } else if (m.t==='del') remove(m.id)
      else if (m.t==='rtc') negotiate(m.from,m.data)
    }
    s.onclose = e => {
      if (stopped || ws!==s) return
      if (e.code===4001 || e.code===4002) return fatal(e.code===4001?'duplicate':'roomFull')
      online=false
      status(false,[...members])
      reconnect=setTimeout(connect,delay+Math.random()*400)
      delay=Math.min(delay*1.7,12000)
    }
  }
  const heartbeat=setInterval(()=>{
    if (Date.now()-alive>30000) ws?.close()
    if (!online) return
    tell({t:'ping'})
    for (const id of members) {
      const p=peers.get(id)
      if (p && ((!p.auth && performance.now()-p.started>16000) || (p.stale && performance.now()-p.stale>5000))) closePeer(id)
      if (!peers.has(id)) me.id<id ? negotiate(id) : signal(id,{retry:true})
    }
  },5000)
  function publish(id,microphone) {
    const p=peers.get(id)
    if (!p?.auth || p.wanted===microphone) return
    p.wanted=microphone
    p.sender.replaceTrack(microphone).catch(()=>{ if (peers.get(id)===p) closePeer(id) })
  }
  function close() {
    stopped=true
    clearTimeout(reconnect)
    clearInterval(heartbeat)
    ws?.close()
    for (const id of peers.keys()) closePeer(id)
  }
  connect()
  async function stats(id) {
    const p=peers.get(id)
    if (!p?.auth || p.pc.connectionState!=='connected') return null
    return p.pc.getStats()
  }
  return {send,publish,close,stats}
}
