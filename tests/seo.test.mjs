// 只向回环地址请求网页，检查不执行脚本的抓取器得到的内容。
import { beforeEach, afterEach, expect, test } from 'bun:test'
import { request } from 'node:http'
import { startServer } from '../server.mjs'

const org = 'https://openclubspace.org'
const app = 'https://openclubspace.app/'
let server
beforeEach(() => { server = startServer({ hostname:'127.0.0.1', port:0 }) })
afterEach(() => { server.stop(true) })

async function get(path, host = 'openclubspace.org') {
  const res = await new Promise((resolve, reject) => {
    request('http://127.0.0.1:' + server.port + path, { headers:{Host:host} }, resolve)
      .on('error', reject).end()
  })
  const chunks = []
  for await (const chunk of res) chunks.push(chunk)
  expect(res.statusCode).toBe(200)
  return { type:res.headers['content-type'], body:Buffer.concat(chunks) }
}

async function page(path, host) {
  const {body, type} = await get(path, host)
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
  for (const key of ['og:title','og:description']) expect(meta[key]).toMatch(/\S/)
}

for (const [locale,path] of [['en','/'],['zh','/zh/']]) {
  test('官网静态正文、语言链接及分享卡片 ' + locale, async () => {
    const {lang, meta, links, anchors, json, text} = await page(path)
    expect(lang).toMatch(locale === 'en' ? /^en\b/i : /^zh\b/i)
    expect(text).toMatch(locale === 'en' ? /\bvoice\b/i : /语音/)
    expect(text).toMatch(/Clubhouse/i)
    expect(text).toMatch(/Spaces/i)
    expect(anchors).toContain(app)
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

test('抓取规则指向包含两种语言的站点地图', async () => {
  const robots = await get('/robots.txt')
  expect(robots.type).toContain('text/plain')
  expect(robots.body.toString()).toMatch(/^Sitemap:\s*https:\/\/openclubspace\.org\/sitemap\.xml\s*$/im)
  const sitemap = await get('/sitemap.xml')
  expect(sitemap.type).toContain('xml')
  const urls = [...sitemap.body.toString().matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map(m => m[1])
  for (const path of ['/','/zh/','/how-it-works/','/zh/how-it-works/']) expect(urls).toContain(org + path)
})

test('应用首页使用免安装语音房分享卡片', async () => {
  checkCard((await page('/', 'openclubspace.app')).meta, 'app')
  const {type} = await get('/og-app.png','openclubspace.app')
  expect(type).toBe('image/png')
})

for (const [locale,root] of [['en','/'],['zh','/zh/']]) {
  test('技术文章、实验数据、引用和语言版本 ' + locale, async () => {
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
