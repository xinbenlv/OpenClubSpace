import test from 'node:test'
import assert from 'node:assert/strict'
import {createIdentity,sign,verify} from '../public/control.mjs'
import {newRequest,parseRequest,approveRequest,receiveGrant,fresh,lifetime} from '../public/pairing.mjs'

test('only a current, signed pairing request selects the two new device keys',async()=>{
  const a=await newRequest(), b=await newRequest()
  assert.deepEqual(await parseRequest(a.hash),a.request)
  assert.equal(await parseRequest(a.hash.replace(a.lobby.id,b.lobby.id)),null)
  assert.equal(await parseRequest(a.hash.replace(a.me.id,b.me.id)),null)
  assert.equal(await parseRequest(a.hash+'.extra'),null)
  assert(!fresh(a.request.expires,a.request.expires))
  assert(!fresh(Date.now()+lifetime*2))
})
test('QR approval carries only public grants and binds both profiles to the intended browser',async()=>{
  const roots=await Promise.all([createIdentity(),createIdentity()])
  const keys=await newRequest(), other=await newRequest()
  const data=await approveRequest(keys.request,roots,[{name:'Rowan',avatar:0,raw:'unused'},null])
  assert.doesNotMatch(keys.hash+JSON.stringify(data),/privateKey|unused/)
  const saved=await receiveGrant(keys,JSON.parse(JSON.stringify(data)))
  assert.deepEqual(saved.profiles,[{name:'Rowan',avatar:0},null])
  for (const [i,k] of ['me','lobby'].entries()) {
    assert.equal(saved[k].privateKey,keys[k].privateKey)
    assert.notEqual(saved[k].privateKey,roots[i].privateKey)
    assert(!saved[k].privateKey.extractable)
    assert(await verify(roots[i].id,'hello',await sign(saved[k],'hello')))
  }
  assert.equal(await receiveGrant(other,data),null)
  assert.equal(await receiveGrant(keys,{...data,profiles:[null,null]}),null)
  assert.equal(await receiveGrant(keys,{...data,room:other.request.ticket.room}),null)
  assert.equal(await receiveGrant(keys,{...data,lobby:data.me}),null)
  keys.request.expires=Date.now()-1
  assert.equal(await receiveGrant(keys,data),null)
  await assert.rejects(approveRequest(keys.request,roots,[null,null]))
})
