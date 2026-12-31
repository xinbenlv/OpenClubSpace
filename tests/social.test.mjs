import test from 'node:test'
import assert from 'node:assert/strict'
import { createReactions, emojis, profileFields } from '../public/social.mjs'

test('profile edits can change only the display name and a built-in avatar', () => {
  const edit={name:' \u202e小\n满 \u0000',avatar:0,id:'host',role:'owner',muted:false,follows:['a']}
  assert.deepEqual(profileFields(edit),{name:'小满',avatar:0})
  assert.deepEqual(profileFields({name:'🙂'.repeat(8),avatar:27}),{name:'🙂'.repeat(8),avatar:27})
  for (const avatar of [-1,28,0.5,'2','https://example.org/photo',null,NaN])
    assert.equal(profileFields({name:'Mio',avatar}),null)
  for (const name of ['',null,'\u200b\n','\ud800',' '.repeat(4),{},'🙂'.repeat(9)])
    assert.equal(profileFields({name,avatar:2}),null)
  assert.equal(profileFields(null),null)
})

function room() {
  const people=new Map(['host','guest','a','b'].map(id=>[id,{}]))
  const ignored=new Set()
  return {people,ignored,accept:createReactions(people,ignored),stage:['host','guest']}
}

test('a listener can react on their own tile or to a connected speaker only', () => {
  const {accept,people,stage}=room()
  const event={target:'a',emoji:'👏'}
  assert.deepEqual(accept('a',{...event,from:'host',name:'Ren'},stage),{from:'a',...event})
  assert.equal(accept('b',event,stage),null)
  assert.equal(accept('host',event,stage),null)
  assert.equal(accept('a',{...event,target:'gone'},stage),null)
  assert.equal(accept('gone',{...event,target:'host'},stage),null)
  assert.deepEqual(accept('a',{...event,target:'guest'},stage),{from:'a',target:'guest',emoji:'👏'})
  assert.equal(accept('a',{...event,target:'guest'},['host']),null)
  people.delete('guest')
  assert.equal(accept('a',{...event,target:'guest'},stage),null)
})

test('ignored participants and unsupported reactions never reach the room UI', () => {
  const {accept,stage,ignored}=room()
  const data={target:'host',emoji:'❤️'}
  ignored.add('a')
  assert.equal(accept('a',data,stage),null)
  assert.equal(accept('host',{...data,target:'a'},[...stage,'a']),null)
  ignored.clear()
  for(const emoji of ['❤','❤️❤️','<img>','🔥 ',null,{},['👏']])
    assert.equal(accept('a',{...data,emoji},stage),null)
  assert.equal(accept('a',null,stage),null)
  assert.deepEqual(emojis,['👏','❤️','😂','🔥','👍','🎉','😮','💯','🤔','👋','🥹','🙌'])
  emojis.forEach((emoji,i)=>assert.equal(accept('a',{...data,emoji},stage,i*500)?.emoji,emoji))
})

test('the reaction budget follows the authenticated sender across targets, not the room', () => {
  const {accept,stage,people}=room()
  const data={target:'host',emoji:'🔥'}
  for (const target of ['a','guest','host']) assert(accept('a',{...data,target},stage,0))
  assert.equal(accept('a',{...data,from:'b'},stage,499),null)
  assert(accept('b',data,stage,499))
  assert(accept('a',data,stage,500))
  assert.equal(accept('a',data,stage,501),null)
  assert(room().accept('a',data,stage,501))
  people.set('a',{})
  assert(accept('a',data,stage,501))
})
