// Use loopback requests to check what a crawler receives without executing scripts.
import { beforeEach, afterEach, expect, test } from 'bun:test'
import { brotliDecompressSync } from 'node:zlib'
import { request } from 'node:http'
import { startServer } from '../server.mjs'

const org = 'https://openclubspace.org'
const app = 'https://openclubspace.app/'
const repo = 'https://github.com/xinbenlv/OpenClubSpace'
let server
beforeEach(() => { server = startServer({ hostname:'127.0.0.1', port:0 }) })
afterEach(() => { server.stop(true) })

async function get(path, host = 'openclubspace.org', headers = {}) {
  const res = await new Promise((resolve, reject) => {
    request('http://127.0.0.1:' + server.port + path, { headers:{Host:host, ...headers} }, resolve)
      .on('error', reject).end()
  })
  const chunks = []
  for await (const chunk of res) chunks.push(chunk)
  expect(res.statusCode).toBe(200)
  return { headers:res.headers, type:res.headers['content-type'], body:Buffer.concat(chunks) }
}

async function page(path, host, headers) {
  const {body, type} = await get(path, host, headers)
  expect(type).toContain('text/html')
  const meta = {}, links = {}, anchors = [], json = []
  let lang
  const html = new HTMLRewriter()
    .on('html', { element(e) { lang = e.getAttribute('lang') } })
    .on('meta', { element(e) {
      meta[e.getAttribute('property') || e.getAttribute('name')] = e.getAttribute('content')
    } })
    .on('link', { element(e) {
      const rel = e.getAttribute('rel')
      links[rel === 'alternate' ? e.getAttribute('hreflang') : rel] = e.getAttribute('href')
    } })
    .on('body a', { element(e) { anchors.push(e.getAttribute('href')) } })
    .on('script[type="application/ld+json"]', {
      element() { json.push('') },
      text(chunk) { json[json.length-1] += chunk.text }
    })
  await html.transform(new Response(body)).text()
  const text = body.toString().split(/<body\b[^>]*>/i)[1]
    .replace(/<(script|style|template|svg)\b[^>]*>[\s\S]*?<\/\1>/gi,'')
    .replace(/<!--[\s\S]*?-->|<[^>]+>/g,' ').replace(/\s+/g,' ')
  return {lang, meta, links, anchors, json, text}
}

function checkCard(meta, locale) {
  const card = (locale==='app' ? 'https://openclubspace.app' : org) + '/og-' + locale + '.png'
  expect(meta['og:image']).toBe(card)
  expect(meta['twitter:image']).toBe(card)
  expect(meta['twitter:card']).toBe('summary_large_image')
  for (const key of ['og:title','og:description','og:image:alt']) expect(meta[key]).toMatch(/\S/)
  expect(meta['twitter:image:alt']).toBe(meta['og:image:alt'])
  expect(meta['og:image:alt']).toContain('github.com/xinbenlv/OpenClubSpace')
  expect(meta['og:image:alt']).toMatch(locale.endsWith('zh') ? /开源/ : /Open source/)
}

for (const [locale,path] of [['en','/'],['zh','/zh/']]) {
  test('project site content, alternate languages and preview for ' + locale, async () => {
    const {lang, meta, links, anchors, json, text} = await page(path)
    expect(lang).toMatch(locale === 'en' ? /^en\b/i : /^zh\b/i)
    expect(text).toMatch(locale === 'en' ? /\bvoice\b/i : /语音/)
    expect(text).toMatch(/Clubhouse/i)
    expect(text).toMatch(/Spaces/i)
    expect(anchors).toContain(app)
    expect(anchors).toContain(repo)
    expect(meta.description).toMatch(/\S/)
    expect(meta['og:url']).toBe(org + path)
    expect(links.canonical).toBe(org + path)
    expect(links.en).toBe(org + '/')
    expect(links['zh-Hans']).toBe(org + '/zh/')
    expect(links['x-default']).toBe(org + '/')
    expect(json.length).toBeGreaterThan(0)
    for (const source of json) expect(JSON.parse(source)).toBeTruthy()
    checkCard(meta, locale)
    const {type, body} = await get('/og-' + locale + '.png')
    expect(type).toMatch(/^image\/png\b/)
    expect(body.subarray(0,8).toString('hex')).toBe('89504e470d0a1a0a')
    expect([body.readUInt32BE(16), body.readUInt32BE(20)]).toEqual([1200,630])
  })
}

test('robots.txt points to a sitemap covering both languages', async () => {
  const robots = await get('/robots.txt')
  expect(robots.type).toContain('text/plain')
  expect(robots.body.toString()).toMatch(/^Sitemap:\s*https:\/\/openclubspace\.org\/sitemap\.xml\s*$/im)
  const sitemap = await get('/sitemap.xml')
  expect(sitemap.type).toContain('xml')
  const urls = [...sitemap.body.toString().matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map(m => m[1])
  for (const path of ['/','/zh/','/how-it-works/','/zh/how-it-works/','/resources/','/zh/resources/']) expect(urls).toContain(org + path)
})

test('the app preview offers voice rooms without installation', async () => {
  const host = 'openclubspace.app'
  const {lang, meta, json, anchors, links} = await page('/', host)
  expect(lang).toBe('en')
  checkCard(meta, 'app')
  expect(links.canonical).toBe(app)
  expect(JSON.parse(json[0])['@type']).toBe('WebApplication')
  expect(anchors).toContain(repo)
  expect(anchors).toContain(org+'/zh/resources/')
  expect(anchors).toContain(org+'/resources/')
  expect(anchors).toContain(org+'/zh/how-it-works/')
  expect(anchors).toContain(org+'/how-it-works/')
  expect((await get('/robots.txt',host)).body.toString()).toContain('Sitemap: '+app+'sitemap.xml')
  expect((await get('/sitemap.xml',host)).body.toString().match(/<loc>.*?<\/loc>/g)).toEqual(['<loc>'+app+'</loc>'])
  const {type} = await get('/og-app.png','openclubspace.app')
  expect(type).toBe('image/png')
})

for (const [locale,root] of [['en','/'],['zh','/zh/']]) {
  test('resource library, article, documentation and ten share images for ' + locale, async () => {
    const path = root+'resources/'
    const article = root+'how-it-works/'
    for (const source of [root,article]) expect((await page(source)).anchors).toContain(path)
    const {links,meta,json,anchors,text} = await page(path)
    expect(links.canonical).toBe(org+path)
    expect(links.en).toBe(org+'/resources/')
    expect(links['zh-Hans']).toBe(org+'/zh/resources/')
    expect(links['x-default']).toBe(links.en)
    expect(JSON.parse(json[0])['@type']).toBe('CollectionPage')
    expect(anchors).toContain(article)
    expect(anchors).toContain('https://github.com/xinbenlv/OpenClubSpace/blob/main/SEO.md')
    expect(anchors).toContain('https://github.com/xinbenlv/OpenClubSpace/blob/main/' +
      (locale==='zh' ? 'README.zh-CN.md' : 'DEVELOPMENT.md'))
    expect(anchors).toContain(app)
    expect(text).not.toContain('{{')
    checkCard(meta, 'resources-'+locale)
    const gallery = anchors.filter(href => href.endsWith('.png'))
    expect(new Set(gallery).size).toBe(8)
    const squares=anchors.filter(href=>href.endsWith('.jpg'))
    expect(new Set(squares).size).toBe(2)
    for (const href of squares) {
      const url=new URL(href)
      const {type,body}=await get(url.pathname,url.hostname)
      expect(type).toBe('image/jpeg')
      expect(body.readUInt16BE(0)).toBe(0xffd8)
    }
    for (const href of gallery) {
      const url = new URL(href,org)
      const {type,body} = await get(url.pathname,url.hostname)
      expect(type).toBe('image/png')
      expect([body.readUInt32BE(16),body.readUInt32BE(20)]).toEqual([1200,630])
    }
  })

  test('engineering article, experiment data, citations and alternate languages for ' + locale, async () => {
    const path = root + 'how-it-works/'
    expect((await page(root)).anchors).toContain(path)
    const {links,meta,json,anchors,text} = await page(path)
    expect(links.canonical).toBe(org + path)
    expect(links.en).toBe(org + '/how-it-works/')
    expect(links['zh-Hans']).toBe(org + '/zh/how-it-works/')
    expect(meta['og:type']).toBe('article')
    expect(JSON.parse(json[0])['@type']).toBe('TechArticle')
    checkCard(meta,'how-'+locale)
    const {body} = await get(meta['og:image'].slice(org.length))
    expect([body.readUInt32BE(16), body.readUInt32BE(20)]).toEqual([1200,630])
    expect(text).toContain('94.82%')
    expect(text).toContain('99.98%')
    expect(text).not.toContain('{{')
    const {body:html}=await get(path)
    for (const link of anchors.filter(href=>href.startsWith('#'))) {
      expect(html.toString()).toContain('id="' + link.slice(1) + '"')
    }
  })
}

test('Brotli clients and plain crawlers receive identical static content', async () => {
  for (const [host,path] of [
    ['openclubspace.org','/zh/'], ['openclubspace.app','/'],
    ['openclubspace.app','/style.css'], ['openclubspace.app','/app.mjs']
  ]) {
    const plain = await get(path,host,{'Accept-Encoding':'gzip, br;q=0'})
    const compressed = await get(path,host,{'Accept-Encoding':'gzip, br, zstd'})
    expect(plain.headers['content-encoding']).toBeUndefined()
    expect(plain.headers.vary).toBe(host==='openclubspace.app' && path==='/' ? 'Accept-Encoding, Accept-Language, User-Agent' : 'Accept-Encoding')
    expect(compressed.headers['content-encoding']).toBe('br')
    expect(brotliDecompressSync(compressed.body).equals(plain.body)).toBe(true)
  }
})

test('app previews respect explicit parameters, chat clients and language preferences while X keeps wide images', async () => {
  const host='openclubspace.app'
  for (const [query, agent, accept, zh, square] of [
    ['', 'MicroMessenger/8.0', 'en-US',true,true],
    ['', 'QQ/9.0', '',true,true],
    ['?lang=en', 'WeChat/4', 'zh',false,true],
    ['?lang=zh&card=square','', 'en-US',true,true],
    ['?lang=zh&card=wide','MicroMessenger/8.0', 'en-US',true,false],
    ['', 'Browser', 'en;q=0.6,zh-CN;q=0.9',true,false],
    ['', 'Browser', 'zh;q=0,en',false,false],
    ['?lang=untrusted&room=private-title','Browser','',false,false]
  ]) {
    const headers={'User-Agent':agent,'Accept-Language':accept}
    const {lang,meta,json,links}=await page('/'+query,host,headers)
    const wide=app+(zh?'og-app-zh.png':'og-app.png')
    expect(lang).toBe(zh?'zh-CN':'en')
    expect(meta['og:locale']).toBe(zh?'zh_CN':'en_US')
    expect(meta['og:title']).toContain(zh?'一起聊聊':'Join a voice room')
    expect(meta['og:description']).toContain(zh?'免注册':'No account')
    expect(meta['og:image']).toBe(square?app+'og-app-square-'+(zh?'zh':'en')+'.jpg':wide)
    expect(meta['og:image:type']).toBe(square?'image/jpeg':'image/png')
    expect([meta['og:image:width'],meta['og:image:height']]).toEqual(square?['800','800']:['1200','630'])
    expect(meta['twitter:image']).toBe(wide)
    expect(meta['twitter:title']).toBe(meta['og:title'])
    expect(links.canonical).toBe(app)
    expect(JSON.parse(json[0]).image).toBe(wide)
    const plain=await get('/'+query,host,headers)
    expect(plain.headers['content-language']).toBe(lang)
    expect(plain.body.toString()).not.toMatch(/private-title|untrusted|{{/)
    const packed=await get('/'+query,host,{...headers,'Accept-Encoding':'br'})
    expect(brotliDecompressSync(packed.body).equals(plain.body)).toBe(true)
  }
})
