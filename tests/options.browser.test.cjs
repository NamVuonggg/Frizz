// The settings page in a real Chromium: API key per provider, model picker, per-site switches, language. Everything is
// saved to chrome.storage.local at once. The permission prompt for a provider's host is a browser dialog that automation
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

test('the settings page saves the key, the model, the sites and the language', {
  skip: !chromium || !exe || !fs.existsSync(path.join(dist, 'options.html')) ? 'Requires a build, Playwright and a full Chromium' : false,
  timeout: 180000,
}, async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'frizz-options-'))
  const context = await chromium.launchPersistentContext(path.join(tmp, 'profile'), {
    executablePath: exe, headless: false,
    args: ['--headless=new', `--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
  })
  t.after(async () => { await context.close(); fs.rmSync(tmp, { recursive: true, force: true }) })

  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' }
  const calls = []
  await context.route('https://api.anthropic.com/**', (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    calls.push({ headers: req.headers(), body: JSON.parse(req.postData()) })
    return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: '{"verdict":"rewrite","rewrite":"What is the capital of France, and what is its population?","changes":"x"}' }] }) })
  })

  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker')
  const id = new URL(worker.url()).host
  const stored = () => worker.evaluate(async () => (await chrome.storage.local.get('settings')).settings)
  /** Storage after the page has finished writing: the first value for which `ok` holds */
  const until = async (ok) => {
    for (let i = 0; i < 50; i++) { const s = await stored(); if (s && ok(s)) return s; await new Promise((r) => setTimeout(r, 100)) }
    assert.fail('storage never reached the expected state: ' + JSON.stringify(await stored()))
  }
  await worker.evaluate(() => chrome.storage.local.clear())

  const page = await context.newPage()
  await page.addInitScript(() => {
    window.__perm = []
    window.__grant = true
    chrome.permissions.request = async (p) => { window.__perm.push(p); return window.__grant }
  })
  await page.setViewportSize({ width: 900, height: 1500 })
  await page.goto(`chrome-extension://${id}/options.html`)
  await page.locator('[data-provider]').first().waitFor()
  const toast = (text) => page.locator('[data-sonner-toast]').filter({ hasText: text })
  const card = (provider) => page.locator(`[data-provider="${provider}"]`)
  const photo = async (name) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true }) } }

  await t.test('lists every provider and every site; Claude is the provider in use', async () => {
    assert.equal(await page.locator('[data-provider]').count(), 5)
    assert.equal(await page.locator('[data-site]').count(), 12)
    assert.equal(await card('anthropic').getAttribute('data-active'), 'true')
    assert.equal(await card('openai').getAttribute('data-active'), 'false')
    await photo('options-light')
  })

  await t.test('Save asks Chrome for the provider\'s host first, then keeps the key in storage', async () => {
    const input = card('anthropic').locator('input[type="password"]')
    await input.fill('sk-ant-typed-key-123')
    await card('anthropic').locator('[data-save]').click()
    await toast('Claude key saved').waitFor()
    assert.deepEqual(await page.evaluate(() => window.__perm), [{ origins: ['https://api.anthropic.com/*'] }])
    assert.equal((await until((s) => s.keys.anthropic)).keys.anthropic, 'sk-ant-typed-key-123')
  })

  await t.test('a key is hidden until shown', async () => {
    const field = card('anthropic').locator('input').first()
    assert.equal(await field.getAttribute('type'), 'password')
    await card('anthropic').getByRole('button', { name: 'Show key' }).click()
    assert.equal(await field.getAttribute('type'), 'text')
  })

  await t.test('if Chrome does not allow the host, nothing is saved and the person is told', async () => {
    await page.evaluate(() => { window.__grant = false })
    await card('openai').locator('input[type="password"]').fill('sk-openai-1')
    await card('openai').locator('[data-save]').click()
    await toast('api.openai.com').waitFor()
    assert.equal((await stored()).keys.openai, undefined)
    await page.evaluate(() => { window.__grant = true })
    await card('openai').locator('[data-save]').click()
    await toast('ChatGPT key saved').waitFor()
    assert.equal((await until((s) => s.keys.openai)).keys.openai, 'sk-openai-1')
  })

  await t.test('the provider in use can be changed, and each provider keeps its own key', async () => {
    await card('openai').locator('[data-use]').click()
    const s = await until((x) => x.provider === 'openai')
    assert.equal(s.provider, 'openai')
    assert.equal(s.keys.anthropic, 'sk-ant-typed-key-123')
    assert.equal(s.keys.openai, 'sk-openai-1')
  })

  await t.test('the model picker: a suggestion, then any other model by name', async () => {
    await card('anthropic').locator('[data-slot="select-trigger"]').click()
    await page.getByRole('option', { name: /claude-opus-5-5/ }).click()
    assert.equal((await until((s) => s.models.anthropic === 'claude-opus-5-5')).models.anthropic, 'claude-opus-5-5')
    await card('anthropic').locator('[data-slot="select-trigger"]').click()
    await page.getByRole('option', { name: 'Another model…' }).click()
    const other = card('anthropic').getByLabel('Model name')
    await other.fill('my-own-model-1')
    await other.press('Enter')
    assert.equal((await until((s) => s.models.anthropic === 'my-own-model-1')).models.anthropic, 'my-own-model-1')
  })

  await t.test('Test runs the whole path through the chosen model and shows the result', async () => {
    await card('anthropic').locator('[data-slot="select-trigger"]').click()
    await page.getByRole('option', { name: /claude-haiku-5-5/ }).click()
    await card('anthropic').locator('[data-test]').click()
    await toast('Works').waitFor({ timeout: 10000 })
    assert.match(await toast('Works').innerText(), /became “What is the capital of France/)
    assert.equal(calls.at(-1).body.model, 'claude-haiku-5-5')
    assert.equal(calls.at(-1).headers['x-api-key'], 'sk-ant-typed-key-123')
  })

  await t.test('Remove key asks first (Cancel keeps it), then forgets it', async () => {
    await card('openai').locator('[data-remove]').click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click()
    assert.equal((await stored()).keys.openai, 'sk-openai-1')
    await card('openai').locator('[data-remove]').click()
    await page.locator('[data-confirm-remove]').click()
    await toast('ChatGPT key removed').waitFor()
    assert.equal((await until((s) => !s.keys.openai)).keys.openai, undefined)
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

  await t.test('the theme can be chosen, and is applied before paint on the next load', async () => {
    await page.locator('[data-ui-theme]').click()
    await page.getByRole('option', { name: 'Dark' }).click()
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('dark')), true)
    await page.reload()
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('dark')), true)
    await page.locator('[data-ui-theme]').click()
    await page.getByRole('option', { name: 'System' }).click()
  })

  await t.test('dark mode follows the system', async () => {
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.reload()
    await page.locator('[data-provider]').first().waitFor()
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('dark')), true)
    await photo('options-dark')
  })
})
