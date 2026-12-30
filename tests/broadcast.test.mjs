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
