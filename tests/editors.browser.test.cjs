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
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
  await context.route('https://api.anthropic.com/**', (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    // the settings tab that opens on install asks for the model list (GET): not a rewrite, not counted
    if (req.method() === 'GET') return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{"data":[]}' })
    const body = JSON.parse(req.postData())
    calls.push({ url: req.url(), headers: req.headers(), body })
    if (mode === 'slow') return wait(2500).then(() => route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ verdict: 'rewrite', rewrite: REWRITE, changes: 'late' }) }], stop_reason: 'end_turn' }) })).catch(() => {})
    if (mode.startsWith('status:')) return route.fulfill({ status: Number(mode.slice(7)), headers: cors, contentType: 'application/json', body: '{"error":{"message":"x"}}' })
    const reply = mode === 'keep' ? { verdict: 'keep' }
      : mode === 'answer' ? { verdict: 'rewrite', rewrite: 'The capital of France is Paris. '.repeat(60), changes: 'answered' }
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

  const diag = () => worker.evaluate(async () => (await chrome.storage.session.get('frizz.diag'))['frizz.diag'] ?? [])
  const steps = async () => (await diag()).map((e) => e.step)
  const clearDiag = () => worker.evaluate(() => chrome.storage.session.remove('frizz.diag'))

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
    await typeInto(page, site, SLOPPY, 60) // ~4 s of typing, never a 1.3 s pause in it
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

  await t.test('X closes THAT suggestion only: the exact same text is left alone, a new pause on different text suggests again', async () => {
    const site = SITES[1]
    await reset()
    const page = await open(site)
    await typeInto(page, site, SLOPPY)
    await boxText(page).waitFor({ timeout: 12000 })
    await page.getByRole('button', { name: 'Dismiss' }).click()
    await boxText(page).waitFor({ state: 'detached' })
    assert.equal((await state(page)).text, SLOPPY, 'the text stays')
    await page.locator(site.editor).click()
    await page.keyboard.press('End')
    await page.keyboard.type(' and also explan the histroy of it', { delay: 4 })
    await boxText(page).waitFor({ timeout: 12000 })
    assert.equal(calls.length, 2, 'the new text was looked at')
    await page.close()
  })

  // The failure Nam saw: close the box with X once, send, start again, and Frizz never showed again. Each flow below types the
  // SAME deliberately misspelled prompt a second time, which is the hardest case (nothing about the text is new).
  const closeThenAgain = {
    'the message is sent (the site clears the composer from code, no input event)': (page) => page.evaluate(() => window.fx.send()),
    'a new chat is opened (another address, a clean composer)': (page) => page.evaluate(() => window.fx.newChat()),
    'the site replaces the composer element': (page) => page.evaluate(() => window.fx.remount()),
    'the person selects everything and deletes it': async (page) => { await page.locator('#prompt-textarea, div.ProseMirror').first().click(); await page.keyboard.press('ControlOrMeta+A'); await page.keyboard.press('Delete') },
  }
  for (const site of [SITES[0], SITES[1]]) {
    for (const [what, step] of Object.entries(closeThenAgain)) {
      await t.test(`${site.host}: closed with X, then ${what}, then the same typos again: suggested again`, async () => {
        await reset()
        const page = await open(site)
        await typeInto(page, site, SLOPPY)
        await boxText(page).waitFor({ timeout: 12000 })
        await page.getByRole('button', { name: 'Dismiss' }).click()
        await boxText(page).waitFor({ state: 'detached' })
        await step(page)
        await wait(800) // the page's own clean-up is seen within a second
        await typeInto(page, site, SLOPPY)
        await boxText(page).waitFor({ timeout: 12000 })
        assert.equal(await boxText(page).innerText(), REWRITE)
        assert.ok(calls.length >= 1 && calls.length <= 2, `at most one more call, not one per keystroke (${calls.length})`)
        await photo(page, `again-${site.host}`)
        await page.close()
      })
    }
  }

  await t.test('Undo says no to that text only: other text is suggested again', async () => {
    const site = SITES[0]
    await reset()
    const page = await open(site)
    await typeInto(page, site, SLOPPY)
    await boxText(page).waitFor({ timeout: 12000 })
    await page.locator('[data-frizz-accept]').click()
    await page.locator('[data-frizz-undo]').waitFor()
    await page.locator('[data-frizz-undo]').click()
    await eventually(async () => (await state(page)).text === SLOPPY, 'the original is back')
    await wait(2200)
    assert.equal(calls.length, 1, 'the text just undone is not suggested on again')
    await page.locator(site.editor).click()
    await page.keyboard.press('End')
    await page.keyboard.type(' pleaes be breif', { delay: 4 })
    await boxText(page).waitFor({ timeout: 12000 })
    assert.equal(calls.length, 2)
    await page.close()
  })

  await t.test('a click elsewhere hides the box; back in the composer the same suggestion returns, without a new call', async () => {
    const site = SITES[0]
    await reset()
    const page = await open(site)
    await typeInto(page, site, SLOPPY)
    await boxText(page).waitFor({ timeout: 12000 })
    await page.locator('body').click({ position: { x: 5, y: 5 } })
    await boxText(page).waitFor({ state: 'detached', timeout: 3000 })
    await page.locator(site.editor).click()
    await boxText(page).waitFor({ timeout: 3000 })
    assert.equal(calls.length, 1, 'shown again from memory: no second call')
    await page.close()
  })

  await t.test('a misspelled three-word prompt on ChatGPT is looked at and suggested (no 4-word minimum any more)', async () => {
    const site = SITES[0]
    await reset()
    const page = await open(site)
    await typeInto(page, site, 'wrte pyhton cod')
    await boxText(page).waitFor({ timeout: 12000 })
    assert.equal(calls.length, 1)
    await page.close()
  })

  await t.test('speed: the suggestion is up about 1.3 s after the LAST keystroke (one call per pause), and typing on cancels the call in flight', async () => {
    const site = SITES[0]
    await reset()
    const page = await open(site)
    await typeInto(page, site, SLOPPY)
    const last = Date.now()
    await boxText(page).waitFor({ timeout: 12000 })
    const ms = Date.now() - last
    console.log(`# keystroke-to-box: ${ms} ms (pause 1300 ms + mocked provider)`)
    assert.ok(ms >= 1200 && ms < 2300, `${ms} ms`)
    const log = await diag()
    const inPage = Number(/(\d+) ms after the last keystroke/.exec(log.filter((e) => e.step === 'shown').at(-1).detail)?.[1])
    assert.ok(inPage >= 1290 && inPage < 1700, `from the last keystroke to the box, inside the page: ${inPage} ms`)
    console.log(`# inside the page: ${log.filter((e) => e.step === 'shown').at(-1).detail}; the call: ${log.filter((e) => e.step === 'rewrite').at(-1).detail}`)
    await page.close()

    await reset()
    mode = 'slow'
    const aborted = []
    const onFailed = (r) => { if (r.url().startsWith('https://api.anthropic.com/v1/messages')) aborted.push(r.failure()?.errorText) }
    context.on('requestfailed', onFailed)
    const slow = await open(site)
    await typeInto(slow, site, SLOPPY)
    await eventually(async () => calls.length === 1, 'the call went out after the pause')
    await slow.keyboard.type(' now', { delay: 4 }) // typing on: the worker must drop the call, not let it finish and bill
    await eventually(async () => aborted.length === 1, 'the call in flight was aborted')
    context.off('requestfailed', onFailed)
    assert.equal(await slow.locator('[data-frizz-text]').count(), 0, 'the stale answer is never shown')
    await slow.close()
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
    await typeInto(page, site, 'hello there')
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
    // "Open settings" opens Chrome's side panel for THAT tab (a headless run has no panel to look at: the call is recorded instead)
    await worker.evaluate(() => { globalThis.__panel = []; chrome.sidePanel.open = (options) => { globalThis.__panel.push(options); return Promise.resolve() } })
    await page.getByRole('button', { name: 'Open settings' }).click()
    await eventually(async () => (await worker.evaluate(() => globalThis.__panel.length)) === 1, 'the side panel was asked to open')
    assert.equal(typeof (await worker.evaluate(() => globalThis.__panel[0].tabId)), 'number', 'for the tab the box is in')
    assert.equal(calls.length, 0)
    // Chrome refuses a side panel that was not asked for by a click: the same page then opens as a tab, never nothing
    await worker.evaluate(() => { chrome.sidePanel.open = () => Promise.reject(new Error('no user gesture')) })
    await page.getByRole('button', { name: 'Open settings' }).click()
    await eventually(async () => context.pages().some((p) => p.url() === `chrome-extension://${extensionId}/sidepanel.html`), 'the settings page opened as a tab instead')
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

  await t.test('the mascot in the box: 18 px, still, first in the header row, inside the box and clear of the composer and the send button; light and dark', async () => {
    const site = SITES[0]
    await reset()
    const page = await open(site)
    await typeInto(page, site, SLOPPY)
    await boxText(page).waitFor({ timeout: 12000 })
    const probe = () => page.evaluate(() => {
      const host = document.querySelector('[data-frizz]')
      const root = host.shadowRoot
      const box = root.querySelector('.box').getBoundingClientRect()
      const img = root.querySelector('.head > img.mark')
      const r = img.getBoundingClientRect()
      const other = (sel) => { const q = document.querySelector(sel).getBoundingClientRect(); return !(r.right <= q.left || r.left >= q.right || r.bottom <= q.top || r.top >= q.bottom) }
      return {
        first: root.querySelector('.head').firstElementChild === img, src: img.getAttribute('src'), w: Math.round(r.width), h: Math.round(r.height),
        inside: r.left >= box.left && r.right <= box.right && r.top >= box.top && r.bottom <= box.bottom,
        coversComposer: other('.composer'), coversSend: other('#send'), dark: root.querySelector('.box').classList.contains('dark'),
      }
    })
    const light = await probe()
    assert.deepEqual({ ...light, src: light.src.replace(/^chrome-extension:\/\/[^/]+/, '') }, { first: true, src: '/mascot/still.webp', w: 18, h: 18, inside: true, coversComposer: false, coversSend: false, dark: false })
    await photo(page, 'mascot-light')
    await page.close()

    // the same on a dark site: the box turns dark, the mascot is still there and still clear of the composer
    const dark = await open(site)
    await dark.evaluate(() => { document.body.style.background = '#111'; document.body.style.color = '#eee' })
    await typeInto(dark, site, SLOPPY)
    await boxText(dark).waitFor({ timeout: 12000 })
    const night = await dark.evaluate(() => { const b = document.querySelector('[data-frizz]').shadowRoot.querySelector('.box'); return { dark: b.classList.contains('dark'), mark: getComputedStyle(b.querySelector('.mark')).display } })
    assert.deepEqual(night, { dark: true, mark: 'block' })
    await photo(dark, 'mascot-dark')
    await dark.close()
  })

  await t.test('a box too narrow for it drops the mascot first and keeps the text and the buttons', async () => {
    const site = SITES[0]
    await reset()
    const page = await open(site)
    await page.setViewportSize({ width: 250, height: 700 }) // the box is the viewport minus 16 px: 234 px
    await typeInto(page, site, SLOPPY)
    await boxText(page).waitFor({ timeout: 12000 })
    const seen = await page.evaluate(() => {
      const root = document.querySelector('[data-frizz]').shadowRoot
      const box = root.querySelector('.box').getBoundingClientRect()
      const inBox = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.left >= box.left - 0.5 && r.right <= box.right + 0.5 }
      return { mark: getComputedStyle(root.querySelector('.mark')).display, box: Math.round(box.width), text: inBox(root.querySelector('[data-frizz-text]')), use: inBox(root.querySelector('[data-frizz-accept]')), dismiss: inBox([...root.querySelectorAll('.btn')].find((b) => !b.hasAttribute('data-frizz-accept'))) }
    })
    assert.deepEqual(seen, { mark: 'none', box: 234, text: true, use: true, dismiss: true })
    await photo(page, 'mascot-narrow')
    await page.close()
  })

  await t.test('the activity log tells every step of a suggestion, without the prompt or the key', async () => {
    const site = SITES[1]
    await reset()
    await clearDiag()
    const page = await open(site)
    await typeInto(page, site, SLOPPY)
    await boxText(page).waitFor({ timeout: 12000 })
    const got = await diag()
    const names = got.map((e) => e.step)
    for (const step of ['attached', 'editor', 'sent', 'rewrite', 'shown']) assert.ok(names.includes(step), `${step} in ${names}`)
    assert.ok(got.every((e) => e.host === site.id || e.host === 'claude'), 'the site is named')
    assert.match(got.find((e) => e.step === 'editor').detail, /known selector|recognised by its size/)
    assert.match(got.find((e) => e.step === 'sent').detail, /^\d+ chars to anthropic \/ claude-haiku-5-5$/)
    assert.doesNotMatch(JSON.stringify(got), new RegExp(`${KEY}|capitol|frnace`), 'no key and no prompt text in the log')
    await page.close()
  })

  await t.test('nothing shown is never silent: a good prompt, a text too short, a refused key each leave a line saying why', async () => {
    const site = SITES[0]
    await reset(); await clearDiag()
    mode = 'keep'
    let page = await open(site)
    await typeInto(page, site, SLOPPY)
    await page.waitForTimeout(3500)
    assert.ok((await steps()).includes('keep'), 'the model found it fine: logged')
    assert.equal(await page.locator('[data-frizz-text]').count(), 0)
    await page.close()

    await reset(); await clearDiag()
    page = await open(site)
    await typeInto(page, site, 'hello there')
    await page.waitForTimeout(3200)
    const skip = (await diag()).find((e) => e.step === 'skip')
    assert.match(skip.detail, /^short: 11 chars/)
    assert.equal(calls.length, 0, 'nothing was sent')
    await page.close()

    await reset(); await clearDiag()
    mode = 'status:401'
    page = await open(site)
    await typeInto(page, site, SLOPPY)
    await page.locator('[data-frizz-notice]').waitFor({ timeout: 12000 })
    const error = (await diag()).find((e) => e.step === 'error')
    assert.match(error.detail, /^key — HTTP 401: x$/)
    await page.close()
  })

  await t.test('the effort saved for the model travels to the provider; none saved sends the low effort Frizz picks', async () => {
    const site = SITES[0]
    await reset({ ...READY, models: { anthropic: 'claude-opus-5-5' }, efforts: { 'anthropic:claude-opus-5-5': 'medium' } })
    let page = await open(site)
    await typeInto(page, site, SLOPPY)
    await boxText(page).waitFor({ timeout: 12000 })
    assert.equal(calls.at(-1).body.model, 'claude-opus-5-5')
    assert.deepEqual(calls.at(-1).body.output_config, { effort: 'medium' })
    await page.close()
    await reset()
    page = await open(site)
    await typeInto(page, site, SLOPPY)
    await boxText(page).waitFor({ timeout: 12000 })
    assert.deepEqual(calls.at(-1).body.output_config, { effort: 'low' }, 'nothing chosen: Frizz\'s own low')
    assert.ok(calls.at(-1).body.max_tokens <= 2048, 'a rewrite never asks for a big answer')
    await page.close()
  })

  await t.test('a box that is not taken for a prompt box is logged with the reason (a composer that changed shows up, not silence)', async () => {
    const site = SITES[0]
    await reset(); await clearDiag()
    const page = await open(site)
    await page.evaluate(() => {
      const d = document.createElement('div')
      d.id = 'tiny'; d.contentEditable = 'true'; d.style.cssText = 'width:100px;height:20px;border:1px solid'
      document.body.append(d)
    })
    await page.locator('#tiny').click()
    await page.keyboard.type('hello there my friend', { delay: 4 })
    await page.waitForTimeout(500)
    const ignored = (await diag()).find((e) => e.step === 'ignored')
    assert.match(ignored.detail, /^div#tiny: too-small 10\dx2\d$/)
    await page.close()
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
