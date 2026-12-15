# Frizz

A Chrome extension (Manifest V3) that watches the prompt you type on popular AI sites and, when it can be clearer, shows a
suggested rewrite next to the box. It **never overwrites anything by itself**: you press *Use this*, and you can *Undo*.

Works on ChatGPT, Claude, Gemini, Perplexity, Copilot, Grok, DeepSeek, Le Chat (Mistral), Poe, Meta AI, Qwen and Kimi.
You bring your own API key (Claude, ChatGPT, Gemini, Grok, DeepSeek, GLM, Qwen, or any OpenAI-compatible endpoint) and pick the model.

## Load it

```bash
npm install
npm run build          # → dist/
```

Chrome → `chrome://extensions` → Developer mode → **Load unpacked** → choose `dist/`. The toolbar button opens Frizz's
settings in Chrome's **side panel** (as Clank and Bluey do; the box's "Open settings" opens it too): pick the provider, paste a key, press **Save key** (Chrome asks once to let Frizz reach that provider's API
host; the key is proved by loading the provider's model list), pick a model and its effort, then **Run the test**.
AI tabs that were already open when Frizz was installed or reloaded get the content script injected at once (the manifest
lists the AI sites as host permissions for that, and nothing else), so they need no reload.

## What it does

- **Suggestion box** near the prompt box: the rewritten prompt, a one-line note on what changed, *Use this* / *Dismiss*.
  After *Use this* the box offers *Undo* (only while the text is still what Frizz inserted; it never throws away your edits).
- **Leaves good prompts alone**: the model may answer "keep", and then nothing is shown at all.
- **Keeps your language and intent**: the rewrite stays in the prompt's own language (the UI language only decides the
  language of the box and of the note). The model is told never to answer the prompt, never to add requirements, and to keep
  code, URLs, paths, `{{placeholders}}` and quotes verbatim.
- **Settings → AI** works like Pomorio's: a provider dropdown (with the providers' logos), the key (checked live), the model
  list loaded from the provider with that key (fast / accurate / strong hints, `src/lib/providers.ts`), and an **effort per
  model** (`low`…`max`, only for models that take one, kept per `provider:model`). "Other" takes any OpenAI-compatible base
  URL (https, or `http://localhost` / `127.0.0.1`) and a model id; its key is optional.
- **Test**: one real end-to-end call from the service worker with the saved provider / key / model / effort; a failure shows
  the provider's own error text.
- **Activity**: the last 80 steps (attached, editor found or ignored with the reason, skipped, sent, keep, invalid, error,
  shown, inserted…) in `chrome.storage.session`, so a rewrite that does not appear is never silent. It holds no prompt
  text and no key (`src/lib/diag.ts`).
- Also per-site on/off, language (Vietnamese / English / Japanese / Simplified Chinese / the browser's) and theme.

## Design choices

### When Frizz calls the API (not on every keystroke)

Frizz looks at a prompt when you **stop typing for 1.3 s**. A pause is the moment a sentence is finished and the moment a
suggestion is useful; a keystroke timer would cost money and flash suggestions at half-written thoughts. On top of the pause:

| Rule | Why |
|---|---|
| At least 3 words and 10 characters (6 for CJK); at most 120 words / 3000 characters; not a `/command` | A greeting is not worth a call, a long prompt already carries its own goal and context, a pasted document is not a prompt |
| Each distinct text is looked at once, and the answer is remembered | No repeat calls for the same words; coming back to a text (or back into the box) shows the same suggestion again for free |
| Typing on cancels the request in flight (the worker aborts the call) and drops its answer | A stale suggestion for old text is worse than none, and an aborted call stops generating |
| Not while an IME is composing (Telex, Japanese…) | The text is not final |
| *Dismiss* (X, Esc) or *Undo* silences THAT text only; the next pause on different text suggests again. What was closed is forgotten when the box is emptied (sent / cleared), the page address changes (new chat) or the site replaces the composer (checked every 0.6 s) | You said no to this prompt, not to Frizz |
| At most 12 calls a minute, 45 s timeout, no retries, 3 errors in a row pause it for 1 min | The key is yours, and so is the bill |

### What the model is asked (`src/lib/rewrite.ts`)

A shallow prompt is made complete and deeper, not just spell-checked. The system prompt (about 1.4k tokens, written for small
models such as Haiku: numbered steps, a fixed order of parts, hard rules, five short examples, one JSON shape) decides *keep*
only for greetings / commands / pasted material / prompts that already state goal, context, constraints and output without
typos. Otherwise it thinks about the real goal and the audience first, then picks a depth: QUICK (a precise question: fix it,
add one sharpening detail), TASK (role, goal, audience, context, constraints, format) or DEEP (open-ended work: also the
underlying goal, edge cases and what to avoid, alternatives and trade-offs, stated assumptions, step-by-step thinking, a quality
bar; up to 150 words). What is missing becomes a `[placeholder]` for you to fill, never an invented fact. Same language, same
intent, code / URLs / quotes verbatim. The system block is the same bytes every time and is marked cacheable for Claude (the
other platforms cache a long identical prefix by themselves). The default model is the fast, cheap one of the provider (Claude
Haiku 5.5, `*-mini`, `*-flash`…) at **low** effort, `max_tokens` 2048.
Estimated cost with Haiku 5.5 ($0.10 / $0.50 per million tokens): about 1.5k input + 0.15–0.4k output tokens, i.e.
$0.0002–0.0004 per suggestion (5,000 suggestions ≈ $1.5), less when the prompt cache applies (not measured here).

### Privacy and keys

- Keys live in `chrome.storage.local` of this browser profile: never synced, never in a URL or a request body.
- Only the **service worker** reads the key and talks to the provider; content scripts on the AI sites hold neither the key
  nor the settings (they ask the worker "is Frizz on here?" and "rewrite this"). The worker sets storage to
  `TRUSTED_CONTEXTS` so content scripts cannot read it at all.
- The worker answers only senders whose address is a listed AI host over https, and re-checks the site switch, the key and
  the text rules for every request.
- Only `storage` is a required permission. Each provider's API host is an **optional** host permission, asked from the
  settings page when you press *Save key* — a provider you never use is never reachable. A custom endpoint asks for
  its own origin (the manifest allows `https://*/*`, `http://localhost/*` and `http://127.0.0.1/*` as optional).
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
- `src/App.vue`, `src/components/` — settings, shown in the side panel (`sidepanel.html`; Vue 3 + Tailwind v4 + shadcn-vue components copied from Clank / Bluey; the
  look — tokens, motion, `SettingsGroup`, one-card lists, toasts — is theirs, with Pomorio's green accent).
- `src/i18n/` — Vietnamese (source), English, Japanese, Chinese: vue-i18n on the settings page, `src/lib/tr.ts` (same files) in the content script.
- `public/mascot/` — Frizz's animated clips (WebP, from the artist's GIFs) animated in the settings header, one still 18 px frame (`still.webp`, the only web-accessible one) at the start of the suggestion box's header row (hidden when the box is narrower than 240 px); `public/icons/` — toolbar icons.
- `.claude/skills/` — `frizz-test` and `commit-push` for working on this repo with Claude Code.

## Tests

```bash
npm run typecheck
npm test               # Node: sites, manifest, settings, providers, rewrite, ai (mocked fetch), engine, messages, diag, insert-read, i18n, mascot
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
Undo, the failure paths, the activity log, and the close → send / new chat / re-mounted composer → type again flows on ChatGPT and Claude.
`tests/options.browser.test.cjs` drives the side panel page at 400 px and 320 px (provider dropdown,
key, model list, effort per model, custom endpoint, Test, activity) against mocked provider routes.

## Known limits

- The side panel itself (opened by the toolbar button) cannot be automated: the tests load `sidepanel.html` as a page and check that `chrome.sidePanel.open` is called for the right tab.
- A manual probe (mocked provider, real pages) showed the box working on the live Gemini, Perplexity and Grok composers; ChatGPT, Claude, Mistral and DeepSeek were behind a bot check and Copilot behind sign-in, so those selectors are unverified (the size rule is the safety net, and Activity says why an editor was ignored).
- Chrome's own permission prompt for a provider host and the real provider APIs are not exercised by the tests.
- Toolbar icons are the artist's picture scaled down; the 16 px one is plain (a grey disc with a green band).
