import test from 'node:test'
import assert from 'node:assert/strict'
import {
  authorizeDevice, createControl, createIdentity, sign, validDeviceGrant, validSignatureShape, verify,
} from '../public/control.mjs'
import { branch, extend, issue, validate } from '../public/ticket.mjs'

const [owner,guest,phone,tablet] = await Promise.all(Array.from({length:4},createIdentity))
const link = async (root,device) => ({
  ...await authorizeDevice(root,device.id), privateKey:device.privateKey,
})
const host = await link(owner,phone)
const visitor = await link(guest,tablet)
const text = JSON.stringify(['join','challenge','room',owner.id])

test('root signatures bind the original message and device grants contain only public information',async () => {
  const sig = await sign(owner,text)
  assert.equal(sig.length,86)
  assert.equal(validSignatureShape(sig),true)
  assert.equal(await verify(owner.id,text,sig),true)
  const key = await crypto.subtle.importKey('raw',Buffer.from(owner.id,'base64url'),
    {name:'ECDSA',namedCurve:'P-256'},false,['verify'])
  assert.equal(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},
    key,Buffer.from(sig,'base64url'),new TextEncoder().encode(text)),true)
  const record = await authorizeDevice(structuredClone(owner),phone.id)
  assert.deepEqual(record,{id:owner.id,device:phone.id,grant:record.grant})
  assert.equal(record.grant.length,86)
  assert.equal(await validDeviceGrant(JSON.parse(JSON.stringify(record))),true)
  assert.equal(await validDeviceGrant({...record,grant:sig}),false)
  assert.equal(await verify(owner.id,text,record.grant),false)
})

test('require valid keys and the matching root identity and reject further delegation',async () => {
  const raw = Buffer.alloc(65)
  raw[0] = 4
  const invalid = raw.toString('base64url')
  await assert.rejects(authorizeDevice(owner,invalid))
  await assert.rejects(authorizeDevice(owner,owner.id))
  await assert.rejects(authorizeDevice({...owner,id:guest.id},phone.id))
  await assert.rejects(authorizeDevice(host,tablet.id))
  await assert.rejects(sign({...host,device:undefined},text))
  await assert.rejects(sign({...host,grant:undefined},text))
  const nested = await sign(host,JSON.stringify(['earshot/device-grant/1',owner.id,tablet.id]))
  for (const record of [null,{}, {...host,id:invalid}, {...host,device:invalid},
    {...host,id:guest.id}, {...host,device:tablet.id}, {id:owner.id,device:tablet.id,grant:nested}])
    assert.equal(await validDeviceGrant(record),false)
})

test('signatures from a device linked to two roots bind the message to the correct root',async () => {
  const other = await link(guest,phone)
  const sig = await sign(structuredClone(host),text)
  const [device,grant,message] = sig.split('.')
  assert.equal(sig.length,261)
  assert.equal(device,phone.id)
  assert.equal(grant,host.grant)
  assert.equal(validSignatureShape(sig),true)
  assert.equal(await verify(owner.id,text,sig),true)
  assert.equal(await verify(guest.id,text,await sign(other,text)),true)
  assert.equal(await verify(guest.id,text,[device,other.grant,message].join('.')),false)
  assert.equal(await verify(guest.id,text,sig),false)
  assert.equal(await verify(owner.id,text+'!',sig),false)
  assert.equal(await verify(phone.id,text,message),false)
  assert.equal(await verify(owner.id,text,[device,grant,await sign(phone,text)].join('.')),false)
  assert.equal(await verify(owner.id,text,await sign({...host,privateKey:tablet.privateKey},text)),false)
  for (const bad of [null,{},'',sig+'=',sig.slice(1),device+'.'+sig+'.'+message,
    [device,grant,grant+'='].join('.'), ['A'.repeat(87),grant,message].join('.'),
    [device,grant.slice(0,-1)+'B',message].join('.'),message.slice(0,-1)+'B']) {
    assert.equal(validSignatureShape(bad),false)
    assert.equal(await verify(owner.id,text,bad),false)
  }
})

test('assign stage seats by root identity and let the original device resume after a linked device',async () => {
  const make = me => createControl({room:'room',owner:owner.id,me})
  const room = make(host), side = make(visitor)
  await assert.rejects(side.act('invite',phone.id))
  const invite = await room.act('invite',guest.id)
  assert.equal(invite.by,owner.id)
  assert.equal(await side.receive(invite),true)
  assert.equal(await room.receive(await side.act('accept')),true)
  assert.equal(await side.receive(await room.act('grant',guest.id)),true)
  assert.equal(await room.receive(await side.act('invite',tablet.id)),true)
  const original = make(owner)
  await original.merge(JSON.parse(JSON.stringify(room.snapshot())))
  assert.deepEqual(original.state(),room.state())
  assert.deepEqual(original.state().cohosts,[guest.id])
  assert.equal(await side.receive(await original.act('revoke',guest.id)),true)
  assert.deepEqual(side.state().invites,[])
  await assert.rejects(side.act('invite',phone.id))
})

test('mixed-device invitations fit the link limit with the longest title and four signed hops',async () => {
  const mixed = await extend(visitor,await extend(owner,await issue(owner,'旧链接')))
  assert.equal(await validate(mixed),true)
  let ticket = await issue(host,'🎙'.repeat(40))
  for (const me of [host,visitor,host,visitor]) ticket = await extend(me,ticket)
  const hash = Buffer.from(JSON.stringify(ticket)).toString('base64url')
  assert.ok(hash.length <= 3520)
  const restored = JSON.parse(Buffer.from(hash,'base64url'))
  assert.equal(await validate(restored),true)
  assert.equal(await extend(owner,restored),restored)
  assert.equal(branch(restored),restored.chain[0][1])
  restored.chain[3][2] = restored.chain[1][2]
  assert.equal(await validate(restored),false)
})
