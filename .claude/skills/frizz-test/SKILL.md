---
name: frizz-test
description: How to test and verify Frizz changes — Node unit tests (sites, rewrite contract, providers, messages, insertion, i18n, mascot, manifest) and the real-Chromium browser tests (fake AI sites with real ProseMirror / Quill / Lexical editors, the settings page). Use before reporting any change as done, when adding a test, or when a test misbehaves.
---

# Testing Frizz

Verify, don't assume. Reproduce a bug with a test that fails first, then fix it. Report real numbers, and say plainly
what was skipped or not verified (the live sites' real editors, a real provider, Chrome's own permission prompt).

## The layers

| Layer | Command | What it covers |
|---|---|---|
| Types | `npx vue-tsc -b` | the whole app, content script and tests' fixtures |
| Node | `node --test tests/*.test.cjs` (~1 s) | `sites` (host → site, editor detection), `rewrite` (trigger rules, prompt, `readReply` guards), `ai` (both provider shapes, error codes, limits), `messages` (sender and key rules), `engine`, `insert` (linkedom), `settings`, `i18n` (4 locales parity, every key used exists), `mascot` (clip lengths vs the files), `manifest` (matches = `SITES`, optional hosts = `PROVIDERS`, web-accessible mascot) |
| Browser | `npm run build`, then the same `node --test` with the Playwright variables | `editors.browser.test.cjs`: fake AI sites at the real hostnames with real editors, mocked provider; `options.browser.test.cjs`: the side panel page (loaded as a tab at 400 px / 320 px wide) |

`tests/load.cjs` transpiles `src/lib/*.ts` for Node, so `src/lib` imports stay relative (no `@/`).

## Running the browser tests

They skip unless Playwright and a **full** Chromium are reachable (the headless shell cannot load extensions):

```bash
npm run build
PLAYWRIGHT_MODULE=<path to the playwright package> \
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=<Chromium / Chrome for Testing binary> \
PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS=1 \
FRIZZ_SCREENSHOTS=<folder outside the repo> \
npm test
```

Playwright is not a dependency of the repo: install it somewhere else (a temp folder) and point `PLAYWRIGHT_MODULE` at it.
`PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS=1` lets `context.route` mock the service worker's calls to the provider.
A skipped test is not a passed test: check the summary says `skipped 0`.

## Rules

- **Never use a real key or a real provider.** The browser tests answer `https://api.anthropic.com/**` themselves and
  replace `chrome.permissions.request` on the settings page (Chrome's permission dialog cannot be automated: the CALL is
  asserted, not the dialog). Fake keys only (`sk-ant-TEST-KEY-do-not-leak-0001`). One test asserts the key travels only
  in the provider's header.
- **Never touch the user's browser profile**: tests launch a persistent context in a temp folder and remove it.
- **Look at the screen** for any UI change: with `FRIZZ_SCREENSHOTS` set, open the pictures (settings light / dark and
  vi / ja / zh; the suggestion box on a light and a dark site, under a strict CSP) and look at them. The tests do not
  see ugliness.
- **Test the contract, not the model.** The rewrite call is always mocked; `readReply` is tested with answers a model
  could really give: answered the question, lost a URL / code, added a lot, said nothing, unparseable.
- **Every new setting or string** lands in all four locales; every new site needs host + editor selector in `SITES`
  and the same host in the manifest (the manifest test fails otherwise).

## Gotchas learned

- **Lexical** syncs its selection asynchronously (`selectionchange`): `insert.ts` waits for it after select-all, else the
  paste lands at the old caret. A test with a real Lexical editor is what found it; keep one.
- A **Vue reactive proxy** cannot go through `chrome.storage` / `structuredClone` (DataCloneError, nothing saved): copy
  with `normalize()` first.
- **Provider mocks answer the model-list GET too**, without counting it as a rewrite call (the settings tab that opens on install lists models), and CORS must allow `authorization, content-type, x-api-key, anthropic-version, anthropic-dangerous-direct-browser-access` (`*` does not cover `Authorization`).
- The activity log lives in `chrome.storage.session`: read it with `worker.evaluate` (key `frizz.diag`); it holds no prompt text or key.
- The **12 calls/minute cap** is real: the browser tests make more calls than a person would, so they call
  `globalThis.frizzResetLimits()` in the service worker (`worker.evaluate`) before each case.
- The toolbar button / `chrome.sidePanel.open` cannot be driven headlessly: stub `chrome.sidePanel.open` in the worker (`worker.evaluate`) and assert the call; with it rejecting, the page opens as a tab (the fallback).
- To make the fake composer do what real sites do (clear / replace it from code, no `input` event, new address) use `window.fx.send() / newChat() / remount()` of `tests/fixtures/editors/app.ts` (ProseMirror kind).
- The settings page saves **before** it shows anything, but a toast can appear first: poll storage with `until()`
  instead of reading it once.
- `navigator.clipboard.writeText` can hang in headless Chromium: `copyText()` times out after 1 s and falls back to
  `execCommand('copy')`.
- A hostile editor that refuses the insert must leave the text unchanged and fall back to the clipboard: the fixture
  reverts on `input` (a `beforeinput` from `execCommand` is not cancelable).
- `AbortSignal.timeout` is unref'd in Node: a test waiting on it needs a keep-alive `setTimeout`.
- linkedom has no `readOnly` property: `isEditable` also checks the attributes.
- The suggestion box's mascot is a web-accessible resource: it must keep loading under a page CSP of `img-src 'self'`
  (a browser test covers it).
