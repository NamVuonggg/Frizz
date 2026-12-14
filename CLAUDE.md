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
  `SettingsGroup`s; lists are ONE bordered card with `divide-y`; results are toasts (`vue-sonner`), destructive actions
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

- The key lives only in the service worker's reach; content scripts talk to it through `src/lib/messages.ts`.
- `tests/manifest.test.cjs` keeps the manifest's content-script matches equal to `SITES`, and the optional host permissions equal to `PROVIDERS`: change them together.
- `tests/editors.browser.test.cjs` / `options.browser.test.cjs` need `PLAYWRIGHT_MODULE` + a full Chromium; look at `FRIZZ_SCREENSHOTS` pictures after any UI change.
- `globalThis.frizzResetLimits` (background) exists only for the browser tests.
- Tests never use a real key or a real provider (mocks only).

## Skills (`.claude/skills/`)

- `frizz-test`: how to test and verify (layers, Playwright setup, rules, gotchas): use it before calling anything done.
- `commit-push`: secret scan, build, tests, one commit, push to origin/main; same flow as Clank / Bluey.
