import test from 'node:test'
import assert from 'node:assert/strict'
import {clockSample, mixTiming, duration, diagnostics} from '../public/diagnostics.mjs'

test('four timestamps exclude echo processing and correct either clock direction', () => {
  for (const skew of [-1800,0,1800]) {
    const c=clockSample(3000,3010+skew,3080+skew,3090)
    assert.deepEqual(c,{at:3090,rtt:20,offset:skew})
    const f={received:3140,at:3120+skew,wait:300}
    assert.deepEqual(mixTiming(f,c,3150),{transit:20,queue:300,delay:320})
    assert.deepEqual(mixTiming(f,null,3150),{transit:null,queue:300,delay:null})
    assert.equal(mixTiming(f,c,6000),null)
  }
})

test('reject malformed, reordered and stale clock replies', () => {
  for(const sample of [[1,3,2,4],[3,1,1,2],[1,1,9,2],[10,10,11,6020],[1,null,3,4]]) {
    assert.equal(clockSample(...sample),null)
  }
})

test('short timing labels show up to two significant digits', () => {
  assert.deepEqual([null,-1,0,8,53,123,954,999,1000,1763,2043,12345].map(duration),
    ['—','—','0 ms','8 ms','53 ms','120 ms','950 ms','1 s','1 s','1.8 s','2 s','12 s'])
})

test('no unsolicited timing claims or reports when diagnostics are closed', () => {
  const sent=[]
  const d=diagnostics({self:'a',owner:'b',audio:{timing:()=>({running:true})},
    send:(id,m)=>sent.push(m),stats:async()=>null})
  const people=new Map([['a',{muted:false}],['b',{muted:false}]])
  d.sync(people,['a','b'],'b')
  assert.equal(d.snapshot(),null)
  d.share(true)
  assert.equal(sent.length,0)
  try {
    d.toggle(true)
    d.sync(people,['a','b'],'b')
    d.receive('b',{kind:'heard',at:Date.now(),delay:70})
    assert.equal(d.snapshot().rows.get('b').back,null)
    assert.deepEqual(sent.map(m=>m.kind),['probe'])
    d.share(true)
    assert.equal(sent.at(-1).rows.length,1)
  } finally {d.close()}
  assert.deepEqual(sent.at(-1),{kind:'readings',rows:[]})
})
