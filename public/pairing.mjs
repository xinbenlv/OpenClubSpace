// Payloads are deliberately limited to public values. The request travels in
// the fragment, and an authorization is only usable with both local keys.
import {authorizeDevice, createIdentity, validDeviceGrant, sign, verify} from './control.mjs'
import {issue, validate} from './ticket.mjs'
import {profileFields} from './social.mjs'

export const lifetime=5*60*1000
const key=value=>typeof value==='string' && /^[\w-]{87}$/.test(value)
async function title(expires,lobby) {
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(lobby))
  const digest=btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+','-').replaceAll('/','_')
  return 'D1.'+expires.toString(36)+'.'+digest.slice(0,26)
}
export function fresh(expires,now=Date.now()) {
  return Number.isSafeInteger(expires) && expires>now && expires<=now+lifetime+30000
}
export async function newRequest() {
  // Never reuse a browser's original signing keys as another identity's devices.
  const [me,lobby]=await Promise.all([createIdentity(),createIdentity()])
  const expires=Date.now()+lifetime
  const ticket=await issue(me,await title(expires,lobby.id))
  const hash='#pair='+[expires,me.id,lobby.id,ticket.n,ticket.s,ticket.room].join('.')
  return {me,lobby,hash,request:{expires,ticket,other:lobby.id}}
}
export async function parseRequest(hash) {
  if (typeof hash!=='string' || hash.length>420 || !hash.startsWith('#pair=')) return null
  const fields=hash.slice(6).split('.')
  const [time,owner,other,n,s,room]=fields, expires=Number(time)
  if (fields.length!==6 || !/^\d{13}$/.test(time) || !fresh(expires) ||
      !key(owner) || !key(other) || other===owner || s.length!==86) return null
  const ticket={room,owner,title:await title(expires,other),n,s,chain:[]}
  return await validate(ticket) ? {expires,ticket,other} : null
}

const receiptText=({room,me,lobby,profiles})=>JSON.stringify([
  'earshot/device-pair/1',room,me.id,me.device,me.grant,lobby.id,lobby.device,lobby.grant,profiles
])
export async function approveRequest({expires,ticket,other},roots,profiles) {
  if (!fresh(expires) || roots.some(r=>r.temporary) || roots[0].id===roots[1].id) throw Error('Invalid request')
  const [me,lobby]=await Promise.all([authorizeDevice(roots[0],ticket.owner),authorizeDevice(roots[1],other)])
  const receipt={kind:'pair',room:ticket.room,me,lobby,profiles:profiles.map(profileFields)}
  // Cover both identities and the optional profile snapshots together.
  receipt.sig=await sign(roots[0],receiptText(receipt))
  return receipt
}

export async function receiveGrant(keys,data) {
  if (!fresh(keys.request.expires) || data?.kind!=='pair' || data.room!==keys.request.ticket.room ||
      data.me?.device!==keys.me.id || data.lobby?.device!==keys.lobby.id ||
      !Array.isArray(data.profiles) || data.profiles.length!==2 || data.sig?.length!==86 ||
      new Set([data.me.id,data.lobby.id,keys.me.id,keys.lobby.id]).size!==4) return null
  const profiles=data.profiles.map(profileFields)
  if (!await validDeviceGrant(data.me) || !await validDeviceGrant(data.lobby) ||
      !await verify(data.me.id,receiptText({...data,profiles}),data.sig)) return null
  // Keep network objects out of storage. Attach only this browser's CryptoKeys.
  const record=({id,device,grant},local)=>({id,device,grant,privateKey:local.privateKey})
  return {me:record(data.me,keys.me),lobby:record(data.lobby,keys.lobby),profiles}
}
