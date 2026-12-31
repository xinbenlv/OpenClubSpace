// Serve static pages and relay signaling within each room. Media stays on peers and membership stays in memory.
import { brotliCompressSync } from 'node:zlib'
import { appPages, projectPages, themeHash } from './project-pages.mjs'
import { lobby, lobbyLimit } from './public/lobby.mjs'
import { verify, validSignatureShape } from './public/control.mjs'

const MAX_PEERS = 16
const MAX_FRAME = 64 * 1024
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const short = (value, limit) => typeof value === 'string' && value.length <= limit
const isId = value => typeof value === 'string' && /^[\w-]{87}$/.test(value)
const fields = (value, allowed) => isObject(value) && Object.keys(value).every(k => allowed.includes(k))

function isSignal(data) {
  if (!isObject(data) || Object.keys(data).length !== 1) return false
  if (data.retry === true) return true
  if ('sdp' in data) {
    const d = data.sdp
    return fields(d, ['type', 'sdp']) && ['offer', 'answer', 'pranswer', 'rollback'].includes(d.type)
      && (d.type === 'rollback' && d.sdp == null || short(d.sdp, 48 * 1024))
  }
  if (!('ice' in data)) return false
  const c = data.ice
  return c === null || (fields(c, ['candidate', 'sdpMid', 'sdpMLineIndex', 'usernameFragment'])
    && short(c.candidate, 4096)
    && (c.sdpMid == null || short(c.sdpMid, 256))
    && (c.usernameFragment == null || short(c.usernameFragment, 256))
    && (c.sdpMLineIndex == null || Number.isInteger(c.sdpMLineIndex)
      && c.sdpMLineIndex >= 0 && c.sdpMLineIndex <= 65535))
}

function bucket(limit, perSecond) {
  let left = limit, last = performance.now()
  return (cost = 1) => {
    const now = performance.now()
    left = Math.min(limit, left + (now - last) * perSecond / 1000)
    last = now
    if (left < cost) return false
    left -= cost
    return true
  }
}

// Precompress public pages and initial assets at startup to keep compression off the call path.
const compressed = new Map()
for (const [path,html] of [...appPages, ...projectPages])
  compressed.set(path, brotliCompressSync(html))
for (const path of ['/style.css','/project.css','/story.css','/app.mjs','/project.mjs','/clubhouse-wave.svg',
    '/devices.mjs','/qr.mjs','/pairing.mjs','/identity.mjs','/social.mjs','/mesh.mjs','/ticket.mjs','/control.mjs']) {
  const bytes = await Bun.file(import.meta.dir + '/public' + path).bytes()
  compressed.set(path, brotliCompressSync(bytes))
}

function previewKey(query,headers) {
  const chat=/\b(?:MicroMessenger|WeChat|QQ)\b/i.test(headers.get('user-agent') || '')
  let lang=query.get('lang')
  if (lang!=='zh' && lang!=='en') {
    lang=chat?'zh':'en'
    let best=0
    if (!chat) for(const part of (headers.get('accept-language') || '').split(',')) {
      const match=/^\s*(zh|en)(?:-[a-z0-9]+)*\s*(?:;\s*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?\s*$/i.exec(part)
      const quality=match?Number(match[2]??1):0
      if(quality>best) { lang=match[1].toLowerCase(); best=quality }
    }
  }
  const square=query.get('card')==='square' || (chat && query.get('card')!=='wide')
  return lang+(square?'-square':'')
}

async function serve(path, origin, head, headers, query) {
  if (path === '/health') return new Response(head ? null : 'ok', { headers: { 'Cache-Control': 'no-store' } })
  if (path === '/') path = '/index.html'
  const project = projectPages.get(path)
  if (!project && !/^\/(?:index\.html|(?:style|project|story)\.css|(?:lounge(?:-small)?|avatars-[0-3]|faces)\.webp|club\.woff2|og-app-square-(?:zh|en)\.jpg|og-(?:app(?:-zh)?|(?:(?:how|resources)-)?(?:en|zh))\.png|robots\.txt|sitemap\.xml|[A-Za-z0-9_-][\w.-]*\.(?:mjs|svg))$/.test(path))
    return new Response(null, { status: 404 })
  const variant=path==='/index.html' ? previewKey(query,headers) : null
  const key=variant || path
  const file = project ?? appPages.get(key) ?? Bun.file(import.meta.dir + '/public' + path)
  if (typeof file !== 'string' && !(await file.exists())) return new Response(null, { status: 404 })
  const type = { html:'text/html', css:'text/css', mjs:'text/javascript', svg:'image/svg+xml',
    webp:'image/webp', woff2:'font/woff2', png:'image/png', jpg:'image/jpeg', txt:'text/plain', xml:'application/xml' }
  const ext = project ? 'html' : path.split('.').pop()
  const websocket = origin.replace(/^http/, 'ws')
  const br = compressed.has(key) && /(?:^|,)\s*br\s*(?:,|$)/i.test(headers.get('accept-encoding') || '')
  return new Response(head ? null : br ? compressed.get(key) : file, { headers: {
      ...(compressed.has(key) ? {'Vary':variant?'Accept-Encoding, Accept-Language, User-Agent':'Accept-Encoding'} : {}),
      ...(variant ? {'Content-Language':variant.startsWith('zh')?'zh-CN':'en'} : {}),
      ...(br ? {'Content-Encoding':'br'} : {}),
      'Content-Type': type[ext] + (['png','jpg','webp','woff2'].includes(ext) ? '' : '; charset=utf-8'),
      ...(project ? {'Content-Language':path.startsWith('/zh/') || path === '/project-zh.html' ? 'zh-CN' : 'en'} : {}),
      'Cache-Control': 'no-cache',
      'Content-Security-Policy': "default-src 'none'; script-src 'self' 'sha256-" + themeHash + "'; style-src 'self' 'unsafe-inline'; "
        + "font-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self' blob:; "
        + "connect-src 'self' " + websocket + "; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'camera=(), geolocation=(), microphone=' + (project?'()':'(self)')
    } })
}

export function startServer({
  port = Number(process.env.PORT || 36789),
  hostname = process.env.PORT ? '0.0.0.0' : '127.0.0.1'
} = {}) {
  const rooms = new Map()
  const admit = bucket(128, 32)
  function send(ws, payload) {
    if (ws.readyState === 1) ws.send(JSON.stringify(payload))
  }
  function leave(ws) {
    const state = ws.data
    if (state.ended) return
    state.ended = true
    clearTimeout(state.timeout)
    const peers = rooms.get(state.room)
    if (peers?.get(state.id) !== ws) return
    peers.delete(state.id)
    if (!peers.size) rooms.delete(state.room)
    for (const peer of peers.values()) send(peer, { t: 'del', id: state.id })
  }
  function end(ws, code = 1008) {
    leave(ws)
    ws.close(code)
  }
  async function join(ws, { room, id, sig }) {
    const state = ws.data
    const nonce = state.nonce
    state.nonce = null // Consume the challenge before awaiting verification to prevent concurrent replay.
    if (!nonce || typeof room !== 'string' || !/^[\w-]{43}$/.test(room) ||
        !isId(id) || !validSignatureShape(sig)) return end(ws)
    const ok = await verify(id, JSON.stringify(['join', nonce, room, id]), sig)
    if (state.ended || ws.readyState !== 1) return
    if (!ok) return end(ws)
    const peers = rooms.get(room) ?? new Map()
    const old = peers.get(id)
    if (old) end(old, 4001)
    if (peers.size >= (room===lobby.room ? lobbyLimit : MAX_PEERS)) return end(ws, 4002)
    clearTimeout(state.timeout)
    Object.assign(state, { room, id })
    rooms.set(room, peers)
    send(ws, { t: 'ready', peers: [...peers.keys()] })
    for (const peer of peers.values()) send(peer, { t: 'add', id })
    peers.set(id, ws)
  }
  return Bun.serve({
    hostname, port,
    fetch(req, server) {
      const url = new URL(req.url)
      const host = req.headers.get('host')?.toLowerCase()
      if (!host || !/^(?:[a-z0-9.-]+|\[::1\])(?::[0-9]{1,5})?$/.test(host))
        return new Response(null, { status: 400 })
      // Railway terminates TLS at the edge. Public signaling requires an HTTPS origin matching Host.
      const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)
      const secure = !local || url.protocol === 'https:' || req.headers.get('x-forwarded-proto') === 'https'
      const origin = (secure ? 'https://' : 'http://') + host
      if (req.method !== 'GET' && req.method !== 'HEAD')
        return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } })
      const hostname=host.replace(/:\d+$/, '').replace(/\.$/, '')
      if (hostname === 'openclubspace.com')
        return Response.redirect('https://openclubspace.org' + url.pathname + url.search, 308)
      const projectHost = 'https://openclubspace.org'
      const guide = /^\/(?:zh\/)?(?:how-it-works|resources)\/?$/.test(url.pathname)
      if (guide && (!url.pathname.endsWith('/') || (!local && hostname !== 'openclubspace.org'))) {
        const path = url.pathname.replace(/\/?$/, '/')
        return Response.redirect((local ? origin : projectHost) + path + url.search, 308)
      }
      if (hostname === 'openclubspace.org') {
        if (url.pathname === '/signal') return new Response(null, {status:404})
        if (['/project.html','/index.html'].includes(url.pathname))
          return Response.redirect('https://openclubspace.org/' + url.search, 308)
        if (['/zh','/project-zh.html'].includes(url.pathname))
          return Response.redirect('https://openclubspace.org/zh/' + url.search, 308)
        if (url.pathname === '/') url.pathname = '/project.html'
        if (url.pathname === '/zh/') url.pathname = '/project-zh.html'
      } else if (!local && ['/project.html','/project-zh.html','/zh','/zh/'].includes(url.pathname)) {
        return Response.redirect(projectHost + (url.pathname === '/project.html' ? '/' : '/zh/') + url.search, 308)
      } else if (url.pathname === '/sitemap.xml' || url.pathname === '/robots.txt') {
        const sitemap = url.pathname === '/sitemap.xml'
        const body = sitemap
          ? '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://openclubspace.app/</loc></url></urlset>\n'
          : 'User-agent: *\nAllow: /\nDisallow: /signal\nSitemap: https://openclubspace.app/sitemap.xml\n'
        return new Response(req.method==='HEAD' ? null : body, {
          headers:{'Content-Type':(sitemap ? 'application/xml' : 'text/plain') + '; charset=utf-8'}
        })
      }
      if (url.pathname !== '/signal') return serve(url.pathname, origin, req.method === 'HEAD', req.headers, url.searchParams)
      if (req.headers.get('origin') !== origin) return new Response(null, { status: 403 })
      if (req.method !== 'GET' || req.headers.get('upgrade')?.toLowerCase() !== 'websocket')
        return new Response(null, { status: 426 })
      if (server.pendingWebSockets >= 512 || !admit()) return new Response(null, { status: 429 })
      if (server.upgrade(req, { data: { spend: bucket(240, 60) } })) return
      return new Response(null, { status: 400 })
    },
    websocket: {
      maxPayloadLength: MAX_FRAME, backpressureLimit: 512 * 1024,
      closeOnBackpressureLimit: true, idleTimeout: 90, sendPings: true,
      open(ws) {
        const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url')
        ws.data.nonce = nonce
        ws.data.timeout = setTimeout(() => end(ws), 15_000)
        send(ws, { t: 'challenge', nonce })
      },
      message(ws, raw) {
        const state = ws.data
        if (state.ended) return
        if (typeof raw !== 'string' || !state.spend(Math.max(1, Math.ceil(raw.length/4096)))) return end(ws)
        let msg
        try { msg = JSON.parse(raw) } catch { return end(ws) }
        if (!isObject(msg)) return end(ws)
        if (msg.t === 'ping') return send(ws, { t: 'pong' })
        if (!state.id && msg.t === 'join') return join(ws, msg)
        if (!state.id || msg.t !== 'rtc' || !isId(msg.to) || msg.to === state.id || !isSignal(msg.data))
          return end(ws)
        const peers = rooms.get(state.room)
        if (peers?.get(state.id) !== ws) return
        const target = peers.get(msg.to)
        if (target) send(target, { t: 'rtc', from: state.id, data: msg.data })
      },
      close: leave
    },
    error() { return new Response(null, { status: 500 }) }
  })
}

if (import.meta.main) startServer()
