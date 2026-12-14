// Frizz built and loaded in a real Chromium, on fake AI sites served at the REAL host names (Playwright answers for them).
// Each fake composer is a real editor library (ProseMirror, Quill, Lexical, a React textarea, a plain contenteditable,
// a plain textarea) that keeps its own copy of the text, like the real sites do. The provider is a mock at api.anthropic.com.
// What it proves: a suggestion appears after a pause (not per keystroke), nothing is overwritten until "Use this", the
// accepted text REGISTERS with each editor's own state (the send button enables), Undo restores, and the guard rails hold.
// Needs a build, Playwright and a full Chromium (the headless shell cannot load extensions):
//   PLAYWRIGHT_MODULE=/path/to/node_modules/playwright PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/path/to/Chromium \
//   node --test tests/editors.browser.test.cjs      (after npm run build)
// FRIZZ_SCREENSHOTS=<folder> saves a picture of the suggestion on each site.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
let chromium
try { ({ chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')) } catch {}
const dist = path.resolve(__dirname, '../dist')
const fixtures = path.resolve(__dirname, 'fixtures/editors')
const exe = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
const shots = process.env.FRIZZ_SCREENSHOTS

const SLOPPY = 'wat is the capitol of frnace and also tell me about its popluation'
const REWRITE = 'What is the capital of France?\nAlso, tell me about its population.'
const KEY = 'sk-ant-TEST-KEY-do-not-leak-0001'
const SITES = [
  { host: 'chatgpt.com', editor: '#prompt-textarea', kind: 'prosemirror' },
  { host: 'claude.ai', editor: 'div.ProseMirror', kind: 'prosemirror' },
  { host: 'gemini.google.com', editor: 'rich-textarea .ql-editor', kind: 'quill' },
  { host: 'www.perplexity.ai', editor: '#ask-input', kind: 'lexical' },
  { host: 'copilot.microsoft.com', editor: '#userInput', kind: 'react' },
  { host: 'chat.deepseek.com', editor: '#chat-input', kind: 'textarea' },
  { host: 'grok.com', editor: '#plain', kind: 'plain' }, // not in Grok's own selectors: found by the size rule
]
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

test('Frizz on fake AI sites with real editors', {
  skip: !chromium || !exe || !fs.existsSync(path.join(dist, 'content.js')) ? 'Requires a build, Playwright and a full Chromium' : false,
  timeout: 300000,
}, async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'frizz-test-'))
  const fixtureOut = path.join(tmp, 'fixture')
  const { build } = await import('vite')
  await build({
    configFile: false, logLevel: 'silent', root: fixtures, define: { 'process.env.NODE_ENV': '"production"' },
    build: { outDir: fixtureOut, emptyOutDir: true, minify: false, lib: { entry: path.join(fixtures, 'app.ts'), formats: ['iife'], name: 'fx', fileName: () => 'app.js' } },
  })
  const html = fs.readFileSync(path.join(fixtures, 'index.html'), 'utf8')
  const appJs = fs.readFileSync(path.join(fixtureOut, 'app.js'), 'utf8')

  const context = await chromium.launchPersistentContext(path.join(tmp, 'profile'), {
    executablePath: exe, headless: false,
    args: ['--headless=new', `--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
  })
  t.after(async () => { await context.close(); fs.rmSync(tmp, { recursive: true, force: true }) })

  // The fake sites (`pageCsp`: a site's own Content-Security-Policy, for the test that the mascot loads under a strict one)
  let pageCsp = ''
  await context.route((url) => [...SITES.map((s) => s.host), 'poe.com'].includes(url.hostname), (route) => {
    const url = new URL(route.request().url())
    return url.pathname === '/__fixture/app.js'
      ? route.fulfill({ contentType: 'text/javascript', body: appJs })
      : route.fulfill({ contentType: 'text/html', body: html, headers: pageCsp ? { 'content-security-policy': pageCsp } : {} })
  })

  // The fake provider: every call is recorded
  const calls = []
  let mode = 'rewrite' // 'rewrite' | 'keep' | 'answer' | 'status:401'
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' }
  await context.route('https://api.anthropic.com/**', (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const body = JSON.parse(req.postData())
    calls.push({ url: req.url(), headers: req.headers(), body })
    if (mode.startsWith('status:')) return route.fulfill({ status: Number(mode.slice(7)), headers: cors, contentType: 'application/json', body: '{"error":{"message":"x"}}' })
    const reply = mode === 'keep' ? { verdict: 'keep' }
      : mode === 'answer' ? { verdict: 'rewrite', rewrite: 'The capital of France is Paris. '.repeat(20), changes: 'answered' }
      : { verdict: 'rewrite', rewrite: REWRITE, changes: 'Fixed spelling and joined the two questions.' }
    return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(reply) }], stop_reason: 'end_turn' }) })
  })

  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker')
  const extensionId = new URL(worker.url()).host
  const configure = (settings) => worker.evaluate((s) => chrome.storage.local.set({ settings: s }), settings)
  const READY = { provider: 'anthropic', keys: { anthropic: KEY }, models: { anthropic: 'claude-haiku-5-5' }, sites: {}, language: 'en' }
  const reset = async (settings = READY) => {
    calls.length = 0
    mode = 'rewrite'
    await worker.evaluate(() => globalThis.frizzResetLimits()) // the per-minute cap is real; these tests make more calls than a person would
    await configure(settings)
  }
  const open = async (site) => {
    const page = await context.newPage()
    await page.goto(`https://${site.host}/`)
    await page.waitForFunction(() => window.fx)
    return page
  }
  const typeInto = async (page, site, text, delay = 4) => {
    await page.locator(site.editor).click()
    await page.keyboard.type(text, { delay })
  }
  const state = (page) => page.evaluate(() => ({ text: window.fx.text(), send: window.fx.sendEnabled() }))
  const eventually = async (check, what) => {
    for (let i = 0; i < 60; i++) { if (await check()) return; await wait(100) }
    assert.fail(`timed out: ${what}`)
  }
  const boxText = (page) => page.locator('[data-frizz-text]')
  const photo = async (page, name) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `${name}.png`) }) } }

  for (const site of SITES) {
    await t.test(`${site.host} (${site.kind}): suggest after a pause, insert only on "Use this", registers with the editor, Undo restores`, async () => {
      await reset()
      const page = await open(site)
      assert.equal(await page.evaluate(() => window.fx.kind), site.kind)
      await typeInto(page, site, SLOPPY)
      assert.deepEqual(await state(page), { text: SLOPPY, send: true }, 'the editor holds what was typed')
      await boxText(page).waitFor({ timeout: 12000 })
      assert.equal(await boxText(page).innerText(), REWRITE)
      assert.match(await page.locator('.note').innerText(), /Fixed spelling/)
      assert.deepEqual(await state(page), { text: SLOPPY, send: true }, 'nothing is overwritten before the person accepts')
      await photo(page, `suggest-${site.host}`)

      await page.locator('[data-frizz-accept]').click()
      await eventually(async () => (await state(page)).text === REWRITE, `the ${site.kind} editor's own state takes the new text`)
      assert.equal((await state(page)).send, true, 'the send button is enabled from the editor\'s state')
      await page.locator('[data-frizz-undo]').waitFor()
      await photo(page, `inserted-${site.host}`)

      await page.locator('[data-frizz-undo]').click()
      await eventually(async () => (await state(page)).text === SLOPPY, 'Undo puts the original back in the editor\'s state')
      assert.equal(calls.length, 1, 'one call for the whole thing')
      assert.equal(calls[0].url, 'https://api.anthropic.com/v1/messages')
      assert.equal(calls[0].headers['x-api-key'], KEY)
      await page.close()
    })
  }

  await t.test('an editor that refuses the new text: the box is left exactly as it was, and the person is told', async () => {
    const site = { host: 'poe.com', editor: '#hostile' }
    await reset()
    const page = await open(site)
    await typeInto(page, site, SLOPPY)
    await boxText(page).waitFor({ timeout: 12000 })
    await page.evaluate(() => { window.fxBlock = true })
    await page.locator('[data-frizz-accept]').click()
    await page.locator('[data-frizz-notice]').waitFor({ timeout: 5000 })
    assert.match(await page.locator('[data-frizz-notice]').innerText(), /clipboard|Could not insert/)
    assert.equal(await page.locator(site.editor).innerText(), SLOPPY, 'not half-written, not duplicated')
    assert.equal((await state(page)).text, SLOPPY)
    await photo(page, 'refused')
    await page.close()
  })

  await t.test('typing is not a call: one request after the pause, however many keystrokes', async () => {
    const site = SITES[0]
    await reset()
    const page = await open(site)
    await typeInto(page, site, SLOPPY, 60) // ~4 s of typing, never a 1.8 s pause in it
    assert.equal(calls.length, 0, 'no call while typing')
    await boxText(page).waitFor({ timeout: 12000 })
    assert.equal(calls.length, 1)
    await page.close()
  })

  await t.test('typing on makes the suggestion go away and leaves the text alone', async () => {
    const site = SITES[0]
    await reset()
    const page = await open(site)
    await typeInto(page, site, SLOPPY)
    await boxText(page).waitFor({ timeout: 12000 })
    await page.keyboard.type(' now')
    await boxText(page).waitFor({ state: 'detached', timeout: 3000 })
    assert.equal((await state(page)).text, SLOPPY + ' now', 'the typed text is untouched')
    await page.close()
  })

  await t.test('Dismiss: the box goes, the text stays, and no more suggestions until the box is emptied', async () => {
    const site = SITES[1]
    await reset()
    const page = await open(site)
    await typeInto(page, site, SLOPPY)
    await boxText(page).waitFor({ timeout: 12000 })
    await page.getByRole('button', { name: 'Dismiss' }).click()
    await boxText(page).waitFor({ state: 'detached' })
    await page.locator(site.editor).click()
    await page.keyboard.type(' and some more words here to keep going')
    await wait(3000)
    assert.equal(calls.length, 1, 'quiet after a dismissal')
    assert.equal((await state(page)).text, SLOPPY + ' and some more words here to keep going')
    await page.close()
  })

  await t.test('a good prompt gets no box at all', async () => {
    const site = SITES[0]
    await reset()
    mode = 'keep'
    const page = await open(site)
    await typeInto(page, site, 'Explain how TCP slow start works, with a short example.')
    await eventually(async () => calls.length === 1, 'the prompt was looked at')
    await wait(800)
    assert.equal(await page.locator('[data-frizz]').count(), 0, 'no box')
    await page.close()
  })

  await t.test('a model that answers instead of rewording is never shown', async () => {
    const site = SITES[0]
    await reset()
    mode = 'answer'
    const page = await open(site)
    await typeInto(page, site, SLOPPY)
    await eventually(async () => calls.length === 1, 'asked')
    await wait(800)
    assert.equal(await boxText(page).count(), 0)
    await page.close()
  })

  await t.test('too short to look at: no call', async () => {
    const site = SITES[0]
    await reset()
    const page = await open(site)
    await typeInto(page, site, 'hello there friend')
    await wait(3000)
    assert.equal(calls.length, 0)
    await page.close()
  })

  await t.test('a site switched off in settings is not looked at, and works again when switched on, without reloading', async () => {
    const site = SITES[1]
    await reset({ ...READY, sites: { claude: false } })
    const page = await open(site)
    await typeInto(page, site, SLOPPY)
    await wait(3200)
    assert.equal(calls.length, 0)
    assert.equal(await page.locator('[data-frizz]').count(), 0)
    await configure(READY)
    await page.locator(site.editor).click()
    await page.keyboard.type(' ok')
    await boxText(page).waitFor({ timeout: 12000 })
    await page.close()
  })

  await t.test('no key yet: one notice with a way to the settings, and nothing sent', async () => {
    const site = SITES[2]
    await reset({ ...READY, keys: {} })
    const page = await open(site)
    await typeInto(page, site, SLOPPY)
    await page.locator('[data-frizz-notice]').waitFor({ timeout: 12000 })
    assert.match(await page.locator('[data-frizz-notice]').innerText(), /API key/)
    await photo(page, 'no-key')
    await page.getByRole('button', { name: 'Open settings' }).click()
    // Chrome opens the settings in a new tab, or brings the one that is already open (it was opened on install)
    await eventually(async () => context.pages().some((p) => p.url() === `chrome-extension://${extensionId}/options.html`), 'the settings page is open')
    assert.equal(calls.length, 0)
    await page.close()
  })

  await t.test('a refused key is said plainly', async () => {
    const site = SITES[0]
    await reset()
    mode = 'status:401'
    const page = await open(site)
    await typeInto(page, site, SLOPPY)
    await page.locator('[data-frizz-notice]').waitFor({ timeout: 12000 })
    assert.match(await page.locator('[data-frizz-notice]').innerText(), /refused the API key/)
    await page.close()
  })

  await t.test('the box speaks the chosen language', async () => {
    const site = SITES[0]
    await reset({ ...READY, language: 'vi' })
    const page = await open(site)
    await typeInto(page, site, SLOPPY)
    await boxText(page).waitFor({ timeout: 12000 })
    await page.getByRole('button', { name: 'Dùng bản này' }).waitFor()
    await photo(page, 'suggest-vi')
    await page.close()
  })

  await t.test('the box speaks Japanese and Chinese too', async () => {
    const site = SITES[0]
    for (const [language, button] of [['ja', 'これを使う'], ['zh', '使用这个版本']]) {
      await reset({ ...READY, language })
      const page = await open(site)
      await typeInto(page, site, SLOPPY)
      await boxText(page).waitFor({ timeout: 12000 })
      await page.getByRole('button', { name: button }).waitFor()
      await photo(page, `suggest-${language}`)
      await page.close()
    }
  })

  await t.test('Frizz\'s face in the box really loads, even on a site with a strict Content-Security-Policy', async () => {
    const site = SITES[0]
    pageCsp = "default-src 'self' 'unsafe-inline' 'unsafe-eval'; img-src 'self'; style-src 'self' 'unsafe-inline'; connect-src *"
    try {
      await reset()
      const page = await open(site)
      await typeInto(page, site, SLOPPY)
      await boxText(page).waitFor({ timeout: 12000 })
      const img = page.locator('[data-frizz] >> img.mark')
      await img.waitFor()
      await page.waitForFunction(() => document.querySelector('[data-frizz]').shadowRoot.querySelector('img.mark').complete)
      assert.equal(await img.evaluate((el) => el.naturalWidth > 0), true, 'the picture decoded (not blocked)')
      await photo(page, 'suggest-csp')
      await page.close()
    } finally {
      pageCsp = ''
    }
  })

  await t.test('the key is only ever sent to the provider, in a header: not to the site, not in a body or address', async () => {
    const site = SITES[0]
    await reset()
    const page = await open(site)
    const seen = []
    page.on('request', (r) => seen.push({ url: r.url(), body: r.postData() ?? '', headers: JSON.stringify(r.headers()) }))
    await typeInto(page, site, SLOPPY)
    await boxText(page).waitFor({ timeout: 12000 })
    assert.ok(seen.every((r) => !(r.url + r.body + r.headers).includes(KEY)), 'the page\'s own requests never carry the key')
    assert.ok(calls.every((c) => !c.url.includes(KEY) && !JSON.stringify(c.body).includes(KEY)))
    await page.close()
  })
})
