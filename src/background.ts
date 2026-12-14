import { resetLimits } from './lib/ai'
import { rewritePrompt } from './lib/engine'
import { handle, type Deps } from './lib/messages'
import { loadSettings } from './lib/settings'
import { siteForUrl } from './lib/sites'

/**
 * The service worker: the only place that holds the API key and talks to a provider. Content scripts on the AI sites ask
 * it (`lib/messages.ts` answers, after checking who asks). It also opens the settings page: from the toolbar button, on
 * install, and when the box's "Open settings" is pressed.
 */

// Storage is for the extension's own pages and this worker; a content script (a page's world) cannot read the keys
void chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(() => {})

const deps: Deps = {
  load: loadSettings,
  rewrite: rewritePrompt,
  browserLanguage: chrome.i18n.getUILanguage(),
}

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false
  const from = { tabId: sender.tab?.id, frameId: sender.frameId, url: sender.url }
  if ((message as { type?: unknown } | null)?.type === 'frizz:options') {
    if (siteForUrl(from.url)) void chrome.runtime.openOptionsPage()
    sendResponse(null)
    return false
  }
  handle(message, from, deps).then(sendResponse, () => sendResponse(null))
  return true // the answer comes later
})

/** For the browser tests only: they make more calls in a minute than the cap allows a person */
;(globalThis as { frizzResetLimits?: () => void }).frizzResetLimits = resetLimits

chrome.action.onClicked.addListener(() => void chrome.runtime.openOptionsPage())

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') void chrome.runtime.openOptionsPage() // nothing works until a key is set
})
