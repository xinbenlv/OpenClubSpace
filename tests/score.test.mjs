// Run node --test score.test.mjs. All identities and clocks are test-local.
import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {createScore} from '../public/score.mjs';

const alg = {name:'ECDSA',hash:'SHA-256'};
const {subtle} = webcrypto;
const bytes = s => new TextEncoder().encode(s);

async function setup() {
  const keys = new Map();
  const branches = new Map([['alice','red'],['bob','blue'],['carol','blue'],
    ['dan','green'],['relay','red'],['r2','blue'],['watch','yellow']]);
  const state = {t:1_800_000_000_000, checks:0};
  for (const id of branches.keys()) keys.set(id, await subtle.generateKey(
    {name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']));
  function ledger(self,overrides={}) {
    return createScore({room:'lab/1', self, now:()=>state.t,
      branchOf:who=>branches.get(who),
      sign: async text=>Buffer.from(await subtle.sign(alg,keys.get(self).privateKey,bytes(text))).toString('base64'),
      verify: async (id,text,sig)=>{
        state.checks++;
        return subtle.verify(alg,keys.get(id).publicKey,Buffer.from(sig,'base64'),bytes(text));
      },
      ...overrides});
  }
  function packet(seq=1,via='relay') {
    return {source:'source/v1',seq,via,deadline:state.t+100};
  }
  async function receipt(by,seq=1,via='relay') {
    const l = ledger(by);
    assert.ok(l.heard(packet(seq,via)));
    return (await l.flush())[0];
  }
  return {ledger, state, branches, packet, receipt};
}

test('only the first on-time copy is eligible, separated by stream and room',async()=>{
  const {ledger,packet,state} = await setup();
  const l = ledger('alice');
  for (const seq of [-1,NaN,1.5,'0',Number.MAX_SAFE_INTEGER+1]) assert.equal(l.heard(packet(seq)),false);
  assert.equal(l.heard({...packet(),deadline:state.t-1}),false);
  assert.equal(l.heard(packet(1,'alice')),false);
  assert.equal(l.heard(packet()),true);
  assert.equal(l.heard(packet(1,'bob')),false);
  assert.equal(l.heard(packet(3)),true);
  assert.equal(l.heard({...packet(),source:'source/v2'}),true);
  const [one,two] = await l.flush();
  assert.deepEqual(one.seqs,[1,3]);
  assert.deepEqual(two.seqs,[1]);
  assert.equal(l.stats('relay').direct,1);
  assert.equal(l.value('bob'),0);
  l.heard(packet(4));
  assert.deepEqual(await l.flush(),[]);
  state.t+=2000;
  assert.deepEqual((await l.flush())[0].seqs,[4]);
});

test('local sending log, designated sender, expiry, duplicate races',async()=>{
  const {ledger,state,receipt,packet}=await setup();
  const relay=ledger('relay'), r=await receipt('bob');
  assert.equal(await relay.accept(r,'bob'),false);
  assert.equal(relay.sent({...packet(),to:'bob'}),true);
  assert.equal(relay.sent({...packet(),to:'bob'}),false);
  assert.equal(await relay.accept(r,'alice'),false);
  assert.deepEqual((await Promise.all([relay.accept(r,'bob'),relay.accept(r,'bob')])).sort(),[false,true]);
  assert.equal(await relay.accept(r,'bob'),false);
  assert.equal(relay.stats('relay').witnesses,1);
  assert.equal(relay.stats('relay').branches,1);
  const mark=relay.value('relay');
  const old=await receipt('bob',2);
  relay.sent({...packet(2),to:'bob'});
  state.t+=31000;
  assert.equal(await relay.accept(old,'bob'),false);
  state.t+=59000;
  assert.equal(relay.value('relay'),mark/2);
});

test('signature binds participants, stream, time, sequences and room',async()=>{
  const {ledger,state,packet,receipt}=await setup();
  const watch=ledger('watch'), r=await receipt('bob');
  watch.heard(packet(1,'alice'));
  watch.heard(packet(2,'alice'));
  watch.heard({...packet(1,'alice'),source:'other'});
  for (const patch of [{room:'lab/2'},{source:'other'},{at:r.at+1},{via:'r2'},
      {by:'alice'},{seqs:[2]},{seqs:[1,1]},{seqs:[1,2]},{kind:'bad'},{at:r.at+11000}]) {
    assert.equal(await watch.accept({...r,...patch},patch.by||r.by),false);
  }
  const other = ledger('watch',{room:'lab/2'});
  other.heard(packet());
  assert.equal(await other.accept({...r,room:'lab/2'},'bob'),false);
  state.t+=1000;
  assert.equal(await watch.accept(r,'relay'),true);
  assert.equal(await watch.accept(await receipt('bob',1,'r2'),'r2'),false);
  assert.equal(watch.value('r2'),0);
});

test('one local branch contributes at most one strongest witness, no unknown boost',async()=>{
  const {ledger,branches,packet,receipt}=await setup();
  const watch=ledger('watch');
  watch.heard(packet(1,'alice'));
  assert.equal(await watch.accept(await receipt('alice'),'relay'),true);
  assert.equal(watch.value('relay'),0);
  await watch.accept(await receipt('bob'),'relay');
  const one=watch.value('relay');
  await watch.accept(await receipt('carol'),'relay');
  assert.equal(watch.value('relay'),one);
  await watch.accept(await receipt('dan'),'relay');
  assert.equal(watch.value('relay'),2*one);
  assert.ok(one>0 && watch.value('relay')<watch.value('alice'));
  assert.equal(watch.stats('relay').branches,2);
  branches.delete('relay');
  assert.equal(watch.value('relay'),0);
});

test('unseen and oversized receipts fail before verification, verifier has a rate limit',async()=>{
  const {ledger,state,receipt,packet}=await setup();
  const watch=ledger('watch'),r=await receipt('bob');
  assert.equal(await watch.accept(r,'bob'),false);
  watch.heard(packet());
  for(const bad of [null,{}, {...r,seqs:Array(129).fill(1)}, {...r,sig:'x'.repeat(1025)}])
    assert.equal(await watch.accept(bad,'bob'),false);
  assert.equal(state.checks,0);
  for(let i=0;i<20;i++) assert.equal(await watch.accept({...r,sig:'bad'},'bob'),false);
  assert.equal(state.checks,8);
  state.t+=1000;
  assert.equal(await watch.accept(r,'bob'),true);
});

test('signing outages do not block local observations, batch size is bounded',async()=>{
  const {ledger,packet}=await setup();
  const watch=ledger('watch',{sign:async()=>{throw Error('offline')}});
  watch.heard(packet());
  assert.deepEqual(await watch.flush(),[]);
  assert.ok(watch.value('relay')>0);
  const bob=ledger('bob');
  for(let n=0;n<180;n++) bob.heard(packet(n));
  assert.equal((await bob.flush())[0].seqs.length,128);
});
