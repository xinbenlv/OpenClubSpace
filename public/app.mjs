import { lobby, lobbyState } from './lobby.mjs'
import { diagnostics } from './diagnostics.mjs'
import { language, t } from './i18n.mjs'
import { setup, welcome, render, toast, reaction } from './ui.mjs'
import { createReactions, profileFields } from './social.mjs'
import { browserIdentity, identityCode, deviceStatus } from './identity.mjs'
import { createControl } from './control.mjs'
import { issue, validate, extend, branch } from './ticket.mjs'
import { createAudio } from './audio.mjs'
import { audioDevices } from './audio-devices.mjs'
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
  try {localStorage.setItem('earshot.'+key,JSON.stringify(obj));return true} catch {return false}
}
let current, invite, pending
let linked=false, pairing
const scope=active=>active?'linked.':''
const profileKey=(active,lobby)=>scope(active)+(lobby?'lobbyProfile':'profile')
function remember(profile,publicRoom,active) {
  save(profileKey(active,publicRoom),profile)
}

async function devices(hash) {
  if (current || pending || pairing) return
  const session=pairing={}
  const panel=document.getElementById('device-panel')
  const stop=()=>{
    if (pairing!==session) return
    pairing=null
    session.dispose?.()
    panel.close()
  }
  session.stop=stop
  panel.onclose=stop
  document.getElementById('device-title').textContent=t('linkDevice')
  panel.showModal()
  document.getElementById('device-close').onclick=stop
  try {
    const {openDevices}=await import(new URL('./devices.mjs',import.meta.url).href)
    if (pairing!==session) return
    session.dispose=openDevices(panel,hash,()=>{
      const topic=document.getElementById('topic')
      const draft=topic.value
      entry().then(()=>{if(!invite)topic.value=draft})
    })
  } catch {stop();toast('joinFailed')}
}
document.getElementById('device-link').onclick=()=>devices()

async function entry(error) {
  const request=pending={}
  let link=null
  const pair=location.hash.startsWith('#pair=') ? location.hash : ''
  if (pair) history.replaceState(null,'',location.pathname)
  const device=await deviceStatus().catch(()=>null)
  if (request!==pending) return
  try { link=await readLink() } catch(e) {error=e.message}
  if (request!==pending) return
  pending=null
  invite=link
  linked=!!device?.active
  const label=document.getElementById('device-label')
  label.dataset.copy=linked?'linkedDevice':'linkDevice'
  label.textContent=t(label.dataset.copy)
  const preferences=[false,true].map((pub,i)=>profileFields(read(profileKey(linked,pub),device?.profiles?.[i])))
  const saved=link===lobby ? preferences[1] : link ? preferences[0] : preferences[1] || preferences[0]
  welcome({...saved,invite:!!invite,publicRoom:invite===lobby,title:invite?.title,error})
  if (pair) devices(pair)
}
function leave() {
  pairing?.stop()
  const previous=current
  current=null
  pending?.release?.()
  pending?.audio?.close()
  pending=null
  previous?.dispose()
}
function quit(error,clear=true) {
  leave()
  if (clear) history.replaceState(null,'','/')
  entry(error)
}
async function enter({name,title,avatar,publicRoom}) {
  if (current || pending || pairing) return
  const profile=profileFields({name,avatar})
  if (!profile) return entry('required')
  const request=pending={hash:location.hash}
  try {
    if(!window.isSecureContext || !window.RTCPeerConnection || !crypto.subtle)
      throw Error('unsupported')
    request.audio=createAudio()
    // Keep the public identity separate from signed invitations and follows.
    publicRoom=publicRoom || invite===lobby
    // Prevent two tabs playing the same room, even if persistence is unavailable.
    if (publicRoom && navigator.locks) {
      const acquired=await new Promise(resolve=>{
        navigator.locks.request('earshot.lobby',{ifAvailable:true},lock=>{
          if (!lock || pending!==request) return resolve(false)
          return new Promise(release=>{request.release=release;resolve(true)})
        }).catch(()=>resolve(true)) // Storage-restricted browsers can still participate.
      })
      if (request!==pending) return
      if (!acquired) throw Error('alreadyOpen')
    }
    const me=await browserIdentity(publicRoom,linked)
    if (request!==pending) return
    if (me.temporary) toast('noStorage')
    const ticket=publicRoom ? lobby : invite||await issue(me,title)
    if (request!==pending) return
    const roles=publicRoom ? null : createControl({me,room:ticket.room,owner:ticket.owner})
    if (roles) await roles.merge(read('roles.'+ticket.room,[]))
    // A changed link or a discarded page cancels all work before opening a socket.
    if (request!==pending || request.hash!==location.hash) return
    remember(profile,publicRoom,!!me.device)
    history.replaceState(null,'',url(ticket))
    current=join(me,ticket,request.audio,profile,roles,request.release)
    pending=null
  } catch(e) {
    if (request!==pending) return
    request.release?.()
    request.audio?.close()
    entry(['unsupported','invalidTitle','alreadyOpen','deviceChanged'].includes(e.message)?e.message:'joinFailed')
  }
}
function join(me,ticket,audio,{name,avatar},roles,release) {
  const {owner,room,title}=ticket, self=me.id
  const publicRoom=ticket===lobby
  const ignored=new Set()
  const cache='roles.'+room
  const followKey=scope(!!me.device)+(publicRoom?'lobbyFollowing':'following')
  const saved=read(followKey,[])
  const following=new Set(Array.isArray(saved) ? saved.filter(id=>typeof id==='string' && id.length===87) : [])
  const mine={name,avatar,raised:false,muted:true,relay:false,branch:publicRoom?self:branch(ticket)}
  const people=new Map([[self,mine]])
  function identify(id) {
    const participant=people.get(id)
    identityCode(id).then(code=>{
      if (closed || people.get(id)!==participant) return
      participant.code=code
      paint()
    }).catch(()=>{})
  }
  identify(self)
  const acceptReaction=createReactions(people,ignored)
  const tracks=new Map()
  let roster=[], online=false, closed=false, mic=null, shareUrl, syncedAt=Date.now()
  let micRequest=null, leaving=false
  const devices=audioDevices({audio,read,save,paint,toast,lostInput})
  const state=ids=>publicRoom ? lobbyState(ids) : roles.state(ids)
  let info=state(people.keys()), mixer, active=false, transport, mix, since=Date.now()
  function prepare() {
    extend(me,ticket).then(child=>{shareUrl=url(child)}).catch(()=>{})
  }
  if(!publicRoom) prepare()
  async function share() {
    // A share target may fetch the preview without any identifying headers.
    const preview=new URL(shareUrl||url(ticket))
    preview.search=language==='zh'?'lang=zh&card=square':'lang=en'
    const link=preview.href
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
    const follows=active && !publicRoom ? roster.filter(id=>following.has(id)) : []
    return {kind:'profile',name:mine.name,avatar:mine.avatar,muted:!mic,raised:mine.raised,relay:mine.relay,follows}
  }
  function update() { all(profile()) }
  function logTo(id) {
    const history=roles.snapshot()
    for (let i=0;i<history.length;i+=16) send(id,{kind:'roles',events:history.slice(i,i+16)})
  }
  function ready(id,branch) {
    if (closed) return
    people.set(id,{name:null,avatar:8,muted:true,branch})
    identify(id)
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
    if (m.kind==='reaction') {
      const event=acceptReaction(id,m,info.stage)
      if (event) reaction(event)
      return
    }
    if (m.kind==='profile') {
      const fields=profileFields(m)
      if (!fields) return
      const follows=!publicRoom && Array.isArray(m.follows) ? m.follows.slice(0,16).filter(x=>typeof x==='string'&&x.length===87) : []
      Object.assign(p,fields,{muted:m.muted!==false,raised:m.raised===true,relay:m.relay===true,follows})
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
    micRequest=null
    mic?.stop()
    mic=null
    mine.muted=true
    audio.input(self,null)
  }
  function lostInput() {
    if (!mic || closed) return
    mute();route();update();toast('micLost')
  }
  async function microphone(id) {
    const switching=id!==undefined
    if (!switching && mic) {mute();route();update();return}
    if (micRequest) return
    // Changing a preference as a listener or muted speaker must never unmute.
    if (switching && !mic) return devices.selectInput(id)
    if (!active) return
    // Each request owns a unique generation, even after leaving and rejoining the stage.
    const request=micRequest={}
    const selected=switching?id:devices.state.input
    let stream
    try {
      audio.resume()
      paint()
      const constraints={channelCount:1,echoCancellation:true,autoGainControl:true,noiseSuppression:true}
      if (selected) constraints.deviceId={exact:selected}
      stream=await navigator.mediaDevices.getUserMedia({audio:constraints,video:false})
      if (request!==micRequest || closed || !active) return
      const track=stream.getAudioTracks()[0]
      if (!track || track.readyState==='ended') throw Error('micUnavailable')
      const previous=mic
      audio.input(self,track,true)
      mic=track
      stream=null
      mine.muted=false
      mic.onended=()=>{if (track===mic) lostInput()}
      if (previous && previous!==track) previous.stop()
      if (switching) devices.selectInput(selected)
      route()
      update()
      devices.scan()
    } catch {
      if (request!==micRequest) return
      toast(mic?'micSwitchFailed':selected?'micMissing':'micUnavailable')
    } finally {
      stream?.getTracks().forEach(track=>track.stop())
      if (request===micRequest) {micRequest=null;paint()}
    }
  }
  function route() {
    if (closed) return
    const wasActive=active, wasCohost=info.cohosts.includes(self)
    info=state(people.keys())
    const stage=info.stage.filter(id=>people.has(id))
    // A listener behind restrictive NAT may only be able to reach a volunteer.
    // Pin the expected mixer to an authenticated stage identity in the roster.
    const visible=state([...roster,self])
    const indirect=visible.host || visible.stage.find(id=>roster.includes(id))
    const source=publicRoom ? null : stage.includes(self) ? info.host || stage[0] : indirect || info.host || stage[0] || null
    if (source!==mixer || !wasActive && info.stage.includes(self)) since=Date.now()
    mixer=source
    active=stage.includes(self)
    if ((wasActive && !active) || (micRequest && wasCohost!==info.cohosts.includes(self))) mute()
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
        level:audio.level(id),connected:true,score:mix.value(id)}
    })
    const missing=roster.length-(people.size-1)
    const relayed=!!mixer && !people.has(mixer) && mix.recent()
    const status=relayed?'indirect':!online?'signaling':missing>0 ?
      (Date.now()-syncedAt>12000?'partial':'connectingPeers') :
      publicRoom?'live':!mixer?'waitingHost':!host?'hostAway':
      !active&&!mix.recent()&&Date.now()-since>3500?'waitingAudio':'live'
    render({people:list,publicRoom,me:self,owner,host,mixer,title,status,online,invited:invites.includes(self)&&!!host,
      canManage,muted:!mic,raised:mine.raised,relay:mine.relay,connections:people.size-1,
      seats:info.stage.length,debug:debug.snapshot(),devices:devices.state,micBusy:!!micRequest})
  }
  async function dispatch(action,id) {
    if (closed || leaving) return
    if (action==='list-audio') return devices.scan()
    if (action==='reveal-audio') return devices.reveal()
    if (action==='select-input') return microphone(id)
    if (action==='select-output') return devices.setOutput(id)
    if(publicRoom && !['debug','exit','mic','share','resume','ignore','edit-profile','react','follow'].includes(action)) return
    switch(action) {
      case 'edit-profile': {
        const fields=profileFields(id)
        if (!fields) return toast('required')
        Object.assign(mine,fields)
        remember(fields,publicRoom,!!me.device)
        update()
        return paint()
      }
      case 'react': {
        const event=acceptReaction(self,id,info.stage)
        if (!event) return
        all({kind:'reaction',target:event.target,emoji:event.emoji})
        return reaction(event)
      }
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
        leaving=true
        micRequest=null
        if(roles && active && self!==owner && !info.cohosts.includes(self)) {
          try {
            const event=await roles.act('leave')
            if (closed) return
            all({kind:'roles',events:[event]})
            save(cache,roles.snapshot())
          } catch {}
        }
        if (!closed) quit()
        return
      case 'mic': return microphone()
      case 'share': return share()
      case 'resume': audio.resume();toast('resuming');return
      case 'raise': mine.raised=!mine.raised; break
      case 'relay': mine.relay=!mine.relay; break
      case 'follow':
        if (id===self || !people.has(id)) return
        if (following.has(id)) following.delete(id)
        else following.add(id)
        if(!save(followKey,[...following])) toast('unsavedFollow')
        if(publicRoom) return paint()
        break
      default: {
        if(action==='accept' && !info.host) return toast('hostOffline')
        const e=await roles.act(action,id)
        if (closed || leaving) return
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
  devices.start()
  route()
  const display=setInterval(()=>{
    if (active&&mic&&audio.speaking(self)) all({kind:'activity'})
    paint()
  },300)
  const sync=roles && setInterval(()=>{all({kind:'check',size:roles.snapshot().length})},15000)
  function dispose() {
    closed=true
    devices.close()
    clearInterval(sync)
    clearInterval(display)
    mute()
    debug.close()
    mix.close()
    transport.close()
    audio.close()
    release?.()
  }
  return {dispatch,dispose}
}

setup((action,payload)=>{
  const work=action==='enter'?enter(payload):current?.dispatch(action,payload)
  work?.catch(()=>toast('changed'))
})
window.addEventListener('pagehide',leave)
window.addEventListener('pageshow',e=>{if (e.persisted) entry()})
window.addEventListener('hashchange',()=>quit('',false))
await entry()
