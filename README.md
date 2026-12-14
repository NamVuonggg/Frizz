# Frizz

A Chrome extension (Manifest V3) that watches the prompt you type on popular AI sites and, when it can be clearer, shows a
suggested rewrite next to the box. It **never overwrites anything by itself**: you press *Use this*, and you can *Undo*.

Works on ChatGPT, Claude, Gemini, Perplexity, Copilot, Grok, DeepSeek, Le Chat (Mistral), Poe, Meta AI, Qwen and Kimi.
You bring your own API key (Claude, ChatGPT, Gemini, Grok or DeepSeek) and pick the model.

## Load it

```bash
npm install
npm run build          # → dist/
```

Chrome → `chrome://extensions` → Developer mode → **Load unpacked** → choose `dist/`. The settings page opens on install
(and from the toolbar button): paste a key, press **Save key** (Chrome asks once to let Frizz reach that provider's API
host), then **Test**.

## What it does

- **Suggestion box** near the prompt box: the rewritten prompt, a one-line note on what changed, *Use this* / *Dismiss*.
  After *Use this* the box offers *Undo* (only while the text is still what Frizz inserted; it never throws away your edits).
- **Leaves good prompts alone**: the model may answer "keep", and then nothing is shown at all.
- **Keeps your language and intent**: the rewrite stays in the prompt's own language (the UI language only decides the
  language of the box and of the note). The model is told never to answer the prompt, never to add requirements, and to keep
  code, URLs, paths, `{{placeholders}}` and quotes verbatim.
- **Settings**: API key per provider, model picker (suggestions + any model name), per-site on/off, language
  (Vietnamese / English / Japanese / Simplified Chinese / the browser's) and theme (system / light / dark).

## Design choices

### When Frizz calls the API (not on every keystroke)

Frizz looks at a prompt when you **stop typing for 1.8 s**. A pause is the moment a sentence is finished and the moment a
suggestion is useful; a keystroke timer would cost money and flash suggestions at half-written thoughts. On top of the pause:

| Rule | Why |
|---|---|
| At least 4 words and 15 characters (8 for CJK); at most 6000 characters; not a `/command` | A greeting or a pasted document is not worth a call |
| Each distinct text is looked at once | No repeat calls for the same words |
| Typing on cancels the request in flight and drops its answer | A stale suggestion for old text is worse than none |
| Not while an IME is composing (Telex, Japanese…) | The text is not final |
| After *Dismiss* or *Undo*: quiet until the box is emptied (sent / cleared) | You said no to this prompt |
| At most 12 calls a minute, 45 s timeout, no retries, 3 errors in a row pause it for 1 min | The key is yours, and so is the bill |

### Privacy and keys

- Keys live in `chrome.storage.local` of this browser profile: never synced, never in a URL or a request body.
- Only the **service worker** reads the key and talks to the provider; content scripts on the AI sites hold neither the key
  nor the settings (they ask the worker "is Frizz on here?" and "rewrite this"). The worker sets storage to
  `TRUSTED_CONTEXTS` so content scripts cannot read it at all.
- The worker answers only senders whose address is a listed AI host over https, and re-checks the site switch, the key and
  the text rules for every request.
- Only `storage` is a required permission. Each provider's API host is an **optional** host permission, asked from the
  settings page when you press *Save key* — a provider you never use is never reachable.
- Your prompt is sent only to the provider you chose. There is no Frizz server.

### Rich-text editors (`src/lib/insert.ts`)

These sites keep their own copy of the text in a framework and only learn of changes from events, so setting `.value` or
`.textContent` leaves the Send button off or gets reverted. Frizz inserts the way typing would:

- `<textarea>` (React-controlled): select all, then the browser's `insertText` command (real `beforeinput`/`input` events);
  fallback: the native value setter + an `input` event.
- contenteditable (ProseMirror, Lexical, Quill, Slate…): select all, wait for the editor to hear of the new selection
  (Lexical learns it asynchronously — without the wait the text landed at the old caret), then a `paste` event with
  `text/plain`; fallback: `insertText` per line with `insertParagraph` between lines.
- Every attempt is **read back**. If the editor did not take the text, the box is put back as it was and the new text is
  copied to the clipboard with a note, never left half-written.

### Finding the prompt box (`src/lib/sites.ts`)

Hosts are exact (no look-alikes, https only). Each site lists known composer selectors; any other editable box on a listed
host still qualifies when it is big enough to be the composer (search boxes, password fields and small fields do not).

### Checking the model's answer (`src/lib/rewrite.ts`)

The prompt goes to the model inside `<prompt>` tags as data, with instructions that nothing inside is an order. The reply is
never trusted: unreadable JSON, a "rewrite" that is the same text, one more than 3× longer (an *answer*, not a rewording),
or one that lost a URL or a piece of code you wrote is dropped and your prompt is left alone.

## Layout

- `src/content.ts` — content script (IIFE): when to look, shows the box. `src/lib/box.ts` — the box (shadow DOM, `textContent` only).
- `src/background.ts` + `src/lib/messages.ts` — service worker and its (testable) message handling; `src/lib/ai.ts` — provider calls and guard rails; `src/lib/engine.ts`, `src/lib/rewrite.ts` — the rewrite.
- `src/App.vue`, `src/components/` — settings page (Vue 3 + Tailwind v4 + shadcn-vue components copied from Clank / Bluey; the
  look — tokens, motion, `SettingsGroup`, one-card lists, toasts — is theirs, with Pomorio's green accent).
- `src/i18n/` — Vietnamese (source), English, Japanese, Chinese: vue-i18n on the settings page, `src/lib/tr.ts` (same files) in the content script.
- `public/mascot/` — Frizz's animated clips (WebP, from the artist's GIFs) shown in the settings header and in the suggestion box; `public/icons/` — toolbar icons.
- `.claude/skills/` — `frizz-test` and `commit-push` for working on this repo with Claude Code.

## Tests

```bash
npm run typecheck
npm test               # Node: sites, manifest, settings, rewrite, ai (mocked fetch), engine, messages, insert-read, i18n, mascot
```

The browser tests load the built extension in a real Chromium; they are skipped unless given Playwright and a full Chromium
(the headless shell cannot load extensions):

```bash
PLAYWRIGHT_MODULE=/path/to/node_modules/playwright PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH="/path/to/Chromium" npm test
FRIZZ_SCREENSHOTS=/some/folder …    # saves a picture of each step
```

`tests/editors.browser.test.cjs` serves fake AI sites at the real host names, each with a **real editor library**
(ProseMirror, Quill, Lexical, a React textarea, plain textarea / contenteditable, and an editor that refuses edits) and a
mocked provider; it checks the pause, "nothing overwritten before *Use this*", that the editor's own state takes the text,
Undo, and the failure paths. `tests/options.browser.test.cjs` drives the settings page.

## Known limits

- The site selectors and model names were **not checked against the live sites / provider docs** (see `sites.ts`, `providers.ts`); the size rule and the free model field are the safety net.
- Chrome's own permission prompt for a provider host and the real provider APIs are not exercised by the tests.
- Toolbar icons are the artist's picture scaled down; the 16 px one is plain (a grey disc with a green band).
