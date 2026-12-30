// Earshot presentation. Room authority and WebRTC state live in app.mjs.
const el = id => document.getElementById(id)
const panel = el('panel')
// Reuse a single inline symbol sheet so activity changes never blank avatars.
let sprite='/art.svg'
try {
  const sheet=await (await fetch(sprite)).text()
  const svg=new DOMParser().parseFromString(sheet,'image/svg+xml').documentElement
  if (svg.localName==='svg') {
    svg.setAttribute('aria-hidden','true')
    svg.style.cssText='position:absolute;width:0;height:0;overflow:hidden'
    document.body.prepend(document.importNode(svg,true))
    sprite=''
  }
} catch {}
const roles = {owner:'房主', cohost:'联席主持', speaker:'嘉宾', listener:'听众'}
const escape = value => String(value).replace(/[&<>"']/g, c =>
  ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[c])
const icon = (id,size=19) => `<svg aria-hidden="true" class="i" width="${size}" height="${size}" viewBox="0 0 24 24"><use href="${sprite}#i${id}"/></svg>`
const validAvatar = n => Number.isInteger(n) && n >= 0 && n < 28
const face = n => `<svg class="face" aria-hidden="true" viewBox="0 0 100 100"><use href="${sprite}#a${validAvatar(n) ? n : 8}"/></svg>`
const button = (action, text, css='btn outline', id='', label='', disabled=false) =>
  `<button type="button" data-action="${action}" class="${css}" data-id="${escape(id)}"${label ? ` aria-label="${escape(label)}"` : ''}${disabled ? ' disabled' : ''}>${text}</button>`

let dispatch, state, avatar, isInvite, view, selected, timer, limit, filters
const person = id => state.people.find(p => p.id === id)
const markup = new WeakMap()
function put(id, html) {
  const node = el(id)
  if (markup.get(node) === html) return
  const focus = node.contains(document.activeElement) && document.activeElement.dataset
  node.innerHTML = html
  markup.set(node, html)
  if (focus) {
    const next = Array.from(node.querySelectorAll('button')).find(b =>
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
  box.textContent = message
  box.hidden = false
  timer = setTimeout(() => { box.hidden = true }, 3800)
}
function close() {
  panel.close()
  view = null
  el('panel-toast').hidden = true
}
function show(action,id) {
  view = action
  selected = id
  limit = 40
  if (action === 'search') {
    put('panel-body','<input type="search" id="query" placeholder="搜索昵称" aria-label="搜索听众昵称" autocomplete="off"><div id="results"></div>')
    el('query').value = ''
  }
  updatePanel()
  if (view && !panel.open) panel.showModal()
  panel.scrollTop = 0
  if (action === 'search') el('query').focus()
}
function changeAvatar(id) {
  avatar = validAvatar(id) ? id : (avatar + 1 + Math.floor(Math.random()*27)) % 28
  put('avatar',face(avatar))
}
export function welcome({invite,title,name,avatar:picture,error}) {
  close()
  state = null
  isInvite = Boolean(invite)
  el('home').hidden = false
  el('room').hidden = true
  document.title = 'Earshot · 网页语音房'
  put('top',button('help',icon('link',17)+'如何加入房间？','help'))
  write('eyebrow',invite ? '语音房邀请' : '网页语音房')
  write('headline',invite ? title || '朋友邀请你来听听' : '开个房间，聊聊吧。')
  write('subtitle',invite ? '无需登录，收听时不会打开麦克风。' : '把链接发给朋友，打开网页就能一起说话。')
  write('form-title',invite ? '加入房间' : '创建房间')
  const topic = el('topic')
  el('topic-field').hidden = topic.disabled = isInvite
  topic.required = !invite
  topic.value = title || ''
  el('name').value = name || ''
  changeAvatar(validAvatar(picture) ? picture : Math.floor(Math.random()*28))
  put('submit', invite ? icon('headphones')+'进入收听' : '创建房间'+icon('arrow'))
  el('submit').disabled = false
  write('entry-error', error || '')
  el('entry-error').hidden = !error
}

function tile(p) {
  const speaker = p.role !== 'listener'
  const live = speaker && p.speaking && !p.muted
  const badge = live ? 'audio' : speaker ? (p.muted ? 'mute':'mic') : p.raised ? 'hand':''
  const status = live ? '正在说话' : speaker && p.muted ? '已静音' : p.raised ? '已举手' : ''
  const mine = p.id === state.me
  const html = `<span class="portrait ${live?'live':''}">${face(p.avatar)}
    ${badge ? `<span class="badge ${live||p.raised?'on':''}">${icon(badge,16)}</span>` : ''}</span>
    <b><bdi>${escape(p.name)}</bdi>${mine ? '<em>我</em>':''}</b>
    ${speaker ? `<small class="${p.role==='owner'?'owner':''}">${p.role==='owner'?icon('crown',14):''}${roles[p.role]}</small>` : ''}`
  return button('profile',html,'tile',p.id,[p.name,mine?'我':'',roles[p.role],status].filter(Boolean).join(' · '))
}

function profile(p) {
  const {me, owner, canManage} = state
  const own = me === owner
  let html = face(p.avatar)+`<h3><bdi>${escape(p.name)}</bdi></h3><p>${roles[p.role]}${p.raised?' · 已举手':''}${p.id===state.mixer?' · 正在混音':''}</p>`
  if (p.id === me) {
    if (p.role === 'listener') html += relayControl()
    if (p.role === 'cohost') html += button('leave','回到听众席')
    return html + button('network',icon('audio')+'连接与播放')
  }
  html += button('follow',p.following ? icon('check')+'已关注' : icon('plus')+'关注','btn '+(p.following?'soft':'primary'),p.id)
  if (canManage && p.role==='listener') {
    html += invite(p)
  }
  if (own && p.role==='speaker') html += button('grant','设为联席主持','btn outline',p.id)
  if (own && p.role==='cohost') html += button('revoke','取消联席主持','btn outline',p.id)
  if (canManage && p.role==='speaker') html += button('remove','请回听众席','btn outline',p.id)
  return html
}

function invite(p) {
  const full = state.seats >= 10
  return button('invite',p.invited ? '已邀请' : full ? '台上已满':'邀请上台','btn outline',p.id,'',full || p.invited)
}
function relayControl() {
  return '<p class="hint">转发可帮助其他听众收听，会使用额外的上传流量和电量。</p>' +
    button('relay',state.relay?'停止转发':'允许转发音频','btn '+(state.relay?'soft':'outline'))
}
function updatePanel() {
  if (!view) return
  let title, html
  switch(view) {
    case 'avatars':
      title = '选择头像'
      html = '<div class="picker">'+Array.from({length:28},(_,i) =>
        button('pick',face(i),avatar===i?'picked':'',i,'头像 '+(i+1))).join('')+'</div>'
      break
    case 'help':
      title = '如何加入房间？'
      html = '<p>请朋友在房间里点击「分享房间」，把邀请链接私发给你。打开链接，填好昵称，就能进入收听。</p><p>收听无需登录。上台后，你可以自行打开麦克风。</p>'
      break
    case 'profile': {
      const p = person(selected)
      if (!p) { close(); toast('对方已离开房间'); return }
      title = '个人名片'
      html = profile(p)
      break
    }
    case 'network':
      title = '连接与播放'
      html = `<p>${escape(state.status)} · 直连 ${Number(state.connections)||0} 人</p>` +
        button('resume',icon('headphones')+'恢复播放','btn primary') +
        (person(state.me)?.role === 'listener' ? relayControl() : '') +
        '<p class="hint">每房最多 16 人，台上共 10 席。手机请保持网页在前台。通话不畅时可切换网络。</p>' +
        '<p class="hint">对等连接可能向其他参与者暴露 IP 地址。请勿公开邀请链接。</p>'
      break
    case 'hands':
      if (!state.canManage) { close(); return }
      title = '举手申请 · '+filters.hands.length
      html = filters.hands.map(p => `<div class="request">${button('profile',face(p.avatar)+'<bdi>'+escape(p.name)+'</bdi>','who',p.id)}${invite(p)}</div>`).join('') || '<p>还没有人举手。</p>'
      break
    case 'search': {
      const q = el('query').value.trim().toLocaleLowerCase()
      const rows = filters.listeners.filter(p => p.name.toLocaleLowerCase().includes(q))
      write('panel-title','听众 · '+rows.length)
      put('results', rows.length ? '<div class="directory">'+rows.slice(0,limit).map(tile).join('')+'</div>'+(rows.length>limit ? button('more','显示更多','all') : '') : '<p>没有找到听众。</p>')
      return
    }
  }
  write('panel-title',title)
  put('panel-body',html)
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

  document.title = title+' · Earshot'
  put('top',button('share',icon('share',18)+'<span>分享房间</span>','share','','分享房间')+
    (myself ? button('profile',face(myself.avatar),'myself',me,'我的名片') : ''))
  write('status',status)
  el('status').parentElement.classList.toggle('offline',!online)
  write('connection','直连 '+connections+' 人')
  write('room-title',title)
  el('invitation').hidden = !(invited && listener)
  write('seats',stage.length+' / 10')
  const talking = stage.filter(p=>p.speaking && !p.muted).map(p=>p.name)
  put('speaking',talking.length ? icon('audio',17)+'<span>'+escape(talking.join('、'))+' 正在说话</span>' : '')
  put('stage',stage.map(tile).join(''))
  write('count',listeners.length.toLocaleString())
  el('find').hidden = listeners.length === 0
  el('empty').hidden = listeners.length !== 0
  put('listeners',listeners.slice(0,16).map(tile).join(''))
  el('all').hidden = listeners.length <= 16
  put('audio-status',button('network',icon(listener?'headphones':muted?'mute':'mic')+
    (listener ? (state.relay?'允许转发':'收听设置') : muted?'麦克风已关闭':'麦克风已打开'),'audio-control','','连接与播放'))
  let tools = ''
  if (myself) {
    tools += listener
      ? button('raise',icon(raised?'check':'hand')+(raised?'取消举手':'举手发言'),'btn '+(raised?'soft':'primary'))
      : button('mic',icon(muted?'mute':'mic')+(muted?'打开麦克风':'静音'),'btn '+(muted?'primary':'soft'))
    if (canManage) tools += button('hands',icon('hand')+'举手申请 <strong>'+hands.length+'</strong>','btn outline')
    else if (!listener) tools += button('leave','回到听众席')
  }
  put('tools',tools)
  updatePanel()
}

export function setup(send) {
  dispatch = send
  panel.addEventListener('cancel', () => { view = null })
  panel.addEventListener('click', e => {
    if (e.target !== panel) return
    const r = panel.getBoundingClientRect()
    if (e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) close()
  })
  document.addEventListener('input',e => {
    if (e.target.id==='query') { limit=40; updatePanel() }
    if (e.target.form === el('entry')) e.target.setCustomValidity('')
  })
  el('entry').addEventListener('submit', e => {
    e.preventDefault()
    for (const input of [el('name'),el('topic')]) {
      if (!input.disabled && !input.value.trim()) {
        input.setCustomValidity('请填写内容')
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
      case 'close': close(); return
      case 'shuffle': changeAvatar(); return
      case 'pick': changeAvatar(Number(id)); close(); return
      case 'more': limit+=40; updatePanel(); return
      case 'avatars': case 'help': case 'profile': case 'network': case 'hands': case 'search':
        show(action,id); return
      case 'exit': case 'leave': case 'resume': case 'grant': case 'remove': case 'revoke':
        close()
    }
    dispatch(action,id || undefined)
  })
}
