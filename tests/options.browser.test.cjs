// The settings page in a real Chromium: Pomorio's AI settings (provider dropdown with logos, key checked with the provider, the
// model list that key can use, effort per model, an "other" endpoint), the end-to-end Test through the service worker, the
// activity log, per-site switches, language, theme. Everything is saved to chrome.storage.local at once. The permission prompt for a provider's host is a browser dialog that automation
// cannot answer, so `chrome.permissions.request` is replaced by a recorder here: the CALL (which host, on the click of
// Save) is checked, Chrome's own prompt is not.
// Needs a build, Playwright and a full Chromium:
//   PLAYWRIGHT_MODULE=… PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=… node --test tests/options.browser.test.cjs   (after npm run build)
// FRIZZ_SCREENSHOTS=<folder> saves the page in light and dark.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
let chromium
try { ({ chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')) } catch {}
const dist = path.resolve(__dirname, '../dist')
const exe = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
const shots = process.env.FRIZZ_SCREENSHOTS

test('the settings page: provider dropdown, key, model, effort, test, activity, sites, language', {
  skip: !chromium || !exe || !fs.existsSync(path.join(dist, 'sidepanel.html')) ? 'Requires a build, Playwright and a full Chromium' : false,
  timeout: 240000,
}, async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'frizz-options-'))
  const context = await chromium.launchPersistentContext(path.join(tmp, 'profile'), {
    executablePath: exe, headless: false,
    args: ['--headless=new', `--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
  })
  t.after(async () => { await context.close(); fs.rmSync(tmp, { recursive: true, force: true }) })

  // The fake providers. Every call is recorded; a key of "bad" is refused; "broke" has no credit.
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, x-api-key, anthropic-version, anthropic-dangerous-direct-browser-access', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
  const calls = []
  const REWRITE = '{"verdict":"rewrite","rewrite":"What is the capital of France, and what is its population?","changes":"x"}'
  const reply = (route, status, body) => route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) })
  const effortOk = (level) => ({ supported: true, low: { supported: true }, medium: { supported: true }, high: { supported: true }, xhigh: { supported: level === 'all' }, max: { supported: true } })
  await context.route(/^https:\/\/api\.(anthropic|openai)\.com\/.*|^http:\/\/localhost:11434\/.*/, (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const h = req.headers()
    const key = h['x-api-key'] ?? (h.authorization ?? '').replace('Bearer ', '')
    const url = new URL(req.url())
    calls.push({ host: url.host, path: url.pathname, key, headers: h, body: req.postData() ? JSON.parse(req.postData()) : null })
    if (url.host === 'localhost:11434') {
      return url.pathname.endsWith('/models') ? reply(route, 404, { error: 'not found' }) : reply(route, 200, { choices: [{ message: { content: REWRITE }, finish_reason: 'stop' }] })
    }
    if (key === 'bad-key-123456') return reply(route, 401, { error: { message: 'invalid x-api-key' } })
    if (url.pathname.endsWith('/models')) {
      return url.host === 'api.anthropic.com'
        ? reply(route, 200, { data: [
          { id: 'claude-opus-5-5', display_name: 'Claude Opus 5.5', capabilities: { effort: effortOk('all') } },
          { id: 'claude-sonnet-5-5', display_name: 'Claude Sonnet 5.5', capabilities: { effort: effortOk('all') } },
          { id: 'claude-haiku-5-5', display_name: 'Claude Haiku 5.5', capabilities: { effort: { supported: false } } },
        ] })
        : reply(route, 200, { data: [{ id: 'gpt-5-mini', created: 3 }, { id: 'gpt-5', created: 3 }, { id: 'text-embedding-3-large', created: 1 }, { id: 'o3', created: 2 }] })
    }
    if (key === 'broke-key-123456') return reply(route, 400, { error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' } })
    return url.host === 'api.anthropic.com' ? reply(route, 200, { content: [{ type: 'text', text: REWRITE }], stop_reason: 'end_turn' }) : reply(route, 200, { choices: [{ message: { content: REWRITE }, finish_reason: 'stop' }] })
  })

  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker')
  const id = new URL(worker.url()).host
  const stored = () => worker.evaluate(async () => (await chrome.storage.local.get('settings')).settings)
  /** Storage after the page has finished writing: the first value for which `ok` holds */
  const until = async (ok) => {
    for (let i = 0; i < 60; i++) { const s = await stored(); if (s && ok(s)) return s; await new Promise((r) => setTimeout(r, 100)) }
    assert.fail('storage never reached the expected state: ' + JSON.stringify(await stored()))
  }
  await worker.evaluate(() => chrome.storage.local.clear())

  const page = await context.newPage()
  await page.addInitScript(() => {
    window.__perm = []
    window.__grant = true
    chrome.permissions.request = async (p) => { window.__perm.push(p); return window.__grant }
  })
  await page.setViewportSize({ width: 400, height: 1700 }) // Chrome's side panel is about this wide
  await page.goto(`chrome-extension://${id}/sidepanel.html`)
  await page.locator('[data-ai-provider]').waitFor()
  const toast = (text) => page.locator('[data-sonner-toast]').filter({ hasText: text })
  const photo = async (name) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true }) } }
  const pickProvider = async (name) => { await page.locator('[data-ai-provider]').click(); await page.getByRole('option', { name }).click() }
  const pickModel = async (name) => { await page.locator('[data-ai-model]').click(); await page.getByRole('option', { name }).click() }
  const saveKey = async (value) => { await page.locator('[data-ai-key]').fill(value); await page.locator('[data-ai-key-save]').first().click() }

  await t.test('it fits the side panel: nothing wider than the panel, at 400 px and at the narrowest, 320 px', async () => {
    for (const width of [400, 320]) {
      await page.setViewportSize({ width, height: 1700 })
      const over = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1 && !el.closest('[data-sonner-toaster]') }).slice(0, 5).map((el) => `${el.tagName}.${String(el.className).slice(0, 40)} right=${Math.round(el.getBoundingClientRect().right)}`))
      assert.deepEqual(over, [], `elements past the right edge at ${width}px`)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, `no sideways scroll at ${width}px`)
    }
    await page.setViewportSize({ width: 400, height: 1700 })
  })

  await t.test('the provider is a dropdown with Pomorio\'s logos: eight platforms, every logo really loads; Claude is the default', async () => {
    assert.match(await page.locator('[data-ai-provider]').innerText(), /Anthropic \(Claude\)/)
    await page.locator('[data-ai-provider]').click()
    const options = page.locator('[data-ai-provider-option]')
    assert.deepEqual(await options.evaluateAll((els) => els.map((e) => e.getAttribute('data-ai-provider-option'))), ['anthropic', 'openai', 'gemini', 'xai', 'deepseek', 'glm', 'qwen', 'custom'])
    const loaded = await page.locator('[data-ai-provider-option] img').evaluateAll((imgs) => imgs.filter((i) => getComputedStyle(i).display !== 'none').map((i) => i.complete && i.naturalWidth > 0))
    assert.equal(loaded.length, 8)
    assert.ok(loaded.every(Boolean), 'every logo decoded')
    await photo('options-provider-list')
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('[data-site]').count(), 12)
  })

  await t.test('a refused key is said under the field and nothing is saved; Chrome was asked for the provider\'s host first', async () => {
    await saveKey('bad-key-123456')
    await page.locator('#ai-key-error').waitFor()
    assert.match(await page.locator('#ai-key-error').innerText(), /refused the API key/)
    assert.deepEqual(await page.evaluate(() => window.__perm), [{ origins: ['https://api.anthropic.com/*'] }])
    assert.equal((await stored()), undefined)
    await page.locator('[data-ai-key]').fill('short')
    await page.locator('[data-ai-key-save]').first().click()
    assert.match(await page.locator('#ai-key-error').innerText(), /too short/)
  })

  await t.test('if Chrome does not allow the host, nothing is saved and the person is told', async () => {
    await page.evaluate(() => { window.__grant = false })
    await saveKey('sk-ant-good-key-123456')
    await page.locator('#ai-key-error').filter({ hasText: 'api.anthropic.com' }).waitFor()
    assert.equal((await stored()), undefined)
    await page.evaluate(() => { window.__grant = true })
  })

  await t.test('a good key is checked with the provider, saved, and the model comes from the list that key can use (Haiku first: fast and cheap)', async () => {
    await saveKey('sk-ant-good-key-123456')
    await toast('Claude').waitFor()
    const s = await until((x) => x.keys.anthropic)
    assert.equal(s.keys.anthropic, 'sk-ant-good-key-123456')
    assert.equal(s.provider, 'anthropic')
    assert.equal(s.models.anthropic, 'claude-haiku-5-5')
    assert.ok(calls.some((c) => c.path === '/v1/models' && c.key === 'sk-ant-good-key-123456'), 'the key was proved with a real list call')
    assert.match(await page.locator('[data-ai-key-status]').innerText(), /Key …3456 saved/)
    await page.locator('[data-ai-model]').click()
    assert.deepEqual(await page.getByRole('option').evaluateAll((els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim())), ['Claude Opus 5.5 · most capable, pricier', 'Claude Sonnet 5.5 · more accurate', 'Claude Haiku 5.5 · faster, cheaper'])
    await page.keyboard.press('Escape')
  })

  await t.test('a key can be shown, and is hidden by default', async () => {
    const field = page.locator('[data-ai-key]')
    assert.equal(await field.getAttribute('type'), 'password')
    await page.getByRole('button', { name: 'Show key' }).click()
    assert.equal(await field.getAttribute('type'), 'text')
    await page.getByRole('button', { name: 'Hide key' }).click()
  })

  await t.test('the model and, for a model that takes one, its own effort; each model keeps its own', async () => {
    await pickModel(/Claude Opus 5\.5/)
    assert.equal((await until((s) => s.models.anthropic === 'claude-opus-5-5')).models.anthropic, 'claude-opus-5-5')
    await page.locator('[data-ai-effort]').click()
    assert.deepEqual(await page.getByRole('option').evaluateAll((els) => els.map((e) => e.textContent.trim())), ['Frizz’s pick: low (fast, cheaper)', 'Low — fast, few tokens', 'Medium', 'High', 'Extra high', 'Max — most thorough, slowest and costliest'])
    await page.getByRole('option', { name: 'High', exact: true }).click()
    assert.equal((await until((s) => s.efforts['anthropic:claude-opus-5-5'] === 'high')).efforts['anthropic:claude-opus-5-5'], 'high')
    await pickModel(/Claude Haiku 5\.5/)
    await until((s) => s.models.anthropic === 'claude-haiku-5-5')
    assert.equal(await page.locator('[data-ai-effort]').count(), 0, 'a model with no effort setting shows none')
    await pickModel(/Claude Opus 5\.5/)
    await page.locator('[data-ai-effort]').waitFor()
    assert.match(await page.locator('[data-ai-effort]').innerText(), /High/, 'Opus remembered its own')
    await photo('options-ai')
  })

  await t.test('Test runs the whole path in the service worker with the SAVED provider, key, model and effort and shows what came back', async () => {
    calls.length = 0
    await page.locator('[data-ai-test]').click()
    await page.locator('[data-ai-test-result]').filter({ hasText: 'It works' }).waitFor({ timeout: 15000 })
    assert.match(await page.locator('[data-ai-test-result]').innerText(), /claude-opus-5-5, \d+ ms\)\. “wat is the capitol[^”]*” became “What is the capital of France/)
    const call = calls.find((c) => c.path === '/v1/messages')
    assert.equal(call.body.model, 'claude-opus-5-5')
    assert.deepEqual(call.body.output_config, { effort: 'high' })
    assert.equal(call.key, 'sk-ant-good-key-123456')
    await photo('options-test')
  })

  await t.test('a failing Test says what the provider said (here: no credit), not just "failed"', async () => {
    await page.locator('[data-ai-key]').fill('broke-key-123456')
    // the list call is fine for this key, so Save succeeds, and the real call is what fails
    await page.locator('[data-ai-key-save]').first().click()
    await until((s) => s.keys.anthropic === 'broke-key-123456')
    await page.locator('[data-ai-test]').click()
    const result = page.locator('[data-ai-test-result]').filter({ hasText: 'Failed' })
    await result.waitFor({ timeout: 15000 })
    assert.match(await result.innerText(), /no credit left.*credit balance is too low/)
    await page.locator('[data-ai-key]').fill('sk-ant-good-key-123456')
    await page.locator('[data-ai-key-save]').first().click()
    await until((s) => s.keys.anthropic === 'sk-ant-good-key-123456')
  })

  await t.test('the activity log shows the test, with no prompt text and no key; it can be cleared', async () => {
    const log = page.locator('[data-activity] [data-step="test"]')
    await log.first().waitFor()
    const all = await page.locator('[data-activity]').innerText()
    assert.match(all, /claude-opus-5-5/)
    assert.doesNotMatch(all, /sk-ant-good-key|capitol/)
    await page.locator('[data-activity-clear]').click()
    await page.locator('[data-activity-empty]').waitFor()
  })

  await t.test('another provider from the dropdown: without its key it waits (the one in use is named); with its key it is checked, saved, and in use', async () => {
    await pickProvider(/ChatGPT/)
    assert.match(await page.locator('[data-ai-switch-note]').innerText(), /Anthropic \(Claude\) is in use\. Save a OpenAI \(ChatGPT\) key to switch/)
    assert.equal((await stored()).provider, 'anthropic')
    assert.equal(await page.locator('[data-ai-model][disabled], [data-ai-model][data-disabled]').count(), 1, 'no model to pick before the key')
    await page.evaluate(() => { window.__grant = false })
    await saveKey('sk-openai-good-123456')
    await page.locator('#ai-key-error').filter({ hasText: 'api.openai.com' }).waitFor()
    assert.equal((await stored()).keys.openai, undefined)
    await page.evaluate(() => { window.__grant = true })
    await page.locator('[data-ai-key-save]').first().click()
    const s = await until((x) => x.provider === 'openai')
    assert.equal(s.keys.openai, 'sk-openai-good-123456')
    assert.equal(s.models.openai, 'gpt-5-mini', 'the fast, cheap one of the filtered list (no embedding model); gpt-5 stays one click away')
    assert.equal(s.keys.anthropic, 'sk-ant-good-key-123456', 'each provider keeps its own key')
    assert.ok(calls.some((c) => c.host === 'api.openai.com' && c.path === '/v1/models' && c.key === 'sk-openai-good-123456'))
    await page.locator('[data-ai-model]').click()
    assert.deepEqual(await page.getByRole('option').evaluateAll((els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim())), ['gpt-5 · more accurate', 'o3 · most capable, pricier', 'gpt-5-mini · faster, cheaper'])
    await page.keyboard.press('Escape')
  })

  await t.test('back to a provider that already has its key: it is in use at once, with its own model and effort', async () => {
    await pickProvider(/Anthropic/)
    const s = await until((x) => x.provider === 'anthropic')
    assert.equal(s.models.anthropic, 'claude-opus-5-5')
    assert.match(await page.locator('[data-ai-effort]').innerText(), /High/)
  })

  await t.test('"Other provider": an endpoint of the user\'s own with a typed model id and no key (a server on this computer)', async () => {
    await pickProvider(/Other provider/)
    await page.locator('[data-ai-base-url]').fill('ftp://nope')
    await page.locator('[data-ai-custom-model]').fill('llama3')
    await page.locator('[data-ai-key-save]').first().click()
    await page.locator('#ai-custom-model-error').waitFor()
    assert.match(await page.locator('#ai-custom-model-error').innerText(), /not a valid endpoint/)
    await page.locator('[data-ai-base-url]').fill('http://localhost:11434/v1/chat/completions')
    await page.locator('[data-ai-key-save]').first().click()
    const s = await until((x) => x.provider === 'custom')
    assert.equal(s.endpoint, 'http://localhost:11434/v1')
    assert.equal(s.models.custom, 'llama3')
    assert.equal(s.keys.custom, undefined)
    assert.ok((await page.evaluate(() => window.__perm)).some((p) => p.origins[0] === 'http://localhost:11434/*'))
    calls.length = 0
    await page.locator('[data-ai-test]').click()
    await page.locator('[data-ai-test-result]').filter({ hasText: 'It works' }).waitFor({ timeout: 15000 })
    const call = calls.find((c) => c.path === '/v1/chat/completions')
    assert.equal(call.body.model, 'llama3')
    assert.equal(call.headers.authorization, undefined, 'no key given: no Authorization header')
    await photo('options-custom')
    await pickProvider(/Anthropic/)
    await until((x) => x.provider === 'anthropic')
  })

  await t.test('Remove key asks first (Cancel keeps it), then forgets it', async () => {
    await page.locator('[data-ai-key-remove]').click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click()
    assert.equal((await stored()).keys.anthropic, 'sk-ant-good-key-123456')
    await page.locator('[data-ai-key-remove]').click()
    await page.locator('[data-confirm-remove]').click()
    await toast('API key removed').waitFor()
    assert.equal((await until((s) => !s.keys.anthropic)).keys.anthropic, undefined)
  })

  await t.test('each site has its own switch; a site missing from storage is on', async () => {
    const claude = page.locator('[data-site="claude"] [role="switch"]')
    assert.equal(await claude.getAttribute('aria-checked'), 'true')
    await claude.click()
    assert.equal((await until((s) => s.sites.claude === false)).sites.claude, false)
    assert.equal(await page.locator('[data-site="chatgpt"] [role="switch"]').getAttribute('aria-checked'), 'true')
    await claude.click()
    assert.equal((await until((s) => s.sites.claude === true)).sites.claude, true)
  })

  await t.test('the status says "Watching" (and the toolbar icon wears a green dot) only while Frizz is set up and has a site on', async () => {
    const status = () => page.locator('[data-watch]').getAttribute('data-watch')
    const dot = async (want) => {
      for (let i = 0; i < 60; i++) { if ((await worker.evaluate(() => globalThis.frizzIcon.dot())) === want) return; await new Promise((r) => setTimeout(r, 100)) }
      assert.fail(`the toolbar icon never became dot=${want}`)
    }
    // no key yet (the one before was removed): not watching, no dot
    assert.equal(await status(), 'setup')
    assert.match(await page.locator('[data-watch]').innerText(), /Not watching yet/)
    await dot(false)
    // a key is saved: watching, the dot appears
    await saveKey('sk-ant-good-key-123456')
    await page.locator('[data-watch="watching"]').waitFor()
    assert.match(await page.locator('[data-watch]').innerText(), /Watching/)
    await dot(true)
    await page.locator('[data-scroll]').evaluate((e) => { e.scrollTop = 0 }) // as the panel opens: the status first
    await photo('options-watching')
    // the dot is really in the picture: green in the lower right of the 32 px icon, and not there without it
    const green = await worker.evaluate(async () => {
      const at = (px) => px.slice((24 * 32 + 24) * 4, (24 * 32 + 24) * 4 + 4)
      return { on: at(await globalThis.frizzIcon.pixels(32, true)), off: at(await globalThis.frizzIcon.pixels(32, false)) }
    })
    assert.deepEqual(green.on, [34, 197, 94, 255])
    assert.notDeepEqual(green.off, [34, 197, 94, 255])
    // every site switched off: not watching again, the dot goes
    for (const s of ['chatgpt', 'claude', 'gemini', 'perplexity', 'copilot', 'grok', 'deepseek', 'mistral', 'poe', 'meta', 'qwen', 'kimi']) {
      await page.locator(`[data-site="${s}"] [role="switch"]`).click()
    }
    await page.locator('[data-watch="off"]').waitFor()
    await dot(false)
    await page.locator('[data-scroll]').evaluate((e) => { e.scrollTop = 0 })
    await photo('options-off')
    // one site back on: watching again
    await page.locator('[data-site="claude"] [role="switch"]').click()
    await page.locator('[data-watch="watching"]').waitFor()
    await dot(true)
    for (const s of ['chatgpt', 'gemini', 'perplexity', 'copilot', 'grok', 'deepseek', 'mistral', 'poe', 'meta', 'qwen', 'kimi']) {
      await page.locator(`[data-site="${s}"] [role="switch"]`).click()
    }
    await until((x) => Object.values(x.sites).every((on) => on))
  })

  await t.test('the language switches the page and is saved: vi, ja, zh, back to en', async () => {
    const pick = async (name) => { await page.locator('[data-ui-language]').click(); await page.getByRole('option', { name }).click() }
    await pick('Tiếng Việt')
    await page.getByRole('heading', { name: 'Nhà cung cấp AI' }).waitFor()
    assert.equal((await until((s) => s.language === 'vi')).language, 'vi')
    await photo('options-vi')
    await pick('日本語')
    await page.getByRole('heading', { name: 'AI プロバイダー' }).waitFor()
    assert.equal((await until((s) => s.language === 'ja')).language, 'ja')
    await photo('options-ja')
    await pick('简体中文')
    await page.getByRole('heading', { name: 'AI 服务商' }).waitFor()
    assert.equal((await until((s) => s.language === 'zh')).language, 'zh')
    await photo('options-zh')
    await pick('English')
    await page.getByRole('heading', { name: 'AI provider' }).waitFor()
    assert.equal((await until((s) => s.language === 'en')).language, 'en')
  })

  await t.test('the page is Frizz\'s own: wordmark, mascot that really loads, no page scroll', async () => {
    assert.equal((await page.locator('[data-wordmark]').innerText()).trim(), 'Frizz.')
    const loaded = await page.locator('header img').evaluate((img) => img.complete && img.naturalWidth > 0)
    assert.equal(loaded, true)
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).overflow), 'hidden')
  })

  await t.test('the theme can be chosen, and is applied before paint on the next load; the logos follow in dark mode', async () => {
    await page.locator('[data-ui-theme]').click()
    await page.getByRole('option', { name: 'Dark' }).click()
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('dark')), true)
    await page.reload()
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('dark')), true)
    await photo('options-dark')
    await page.locator('[data-ui-theme]').click()
    await page.getByRole('option', { name: 'System' }).click()
  })
})
