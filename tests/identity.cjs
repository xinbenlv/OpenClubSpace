// Run against an empty test lobby: PLAYWRIGHT_PATH=/path/to/playwright node tests/identity.cjs [site-root]
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const site = process.argv[2] || 'http://localhost:36789'
const tile = (page, id) => page.locator('#room .tile[data-id="'+id+'"]')
let step = 'launch', errors = 0

// Inspect outgoing traffic in the browser. Keep counters, never key material or frames.
function observe() {
  let safe = true, writes = 0, generated = 0, exports = 0, signals = 0, profiles = 0
  function inspect(value) {
    if (/"(?:private[_-]?key|secret[_-]?key|d)"\s*:|BEGIN .*PRIVATE KEY/i.test(value)) safe = false
  }
  const generateKey = SubtleCrypto.prototype.generateKey
  SubtleCrypto.prototype.generateKey = function(...args) {
    generated++
    return generateKey.apply(this, args)
  }
  const exportKey = SubtleCrypto.prototype.exportKey
  SubtleCrypto.prototype.exportKey = function(format, key) {
    if (key.type !== 'public') safe = false
    exports++
    return exportKey.apply(this, arguments)
  }
  for (const method of ['add','put']) {
    const write = IDBObjectStore.prototype[method]
    IDBObjectStore.prototype[method] = function(...args) {
      if (this.name === 'identity') writes++
      return write.apply(this, args)
    }
  }
  const setItem = Storage.prototype.setItem
  Storage.prototype.setItem = function(key, value) {
    inspect(value)
    return setItem.apply(this, arguments)
  }
  for (const type of [WebSocket, RTCDataChannel]) {
    const send = type.prototype.send
    type.prototype.send = function(raw) {
      inspect(raw)
      if (type === WebSocket) signals++
      if (typeof raw === 'string') {
        const msg = JSON.parse(raw)
        if (msg.kind === 'profile') profiles++
        if (location.hash === '#lobby' && (msg.follows?.length || msg.kind === 'follow')) safe = false
      }
      return send.apply(this, arguments)
    }
  }
  function inspectLink(hash) {
    if (hash && hash !== '#lobby') inspect(atob(hash.slice(1).replaceAll('-', '+').replaceAll('_', '/')))
  }
  Object.defineProperty(navigator, 'share', {value:undefined})
  Object.defineProperty(navigator, 'clipboard', {
    value:{async writeText(link) {
      inspectLink(new URL(link).hash)
      window.copied = link
    }}
  })
  window.audit = () => {
    inspectLink(location.hash)
    inspect(JSON.stringify(localStorage))
    for (const value of Object.values(localStorage)) inspect(value)
    return {safe, writes, generated, exports, signals, profiles}
  }
}

// Read only metadata and compare the stored public ID to the actual room participant.
function checkStored(slot) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('earshot', 1)
    request.onerror = request.onblocked = reject
    request.onsuccess = () => {
      const db = request.result
      const read = db.transaction('identity').objectStore('identity').get(slot)
      db.close()
      read.onerror = reject
      read.onsuccess = () => {
        const record = read.result, key = record?.privateKey
        resolve(record?.id === document.querySelector('#top .myself').dataset.id &&
          key instanceof CryptoKey && key.type === 'private' && !key.extractable &&
          key.usages.length === 1 && key.usages[0] === 'sign')
      }
    }
  })
}

async function enter(page, link, name, create) {
  await page.goto(link, {waitUntil:'domcontentloaded'})
  await page.locator('#home').waitFor()
  await page.fill('#name', name)
  if (create === 'invite') await page.fill('#topic', 'Identity test')
  await page.click(create === 'lobby' ? '#join-lobby' : '#submit')
  return page.locator('#top .myself').getAttribute('data-id')
}

async function rename(page, name) {
  await page.click('#top .myself')
  await page.click('#panel [data-action=edit]')
  await page.fill('#edit-name', name)
  await page.click('#edit-profile [type=submit]')
  await page.locator('#panel').waitFor({state:'hidden'})
}

async function profile(page, id, name, following, follow = false) {
  await tile(page, id).filter({hasText:name}).click()
  const code = (await page.locator('#panel code.identity-code').innerText()).trim()
  const fingerprint = createHash('sha256').update(id).digest('hex').slice(0,16).toUpperCase()
  assert.equal(code, fingerprint.match(/.{4}/g).join(' '))
  if (following !== undefined) {
    const button = page.locator('#panel [data-action=follow]')
    await button.filter({hasText:following ? /^(Following|已关注)$/i : /^(Follow|关注)$/i}).waitFor()
    if (follow) await button.click()
  }
  if (await page.isVisible('#panel')) await page.click('#panel [data-action=close]')
  return code
}

// Use fresh documents in the same contexts to rule out an in-memory-only follow list.
async function visit(contexts, mode, prior) {
  const pass = mode + (prior ? ' return' : ' first visit')
  step = pass + ' join'
  const pages = await Promise.all(contexts.map(async context => {
    const page = await context.newPage()
    page.setDefaultTimeout(20_000)
    page.on('pageerror', () => errors++)
    return page
  }))
  const [host, guest, twin] = pages
  const name = prior ? 'Sky' : 'River'
  const owner = await enter(host, site, name, mode)
  await host.click('#top [data-action=share]')
  await host.waitForFunction(() => Boolean(window.copied))
  const link = await host.evaluate(() => window.copied)
  assert.equal(new URL(link).origin, new URL(host.url()).origin)
  const viewer = await enter(guest, link, '小满')
  const other = await enter(twin, link, 'River')
  assert.equal(new Set([owner,viewer,other]).size, 3)
  step = pass + ' identity storage'
  for (const page of pages) assert(await page.evaluate(checkStored, mode === 'lobby' ? 'lobby' : 'me'))
  step = pass + ' fingerprint and follow'
  const code = await profile(host, owner, name)
  assert.equal(await profile(guest, owner, name, !!prior, !prior), code)
  assert.notEqual(await profile(guest, other, 'River', false), code)
  if (!prior) {
    step = pass + ' same name then rename'
    await rename(host, 'Sky')
    assert.equal(await profile(guest, owner, 'Sky', true), code)
    assert.notEqual(await profile(guest, other, 'River', false), code)
    // Force a fresh profile after following, even if following itself sends nothing.
    await rename(guest, '青竹')
    await tile(host, viewer).filter({hasText:'青竹'}).waitFor()
  }
  step = pass + ' local follow list'
  assert(await guest.evaluate(({mode,owner}) => {
    const key = mode === 'lobby' ? 'earshot.lobbyFollowing' : 'earshot.following'
    const saved = JSON.parse(localStorage.getItem(key))
    return saved?.length === 1 && saved[0] === owner
  }, {mode,owner}))
  const identity = {owner,viewer,other,code}
  if (prior) assert.deepEqual(identity, prior)
  step = pass + ' outgoing data and key reuse'
  for (const page of pages) {
    const {safe, writes, generated, exports, signals, profiles} = await page.evaluate(() => window.audit())
    assert(safe && signals && profiles)
    assert.equal(writes, prior ? 0 : 1)
    assert.equal(generated, prior ? 0 : 1)
    if (!prior) assert(exports > 0)
  }
  await Promise.all(pages.map(async page => {
    await page.click('#room [data-action=exit]')
    await page.locator('#home').waitFor()
    await page.close()
  }))
  assert.equal(errors, 0)
  return identity
}

async function main() {
  const browser = await chromium.launch({headless:true, args:[
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding'
  ]})
  try {
    const contexts = await Promise.all(['en-US','zh-CN','en-US'].map(async locale => {
      const context = await browser.newContext({locale, permissions:['microphone']})
      await context.addInitScript(observe)
      return context
    }))
    const lobby = await visit(contexts, 'lobby')
    const invite = await visit(contexts, 'invite')
    for (const key of Object.keys(lobby)) assert.notEqual(lobby[key], invite[key])
    await visit(contexts, 'lobby', lobby)
    await visit(contexts, 'invite', invite)
    console.log('PASS separate persistent identities, fingerprints, local follows and outgoing data')
  } finally {
    await browser.close()
  }
}

main().catch(error => {
  console.error('FAIL at '+step+' ('+error.name+')')
  process.exitCode = 1
})
