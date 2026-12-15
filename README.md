<div align="center">

<img src="public/mascot/blink.webp" alt="Frizz, the mascot, blinking" width="128">

# Frizz

**A clearer prompt, suggested as you type.**

</div>

Frizz is a Chrome extension (Manifest V3). On popular AI sites it watches the prompt you are typing and, when it can be
better, shows a suggested rewrite next to the box: a shallow one-liner becomes a complete prompt, with a goal, context,
constraints and the output you want; typos and broken grammar are fixed. It **never overwrites anything by itself**: you
press *Use this*, and you can *Undo*. You bring your own API key.

Works on ChatGPT, Claude, Gemini, Perplexity, Copilot, Grok, DeepSeek, Le Chat (Mistral), Poe, Meta AI, Qwen and Kimi.

## Features

- **Suggestion box** near the prompt box: the rewritten prompt, a one-line note on what changed, *Use this* / *Dismiss*.
  After *Use this* the box offers *Undo* (only while the text is still what Frizz inserted; it never throws away your edits).
  Closing it (X, Esc) silences that exact text only: the next pause on different text suggests again.
- **Deeper, not just spell-checked:** the model first works out the real goal and who the answer is for, then picks a depth
  that fits: a precise question gets one sharpening detail, a task gets a role, goal, audience, context, constraints and
  format, and open-ended work also gets edge cases, what to avoid, alternatives and trade-offs, stated assumptions and a
  quality bar. What is missing becomes a `[placeholder]` for you to fill, never an invented fact.
- **Leaves good prompts alone:** greetings, commands, pasted material and prompts that already state their goal, context
  and output are kept as they are, and then nothing is shown at all.
- **Keeps your language and intent:** the rewrite stays in the prompt's own language (the UI language only decides the
  language of the box and of the note). Code, URLs, paths, `{{placeholders}}` and quotes are kept verbatim.
- **Your own AI, your own key:** Claude, ChatGPT, Gemini, Grok, DeepSeek, GLM, Qwen, or any OpenAI-compatible endpoint
  (OpenRouter, Ollama, LM Studio…). The model list is loaded with your key; the effort is chosen per model. The default
  is the provider's fast, cheap model (Claude Haiku 5.5, `*-mini`, `*-flash`…) at low effort.
- **Never silent:** *Activity* in the settings lists the last steps (editor found or ignored with the reason, skipped,
  sent, kept, answer dropped, error with the provider's own words, shown, inserted) and **Test** runs one real call
  through the whole path. The log holds no prompt text and no key.
- **Settings in Chrome's side panel:** provider, key, model, effort, per-site on/off, language (Vietnamese, English,
  Japanese, Simplified Chinese, or the browser's) and light / dark.

## How it works

Frizz looks at a prompt when you **stop typing for 1.3 s**. A pause is the moment a sentence is finished and the moment a
suggestion is useful; a keystroke timer would cost money and flash suggestions at half-written thoughts. On top of the pause:

| Rule | Why |
|---|---|
| At least 3 words and 10 characters (6 for CJK); at most 120 words / 3000 characters; not a `/command` | A greeting is not worth a call, a long prompt already carries its own goal and context, a pasted document is not a prompt |
| Each distinct text is looked at once, and the answer is remembered | No repeat calls for the same words; coming back to a text (or back into the box) shows the same suggestion again for free |
| Typing on cancels the request in flight (the worker aborts the call) and drops its answer | A stale suggestion for old text is worse than none, and an aborted call stops generating |
| Not while an IME is composing (Telex, Japanese…) | The text is not final |
| *Dismiss* or *Undo* silences THAT text only. What was closed is forgotten when the box is emptied (sent / cleared), the page address changes (new chat) or the site replaces the composer | You said no to this prompt, not to Frizz |
| At most 12 calls a minute, 45 s timeout, no retries, 3 errors in a row pause it for 1 min | The key is yours, and so is the bill |

**What the model is asked** (`src/lib/rewrite.ts`): a system prompt of about 1.4k tokens, written for small models such as
Haiku (numbered steps, a fixed order of parts, hard rules, five short examples, one JSON shape). It is the same bytes on
every call and is marked cacheable for Claude; the other platforms cache a long identical prefix by themselves. With Haiku
5.5 ($0.10 / $0.50 per million tokens) a suggestion is about 1.5k tokens in and 0.15–0.4k out: roughly $0.0002–0.0004
(5,000 suggestions ≈ $1.5), less when the prompt cache applies (not measured here).

**Checking the answer.** The prompt goes to the model inside `<prompt>` tags as data, with instructions that nothing inside
is an order. The reply is never trusted: an unreadable one, an empty or identical one, one far longer than a rewrite should
be (a sign the model *answered* the prompt), or one that lost a URL or a piece of code you wrote is dropped and your prompt
is left alone.

**Writing into the box.** Rich editors keep their own copy of the text, so setting `.value` leaves the send button off and
the old text coming back. Frizz selects all and pastes (contenteditable: ProseMirror, Quill, Lexical, Slate) or uses the
browser's own `insertText` (textareas, React-controlled included), reads the box back, and only a text that really is there
counts. If the editor refuses, the box is left as it was and the suggestion is copied to the clipboard instead.

## Install

Frizz is not on the Chrome Web Store yet: build it and load it unpacked.

**Requirements:** Google Chrome (or another Chromium browser: Edge, Brave, Arc) version 116 or newer, Node.js 20+ and npm.

```bash
git clone https://github.com/NamVuonggg/Frizz.git
cd Frizz
npm install
npm run build        # writes the extension to dist/
```

Then in Chrome:

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the `dist/` folder.
4. Pin Frizz from the puzzle-piece menu so its icon stays in the toolbar.

To update later: `git pull && npm install && npm run build`, then press the reload arrow on Frizz's card in
`chrome://extensions`. AI tabs that were already open get the content script injected at once, so they need no reload.

## First run

1. Click Frizz's toolbar icon: the settings open in the side panel.
2. Pick the **AI provider**, paste your API key and press **Save key**. Chrome asks once to let Frizz reach that provider's
   API host; the key is proved by loading the provider's model list and is kept in this browser only.
3. Pick a model and, for a model that takes one, its effort. Press **Run the test** to see one real suggestion.
4. Open an AI site, write a prompt of a few words and stop typing: the suggestion appears about a second later.

If nothing appears, open **Activity** in the settings: it says why (the site is off, the text was too short, the model kept
it as it is, the editor was not recognised, the provider refused the key or has no credit…).

## Permissions and privacy

| Permission | Why |
| --- | --- |
| `sidePanel` | Frizz's settings live in Chrome's side panel. |
| `storage` | Keeps your key and settings in this browser only (never synced); the activity log is in session storage. |
| The AI sites (the content-script hosts) and `scripting` | Frizz runs on those 12 sites only, and is injected into tabs that were already open when it was installed. |
| The provider's API host (optional, asked on **Save key**) | To call the provider you chose, straight from your browser. A provider you never use is never reachable. A custom endpoint asks for its own address (`https://` anywhere, or `localhost` / `127.0.0.1`). |

- There is no Frizz server. Only the prompt you are typing, after you pause, goes to the provider you chose, with your own key.
- Only the **service worker** reads the key and talks to the provider; content scripts on the AI sites hold neither the key
  nor the settings (they ask the worker "is Frizz on here?" and "rewrite this"). Storage is set to `TRUSTED_CONTEXTS`, so
  content scripts cannot read it at all. The key is sent only in a header, never in a URL or a body.
- The worker answers only senders whose address is a listed AI site over https, and re-checks the site switch, the key and
  the text rules for every request.
- The box is built with `textContent` inside a shadow root: a model's words are never parsed as HTML, and the site's CSS
  cannot reach it.

Full policy: [PRIVACY.md](PRIVACY.md).

## Develop

```bash
npm run dev          # rebuilds dist/ on every change (reload the extension to see it)
npm run build        # type-check + production build
npm run typecheck
npm test             # Node tests: sites, manifest, settings, providers, rewrite, ai (mocked fetch), engine, messages, diag, insert-read, i18n, mascot
```

The browser tests load the built extension in a real Chromium and are skipped unless given Playwright and a full Chromium
(the headless shell cannot load extensions):

```bash
PLAYWRIGHT_MODULE=/path/to/node_modules/playwright \
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH="/path/to/Chromium" \
PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS=1 npm test
# FRIZZ_SCREENSHOTS=<folder> saves a picture of each step
```

`tests/editors.browser.test.cjs` serves fake AI sites at the real host names, each with a **real editor library**
(ProseMirror, Quill, Lexical, a React textarea, plain textarea / contenteditable, and an editor that refuses edits) and a
mocked provider; it checks the pause, "nothing overwritten before *Use this*", that the editor's own state takes the text,
Undo, the failure paths, the activity log, and the close → send / new chat / re-mounted composer → type again flows on
ChatGPT and Claude. `tests/options.browser.test.cjs` drives the side panel page at 400 px and 320 px (provider dropdown,
key, model list, effort per model, custom endpoint, Test, activity) against mocked provider routes. Tests never use a real
key or a real provider.

### Layout

| Path | What |
| --- | --- |
| `public/manifest.json` | Manifest V3: side panel, service worker, content script, permissions |
| `src/content.ts`, `src/lib/box.ts` | The content script (an IIFE, built alone): when to look, and the suggestion box (shadow DOM) |
| `src/lib/insert.ts`, `src/lib/sites.ts` | Reading and writing the editors; the 12 sites and what counts as a prompt box |
| `src/background.ts`, `src/lib/messages.ts` | The service worker and its (testable) message handling |
| `src/lib/rewrite.ts`, `src/lib/engine.ts` | The system prompt, the limits, and the check of the model's answer |
| `src/lib/ai.ts`, `src/lib/providers.ts`, `src/lib/settings.ts` | Provider calls and guard rails, the platforms and their model lists, saved settings |
| `src/lib/diag.ts` | The activity log |
| `src/App.vue`, `src/components/` | The settings in the side panel (`sidepanel.html`) |
| `src/i18n/` | Vietnamese (source), English, Japanese, Chinese |
| `public/mascot/`, `public/icons/` | Frizz's clips and toolbar icons |
| `.claude/skills/` | `frizz-test` and `commit-push`, for working on this repo with Claude Code |

## Known limits

- A manual probe (mocked provider, real pages) showed the box working on the live Gemini, Perplexity and Grok composers.
  ChatGPT, Claude, Mistral and DeepSeek were behind a bot check and Copilot behind sign-in, so those selectors are
  unverified; the size rule is the safety net, and Activity says why an editor was ignored.
- Chrome's own permission prompt for a provider host, the side panel opened by the toolbar button and the real provider
  APIs are not exercised by the tests.
- The Japanese and Chinese texts have not been reviewed by a native speaker.

## Stack

Vue 3 + TypeScript + Vite (MV3: the side panel page + a service worker, and the content script built on its own),
shadcn-vue on Reka UI, Tailwind CSS v4, Bootstrap Icons, vue-i18n, Fredoka — the same UI family as Clank, Bluey and Pomorio.

## License

[MIT](LICENSE)
