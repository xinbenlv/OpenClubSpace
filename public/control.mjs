// Signed role changes for one room. The invitation link pins the room and owner's public key.
const utf8 = new TextEncoder()
const curve = { name: 'ECDSA', namedCurve: 'P-256' }
const algorithm = { name: 'ECDSA', hash: 'SHA-256' }
const encode = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
function decode(s, size) {
  if (typeof s !== 'string' || s.length !== Math.ceil(size * 4 / 3)) throw Error('invalid length')
  const bytes = Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0))
  if (bytes.length !== size || encode(bytes) !== s) throw Error('invalid encoding')
  return bytes
}
function publicKey(id) {
  const raw = decode(id, 65)
  if (raw[0] !== 4) throw Error('invalid public key')
  return crypto.subtle.importKey('raw', raw, curve, false, ['verify'])
}
export async function createIdentity() {
  const pair = await crypto.subtle.generateKey(curve, false, ['sign', 'verify'])
  return { id: encode(await crypto.subtle.exportKey('raw', pair.publicKey)), privateKey: pair.privateKey }
}
// Only a native root signature can authorize a device. Keep the grant and
// the device's signed message in separate namespaces from room events.
const grantText = (id,device) => JSON.stringify(['earshot/device-grant/1',id,device])
const deviceText = (id,device,text) => JSON.stringify(['earshot/device-message/1',id,device,text])
const native = me => !('device' in me) && !('grant' in me)
const rawShape = s => typeof s === 'string' && /^[\w-]{85}[AQgw]$/.test(s)
export function validSignatureShape(sig) {
  if (rawShape(sig)) return true
  if (typeof sig !== 'string' || sig.length !== 261) return false
  const [device,grant,message] = sig.split('.')
  try {
    return rawShape(grant) && rawShape(message) && decode(device,65)[0] === 4
  } catch { return false }
}
async function signRaw(privateKey, text) {
  return encode(await crypto.subtle.sign(algorithm, privateKey, utf8.encode(text)))
}
function verifyRaw(key, text, sig) {
  return crypto.subtle.verify(algorithm, key, decode(sig,64), utf8.encode(text))
}
export async function authorizeDevice(root, device) {
  const {id,privateKey} = root
  if (!native(root) || privateKey?.extractable !== false || id === device) throw Error('Invalid root')
  const key = await publicKey(id)
  await publicKey(device)
  const text = grantText(id,device)
  const grant = await signRaw(privateKey,text)
  if (!await verifyRaw(key,text,grant)) throw Error('Root identity mismatch')
  return {id,device,grant}
}
async function grantedKey(id,device,grant) {
  if (id === device || !rawShape(grant)) return null
  const key = await publicKey(device)
  const root = await publicKey(id)
  return await verifyRaw(root,grantText(id,device),grant) ? key : null
}
export async function validDeviceGrant(record) {
  try {
    return !!await grantedKey(record.id,record.device,record.grant)
  } catch { return false }
}
export async function sign(me, dataString) {
  if (typeof dataString !== 'string') throw TypeError('Expected text')
  if (native(me)) return signRaw(me.privateKey,dataString)
  const {id,device,grant,privateKey} = me
  if (privateKey?.extractable !== false || !await validDeviceGrant({id,device,grant}))
    throw Error('Invalid device grant')
  const sig = await signRaw(privateKey,deviceText(id,device,dataString))
  return [device,grant,sig].join('.')
}
export async function verify(id, dataString, signature) {
  try {
    if (typeof dataString !== 'string' || !validSignatureShape(signature)) return false
    if (signature.length === 86) return await verifyRaw(await publicKey(id),dataString,signature)
    const [device,grant,sig] = signature.split('.')
    const key = await grantedKey(id,device,grant)
    return !!key && await verifyRaw(key,deviceText(id,device,dataString),sig)
  } catch { return false }
}

const verbs = ['revoke', 'leave', 'remove', 'decline', 'grant', 'invite', 'accept']
const self = ['accept', 'decline', 'leave']
const delegated = ['invite', 'remove']
const isHash = value => typeof value === 'string' && /^[\w-]{43}$/.test(value)
const blank = () => ({ seats: new Map(), mods: new Map(), invites: new Map(), head: null })
function apply(s, e, owner) {
  const { by, op, target: t, auth, ref } = e
  if (t === owner) return false
  if (self.includes(op) && t !== by) return false
  if (!self.includes(op) && by !== owner &&
      (!delegated.includes(op) || !auth || s.mods.get(by)?.id !== auth)) return false
  const seat = s.seats.get(t), mod = s.mods.get(t), invite = s.invites.get(t)
  function demote() {
    s.mods.delete(t)
    for (const [key, i] of s.invites) if (i.by === t) s.invites.delete(key)
  }
  switch (op) {
    case 'invite':
      if (seat || invite || s.seats.size >= 9) return false
      s.invites.set(t, e)
      break
    case 'accept':
    case 'decline':
      if (!invite || invite.id !== ref) return false
      s.invites.delete(t)
      if (op === 'accept') {
        if (s.seats.size >= 9) return false
        s.seats.set(t, e)
        if (s.seats.size === 9) s.invites.clear()
      }
      break
    case 'grant':
      if (mod || !seat || seat.id !== ref) return false
      s.mods.set(t, e)
      break
    case 'revoke':
      if (!mod || mod.id !== ref) return false
      demote()
      break
    case 'remove':
    case 'leave':
      if (!seat || seat.id !== ref || (op === 'remove' && mod && by !== owner)) return false
      demote()
      s.seats.delete(t)
      break
    default: return false
  }
  s.head = e
  return true
}

// Equal clocks: process revocations first, then use a stable event digest as the tiebreaker.
const order = (a,b) => a.n - b.n || verbs.indexOf(a.op) - verbs.indexOf(b.op)
  || (a.id < b.id ? -1 : a.id === b.id ? 0 : 1)
export function createControl({room, owner, me}) {
  if (typeof room !== 'string' || !room || !owner || !me?.id) throw Error('Invalid room identity')
  const log = new Map(), pending = new Map()
  let s = blank(), tail = Promise.resolve()
  function serial(fn) {
    const job = tail.then(fn)
    tail = job.catch(() => {})
    return job
  }
  function body(e) {
    return JSON.stringify(['earshot/roles/1',room,owner,e.by,e.op,e.target,e.n,e.prev,e.auth,e.ref])
  }
  async function check(input) {
    const {by, op, target, n, prev, auth, ref, sig} = input
    if (!verbs.includes(op) || !Number.isSafeInteger(n) || n < 1 ||
        !(n === 1 ? prev === '' : isHash(prev)) ||
        !(op === 'invite' ? ref === '' : isHash(ref)) ||
        !(delegated.includes(op) && by !== owner ? isHash(auth) : auth === '') ||
        (self.includes(op) ? by !== target : !delegated.includes(op) && by !== owner) ||
        target === owner || typeof target !== 'string' || target.length !== 87 ||
        typeof by !== 'string' || by.length !== 87) return null
    const e = {by, op, target, n, prev, auth, ref, sig}
    const data = body(e)
    if (!await verify(by, data, sig)) return null
    if (op === 'invite') await publicKey(target)
    e.id = encode(await crypto.subtle.digest('SHA-256', utf8.encode(data)))
    return Object.freeze(e)
  }
  function linked(e) {
    const p = log.get(e.prev), a = log.get(e.auth), r = log.get(e.ref)
    if ((e.prev && !p) || (e.auth && !a) || (e.ref && !r)) return null
    if (e.n !== (p?.n || 0) + 1) return false
    if (a && !(a.n < e.n && a.op === 'grant' && a.target === e.by)) return false
    const kind = e.op === 'revoke' ? 'grant' : ['accept','decline'].includes(e.op) ? 'invite' : 'accept'
    return !r || (r.n < e.n && r.op === kind && r.target === e.target)
  }
  function replay() {
    s = blank()
    const active = new Set()
    for (const e of [...log.values()].sort(order)) if (apply(s,e,owner)) active.add(e.id)
    return active
  }
  async function importEvents(events) {
    const incoming = []
    for (const x of events) {
      // Many neighbours send the same history upon entry. A known digest can
      // only suppress this redundant copy, never admit an unverified event.
      if (x && log.has(x.id)) continue
      try {
        const e = await check(x)
        if (e && !log.has(e.id)) incoming.push(e)
      } catch { /* Ignore malformed wire data. */ }
    }
    if (!incoming.length) return false
    const added = []
    for (const e of [...pending.values(), ...incoming].sort(order)) {
      if (log.has(e.id)) continue
      const ready = linked(e)
      if (ready === null) {
        if (pending.size >= 128) pending.delete(pending.keys().next().value)
        pending.set(e.id,e)
        continue
      }
      pending.delete(e.id)
      if (!ready) continue
      log.set(e.id, e)
      added.push(e)
    }
    if (!added.length) return false
    const active = replay()
    return added.some(e => active.has(e.id))
  }
  function act(op, target) {
    return serial(async () => {
      if (self.includes(op)) target ??= me.id
      const ref = op === 'invite' ? '' : (op === 'revoke' ? s.mods :
        ['accept','decline'].includes(op) ? s.invites : s.seats).get(target)?.id
      const e = { by: me.id, op, target, n: (s.head?.n || 0) + 1, prev: s.head?.id || '',
        auth: delegated.includes(op) && me.id !== owner ? s.mods.get(me.id)?.id : '', ref }
      if (!verbs.includes(op) || ref === undefined || e.auth === undefined) throw Error('操作无效或权限不足')
      e.sig = await sign(me,body(e))
      const checked = await check(e)
      if (!checked || !apply(s,checked,owner)) throw Error('角色或麦位已变动，无法执行操作')
      log.set(checked.id,checked)
      return checked
    })
  }
  function state(onlineIds) {
    const cohosts = [...s.mods.keys()]
    const speakers = [...s.seats.keys()].filter(id => !s.mods.has(id))
    const online = onlineIds == null ? null : new Set(onlineIds)
    const host = [owner,...cohosts].find(id => !online || online.has(id)) ?? null
    return { owner, cohosts, speakers, stage: [owner,...cohosts,...speakers], invites:[...s.invites.keys()], host }
  }
  return { act, state, snapshot: () => [...log.values()].sort(order),
    receive: event => serial(() => importEvents([event])),
    merge: events => serial(() => Array.isArray(events) ? importEvents(events) : false) }
}
