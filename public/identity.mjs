import { createIdentity, validDeviceGrant } from './control.mjs'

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
export async function browserIdentity(publicRoom,linked=false) {
  const slot=publicRoom?'lobby':'me'
  let db, fresh
  try {
    db=await openStore()
    const selection=await lookup(db,'linked')
    if (!!selection?.active!==linked) throw Error('deviceChanged')
    if (linked) {
      const record=selection[slot]
      if (!await validDeviceGrant(record)) throw Error('deviceChanged')
      return record
    }
    const saved=await lookup(db,slot)
    if (saved) return saved
    fresh=await createIdentity()
    return await lookup(db,slot,fresh)
  } catch(error) {
    if (linked || error?.message==='deviceChanged') throw error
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

// A linked identity is an additional slot. Never replace either original key.
// The two authorizations become active together, in a single transaction.
export async function deviceStatus() {
  const db=await openStore()
  try {
    const [link,me,lobby]=await Promise.all(['linked','me','lobby'].map(k=>lookup(db,k)))
    return {
      local:me?.id || lobby?.id, localMe:me?.id, localLobby:lobby?.id,
      linked:link?.me?.id,
      active:link?.active===true,
      profiles:link?.active ? link.profiles : null
    }
  } finally { db.close() }
}

export async function saveDevice(record) {
  const db=await openStore()
  try {
    await new Promise((resolve,reject)=>{
      const tx=db.transaction('identity','readwrite')
      const store=tx.objectStore('identity')
      // add() also protects against a second concurrent pairing tab.
      store.add({me:record.me,lobby:record.lobby,profiles:record.profiles,active:true},'linked')
      tx.oncomplete=resolve
      tx.onabort=tx.onerror=reject
    })
  } finally { db.close() }
}

export async function selectDevice(active) {
  const db=await openStore()
  try {
    await new Promise((resolve,reject)=>{
      const tx=db.transaction('identity','readwrite')
      const store=tx.objectStore('identity'), read=store.get('linked')
      read.onsuccess=()=>{
        if (!read.result) return tx.abort()
        store.put({...read.result,active},'linked')
      }
      tx.oncomplete=resolve
      tx.onabort=tx.onerror=reject
    })
  } finally { db.close() }
}
