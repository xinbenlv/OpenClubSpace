import { emojis, profileFields } from './social.mjs'
import { ninjas } from './ninja.mjs'
import { duration } from './diagnostics.mjs'
import { language, setLanguage, t, connectionsLabel, speakingLabel } from './i18n.mjs'
// OpenClubSpace presentation. Room authority and WebRTC state live in app.mjs.
const el = id => document.getElementById(id)
const panel = el('panel')
const sprite = document.getElementById('room-art') ? '' : '/art.svg'
const escape = value => String(value).replace(/[&<>"']/g, c =>
  ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[c])
const icon = (id,size=19) => `<svg aria-hidden="true" class="i" width="${size}" height="${size}" viewBox="0 0 24 24"><use href="${sprite}#i${id}"/></svg>`
const validAvatar = n => Number.isInteger(n) && n >= 0 && n < 28
// Match the seven columns and four rows of faces.webp.
function face(n) {
  const i = validAvatar(n) ? n : 8
  return `<span class="face" aria-hidden="true" style="background-position:${i%7*100/6}% ${Math.floor(i/7)*100/3}%"></span>`
}
const button = (action, text, css='btn outline', id='', label='', disabled=false) =>
  `<button type="button" data-action="${action}" class="${css}" data-id="${escape(id)}"${label ? ` aria-label="${escape(label)}"` : ''}${disabled ? ' disabled' : ''}>${text}</button>`

let editingAvatar
let dispatch, state, avatar, isInvite, isLobby, expanded=false, view, selected, timer, limit, filters, entryError, notice
const person = id => state.people.find(p => p.id === id)
const markup = new WeakMap()
function put(id, html) {
  const node = el(id)
  if (markup.get(node) === html) return
  const active = node.contains(document.activeElement) && document.activeElement
  const focus = active?.dataset
  node.innerHTML = html
  markup.set(node, html)
  if (focus) {
    const next = active.tagName==='SELECT' ? el(active.id) : Array.from(node.querySelectorAll('button')).find(b =>
      b.dataset.id === focus.id && b.dataset.action === focus.action)
    next?.focus({preventScroll:true})
  }
}
function write(id, text) {
  if (el(id).textContent !== text) el(id).textContent = text
}
export function toast(message) {
  clearTimeout(timer)
  const box = panel.open ? el('panel-toast') : el('toast')
  notice = message
  box.textContent = t(message)
  box.hidden = false
  timer = setTimeout(() => { box.hidden = true }, 3800)
}
function close() {
  panel.close()
  view = null
  el('panel-toast').hidden = true
}
function show(action,id) {
  if (action==='edit') editingAvatar=person(state.me).avatar
  view = action
  selected = id
  limit = 40
  if (action === 'search') {
    put('panel-body','<input type="search" id="query" placeholder="'+t('searchHint')+'" aria-label="'+t('searchLabel')+'" autocomplete="off"><div id="results"></div>')
    el('query').value = ''
  }
  updatePanel()
  if (view && !panel.open) panel.showModal()
  panel.scrollTop = 0
  if (action === 'search') el('query').focus()
  if (action === 'edit') el('edit-name').focus()
  if (action === 'network') dispatch('list-audio')
}
function changeAvatar(id) {
  avatar = validAvatar(id) ? id : (avatar + 1 + Math.floor(Math.random()*27)) % 28
  // Only load the selected row until someone opens the full picker or joins.
  el('avatar').style.setProperty('--preview','url(/avatars-'+Math.floor(avatar/7)+'.webp)')
  put('avatar',face(avatar))
}
export function welcome({invite,publicRoom,title,name,avatar:picture,error}) {
  close()
  state = null
  ninjas([])
  el('reactions').replaceChildren()
  write('reaction-notice','')
  isInvite = Boolean(invite)
  isLobby = publicRoom
  el('lobby-entry').hidden=isInvite
  el('submit').className=isInvite?'btn primary':'btn outline'
  el('join-lobby').disabled=false
  el('name').required=!isLobby
  el('name').setCustomValidity('')
  el('topic').setCustomValidity('')
  el('home').hidden = false
  el('room').hidden = true
  const topic = el('topic')
  el('topic-field').hidden = topic.disabled = isInvite
  topic.required = !isInvite
  topic.value = title || ''
  el('name').value = name || ''
  changeAvatar(validAvatar(picture) ? picture : Math.floor(Math.random()*28))
  el('submit').disabled = false
  entryError = error
  drawWelcome()
}

// Keep the draft, selected avatar and submit state when switching languages.
function drawWelcome() {
  document.title = 'OpenClubSpace · '+t('home')
  put('top',button('help',icon('link',17)+'<span>'+t('help')+'</span>','help','',t('help')))
  write('eyebrow',t(isInvite ? 'invitation' : 'home'))
  write('headline',isInvite ? el('topic').value || t('invited') : t('welcome'))
  write('subtitle',t(isInvite ? 'joinHint' : 'description'))
  write('form-title',t(isInvite ? 'join' : 'home'))
  put('submit', isInvite ? icon('headphones')+t('listen') : t('create')+icon('arrow'))
  write('privacy',t(isLobby?'publicPrivacy':'privacy'))
  el('name').placeholder=t(isLobby?'optionalName':isInvite?'nicknameHint':'homeName')
  if(isLobby) {
    write('eyebrow',t('lobby'))
    write('headline',t('publicIntro'))
    write('subtitle',t('publicHint'))
    write('privacy','')
    write('form-title',t('lobby'))
    put('submit',t('joinLobby')+icon('arrow'))
  }
  write('entry-error', entryError ? t(entryError) : '')
  el('entry-error').hidden = !entryError
}

function localize() {
  document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en'
  el('language').value = language
  for (const node of document.querySelectorAll('[data-copy]')) node.textContent = t(node.dataset.copy)
  for (const node of document.querySelectorAll('[data-aria]')) node.setAttribute('aria-label',t(node.dataset.aria))
  for (const node of document.querySelectorAll('[data-hint]')) {
    node.placeholder = t(node.dataset.hint)
    node.setCustomValidity('')
  }
  if (notice && !el('toast').hidden) write('toast',t(notice))
}

function tile(p,tone=0) {
  const speaker = p.role !== 'listener'
  const live = speaker && p.speaking && !p.muted && !p.ignored
  const badge = p.ignored?'mute':live ? 'audio' : speaker ? (p.muted ? 'mute':'mic') : p.raised ? 'hand':''
  const status = p.ignored?t('ignored'):live ? t('speaking') : speaker && p.muted ? t('muted') : p.raised ? t('raised') : ''
  const mine = p.id === state.me
  const following = p.following ? '<span class="follow-mark" title="'+t('following')+'">'+icon('check',13)+'</span>' : ''
  const reading = state.debug?.rows.get(p.id)
  const showDelay = speaker && !p.muted && reading?.active
  const delay = showDelay ? duration(reading.delay) : ''
  const description = delay ? t(reading.playout?'playout':'onset')+' '+delay : ''
  const html = `<span class="portrait ${live?'live':''}" data-tone="${tone}">${face(p.avatar)}
    ${delay ? `<span class="voice-delay" data-latency="${reading.delay}" title="${description}">${delay}</span>` : ''}
    ${badge ? `<span class="badge ${live||p.raised?'on':''}">${live?wave:icon(badge,16)}</span>` : ''}</span>
    <b><bdi>${escape(p.name)}</bdi>${following}${mine ? '<em>'+t('self')+'</em>':''}</b>
    ${speaker ? `<small class="${p.role==='owner'?'owner':''}">${p.role==='owner'?icon('crown',14):''}${p.ignored?t('ignored'):t(p.role)}</small>` : ''}`
  return button('profile',html,'tile',p.id,[p.name,mine?t('self'):'',p.following?t('following'):'',t(p.role),status,description].filter(Boolean).join(' · '))
}

function profile(p) {
  const {me, owner, canManage} = state
  const own = me === owner
  let html = face(p.avatar)+`<h3><bdi>${escape(p.name)}</bdi></h3><p>${t(p.role)}${p.raised?' · '+t('raised'):''}${p.id===state.mixer?' · '+t('mixing'):''}</p>`
  if (p.code) html+='<p class="identity">'+t('browserId')+' <code class="identity-code" dir="ltr">'+escape(p.code)+'</code></p>'
  if (p.id === me) {
    html += button('edit',icon('edit')+t('editProfile'),'btn primary')
    if (p.role === 'listener') html += relayControl()
    if (p.role === 'cohost') html += button('leave',t('stepDown'))
    return html + button('network',icon('audio')+t('network'))+'<p class="hint">'+t('identityInfo')+'</p>'
  }
  if (p.role!=='listener' && !p.ignored) html+=reactionPicker(t('reactTo'))
  html += button('follow',p.following ? icon('check')+t('following') : icon('plus')+t('follow'),'btn '+(p.following?'soft':'primary'),p.id)
  if(state.publicRoom) return html+button('ignore',t(p.ignored?'hearAgain':'ignore'),'btn outline',p.id)+'<p class="hint">'+t('localFollow')+'</p>'
  if (canManage && p.role==='listener') {
    html += invite(p)
  }
  if (own && p.role==='speaker') html += button('grant',t('grant'),'btn outline',p.id)
  if (own && p.role==='cohost') html += button('revoke',t('revoke'),'btn outline',p.id)
  if (canManage && p.role==='speaker') html += button('remove',t('remove'),'btn outline',p.id)
  return html
}

const wave='<span class="wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>'
function reactionPicker(label) {
  return '<p>'+label+'</p><div class="emojis">'+emojis.map(symbol=>
    button('emoji',symbol,'emoji',symbol,t('reactions')+' '+symbol)).join('')+'</div>'
}
function editForm() {
  const p=person(state.me)
  return `<form id="edit-profile">
    <label for="edit-name">${t('nickname')}</label>
    <input id="edit-name" name="nickname" required maxlength="16" autocomplete="nickname" value="${escape(p.name)}">
    <fieldset><legend>${t('chooseAvatar')}</legend><div class="picker">${Array.from({length:28},(_,i)=>
      button('choose',face(i),i===p.avatar?'picked':'',i,t('avatar')+' '+(i+1))).join('')}</div></fieldset>
    <button type="submit" class="btn primary">${t('saveProfile')}</button>
  </form>`
}

// Use a separate layer so a speaking/latency update cannot cut off a reaction.
export function reaction({from,target,emoji}) {
  if(!state || !person(from) || !person(target)) return
  const find=id=>Array.from(document.querySelectorAll('#room .grid .tile'))
    .find(tile=>tile.dataset.id===id)?.querySelector('.face')?.getBoundingClientRect()
  const origin=find(from), dest=find(target)
  if(!dest)return
  const layer=el('reactions'), footer=document.querySelector('#room footer').getBoundingClientRect()
  const node=document.createElement('span')
  const directed=from!==target
  node.className='reaction'
  node.dataset.target=target
  node.dataset.from=from
  const label=person(from).name+(directed?' '+t('sentTo')+' '+person(target).name:'')+' '+emoji
  write('reaction-notice',label)
  node.textContent=emoji
  const hidden=dest.top<0 || dest.bottom>footer.top
  if(directed || hidden){
    const by=document.createElement('bdi')
    by.textContent=person(from).name+(hidden&&directed?' → '+person(target).name:'')
    node.append(by)
  }
  if(layer.childElementCount>=24)layer.firstElementChild.remove()
  layer.append(node)
  const x=Math.max(48,Math.min(innerWidth-48,dest.right-6))
  const y=hidden?footer.top-64:Math.max(55,dest.top+8)
  node.style.left=x+'px'
  node.style.top=y+'px'
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches && node.animate) {
    const dx=directed&&origin?origin.left+origin.width/2-x:0
    const dy=directed&&origin?origin.top+origin.height/2-y:28
    node.animate([
      {transform:'translate('+dx+'px,'+dy+'px) scale(.45)',opacity:0},
      {transform:'translate('+dx*.42+'px,'+(dy*.45-38)+'px) scale(1.2)',opacity:1,offset:.19},
      {transform:'scale(1)',opacity:1,offset:.33},
      {transform:'translateY(-6px)',opacity:1,offset:.75},
      {transform:'translateY(-36px) scale(.85)',opacity:0}
    ],{duration:1800,easing:'ease-out',fill:'both'})
  }
  setTimeout(()=>node.remove(),1800)
}
function invite(p) {
  const full = state.seats >= 10
  return button('invite',p.invited ? t('sent') : full ? t('fullStage'):t('invite'),'btn outline',p.id,'',full || p.invited)
}
function relayControl() {
  return '<p class="hint">' + t('relayHint') + '</p>' +
    button('relay',state.relay?t('relayOff'):t('relayOn'),'btn '+(state.relay?'soft':'outline'))
}
function audioSettings() {
  const d=state.devices
  function chooser(input) {
    const label=t(input?'micDevice':'speakerDevice')
    const id=input?'mic-device':'speaker-device'
    const list=input?d.inputs:d.outputs
    const available=input?d.canList:d.canOutput
    const selected=available?(input?d.input:d.output):''
    const busy=input?state.micBusy:d.switching
    const fallback=!input && d.fallback
    const option=(key,name)=>'<option value="'+escape(key)+'"'+(!fallback && key===selected?' selected':'')+'>'+escape(name)+'</option>'
    let options=option('',t('systemDevice'))
    if (fallback) {
      options+='<option disabled selected>'+t('outputDefault')+'</option>'
    } else if (selected && !list.some(device=>device.deviceId===selected)) {
      options+=option(selected,t(d.scanned && d.permission?'missingDevice':'savedDevice'))
    }
    if (available) list.forEach(({deviceId,label:name},i)=>{
      options+=option(deviceId,name || label+' '+(i+1))
    })
    return '<div class="audio-field"><label for="'+id+'">'+icon(input?'mic':'headphones',17)+label+
      (busy?' · '+t('changingDevice'):'')+'</label><select id="'+id+'"'+
      (busy || !available || d.checking?' disabled':'')+'>'+options+'</select></div>'+
      (available?'':'<p>'+t(input?'systemInput':'systemOutput')+'</p>')
  }
  const reveal=d.scanned && !d.permission && state.muted && d.canList
  return '<div class="audio-devices">'+chooser(true)+chooser(false)+
    (d.canPick?button('select-output',t('chooseOutput'),'device-link','','',d.switching):'')+
    (reveal?'<p>'+t('allowHint')+'</p>'+button('reveal-audio',t('allowDevices'),'btn soft','','',d.checking || state.micBusy):
      '<p>'+t('deviceHint')+'</p>')+'</div>'
}
function updatePanel() {
  if (!view) return
  let title, html
  switch(view) {
    case 'edit':
      title=t('editProfile')
      html=editForm()
      break
    case 'reactions':
      title=t('reactions')
      html=reactionPicker(t('reactHere'))
      break
    case 'avatars':
      title = t('chooseAvatar')
      html = '<div class="picker">'+Array.from({length:28},(_,i) =>
        button('pick',face(i),avatar===i?'picked':'',i,t('avatar')+' '+(i+1))).join('')+'</div>'
      break
    case 'help':
      title = t('help')
      html = '<p>' + t('helpLink') + '</p><p>' + t('helpMic') + '</p>'
      break
    case 'profile': {
      const p = person(selected)
      if (!p) { close(); toast('left'); return }
      title = t('profile')
      html = profile(p)
      break
    }
    case 'network':
      title = t('network')
      html = audioSettings() +
        button('resume',icon('headphones')+t('resume'),'btn primary') +
        `<p>${t(state.status)} · ${connectionsLabel(state.connections)}</p>` +
        (person(state.me)?.role === 'listener' ? relayControl() : '') +
        '<p class="hint">' + t(state.publicRoom?'publicHint':'connectionHint') + '</p>' +
        '<p class="hint">' + t(state.publicRoom?'publicPrivacy':'privacy') + '</p>'
      break
    case 'hands':
      if (!state.canManage) { close(); return }
      title = t('hands')+' · '+filters.hands.length
      html = filters.hands.map(p => `<div class="request">${button('profile',face(p.avatar)+'<bdi>'+escape(p.name)+'</bdi>','who',p.id)}${invite(p)}</div>`).join('') || '<p>' + t('noHands') + '</p>'
      break
    case 'search': {
      const q = el('query').value.trim().toLocaleLowerCase()
      const rows = filters.listeners.filter(p => p.name.toLocaleLowerCase().includes(q))
      write('panel-title',t('listeners')+' · '+rows.length)
      put('results', rows.length ? '<div class="directory">'+rows.slice(0,limit).map(p=>tile(p)).join('')+'</div>'+(rows.length>limit ? button('more',t('more'),'all') : '') : '<p>' + t('noResults') + '</p>')
      return
    }
  }
  write('panel-title',title)
  put('panel-body',html)
  if(view==='edit') for(const item of panel.querySelectorAll('[data-action=choose]')){
    const picked=Number(item.dataset.id)===editingAvatar
    item.setAttribute('aria-pressed',String(picked))
    item.classList.toggle('picked',picked)
  }
}
const millis = duration
function drawDebug() {
  const {debug,me,people}=state
  const toggle=el('debug-toggle')
  toggle.setAttribute('aria-expanded',String(!!debug))
  el('debug-panel').hidden=!debug
  if(!debug) {expanded=false;put('debug-readings','');return}
  el('debug-panel').classList.toggle('expanded',expanded)
  el('debug-more').setAttribute('aria-expanded',String(expanded))
  write('debug-more',t(expanded?'less':'details'))
  el('share-debug').hidden=!debug.canShare
  el('share-debug').setAttribute('aria-pressed',String(debug.sharing))
  write('share-debug',t(debug.sharing?'stopMetrics':'sendMetrics'))
  const listening=person(me).role==='listener'
  const stage=people.filter(p=>p.id!==me && p.role!=='listener')
  write('debug-mode',t(listening?'mixedPath':'stagePath'))
  const rows=stage.map(p=>{
    const d=debug.rows.get(p.id) || {}
    const codec=d.codec ? d.codec.toUpperCase() : ''
    const path=[codec,d.path].filter(Boolean).join(' · ')
    const time=listening || p.muted || !d.onset ? null : d.delay
    const label=p.ignored?t('ignored'):listening ? t('shared') : p.muted ? t('muted') : d.onset ? t(d.playout?'playout':'onset') :
      !d.paired ? t('needDebug') : t('waitSpeech')
    const line=[path,Number.isFinite(d.ice)?'ICE '+millis(d.ice):'']
    if(!listening && !p.muted) {
      if(!d.onset && Number.isFinite(d.delay)) line.push(t('estimate')+' '+millis(d.delay))
      if(Number.isFinite(d.buffer)) line.push(t('buffer')+' '+millis(d.buffer))
      if(Number.isFinite(d.jitter)) line.push(t('jitter')+' '+millis(d.jitter))
      if(Number.isFinite(d.loss)) line.push(t('loss')+' '+d.loss.toFixed(1)+'%')
    }
    return `<div data-peer>
      <div class="readout"><bdi>${escape(p.name)}</bdi>
        <span data-rtt>${millis(d.rtt)}</span>
        <span data-delay data-ms="${time??''}" data-onset="${!!d.onset}">${millis(time)}<small>${label}</small></span>
      </div>
      ${!listening && d.back ? `<div class="return-time">${t('reverse')} <strong data-reverse="${d.back.delay}">${millis(d.back.delay)}</strong> · ${t(d.back.playout?'playout':'onset')}</div>` : ''}
      <div class="debug-detail">${escape(line.filter(Boolean).join(' · '))}</div></div>`
  }).join('')
  const mix=debug.mix
  const common=listening ? `<div class="debug-summary">
      <div>${t('mixPlay')} <strong data-mix>${millis(mix?.delay)}</strong></div>
      <div class="debug-detail">${t('arrival')} ${millis(mix?.transit)} · ${t('queue')} ${millis(mix?.queue)}</div>
    </div>` : ''
  const head=`<div class="readout debug-head"><span>${t('speaker')}</span><span>Ping</span><span>${t('voiceDelay')}</span></div>`
  const reports=Array.from(debug.reports,([id,r])=>{
    const receiver=person(id)
    if(!receiver) return ''
    const entries=r.rows.filter(x=>person(x.id)).map(x=>
      `<div class="readout"><bdi>${escape(person(x.id).name)}</bdi><span data-rtt>${millis(x.ping)}</span><span data-delay data-ms="${x.delay??''}" data-onset="${x.onset}">${millis(x.delay)}${x.onset?`<small>${t(x.playout?'playout':'onset')}</small>`:''}</span></div>`).join('')
    return `<div data-report><b>${t('readingsFrom')} <bdi>${escape(receiver.name)}</bdi></b>
      <div class="debug-detail">${t('output')} ${millis(r.output)}${r.mix!=null?' · '+t('mixedPath')+' '+millis(r.mix):''}</div>
      ${head}${entries}</div>`
  }).join('')
  put('debug-readings',common+(rows ? head+rows : `<p class="debug-empty">${t('waitPeer')}</p>`)+
    `<p class="debug-foot">${debug.running?t('output')+' '+millis(debug.output):t('paused')} · ${t('refresh')}</p>`+reports)
  write('debug-help',t(listening?'mixedHint':'stageHint'))
}

export function render(next) {
  if (!state) {
    close()
    el('home').hidden = true
    el('room').hidden = false
    window.scrollTo(0,0)
  }
  state = next
  const {people,me,online,status,title,connections,muted,raised,canManage,invited} = state
  const myself = person(me)
  const listener = myself?.role === 'listener'
  const stage = people.filter(p=>p.role !== 'listener')
  const listeners = people.filter(p=>p.role === 'listener')
  const hands = listeners.filter(p=>p.raised)
  filters = {stage,listeners,hands}

  const roomTitle=state.publicRoom?t('lobby'):title
  document.title = roomTitle+' · OpenClubSpace'
  el('room').classList.toggle('lobby',state.publicRoom)
  el('listeners').closest('aside').hidden=state.publicRoom
  put('top',button('share',icon('share',18)+'<span>'+t('share')+'</span>','share','',t('share'))+
    (myself ? button('profile',face(myself.avatar),'myself',me,t('myProfile')) : ''))
  write('status',t(status))
  put('room-kind',icon(state.publicRoom?'people':'lock',16)+t(state.publicRoom?'publicType':'roomType'))
  el('status').parentElement.classList.toggle('offline',!online)
  write('connection',connectionsLabel(connections))
  write('room-title',roomTitle)
  el('invitation').hidden = !(invited && listener)
  write('seats',stage.length+' / 10')
  const talking=stage.filter(p=>p.speaking && !p.muted && !p.ignored)
  const tone=p=>stage.indexOf(p)%4
  const names=talking.map(p=>p.name)
  const summary=talking.length>2 ? talking.length+t('speechCount') : talking.map(p=>
    '<span class="who" data-tone="'+tone(p)+'">'+wave+'<bdi>'+escape(p.name)+'</bdi></span>').join('')+
    (language==='zh'?t('speaking'):talking.length===1?'is speaking':'are speaking')
  put('speaking',talking.length?summary:'')
  el('speaking').setAttribute('aria-label',talking.length?speakingLabel(names):'')
  put('stage',stage.map(p=>tile(p,tone(p))).join(''))
  const tiles=el('stage').children
  ninjas(talking.map(p=>({id:p.id,tone:tone(p),level:p.level||.32,
    el:tiles[stage.indexOf(p)].querySelector('.face')})))
  write('count',listeners.length.toLocaleString())
  el('find').hidden = listeners.length === 0
  el('empty').hidden = listeners.length !== 0
  put('listeners',listeners.slice(0,16).map(p=>tile(p)).join(''))
  el('all').hidden = listeners.length <= 16
  const audioStatus=listener ? (state.relay?t('relaying'):'') : muted?t('micOff'):t('micOn')
  put('audio-status',button('network',icon(listener?'headphones':muted?'mute':'mic')+
    (audioStatus?audioStatus+' · ':'')+t('network')+icon('down',15),'audio-control'))
  let tools = ''
  if (myself) {
    tools += listener
      ? button('raise',icon(raised?'check':'hand')+(raised?t('lower'):t('raise')),'btn '+(raised?'soft':'primary'))
      : button('mic',icon(muted?'mute':'mic')+(muted?t('unmute'):t('mute')),'btn '+(muted?'primary':'soft'))
    if (canManage) tools += button('hands',icon('hand')+t('hands')+' <strong>'+hands.length+'</strong>','btn outline')
    else if (!listener && !state.publicRoom) tools += button('leave',t('stepDown'))
  }
  put('tools',tools)
  drawDebug()
  updatePanel()
}

export function setup(send) {
  dispatch = send
  localize()
  el('language').addEventListener('change', e => {
    setLanguage(e.target.value)
    localize()
    if (state) render(state)
    else drawWelcome()
  })
  el('language').disabled = false
  el('entry').addEventListener('invalid',e => {
    if (e.target.validity.valueMissing) e.target.setCustomValidity(t('required'))
  },true)
  document.addEventListener('keydown', e => {
    if(e.key==='Escape' && state?.debug && !panel.open && e.target.tagName!=='SELECT') {
      dispatch('debug')
      el('debug-toggle').focus({preventScroll:true})
    }
  })
  panel.addEventListener('cancel', () => { view = null })
  panel.addEventListener('change',e=>{
    if (e.target.id==='mic-device') dispatch('select-input',e.target.value)
    if (e.target.id==='speaker-device') dispatch('select-output',e.target.value)
  })
  panel.addEventListener('click', e => {
    if (e.target !== panel) return
    const r = panel.getBoundingClientRect()
    if (e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) close()
  })
  panel.addEventListener('submit',e=>{
    if(e.target.id!=='edit-profile') return
    e.preventDefault()
    const input=el('edit-name')
    const profile=profileFields({name:input.value,avatar:editingAvatar})
    if(!profile){input.setCustomValidity(t('required'));input.reportValidity();return}
    close()
    dispatch('edit-profile',profile)
    toast('profileSaved')
  })
  document.addEventListener('input',e => {
    if (e.target.id==='edit-name') e.target.setCustomValidity('')
    if (e.target.id==='query') { limit=40; updatePanel() }
    if (e.target.form === el('entry')) e.target.setCustomValidity('')
  })
  function joinLobby() {
    if(el('submit').disabled) return
    el('join-lobby').disabled=el('submit').disabled=true
    const name=el('name').value.trim() || t('lobbyName')+' '+(1000+Math.floor(Math.random()*9000))
    dispatch('enter',{publicRoom:true,name,avatar})
  }
  el('entry').addEventListener('submit', e => {
    e.preventDefault()
    if(isLobby) return joinLobby()
    for (const input of [el('name'),el('topic')]) {
      if (!input.disabled && !input.value.trim()) {
        input.setCustomValidity(t('required'))
        input.reportValidity()
        return
      }
    }
    el('submit').disabled = true
    dispatch('enter',{name:el('name').value.trim(), title:el('topic').value.trim(), avatar})
  })
  document.addEventListener('click',e => {
    const control = e.target.closest('button[data-action]')
    if (!control || control.disabled) return
    const {action,id} = control.dataset
    switch(action) {
      case 'lobby': return joinLobby()
      case 'debug-more': expanded=!expanded;drawDebug();return
      case 'share-debug': dispatch(action); return
      case 'debug':
        dispatch('debug')
        el('debug-toggle').focus({preventScroll:true})
        return
      case 'close': close(); return
      case 'shuffle': changeAvatar(); return
      case 'edit': show(action,state.me);return
      case 'choose': editingAvatar=Number(id);updatePanel();return
      case 'reactions': show(action,state.me);return
      case 'emoji': {
        const target=selected
        close()
        dispatch('react',{emoji:id,target})
        return
      }
      case 'pick': changeAvatar(Number(id)); close(); return
      case 'more': limit+=40; updatePanel(); return
      case 'avatars': case 'help': case 'profile': case 'network': case 'hands': case 'search':
        show(action,id); return
      case 'ignore': case 'exit': case 'leave': case 'resume': case 'grant': case 'remove': case 'revoke':
        close()
    }
    dispatch(action,id || undefined)
  })
}
