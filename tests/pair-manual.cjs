// Run against an empty local lobby: PLAYWRIGHT_PATH=/path/to/playwright node tests/pair-manual.cjs [site-root]
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')
const assert = require('node:assert/strict')
let step = 'launch', errors = 0

// Every fresh document, including approval tabs, starts without signaling.
// Only an explicit lobby visit may open a real local socket.
function isolate() {
  window.lobbySocket = false
  window.connected = false
  window.WebSocket = class extends WebSocket {
    constructor(...args) {
      if (!window.lobbySocket) throw new DOMException('Offline', 'NetworkError')
      super(...args)
      this.addEventListener('open', () => { window.connected = true })
      this.addEventListener('close', () => { window.connected = false })
    }
  }
  window.RTCPeerConnection = class extends RTCPeerConnection {
    constructor(options) { super({...options, iceServers:[]}) }
  }
}

async function visit(page) {
  await page.locator('#home').waitFor()
  await page.evaluate(() => { window.lobbySocket = true })
  await page.click('#join-lobby')
  await page.waitForFunction(() => window.connected)
  await page.locator('#status').filter({hasText:/^(Live|房间进行中)$/}).waitFor()
  assert.equal(await page.locator('#stage .tile').count(), 1)
  const id = await page.locator('#top .myself').getAttribute('data-id')
  assert(id)
  await page.click('#room [data-action=exit]')
  await page.locator('#home').waitFor()
  await page.waitForFunction(() => !window.connected)
  await page.evaluate(() => { window.lobbySocket = false })
  return id
}

async function request(page) {
  await page.click('#device-link')
  await page.waitForFunction(() => !!document.querySelector('#device-address')?.value)
  const address = page.locator('#device-address')
  assert(await address.evaluate(el => el.readOnly))
  const link = await address.inputValue()
  assert(new URL(link).origin === new URL(page.url()).origin)
  return link
}

async function approve(context, link) {
  const page = await context.newPage()
  try {
    await page.goto(link)
    await page.click('#device-approve')
    await page.waitForFunction(() => !!document.querySelector('#device-export')?.value)
    const field = page.locator('#device-export')
    assert(await field.evaluate(el => el.readOnly))
    return await field.inputValue()
  } finally {
    await page.close()
  }
}

async function importResponse(page, text) {
  if (!await page.locator('#device-options').evaluate(el => el.open))
    await page.click('#device-options summary')
  await page.fill('#device-response', text)
  await page.click('#device-import')
}

async function main() {
  const site = new URL(process.argv[2] || 'http://127.0.0.1:36789')
  assert(['127.0.0.1','[::1]','localhost'].includes(site.hostname))
  assert(['http:', 'https:'].includes(site.protocol))
  const browser = await chromium.launch({headless:true})
  try {
    async function open(locale) {
      const context = await browser.newContext({locale, serviceWorkers:'block'})
      context.setDefaultTimeout(12000)
      context.on('page', page => page.on('pageerror', () => errors++))
      await context.route('**/*', route => new URL(route.request().url()).origin === site.origin
        ? route.continue() : route.abort())
      await context.addInitScript(isolate)
      const page = await context.newPage()
      await page.goto(site.href)
      return page
    }
    step = 'independent local identities'
    const a = await open('en-US'), b = await open('zh-CN')
    const original = await visit(a), local = await visit(b)
    assert(original !== local)

    step = 'cancel a valid import before accepting'
    const cancelled = await approve(a.context(), await request(b))
    await importResponse(b, cancelled)
    await b.locator('#device-accept').waitFor()
    await b.click('#device-close')
    await b.locator('#device-panel').waitFor({state:'hidden'})
    await b.reload()
    assert(await visit(b) === local)

    step = 'reject a response for another request'
    const link = await request(b)
    const prior = await b.locator('#device-notice').textContent()
    await importResponse(b, cancelled)
    await b.waitForFunction(before => {
      const notice = document.querySelector('#device-notice').textContent
      return notice.trim() && notice !== before
    }, prior)
    assert(!await b.isVisible('#device-accept'))
    await b.reload()
    assert(await visit(b) === local)
    console.log('PASS cancellation and wrong request left the original local identity active')

    step = 'expired request on approving device'
    const stale = await request(b)
    const expired = await a.context().newPage()
    // Advance only this tab. The next approval uses the original device clock.
    await expired.addInitScript(() => {
      const current = Date.now
      Date.now = () => current() + 6*60*1000
    })
    await expired.goto(stale)
    await expired.locator('#device-notice').filter({hasText:/\S/}).waitFor()
    assert(!await expired.isVisible('#device-approve'))
    await expired.close()
    await b.reload()
    assert(await visit(b) === local)
    console.log('PASS expired requests cannot be approved')

    step = 'manual approval without signaling'
    const fresh = await request(b)
    assert(fresh !== link)
    await importResponse(b, await approve(a.context(), fresh))
    await b.click('#device-accept')
    await b.locator('#device-done').waitFor()
    await b.reload()
    assert(await visit(b) === original)
    console.log('PASS approved identity persisted across reload and lobby re-entry')

    step = 'restore this browser’s original lobby identity'
    await b.click('#device-link')
    await b.click('#device-switch')
    await b.locator('#device-done').waitFor()
    await b.reload()
    assert(await visit(b) === local)
    console.log('PASS switching back restored the original local identity')

    assert.equal(errors, 0)
  } finally {
    await browser.close()
  }
}

main().catch(error => {
  // Playwright error details can include addresses, device credentials or IDs.
  console.error('FAIL at ' + step + ' (' + error.name + ')')
  process.exitCode = 1
})
