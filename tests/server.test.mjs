// Run bun test tests/server.test.mjs. Each test uses a fresh loopback port.
import { beforeEach, afterEach, expect, test } from 'bun:test'
import { lobby, lobbyLimit } from '../public/lobby.mjs'
import { startServer } from '../server.mjs'
import { createIdentity, sign, authorizeDevice } from '../public/control.mjs'

let server, origin
const clients = new Set()
const room = 'A'.repeat(43)
beforeEach(() => {
  server = startServer({ hostname: '127.0.0.1', port: 0 })
  origin = 'http://127.0.0.1:' + server.port
})
afterEach(async () => {
  await Promise.all([...clients].map(ws=>new Promise(resolve=>{
    if(ws.readyState===WebSocket.CLOSED) return resolve()
    ws.addEventListener('close',resolve,{once:true})
    ws.close()
  })))
  clients.clear()
  // Bun can leave the stop promise pending after a server-initiated close.
  // Check the actual listener and client lifetime independently.
  server.stop(true)
  const accepting=await fetch(origin+'/health',{keepalive:false,signal:AbortSignal.timeout(1000)})
    .then(()=>true,err=>{if(err.name==='TimeoutError') throw err;return false})
  expect(accepting).toBe(false)
})

async function connect() {
  const ws = new WebSocket(origin.replace('http:', 'ws:') + '/signal', { headers: { Origin: origin } })
  clients.add(ws)
  const events = [], readers = []
  function push(value) {
    if (readers.length) readers.shift()(value)
    else events.push(value)
  }
  ws.onmessage = e => push(JSON.parse(e.data))
  ws.onclose = e => push({ closed: e.code })
  ws.onerror = () => push({ error: true })
  const next = () => events.length ? Promise.resolve(events.shift()) : new Promise((resolve,reject) => {
    const timer = setTimeout(() => reject(Error('Signaling timed out')), 2500)
    readers.push(value => { clearTimeout(timer); resolve(value) })
  })
  const { t, nonce } = await next()
  expect(t).toBe('challenge')
  expect(nonce).toMatch(/^[\w-]{43}$/)
  return { ws, nonce, next, send: data => ws.send(JSON.stringify(data)) }
}

async function proof(me, nonce, key = room) {
  const sig = await sign(me, JSON.stringify(['join', nonce, key, me.id]))
  return { t: 'join', room: key, id: me.id, sig }
}

async function enter(me, key = room) {
  const client = await connect()
  client.send(await proof(me, client.nonce, key))
  const welcome = await client.next()
  expect(welcome.t).toBe('ready')
  return { ...client, peers: welcome.peers }
}

test('linked devices answer fresh challenges as the original identity and join the same signaling room independently', async () => {
  const [root,device,peer]=await Promise.all([createIdentity(),createIdentity(),createIdentity()])
  const linked={...await authorizeDevice(root,device.id),privateKey:device.privateKey}
  const first=await enter(root)
  const friend=await enter(peer)
  expect(friend.peers).toEqual([root.id])
  const second=await enter(linked)
  expect(second.peers).toEqual([peer.id])
  expect(await first.next()).toEqual({t:'add',id:peer.id})
  expect(await first.next()).toEqual({closed:4001})
  expect(await friend.next()).toEqual({t:'del',id:root.id})
  expect(await friend.next()).toEqual({t:'add',id:root.id})
})

test('serve only public assets and reject cross-site signaling', async () => {
  const home = await fetch(origin)
  expect(home.status).toBe(200)
  const policy = home.headers.get('content-security-policy')
  expect(policy).toContain("script-src 'self'")
  expect(policy).toContain("style-src 'self' 'unsafe-inline'")
  expect(policy).toContain("frame-ancestors 'none'")
  expect(await home.text()).toBe(await (await fetch(origin+'/index.html')).text())
  expect(await (await fetch(origin+'/health')).text()).toBe('ok')
  for (const [file, type] of [['control.mjs','text/javascript'],['style.css','text/css'],['art.svg','image/svg+xml'],
      ['lounge.webp','image/webp'],['lounge-small.webp','image/webp'],['avatars-0.webp','image/webp'],
      ['avatars-1.webp','image/webp'],['avatars-2.webp','image/webp'],['avatars-3.webp','image/webp'],['faces.webp','image/webp'],['club.woff2','font/woff2']]) {
    const res = await fetch(origin+'/'+file, { method: 'HEAD' })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain(type)
  }
  for (const path of ['/server.mjs','/tests/server.test.mjs','/.git/config','/public/index.html','/%2e%2e%2fserver.mjs']) {
    expect((await fetch(origin+path)).status).toBe(404)
  }
  expect((await fetch(origin+'/', { method: 'POST' })).status).toBe(405)
  for (const headers of [{}, {Origin:'https://example.invalid'}, {Origin:'https://127.0.0.1:'+server.port}]) {
    expect((await fetch(origin+'/signal', {headers})).status).toBe(403)
  }
})

test('consume each challenge once and reject signatures from other rooms', async () => {
  const a = await createIdentity()
  const first = await enter(a)
  const duplicate = await connect()
  expect(duplicate.nonce).not.toBe(first.nonce)
  duplicate.send(await proof(a, first.nonce))
  expect(await duplicate.next()).toEqual({ closed: 1008 })
  const mismatch = await connect()
  mismatch.send({ ...await proof(a, mismatch.nonce), room: 'B'.repeat(43) })
  expect(await mismatch.next()).toEqual({ closed: 1008 })
  first.send({t:'ping'})
  expect(await first.next()).toEqual({t:'pong'})
})

test('deliver signaling to the intended peer, bind the sender and isolate rooms', async () => {
  const a = await createIdentity(), b = await createIdentity(), c = await createIdentity()
  const left = await enter(a), right = await enter(b), other = await enter(c, 'B'.repeat(43))
  expect(left.peers).toEqual([])
  expect(right.peers).toEqual([a.id])
  expect(other.peers).toEqual([])
  expect(await left.next()).toEqual({ t:'add', id:b.id })
  other.send({t:'rtc', to:b.id, data:{retry:true}})
  other.send({t:'ping'})
  expect(await other.next()).toEqual({ t:'pong' })
  for (const data of [{sdp:{type:'offer', sdp:'v=0\r\n'}},
    {ice:{candidate:'candidate:1', sdpMid:'0', sdpMLineIndex:0, usernameFragment:'abc'}},
    {ice:null}, {retry:true}]) {
    left.send({t:'rtc', to:b.id, from:c.id, data})
    expect(await right.next()).toEqual({t:'rtc', from:a.id, data})
  }
  left.ws.close()
  expect(await right.next()).toEqual({ t:'del', id:a.id })
})

test('cap rooms at 16, allow a returning identity to reconnect at capacity and notify peers', async () => {
  const a = await createIdentity(), b = await createIdentity()
  const old = await enter(a), witness = await enter(b)
  expect(await old.next()).toEqual({t:'add', id:b.id})
  for (let i=2;i<16;i++) {
    const member = await createIdentity()
    expect((await enter(member)).peers.length).toBe(i)
    for (const client of [old, witness]) expect(await client.next()).toEqual({ t:'add', id:member.id })
  }
  const extra = await connect()
  extra.send(await proof(await createIdentity(), extra.nonce))
  expect(await extra.next()).toEqual({ closed:4002 })
  const newer = await enter(a)
  expect(newer.peers).toHaveLength(15)
  expect(newer.peers).not.toContain(a.id)
  expect(await old.next()).toEqual({ closed:4001 })
  expect(await witness.next()).toEqual({ t:'del', id:a.id })
  expect(await witness.next()).toEqual({ t:'add', id:a.id })
  witness.send({t:'rtc', to:a.id, data:{retry:true}})
  expect(await newer.next()).toEqual({ t:'rtc', from:b.id, data:{retry:true} })
})

test('reject signaling before admission, malformed messages and oversized fields', async () => {
  const a = await createIdentity(), b = await createIdentity()
  const stranger = await connect()
  stranger.send({ t:'rtc', to:b.id, data:{retry:true} })
  expect(await stranger.next()).toEqual({closed:1008})
  const malformed = await connect()
  malformed.ws.send('{')
  expect(await malformed.next()).toEqual({closed:1008})
  for (const data of [{retry:false},{ice:{candidate:'x'.repeat(4097)}},{retry:true,ice:null},
    {sdp:{type:'answer',sdp:'x'.repeat(49*1024)}}]) {
    const client = await enter(a)
    client.send({t:'rtc', to:b.id, data})
    expect(await client.next()).toEqual({closed:1008})
  }
})

test('limit the lounge to ten speakers, release seats on departure and reopen an empty room', async () => {
  const first=await enter(await createIdentity(),lobby.room)
  expect(lobbyLimit).toBe(10)
  for(let i=1;i<lobbyLimit;i++) {
    const peer=await enter(await createIdentity(),lobby.room)
    expect(peer.peers.length).toBe(i)
  }
  const extra=await connect()
  extra.send(await proof(await createIdentity(),extra.nonce,lobby.room))
  expect(await extra.next()).toEqual({closed:4002})
  await new Promise(resolve=>{
    first.ws.addEventListener('close',resolve,{once:true})
    first.ws.close()
  })
  const next=await enter(await createIdentity(),lobby.room)
  expect(next.peers.length).toBe(9)
  await Promise.all([...clients].filter(ws=>ws.readyState===1).map(ws=>new Promise(done=>{
    ws.addEventListener('close',done,{once:true})
    ws.close()
  })))
  expect((await enter(await createIdentity(),lobby.room)).peers).toEqual([])
})

test('separate the project site from calls, redirect .com to .org and preserve app and legacy links', async () => {
  const {request}=await import('node:http')
  const visit=(host,path='/')=>new Promise((resolve,reject)=>{
    const req=request(origin+path,{headers:{Host:host}},res=>{
      let body=''
      res.setEncoding('utf8')
      res.on('data',chunk=>{body+=chunk})
      res.on('end',()=>resolve({code:res.statusCode,headers:res.headers,body}))
    })
    req.on('error',reject)
    req.end()
  })
  for (const host of ['openclubspace.app','earshot-production-0b18767f.up.railway.app']) {
    const app=await visit(host)
    expect(app.code).toBe(200)
    expect(app.body).toContain('id="join-lobby"')
    expect(app.headers['permissions-policy']).toContain('microphone=(self)')
  }
  const project=await visit('openclubspace.org')
  expect(project.code).toBe(200)
  expect(project.body).toContain('id="start-app" href="https://openclubspace.app/"')
  expect(project.headers['permissions-policy']).toContain('microphone=()')
  expect((await visit('openclubspace.org','/signal')).code).toBe(404)
  expect((await visit('openclubspace.org','/project.css')).code).toBe(200)
  for (const [source,target] of [
    ['/project.html','/'], ['/project-zh.html','/zh/'], ['/zh/','/zh/'],
    ['/resources','/resources/'], ['/zh/resources/','/zh/resources/'],
    ['/zh/how-it-works','/zh/how-it-works/']
  ]) {
    const response = await visit('openclubspace.app',source+'?lang=1')
    expect(response.code).toBe(308)
    expect(response.headers.location).toBe('https://openclubspace.org'+target+'?lang=1')
  }
  for(const path of ['/','/project.css?x=1','//example.invalid']) {
    const redirect=await visit('openclubspace.com',path)
    expect(redirect.code).toBe(308)
    expect(new URL(redirect.headers.location).origin).toBe('https://openclubspace.org')
    if(!path.startsWith('//')) expect(redirect.headers.location).toBe('https://openclubspace.org'+path)
  }
})
