// Loaded only when linking. The QR contains a short-lived request, never an authorization.
import {newRequest,parseRequest,fresh,approveRequest,receiveGrant} from './pairing.mjs'
import {deviceStatus,identityCode,browserIdentity,saveDevice,selectDevice} from './identity.mjs'
import {createIdentity} from './control.mjs'
import {mesh} from './mesh.mjs'

const el=id=>document.getElementById('device-'+id)
const text=(zh,en)=>document.documentElement.lang.startsWith('zh') ? zh : en
const button=(id,label,style='primary')=>'<button type="button" class="btn '+style+'" id="device-'+id+'">'+label+'</button>'
const notice=value=>{el('notice').textContent=value}
const intro=()=>text('关联设备','Link a device')
const unavailable=()=>text('浏览器无法保存身份，请允许本站使用本机存储。','Allow site storage in this browser to link a device.')
const invalid=()=>text('关联请求已过期或无效，请重新生成二维码。','This request is invalid or expired. Generate a new QR code.')
const manual=()=>text('自动连接不可用，可手动传回授权凭证。','Automatic pairing is unavailable. Transfer the approval manually.')
const compare=()=>text('请核对两台设备的数字','Compare the numbers on both devices')
const codeBlock=code=>'<p class="pair-label">'+compare()+'</p><b id="device-code" dir="ltr">'+code+'</b>'
const readProfile=key=>{
  try {return JSON.parse(localStorage.getItem('earshot.'+key))} catch {return null}
}
function copy(field,button) {
  el(button).onclick=async()=>{
    const input=el(field)
    try {
      await navigator.clipboard.writeText(input.value)
      notice(text('已复制。请只在自己的设备间传递。','Copied. Share only between your own devices.'))
    } catch {
      input.focus(); input.select()
      notice(text('请手动复制已选中的内容。','Copy the selected text manually.'))
    }
  }
}

export function openDevices(panel,hash,changed) {
  let stopped=false, timer, connection, request, rootInfo, stage='loading'
  const body=el('content')
  function disconnect() {
    clearTimeout(timer)
    connection?.close()
    connection=null
  }
  function close() {
    stopped=true
    disconnect()
    body.replaceChildren()
    notice('')
  }
  function show(title,markup) {
    el('title').textContent=title
    // Markup only contains static translations and computed hex / decimal labels.
    body.innerHTML=markup
    notice('')
    panel.scrollTop=0
  }
  function error(message) {
    if (stopped) return
    stage='error'
    disconnect()
    show(intro(),'')
    notice(message)
  }
  function live() {
    if (stopped || !panel.open || stage==='error' || stage==='done') return false
    if (!request || fresh(request.expires)) return true
    error(invalid())
    return false
  }
  function done(message) {
    if (stopped) return
    stage='done'
    disconnect()
    show(text('身份已更新','Identity updated'),'<p>'+message+'</p>'+button('done',text('完成','Done')))
    el('done').onclick=()=>panel.close()
    changed()
  }
  async function manage() {
    const id=await identityCode(rootInfo.linked)
    if (!live()) return
    show(text('设备身份','Device identity'),
      '<p>'+text('关联身份 · 邀请房','Linked identity · Private rooms')+'</p><code dir="ltr">'+id+'</code>'+
      '<p>'+text('本机身份仍然保留。切换身份不会删除任何密钥。','Your original identity is still here. Switching keeps both sets of keys.')+'</p>'+
      button('switch',rootInfo.active?text('切回本机身份','Use original identity'):text('使用关联身份','Use linked identity')))
    el('switch').onclick=async e=>{
      e.currentTarget.disabled=true
      try {
        await selectDevice(!rootInfo.active)
        done(rootInfo.active?text('已切回本机身份。','Using the original identity.'):text('已切换至关联身份。','Using the linked identity.'))
      } catch {error(unavailable())}
    }
  }
  function connect(me,ready,message) {
    // A temporary WebRTC connection reuses existing signaling.
    // If signaling is blocked, the same signed approval can be pasted locally.
    try {
      if (!window.RTCPeerConnection) throw Error()
      connection=mesh({ticket:request.ticket,me,dataOnly:true,ready,message,
        track(){},status(){},dropped(){},fatal(){if(live())notice(manual())}})
    } catch {notice(manual())}
  }
  async function begin(keys,code) {
    stage='waiting'
    show(intro(),
      '<p>'+text('用原设备相机扫码，在保存原身份的浏览器里打开。','Scan with your original device. Open the link in the browser that holds your identity.')+'</p>'+
      '<canvas id="device-qr" role="img" aria-label="'+text('五分钟有效的设备关联二维码','Device pairing QR code, valid for five minutes')+'"></canvas>'+
      codeBlock(code)+'<p class="pair-hint">'+text('二维码 5 分钟内有效。请勿分享给他人。','Valid for 5 minutes. Keep this QR code private.')+'</p>'+
      '<details id="device-options"><summary>'+text('无法扫码或自动连接？','Can’t scan or connect?')+'</summary>'+
      '<label for="device-address">'+text('在原设备上打开关联链接','Open this link on the original device')+'</label>'+
      '<input id="device-address" readonly dir="ltr">'+button('copy',text('复制关联链接','Copy pairing link'),'outline')+
      '<label for="device-response">'+text('粘贴原设备生成的授权凭证','Paste the approval from your original device')+'</label>'+
      '<textarea id="device-response" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="4096" dir="ltr"></textarea>'+
      button('import',text('核对授权','Check approval'),'outline')+'</details>')
    const address=location.origin+'/'+keys.hash
    el('address').value=address
    copy('address','copy')
    try {
      const {drawQR}=await import('./qr.mjs')
      if (!live()) return
      drawQR(el('qr'),address)
    } catch {
      if (!live()) return
      el('qr').hidden=true
      el('options').open=true
      notice(text('二维码无法加载，请复制关联链接。','QR unavailable. Copy the pairing link instead.'))
    }
    async function accept(data,from) {
      if (stage!=='waiting' || !live()) return
      const record=await receiveGrant(keys,data)
      if (stage!=='waiting' || !live()) return
      if (!record || record.me.id===rootInfo.localMe || record.lobby.id===rootInfo.localLobby) {
        if (!from) notice(text('凭证不匹配，请从另一台设备复制最新凭证。','Approval did not match. Copy a fresh approval from the other device.'))
        return
      }
      stage='review'
      const stamp=await identityCode(record.me.id)
      if (!live()) return
      show(text('确认关联身份','Confirm identity'),
        '<p>'+text('请和原设备上的邀请房指纹核对。','Match this private-room fingerprint with the original device.')+'</p>'+
        '<code dir="ltr">'+stamp+'</code>'+
        '<p>'+text('本机身份仍然保留。关联后可切回。','You can switch back to the original local identity at any time.')+'</p>'+
        button('accept',text('指纹一致，关联身份','Fingerprints match · Link')))
      el('accept').onclick=async e=>{
        if (!live() || stage!=='review') return
        e.currentTarget.disabled=true
        stage='saving'
        clearTimeout(timer)
        try {
          await saveDevice(record)
          if (from) connection?.send(from,{kind:'saved',room:request.ticket.room})
          done(text('原设备离线后，本机也能独立进入房间。','You can now join rooms while the original device is offline.'))
        } catch {error(unavailable())}
      }
    }
    el('import').onclick=async()=>{
      let data
      try { data=JSON.parse(el('response').value) } catch {}
      await accept(data)
    }
    connect(keys.me,()=>{},async(id,data,voice)=>{
      if (!voice && data?.kind==='pair') await accept(data,id)
    })
  }
  async function approve(code) {
    if (rootInfo.active) return error(text('请使用最初创建身份的设备授权。','Approve from the device that created this identity.'))
    if (!rootInfo.local) return error(text('当前浏览器没有原身份。请用曾经入房的浏览器打开扫码链接。','No saved identity here. Open the QR link in the browser you used to join a room.'))
    show(text('授权另一台设备','Authorize another device'),
      codeBlock(code)+
      '<p>'+text('只授权面前属于自己的设备。请勿扫描别人发来的二维码。','Only authorize your own device in front of you. Never approve a QR code someone sent you.')+'</p>'+
      '<p class="pair-warning">'+text('新设备将长期使用公开厅和邀请房身份，拥有相同的房主权限。当前无法撤销。','The new device will keep both identities and host privileges. Access cannot currently be revoked.')+'</p>'+
      button('approve',text('数字一致，授权此设备','Numbers match · Authorize')))
    el('approve').onclick=async e=>{
      if (!live()) return
      e.currentTarget.disabled=true
      try {
        const roots=await Promise.all([browserIdentity(false),browserIdentity(true)])
        if (!live()) return
        const packet=await approveRequest(request,roots,[readProfile('profile'),readProfile('lobbyProfile')])
        const stamp=await identityCode(roots[0].id), peer=await createIdentity()
        if (!live()) return
        stage='sent'
        show(text('请在新设备上确认','Confirm on the new device'),
          '<p>'+text('核对邀请房身份指纹','Check the private-room fingerprint')+'</p>'+
          '<code dir="ltr">'+stamp+'</code><p>'+text('请保持页面打开，直到另一台设备显示相同指纹。','Keep this page open until the new device shows the same fingerprint.')+'</p>'+
          '<details id="device-options"><summary>'+text('手动传回授权凭证','Transfer approval manually')+'</summary>'+
          '<label for="device-export">'+text('只粘贴到正在关联的设备','Paste only on the device being linked')+'</label>'+
          '<textarea id="device-export" readonly dir="ltr" spellcheck="false"></textarea>'+button('copy',text('复制授权凭证','Copy approval'),'outline')+'</details>')
        el('export').value=JSON.stringify(packet)
        copy('export','copy')
        connect(peer,id=>{
          if (id===request.ticket.owner && live()) connection?.send(id,packet)
        },async(id,data,voice)=>{
          if (!voice && id===request.ticket.owner && data?.kind==='saved' && data.room===request.ticket.room && live()) {
            stage='done'
            disconnect()
            show(text('设备已关联','Device linked'),'<p>'+text('两台设备可以独立使用同一身份。','Both devices can use the same identity independently.')+'</p>')
          }
        })
      } catch {error(unavailable())}
    }
  }
  async function start() {
    rootInfo=await deviceStatus()
    if (!live()) return
    if (!hash && rootInfo.linked) return manage()
    const keys=hash?null:await newRequest()
    request=hash?await parseRequest(hash):keys.request
    if (!request) return error(invalid())
    const hex=await identityCode(request.ticket.room)
    if (!live()) return
    const digits=String(parseInt(hex.replaceAll(' ','').slice(0,12),16)%1000000).padStart(6,'0')
    timer=setTimeout(()=>error(invalid()),request.expires-Date.now())
    const code=digits.slice(0,3)+' '+digits.slice(3)
    if (keys) return begin(keys,code)
    return approve(code)
  }
  show(intro(),'<p>'+text('正在读取本机身份…','Reading local identity…')+'</p>')
  start().catch(()=>error(unavailable()))
  return close
}
