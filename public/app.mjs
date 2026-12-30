import { lobby, lobbyState } from './lobby.mjs'
import { diagnostics } from './diagnostics.mjs'
import { t } from './i18n.mjs'
import { setup, welcome, render, toast } from './ui.mjs'
import { createIdentity, createControl } from './control.mjs'
import { issue, validate, extend, branch } from './ticket.mjs'
import { createAudio } from './audio.mjs'
import { mesh } from './mesh.mjs'
import { broadcast } from './broadcast.mjs'

function url(ticket) {
  if(ticket===lobby) return location.origin+'/#lobby'
  const bytes=new TextEncoder().encode(JSON.stringify(ticket))
  return location.origin+'/#'+btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
}
async function readLink() {
  if (!location.hash) return null
  if (location.hash==='#lobby') return lobby
  try {
    const hash=location.hash.slice(1)
    if (hash.length>3520) throw Error()
    const bytes=Uint8Array.from(atob(hash.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
    const ticket=JSON.parse(new TextDecoder().decode(bytes))
    if (await validate(ticket)) return ticket
  } catch {}
  throw Error('badLink')
}

function read(key,otherwise) {
  try {return JSON.parse(localStorage.getItem('earshot.'+key))??otherwise} catch {return otherwise}
}
function save(key,obj) {
  try {localStorage.setItem('earshot.'+key,JSON.stringify(obj))} catch {}
}
async function identity() {
  // A non-exportable WebCrypto key survives reloads in the same browser profile.
  const fresh=await createIdentity()
  try {
    return await new Promise((resolve,reject)=>{
      const request=indexedDB.open('earshot',1)
      request.onerror=request.onblocked=reject
      request.onupgradeneeded=()=>request.result.createObjectStore('identity')
      request.onsuccess=()=>{
        const db=request.result
        const tx=db.transaction('identity','readwrite')
        const store=tx.objectStore('identity')
        const get=store.get('me')
        get.onsuccess=()=>{ if(!get.result) store.put(fresh,'me') }
        tx.oncomplete=()=>{db.close();resolve(get.result||fresh)}
        tx.onabort=tx.onerror=()=>{db.close();reject()}
      }
    })
  } catch {
    toast('noStorage')
    return fresh
  }
}

let current, invite
const preferences=read('profile',{})
async function entry(error) {
  invite=null
  try { invite=await readLink() } catch(e) {error=e.message}
  welcome({...preferences,invite:!!invite,publicRoom:invite===lobby,title:invite?.title,error})
}
function quit(error,clear=true) {
  const previous=current
  current=null
  previous?.dispose()
  if (clear) history.replaceState(null,'','/')
  entry(error)
}
async function enter({name,title,avatar,publicRoom}) {
  let audio
  try {
    if(!window.isSecureContext || !window.RTCPeerConnection || !crypto.subtle)
      throw Error('unsupported')
    audio=createAudio()
    // Keep the public identity separate from signed invitations and follows.
    const me=publicRoom ? await createIdentity() : await identity()
    const ticket=publicRoom ? lobby : invite||await issue(me,title)
    if(!publicRoom) {
      Object.assign(preferences,{name,avatar})
      save('profile',preferences)
    }
    history.replaceState(null,'',url(ticket))
    current=await join(me,ticket,audio,name,avatar)
  } catch(e) {
    audio?.close()
    entry(['unsupported','invalidTitle'].includes(e.message)?e.message:'joinFailed')
  }
}
async function join(me,ticket,audio,name,avatar) {
  const {owner,room,title}=ticket, self=me.id
  const publicRoom=ticket===lobby
  const roles=publicRoom ? null : createControl({me,room,owner})
  const ignored=new Set()
  const cache='roles.'+room
  if(roles) await roles.merge(read(cache,[]))
  const following=new Set(publicRoom?[]:read('following',[]))
  const mine={name,avatar,raised:false,muted:true,relay:false,branch:publicRoom?self:branch(ticket)}
  const people=new Map([[self,mine]])
  const tracks=new Map()
  let roster=[], online=false, closed=false, mic=null, requesting=false, shareUrl, syncedAt=Date.now()
  const state=ids=>publicRoom ? lobbyState(ids) : roles.state(ids)
  let info=state(people.keys()), mixer, active=false, transport, mix, since=Date.now()
  function prepare() {
    extend(me,ticket).then(child=>{shareUrl=url(child)}).catch(()=>{})
  }
  if(!publicRoom) prepare()
  async function share() {
    const link=shareUrl||url(ticket)
    if (shareUrl) { shareUrl=null;prepare() }
    try {
      if (navigator.share && matchMedia('(pointer:coarse)').matches) {
        await navigator.share({title:'OpenClubSpace · '+(publicRoom?t('lobby'):title),url:link})
      } else {
        await navigator.clipboard.writeText(link)
        toast('copied')
      }
    } catch(e) {
      if (e.name!=='AbortError') window.prompt(t('copyLink'),link)
    }
  }
  const send=(id,data,voice)=>transport.send(id,data,voice)
  const debug=diagnostics({self,owner,send,audio,refresh:paint,stats:id=>transport.stats(id)})
  const each=fn=>{for(const id of people.keys()) if (id!==self) fn(id)}
  const all=data=>each(id=>send(id,data))
  function profile() {
    // Only reveal follows of room participants, and only while on stage.
    const follows=active ? roster.filter(id=>following.has(id)) : []
    return {kind:'profile',name,avatar,muted:!mic,raised:mine.raised,relay:mine.relay,follows}
  }
  function update() { all(profile()) }
  function logTo(id) {
    const history=roles.snapshot()
    for (let i=0;i<history.length;i+=16) send(id,{kind:'roles',events:history.slice(i,i+16)})
  }
  function ready(id,branch) {
    if (closed) return
    people.set(id,{name:null,avatar:8,muted:true,branch})
    if(roles) logTo(id)
    route()
    update()
  }
  function dropped(id) {
    if (closed) return
    debug.forget(id)
    people.delete(id)
    ignored.delete(id)
    tracks.delete(id)
    audio.input(id,null)
    route()
  }
  async function message(id,m,voice) {
    const p=people.get(id)
    if (!p || !m || closed) return
    if (voice) return mix.hear(id,m,info.stage)
    if (['probe','echo','edge','heard','readings'].includes(m.kind)) return debug.receive(id,m)
    if (m.kind==='profile' && typeof m.name==='string' && m.name.length<=16 &&
        Number.isInteger(m.avatar) && m.avatar>=0 && m.avatar<28) {
      const follows=Array.isArray(m.follows) ? m.follows.slice(0,16).filter(x=>typeof x==='string'&&x.length===87) : []
      Object.assign(p,{name:m.name.replace(/[\p{Cc}\p{Cf}]/gu,'').trim(),avatar:m.avatar,
        muted:m.muted!==false,raised:m.raised===true,relay:m.relay===true,follows})
      route()
    } else if (roles && m.kind==='roles' && Array.isArray(m.events) && m.events.length<=16) {
      if (await roles.merge(m.events) && !closed) {
        save(cache,roles.snapshot())
        route()
      }
    } else if (m.kind==='receipt') await mix.receipt(id,m)
    else if (m.kind==='activity' && info.stage.includes(id)) p.activeUntil=Date.now()+600
    else if (roles && m.kind==='check' && m.size<roles.snapshot().length) logTo(id)
  }
  function mute() {
    mic?.stop()
    mic=null
    mine.muted=true
    audio.input(self,null)
  }
  async function microphone() {
    if (requesting || !active) return
    if (mic) {mute();route();update();return}
    requesting=true
    try {
      audio.resume()
      const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,
        autoGainControl:true,noiseSuppression:true},video:false})
      const track=stream.getAudioTracks()[0]
      if (closed || !active) return track.stop()
      mic=track
      mine.muted=false
      audio.input(self,mic,true)
      mic.onended=()=>{if (track===mic) {mute();route();update();toast('micLost')}}
      route()
      update()
    } catch {
      mute()
      toast('micUnavailable')
    } finally {requesting=false}
  }
  function route() {
    if (closed) return
    const wasActive=active
    info=state(people.keys())
    const stage=info.stage.filter(id=>people.has(id))
    // A listener behind restrictive NAT may only be able to reach a volunteer.
    // Pin the expected mixer to an authenticated stage identity in the roster.
    const visible=state([...roster,self])
    const indirect=visible.host || visible.stage.find(id=>roster.includes(id))
    const source=publicRoom ? null : stage.includes(self) ? info.host || stage[0] : indirect || info.host || stage[0] || null
    if (source!==mixer || !wasActive && info.stage.includes(self)) {audio.reset();since=Date.now()}
    mixer=source
    active=stage.includes(self)
    if (!active && mic) mute()
    if (active) {mine.raised=false;mine.relay=false}
    each(id=>{
      const direct=active && stage.includes(id)
      transport.publish(id,direct?mic:null)
      audio.input(id,direct&&!ignored.has(id)?tracks.get(id):null)
    })
    audio.route(active ? stage.filter(id=>id!==self) : [],mixer===self ? stage : [])
    mix.route(mixer,info.stage)
    debug.sync(people,info.stage,mixer)
    if (wasActive!==active) update()
    paint()
  }
  function paint() {
    if (closed) return
    const {cohosts,speakers,invites,host}=info
    const canManage=self===owner||cohosts.includes(self)
    const group=id=>id===owner?0:cohosts.includes(id)?1:speakers.includes(id)?2:3
    const rank=id=>{
      if(id===self) return -1
      if(group(id)<2) return 0
      for(const [i,list] of [[owner],cohosts,speakers].entries())
        if (i<group(id) && list.some(x=>people.get(x)?.follows?.includes(id))) return i
      return 4
    }
    const ids=[...people.keys()].sort((a,b)=>group(a)-group(b) || rank(a)-rank(b) || roster.indexOf(a)-roster.indexOf(b))
    const list=ids.map(id=>{
      const p=people.get(id), role=['owner','cohost','speaker','listener'][group(id)]
      return {...p,id,role,ignored:ignored.has(id),name:p.name===null?t('connecting'):p.name||t('listener'),raised:role==='listener'&&p.raised,following:following.has(id),
        invited:invites.includes(id),speaking:role!=='listener'&&(audio.speaking(id)||p.activeUntil>Date.now()),
        connected:true,score:mix.value(id)}
    })
    const missing=roster.length-(people.size-1)
    const relayed=!!mixer && !people.has(mixer) && mix.recent()
    const status=relayed?'indirect':!online?'signaling':missing>0 ?
      (Date.now()-syncedAt>12000?'partial':'connectingPeers') :
      publicRoom?'live':!mixer?'waitingHost':!host?'hostAway':
      !active&&!mix.recent()&&Date.now()-since>3500?'waitingAudio':'live'
    render({people:list,publicRoom,me:self,owner,host,mixer,title,status,online,invited:invites.includes(self)&&!!host,
      canManage,muted:!mic,raised:mine.raised,relay:mine.relay,connections:people.size-1,
      seats:info.stage.length,debug:debug.snapshot()})
  }
  async function dispatch(action,id) {
    if (closed) return
    if(publicRoom && !['debug','exit','mic','share','resume','ignore'].includes(action)) return
    switch(action) {
      case 'ignore':
        if(!publicRoom || id===self || !people.has(id)) return
        if(ignored.has(id)) ignored.delete(id)
        else ignored.add(id)
        debug.forget(id)
        return route()
      case 'share-debug': debug.share();return paint()
      case 'debug':
        debug.toggle()
        debug.sync(people,info.stage,mixer)
        return paint()
      case 'exit':
        if(roles && active && self!==owner && !info.cohosts.includes(self)) {
          try {all({kind:'roles',events:[await roles.act('leave')]});save(cache,roles.snapshot())} catch {}
        }
        return quit()
      case 'mic': return microphone()
      case 'share': return share()
      case 'resume': audio.resume();toast('resuming');return
      case 'raise': mine.raised=!mine.raised; break
      case 'relay': mine.relay=!mine.relay; break
      case 'follow':
        if (following.has(id)) following.delete(id)
        else following.add(id)
        save('following',[...following])
        break
      default: {
        if(action==='accept' && !info.host) return toast('hostOffline')
        const e=await roles.act(action,id)
        save(cache,roles.snapshot())
        all({kind:'roles',events:[e]})
        if (['accept','decline'].includes(action)) mine.raised=false
        if (action==='accept') toast('onStage')
        if (action==='invite') toast('inviteSent')
      }
    }
    route()
    update()
  }
  mix=broadcast({me,room,audio,send,people})
  transport=mesh({ticket,me,ready,dropped,message,track:(id,t)=>{
      tracks.set(id,t)
      if (active && info.stage.includes(id) && !ignored.has(id)) audio.input(id,t)
    },
    status:(ok,ids)=>{online=ok;roster=ids;syncedAt=Date.now();route()},
    fatal:error=>quit(publicRoom && error==='roomFull'?'lobbyFull':error,false)})
  route()
  const display=setInterval(()=>{
    if (active&&mic&&audio.speaking(self)) all({kind:'activity'})
    paint()
  },300)
  const sync=roles && setInterval(()=>{all({kind:'check',size:roles.snapshot().length})},15000)
  function dispose() {
    closed=true
    clearInterval(sync)
    clearInterval(display)
    mute()
    debug.close()
    mix.close()
    transport.close()
    audio.close()
  }
  return {dispatch,dispose}
}

setup((action,payload)=>{
  const work=action==='enter'?enter(payload):current?.dispatch(action,payload)
  work?.catch(()=>toast('changed'))
})
window.addEventListener('pagehide',()=>{current?.dispose();current=null})
window.addEventListener('pageshow',e=>{if (e.persisted) entry()})
window.addEventListener('hashchange',()=>quit('',false))
await entry()
