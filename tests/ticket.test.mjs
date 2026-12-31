// Run node --test tests/ticket.test.mjs from the repository root.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createIdentity, createControl } from '../public/control.mjs'
import { issue, validate, extend, branch } from '../public/ticket.mjs'

const [owner,a,b] = await Promise.all([createIdentity(),createIdentity(),createIdentity()])
const original = await issue(owner,'墨色晚风')
const left = await extend(owner,original), right = await extend(owner,original)
const next = await extend(a,left)
const roundTrip = t => JSON.parse(Buffer.from(Buffer.from(JSON.stringify(t)).toString('base64url'), 'base64url'))
const flip = s => (s[0] === 'A' ? 'B' : 'A') + s.slice(1)

test('bind the room to a public key, title and nonce while allowing independent invitation branches',async () => {
  assert.match(original.room,/^[\w-]{43}$/)
  assert.equal(original.owner,owner.id)
  assert.notEqual(original.room,(await issue(owner,original.title)).room)
  assert.equal(next.room,original.room)
  assert.notEqual(branch(left),branch(right))
  assert.equal(branch(left),branch(next))
  assert.notEqual(branch(left),branch(original))
  assert.equal(branch(await extend(a,original)),branch(original))
  assert.equal(original.chain.length,0)
  assert.equal(await validate(roundTrip(next)),true)
  assert.equal(await validate(roundTrip(next)),true)
})

test('forward an invitation unchanged after four hops to bound link size',async () => {
  const full=await extend(a,await extend(b,next))
  assert.equal(full.chain.length,4)
  assert.equal(await extend(owner,full),full)
  assert.equal(await validate(roundTrip(full)),true)
  assert.equal(branch(full),branch(left))
  assert.ok(Buffer.from(JSON.stringify(full)).toString('base64url').length < 1900)
  assert.equal(await validate({...full,chain:[...full.chain,left.chain[0]]}),false)
})

test('reject forgeries, cross-room or cross-branch splices, reordered hops, repeated suffixes and ambiguous formats',async () => {
  const other=await issue(owner,original.title)
  const [first,last]=next.chain
  const damaged=[
    null,{},[],1,{...next,role:'host'},{...next,owner:a.id},{...next,title:'新主题'},
    {...next,room:other.room},{...other,chain:next.chain},{...next,n:other.n},
    {...next,s:flip(next.s)}, {...next,chain:{}}, {...next,chain:[null]},
    {...next,chain:[last]}, {...next,chain:[last,first]}, {...next,chain:[first,first]},
    {...next,chain:[right.chain[0],last]}, {...next,chain:[first,[b.id,last[1],last[2]]]},
    {...next,chain:[first,[last[0],last[1],flip(last[2])]]},
    {...next,chain:[[...first,1],last]}, {...next,chain:[first,[last[0],first[1],last[2]]]},
  ]
  for (const t of damaged) assert.equal(await validate(t),false)
  await assert.rejects(extend(a,damaged.at(-1)))
  await assert.rejects(issue({...owner,id:a.id},'错误身份'))
  await assert.rejects(extend({...owner,id:a.id},next))
})

test('forwarding a valid invitation or prefix grants no moderation powers',async () => {
  const prefix={...next,chain:next.chain.slice(0,1)}
  assert.equal(await validate(prefix),true)
  const ctl=createControl({room:prefix.room,owner:prefix.owner,me:a})
  await assert.rejects(ctl.act('invite',b.id))
  await assert.rejects(ctl.act('grant',a.id))
  assert.deepEqual(ctl.state().stage,[owner.id])
})

test('accept nonblank titles of 1 to 40 Unicode code points',async () => {
  assert.equal(await validate(await issue(owner,'🎙'.repeat(40))),true)
  for (const title of [null,{},'', '   ', 'a\nb','👋'.repeat(41),'字'.repeat(41),'\ud800'])
    await assert.rejects(issue(owner,title))
})
