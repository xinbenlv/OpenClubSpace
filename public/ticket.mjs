// Forwardable invites authenticate the room and sharing path. They grant no stage privileges.
import { sign, verify, validSignatureShape } from './control.mjs'

const encode = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
const nonce = () => encode(crypto.getRandomValues(new Uint8Array(16)))
const validNonce = n => typeof n === 'string' && /^[\w-]{21}[AQgw]$/.test(n)
const token = (s, size) => typeof s === 'string' && s.length === size && /^[\w-]+$/.test(s)
const validTitle = s => typeof s === 'string' && s.length <= 80 && s.trim() !== '' &&
  [...s].length <= 40 && !/[\p{Cc}\p{Cs}]/u.test(s)
const root = (owner, title, n) => JSON.stringify(['earshot/room/1', owner, title, n])
const child = (room, s, prefix, by, n) => JSON.stringify(['earshot/share/1', room, s, prefix, by, n])
async function digest(text) {
  return encode(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
}

export async function issue(me, title) {
  if (!validTitle(title)) throw Error('invalidTitle')
  const owner = me.id, n = nonce(), text = root(owner, title, n)
  const room = await digest(text), s = await sign(me, text)
  if (!await verify(owner, text, s)) throw Error('房主身份不匹配')
  return {room, owner, title, n, s, chain:[]}
}

export async function validate(ticket) {
  try {
    if (!ticket || Object.keys(ticket).sort().join(',') !== 'chain,n,owner,room,s,title') return false
    const {room, owner, title, n, s, chain} = ticket
    if (!validTitle(title) || !validNonce(n) || !token(room,43) || !token(owner,87) ||
        !validSignatureShape(s) || !Array.isArray(chain) || chain.length > 4) return false
    const seen = new Set([n]), steps = []
    for (const step of chain) {
      if (!Array.isArray(step) || step.length !== 3) return false
      const [by, id, sig] = step
      if (!token(by,87) || !validNonce(id) || !validSignatureShape(sig) || seen.has(id)) return false
      seen.add(id)
      steps.push([by,id,sig])
    }
    const text = root(owner,title,n)
    if (await digest(text) !== room || !await verify(owner,text,s)) return false
    for (const [i,[by,id,sig]] of steps.entries()) {
      if (!await verify(by,child(room,s,steps.slice(0,i),by,id),sig)) return false
    }
    return true
  } catch { return false }
}

export async function extend(me, ticket) {
  if (!await validate(ticket)) throw Error('邀请链接无效')
  if (ticket.chain.length === 4) return ticket
  const by = me.id, id = nonce()
  const text = child(ticket.room,ticket.s,ticket.chain,by,id)
  const sig = await sign(me,text)
  if (!await verify(by,text,sig)) throw Error('分享者身份不匹配')
  return {...ticket, chain:[...ticket.chain,[by,id,sig]]}
}

// Only first-hop invites signed by the host count as distinct branches. Re-signing a shorter chain adds no independent witness.
export function branch(ticket) {
  const first = ticket.chain[0]
  return first?.[0] === ticket.owner ? first[1] : ticket.n
}
