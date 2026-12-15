# Frizz — privacy policy

*Last updated: 2026-12-15*

Frizz is a browser extension that watches the prompt you type on popular AI sites and suggests a clearer rewrite. It has
no server: everything below happens in your browser, except the request to the AI provider **you** chose, with **your**
key.

## What Frizz reads

- **The prompt box you are typing in**, on the AI sites Frizz is listed for (ChatGPT, Claude, Gemini, Perplexity, Copilot,
  Grok, DeepSeek, Le Chat, Poe, Meta AI, Qwen, Kimi) and only there. It reads the box's text after you stop typing, to decide
  whether a suggestion is worth asking for.
- It does **not** read the conversation, the answers, other fields, other tabs or any other page. Search boxes, password
  fields and small fields are ignored.
- It never changes the box by itself: the text is replaced only when you press **Use this**, and put back by **Undo**. If a
  site's editor refuses the new text, Frizz copies the suggestion to your clipboard instead and tells you.

## What Frizz stores

In your browser only (`chrome.storage.local`, never synced):

- your settings: the provider in use, **your API key for each provider you saved**, the model and effort chosen for each,
  a custom endpoint address if you set one, which sites are on or off, and the language;
- the language and theme of the settings page, also in this page's `localStorage`, so the page can paint before it loads.

The key is stored as you typed it (it is not encrypted), in storage that only Frizz's own pages and its service worker can
read: content scripts running on the AI sites cannot read it at all. It is sent only in a request header to the provider's
API, never in an address, never in a request body, never to the site you are on.

Also kept, in your browser's **session** storage (gone when the browser closes): an activity log of the last 80 steps (which
site, which step, lengths, error codes and the provider's own error message). It holds **no prompt text and no key**; you can
clear it in the settings. Suggestions already received are kept in the memory of the open page, so coming back to the same
text costs nothing, until you send the message, start a new chat or close the tab.

Removing the extension deletes all of it. **Remove key** in the settings deletes a key at once.

## What Frizz sends, and to whom

- **Nothing**, until you have saved a key and then stop typing in a prompt box. Then Frizz sends **the text of that prompt**
  (at most 3000 characters / 120 words; a `/command` or anything shorter than three words is never sent) with Frizz's
  instructions to the AI provider **you** chose, directly from your browser, with **your** key. That provider's own privacy
  policy and terms apply to the request, and the usage is billed to your account with them.
- **Save key** asks the provider for its list of models with your key, to prove the key and to show the models it can use.
- **Run the test** sends one fixed, deliberately sloppy sample sentence (no text of yours) through the same path.
- With the **Other (OpenAI-compatible)** option, the same requests go to the address you typed (for example OpenRouter, or
  Ollama on your own computer) and to nobody else.
- Frizz makes at most 12 requests a minute, cancels one the moment you type on, and pauses after three errors in a row.

Frizz has no analytics, no tracking, no advertising and no telemetry, and sells or shares no data with anyone.

## Permissions

| Permission | Why |
| --- | --- |
| `sidePanel` | Frizz's settings live in Chrome's side panel. |
| `storage` | To keep your settings and key in your browser, and the activity log for the session. |
| The AI sites above (host access) and `scripting` | To run Frizz's script on those sites only, including in tabs that were already open when it was installed or updated. |
| AI provider host (optional, asked when you press **Save key**) | To call the provider you chose, straight from your browser. A provider you never use is never reachable. A custom endpoint asks for its own address. |

## Contact

Questions: open an issue at https://github.com/NamVuonggg/Frizz/issues.
