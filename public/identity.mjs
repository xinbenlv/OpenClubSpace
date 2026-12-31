import { createIdentity } from './control.mjs'

// Keep the original "me" record and its room ownership. The open lounge has
// a different key so strangers cannot match the two by their public key.
function openStore() {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('earshot',1)
    request.onerror=reject
    request.onupgradeneeded=()=>request.result.createObjectStore('identity')
    request.onblocked=()=>{request.onsuccess=()=>request.result.close();reject()}
    request.onsuccess=()=>resolve(request.result)
  })
}
function lookup(db,slot,candidate) {
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('identity',candidate?'readwrite':'readonly')
    const store=tx.objectStore('identity')
    const get=store.get(slot)
    get.onsuccess=()=>{
      // A second tab may already have saved the winning key during generation.
      if (!get.result && candidate) store.add(candidate,slot)
    }
    tx.oncomplete=()=>resolve(get.result || candidate)
    tx.onabort=tx.onerror=reject
  })
}
export async function browserIdentity(publicRoom) {
  const slot=publicRoom?'lobby':'me'
  let db, fresh
  try {
    db=await openStore()
    const saved=await lookup(db,slot)
    if (saved) return saved
    fresh=await createIdentity()
    return await lookup(db,slot,fresh)
  } catch {
    return {...(fresh || await createIdentity()),temporary:true}
  } finally {
    db?.close()
  }
}

// Display only. Follow and moderation decisions use the complete verified ID.
export async function identityCode(id) {
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(id))
  return Array.from(new Uint8Array(hash,0,8),v=>v.toString(16).padStart(2,'0'))
    .join('').toUpperCase().match(/.{4}/g).join(' ')
}
