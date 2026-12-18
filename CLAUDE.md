# Frizz

Chrome extension (Manifest V3): on popular AI sites, suggests a clearer rewrite of the prompt being typed (never overwrites;
Use / Dismiss / Undo). User brings their own API key. Reply to the user in Vietnamese; code, comments, docs and commits in
English. Commit / push only when asked (`/commit-push`).

See README.md for the design (trigger rules, privacy, editor insertion). Same stack and look as Clank / Bluey / Pomorio:
Vite + Vue 3 `<script setup>` + Tailwind v4 + shadcn-vue (`components/ui/*` copied, never plain HTML controls), Bootstrap
Icons (subset at build), vue-i18n, vue-sonner toasts, Fredoka `font-brand` wordmark "Frizz." (no tagline), rem units on the
settings page; content script built alone as an IIFE (`vite.content.config.ts`); `tests/load.cjs` transpiles `src/lib` for
Node tests (so `src/lib` imports are relative, no `@/`).

## UI conventions

- The page never scrolls (`html {overflow:hidden}`): the content scrolls in `main[data-scroll]`. Settings are
  `SettingsGroup`s; lists are ONE bordered card with `divide-y` (Pomorio's Flat look (light and dark): `main.css` takes the edge off a `border bg-card` panel and the dividers right inside it); results are toasts (`vue-sonner`), destructive actions
  ask with an `AlertDialog`, work in progress is `LoadingDots`. Accent: Pomorio's green (`--primary: #16833f`).
- Four languages: Vietnamese is the source (`src/i18n/vi.ts`), `en` / `ja` / `zh` are typed `satisfies typeof vi`.
  The settings page reads them through vue-i18n, the box on the AI sites through `src/lib/tr.ts` (same files, no
  library in the content script). Settings → Display picks language and theme; `src/lib/display.ts` keeps them in
  localStorage `frizz.display` for `public/theme.js` (before first paint), the language also in `settings.language`
  (the service worker and the box need it). A new string goes into all four, `tests/i18n.test.cjs` checks.
- Mascot: the artist's GIFs are converted to 160 px lossy WebP clips in `public/mascot/` (also web-accessible to the AI
  sites for the suggestion box); `FrizzMascot.vue` chains them, `src/lib/mascot.ts` holds the lengths that
  `tests/mascot.test.cjs` checks against the files. Toolbar icons `public/icons/*.png` come from the artist's
  `bricco-frizz-512.webp`. The originals (`../Frizz images/`) are never modified or copied whole into the repo.
- The box in the page (`src/lib/box.ts`) uses px: it lives in the site's page, whose rem is not ours.

## Rules

- Settings live in Chrome's side panel (`sidepanel.html`, `side_panel` + `sidePanel` in the manifest, `setPanelBehavior({openPanelOnActionClick:true})` in the worker), like Clank / Bluey; there is no options page. The worker injects `content.js` into AI tabs already open at install (`host_permissions` = the content-script hosts, kept equal by `tests/manifest.test.cjs`).
- Closing a suggestion silences that text only (`dismissed`), never the box; `forget()` in `content.ts` resets on send / new chat / replaced composer. Keep the close → type again tests passing.
- The rewrite prompt (`systemPrompt`) is the product: it must make a shallow prompt complete, work on Haiku, and stay under ~6500 chars (a test checks), byte-identical on every call (it is the cached prefix); the default model is the provider's fast, cheap one at low effort.
- The key lives only in the service worker's reach; content scripts talk to it through `src/lib/messages.ts`.
- AI settings copy Pomorio's Settings → AI (`AiSettings.vue`, `AiProviderIcon.vue`, `src/lib/providers.ts` mirrors its
  `providers.py`): provider dropdown with logos, key proved by the live model list, model list from the key, effort per
  `provider:model`. Change them the way Pomorio does, not by inventing a new look.
- Nothing fails silently: every skip / keep / invalid / error is a step in the activity log (`src/lib/diag.ts`, session
  storage, no prompt text or key) and **Test** runs a real call through the worker. Add a `DIAG_STEPS` entry (+ 4 locales) for a new outcome.
- `tests/manifest.test.cjs` keeps the manifest's content-script matches equal to `SITES`, and the optional host permissions equal to `PROVIDERS`: change them together.
- `tests/editors.browser.test.cjs` / `options.browser.test.cjs` need `PLAYWRIGHT_MODULE` + a full Chromium; look at `FRIZZ_SCREENSHOTS` pictures after any UI change.
- `globalThis.frizzResetLimits` and `globalThis.frizzIcon` (background) exist only for the browser tests.
- Status: `watchStatus(settings)` (`settings.ts`: `watching` / `setup` / `off`) drives both the side panel's status row (`WatchStatus.vue`) and the toolbar icon's green dot (`lib/icon.ts`, drawn by the worker on start and on every settings change). A new way for Frizz to be inactive goes into `watchStatus` (+ a `settings.status.*` string in 4 locales).
- Tests never use a real key or a real provider (mocks only).

## Skills (`.claude/skills/`)

- `frizz-test`: how to test and verify (layers, Playwright setup, rules, gotchas): use it before calling anything done.
- `commit-push`: secret scan, build, tests, one commit, push to origin/main; same flow as Clank / Bluey.
