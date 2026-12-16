import { resetLimits } from './lib/ai'
import { rewritePrompt } from './lib/engine'
import { DIAG_KEY, append, type DiagEvent } from './lib/diag'
import { SAMPLE_PROMPT } from './lib/engine'
import { renderIcon, setToolbarIcon } from './lib/icon'
import { handle, handleTest, type Deps } from './lib/messages'
import { STORAGE_KEY, loadSettings, watchStatus } from './lib/settings'
import { matchPatterns, siteForUrl } from './lib/sites'

/**
 * The service worker: the only place that holds the API key and talks to a provider. Content scripts on the AI sites ask
 * it (`lib/messages.ts` answers, after checking who asks). Settings live in Chrome's side panel (as Clank's and Bluey's do):
 * the toolbar button opens it, and so does the box's "Open settings".
 */

// The toolbar button opens the side panel (Chrome remembers the choice; set again on every start in case it was not kept)
void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {})

/** Tabs of the AI sites that were open before Frizz was installed or updated have no content script (Chrome only injects it into pages opened later): put it there, so nobody has to reload them */
async function injectIntoOpenTabs(): Promise<void> {
  const tabs = await chrome.tabs.query({ url: matchPatterns() })
  for (const tab of tabs) {
    if (tab.id !== undefined && !tab.discarded) chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] }).catch(() => {})
  }
}

// Storage is for the extension's own pages and this worker; a content script (a page's world) cannot read the keys
void chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(() => {})

/** The activity log lives in session storage (gone when the browser closes); writes are queued so two steps never overwrite each other */
let logging: Promise<unknown> = Promise.resolve()
function log(event: DiagEvent): void {
  logging = logging.then(async () => {
    const stored = await chrome.storage.session.get(DIAG_KEY)
    await chrome.storage.session.set({ [DIAG_KEY]: append(stored[DIAG_KEY], event) })
  }).catch(() => {})
}

/** The box's "Open settings": the side panel of that tab; if Chrome refuses (no click behind it), the same page in a tab */
function openSettings(tabId: number | undefined): void {
  const fallback = () => void chrome.tabs.create({ url: chrome.runtime.getURL('sidepanel.html') })
  if (tabId === undefined) return fallback()
  chrome.sidePanel.open({ tabId }).catch(fallback)
}

const deps: Deps = {
  load: loadSettings,
  log,
  rewrite: rewritePrompt,
  browserLanguage: chrome.i18n.getUILanguage(),
}

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false
  const from = { tabId: sender.tab?.id, frameId: sender.frameId, url: sender.url }
  if ((message as { type?: unknown } | null)?.type === 'frizz:options') {
    if (siteForUrl(from.url)) openSettings(sender.tab?.id) // called straight away: the side panel only opens inside the click that asked
    sendResponse(null)
    return false
  }
  if ((message as { type?: unknown } | null)?.type === 'frizz:test') { // the settings page's Test: only the extension's own pages
    if (!sender.url?.startsWith(chrome.runtime.getURL(''))) {
      sendResponse(null)
      return false
    }
    handleTest(SAMPLE_PROMPT, deps).then(sendResponse, () => sendResponse(null))
    return true
  }
  handle(message, from, deps).then(sendResponse, () => sendResponse(null))
  return true // the answer comes later
})

/** The toolbar icon shows a green dot while Frizz is watching. Redrawn at every start and whenever the settings change (the side
 *  panel saves them straight to storage, so this worker is woken by the change); the last state is kept so a no-op change draws nothing. */
let iconDot: boolean | undefined
let drawing: Promise<unknown> = Promise.resolve()
function syncIcon(): void {
  drawing = drawing.then(async () => { // one at a time, so an older draw never lands after a newer one
    const dot = watchStatus(await loadSettings()) === 'watching'
    if (dot === iconDot) return
    await setToolbarIcon(dot)
    iconDot = dot
  }).catch(() => {})
}
syncIcon()
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[STORAGE_KEY]) syncIcon()
})

/** For the browser tests only: they make more calls in a minute than the cap allows a person */
;(globalThis as { frizzResetLimits?: () => void }).frizzResetLimits = resetLimits
/** For the browser tests only: what the toolbar icon shows now, and the pixels of the icon with / without the dot (the toolbar itself is not reachable from a page) */
;(globalThis as { frizzIcon?: unknown }).frizzIcon = {
  dot: () => iconDot,
  pixels: async (size: number, dot: boolean) => Array.from((await renderIcon(size, dot)).data),
}

chrome.runtime.onInstalled.addListener(() => {
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {})
  void injectIntoOpenTabs()
})
