import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createIdentity} from '../public/control.mjs'
import {broadcast} from '../public/broadcast.mjs'

const wait=n=>new Promise(resolve=>setTimeout(resolve,n))
test('two volunteers deliver a single authenticated copy with signed receipts and failover', async t=>{
  const identities=await Promise.all(Array.from({length:4},createIdentity))
  const ids=identities.map(p=>p.id), [owner,a,b,listener]=ids
  const people=new Map(ids.map((id,i)=>[id,{branch:id,relay:i===1||i===2}]))
  const nodes=new Map(),played=new Map(),wire=[]
  let emit,disabled,corrupt
  for(const me of identities) {
    const audio={
      capture(cb){if (me.id===owner) emit=cb},reset(){},
      packet(source,n) {
        const trace=played.get(me.id)??[]
        trace.push(n);played.set(me.id,trace);return true
      }}
    const send=(to,data,voice)=>{
      if (me.id===disabled) return false
      wire.push([me.id,to,data.kind])
      if (voice && corrupt===me.id) data={...data,voice:'x'.repeat(2136)}
      const receiver=nodes.get(to)
      if (voice) receiver.hear(me.id,data,[owner])
      else receiver.receipt(me.id,data)
      return true
    }
    const service=broadcast({me,room:'trial',send,people,audio})
    nodes.set(me.id,service)
    service.route(owner,[owner])
    t.after(()=>service.close())
  }
  const voice='A'.repeat(2136)
  await emit(voice);await wait(230)
  assert.deepEqual(played.get(listener),[0])
  for(const via of [a,b]) assert.ok(wire.some(([x,y,k])=>x===via&&y===listener&&k==='mix'))
  disabled=a
  await emit(voice);await wait(230)
  assert.deepEqual(played.get(listener),[0,1])
  corrupt=b
  await emit(voice);await wait(60)
  assert.deepEqual(played.get(listener),[0,1])
  await wait(230)
  assert.deepEqual(played.get(listener),[0,1,2])
  disabled=corrupt=null
  await wait(1610)
  assert.ok(wire.some(([x,y,k])=>x===listener&&[a,b].includes(y)&&k==='receipt'))
  assert.ok(nodes.get(owner).value(a)>0||nodes.get(owner).value(b)>0)
  people.get(a).relay=people.get(b).relay=false
  for(const n of nodes.values()) n.route(owner,[owner])
  await emit(voice);await wait(100)
  assert.deepEqual(played.get(listener),[0,1,2,3])
})

// Exercise the real origin, both redundant routes and the receiving gate
// independently. Save packets on the wire to control their arrival order.
async function roomWithRelay(t) {
  const [host, guest, a, b] = await Promise.all(Array.from({length:4}, createIdentity))
  const ids = [host.id, guest.id, a.id, b.id]
  const people = new Map(ids.map((id,i) => [id,{branch:id, relay:i >= 2}]))
  const stage = [host.id], voice = Buffer.alloc(1600,128).toString('base64')
  const wire = [], played = [], captures = []
  const hostMix = broadcast({me:host, room:'routing', people,
    send(to,frame) { wire.push({to,frame}); return true },
    audio:{capture(fn){captures.push(fn)},reset(){}}})
  const receiver = broadcast({me:guest, room:'routing', people, send(){return true},
    audio:{capture(){},reset(){},packet(source,n){played.push([source,n]);return true}}})
  t.after(()=>{hostMix.close();receiver.close()})
  hostMix.route(host.id,stage)
  receiver.route(host.id,stage)
  async function next() {
    const at = wire.length
    await captures.at(-1)(voice)
    return wire.slice(at).find(m=>m.to===a.id).frame
  }
  return {hostMix,receiver,stage,ids,played,wire,next,voice,captures,people}
}

test('a direct copy and two relay copies race, even across a temporary mixer change', async t => {
  const {receiver,stage,ids,played,next,people}=await roomWithRelay(t)
  const [host,self,a,b]=ids
  const first=await next()
  await Promise.all([a,b,host].map(via=>receiver.hear(via,first,stage)))
  assert.deepEqual(played,[[first.source,0]])
  receiver.route(b,[host,b])
  receiver.route(host,stage)
  await receiver.hear(host,first,stage)
  assert.equal(played.length,1)
  people.delete(host) // a volunteer is the only path to the current mixer
  const second=await next()
  await receiver.hear(a,second,stage)
  await receiver.hear(self,second,stage)
  assert.deepEqual(played,[[first.source,0],[first.source,1]])
})

test('in-flight mixes cannot cross the stage boundary, a replaced peer or room close', async t => {
  const {receiver,stage,ids,played,next,people}=await roomWithRelay(t)
  const [host,self,a]=ids
  const pending=receiver.hear(a,await next(),stage)
  receiver.route(host,[host,self])
  await pending
  await receiver.hear(a,await next(),stage) // caller still holds a stale roster
  assert.equal(played.length,0)
  receiver.route(host,stage)
  const stale=receiver.hear(a,await next(),stage)
  receiver.route(host,[host,self])
  receiver.route(host,stage)
  await stale
  const reconnect=receiver.hear(a,await next(),stage)
  people.set(a,{branch:a,relay:true})
  await reconnect
  assert.equal(played.length,0)
  await receiver.hear(a,await next(),stage)
  assert.equal(played.length,1)
  const afterClose=receiver.hear(a,await next(),stage)
  receiver.close()
  await afterClose
  assert.equal(played.length,1)
})

test('a late packet from a previous stream cannot steal playback after repeated restarts', async t => {
  const {hostMix,receiver,stage,ids,played,next}=await roomWithRelay(t)
  const [host,,a]=ids
  const first=await next()
  const late=await next()
  await receiver.hear(a,first,stage)
  for (let i=0;i<24;i++) {
    hostMix.route(null,stage)
    hostMix.route(host,stage)
    const packet=await next()
    await receiver.hear(a,packet,stage)
    await receiver.hear(host,late,stage)
    assert.deepEqual(played.at(-1),[packet.source,0])
    assert.equal(played.length,i+2)
  }
  assert.equal(new Set(played.map(([source])=>source)).size,25)
})

test('a departing speaker cannot receive a partial block or a pending origin backup', async t => {
  const {hostMix,stage,ids,captures,voice,wire}=await roomWithRelay(t)
  const [host,guest]=ids
  await captures.at(-1)(voice)
  hostMix.route(host,[host,guest])
  const old=captures.at(-1)
  const pending=old(voice)
  hostMix.route(host,stage)
  await pending
  await old(voice)
  await wait(145)
  assert(!wire.some(m=>m.to===guest))
  assert.equal(captures.at(-2),null)
  assert.notEqual(captures.at(-1),old)
  await captures.at(-1)(voice)
  await wait(145)
  assert.equal(wire.filter(m=>m.to===guest).length,1)
})

test('a relay joining late cannot send an old mix back to a contributor who just stepped down', async t=>{
  const {hostMix,receiver,stage,ids,people,played,next}=await roomWithRelay(t)
  const [host,guest,a]=ids
  hostMix.route(host,[host,guest])
  receiver.route(host,[host,guest])
  const old=await next()
  assert.deepEqual(old.omit,[guest.slice(-12)])
  hostMix.route(host,stage)
  receiver.route(host,stage)
  const forwarded=[]
  const relay=broadcast({me:{id:a},room:'routing',people,
    audio:{capture(){},reset(){},packet(){return false}},
    send(to){forwarded.push(to);return true}})
  t.after(()=>relay.close())
  relay.route(host,stage)
  await relay.hear(host,old,stage)
  assert(!forwarded.includes(guest))
  await receiver.hear(a,old,stage)
  assert.equal(played.length,0)
  const fresh=await next()
  assert.equal(fresh.omit,undefined)
  await relay.hear(host,fresh,stage)
  assert(forwarded.includes(guest))
  // A false exclusion on one branch must not consume the good copy.
  await receiver.hear(a,{...fresh,omit:old.omit},stage)
  assert.equal(played.length,0)
  await receiver.hear(host,fresh,stage)
  assert.equal(played.length,1)
})
