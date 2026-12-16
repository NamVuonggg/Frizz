import { PROVIDERS, defaultModel, isEffort, isProviderId, normalizeBaseUrl, type Effort, type ProviderId } from './providers'
import { SITES, type Site, type SiteId } from './sites'

/**
 * What the user chose, kept in chrome.storage.local of this browser profile only: never synced (a synced key would
 * travel through the browser vendor's cloud) and never sent anywhere except the chosen provider's own API, from the
 * service worker. Pages and content scripts never see it: they ask the worker, which answers yes / no (`frizz:state`).
 *
 * `normalize` is the one place that reads storage's untrusted shape, so a missing or damaged value is a default.
 */

export type UiLanguage = 'vi' | 'en' | 'ja' | 'zh'
export type Language = 'auto' | UiLanguage
export const UI_LANGUAGES: UiLanguage[] = ['vi', 'en', 'ja', 'zh']
export const LANGUAGES: Language[] = ['auto', ...UI_LANGUAGES]

export interface Settings {
  /** The provider rewrites go to */
  provider: ProviderId
  keys: Partial<Record<ProviderId, string>>
  models: Partial<Record<ProviderId, string>>
  /** The reasoning effort of each model that takes one, keyed "provider:model" (a model that is not here uses its own default) */
  efforts: Record<string, Effort>
  /** "Other (OpenAI-compatible)": the endpoint's base address, e.g. https://openrouter.ai/api/v1 ('' = none) */
  endpoint: string
  /** A site that is missing is ON */
  sites: Partial<Record<SiteId, boolean>>
  /** The language of the box and of the "what changed" note; the rewrite itself keeps the prompt's own language */
  language: Language
}

export const STORAGE_KEY = 'settings'

export const DEFAULT_SETTINGS: Settings = { provider: 'anthropic', keys: {}, models: {}, efforts: {}, endpoint: '', sites: {}, language: 'auto' }

export const effortKey = (providerId: ProviderId, model: string): string => `${providerId}:${model}`

const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {})

export function normalize(raw: unknown): Settings {
  const r = record(raw)
  const keys: Settings['keys'] = {}
  const models: Settings['models'] = {}
  for (const p of PROVIDERS) {
    const key = record(r.keys)[p.id]
    if (typeof key === 'string' && key.trim()) keys[p.id] = key.trim()
    const model = record(r.models)[p.id]
    if (typeof model === 'string' && model.trim()) models[p.id] = model.trim()
  }
  const efforts: Settings['efforts'] = {}
  for (const [name, value] of Object.entries(record(r.efforts)).slice(0, 200)) {
    if (isProviderId(name.split(':')[0]) && name.length < 200 && isEffort(value)) efforts[name] = value
  }
  const sites: Settings['sites'] = {}
  for (const s of SITES) {
    const on = record(r.sites)[s.id]
    if (typeof on === 'boolean') sites[s.id] = on
  }
  return {
    provider: isProviderId(r.provider) ? r.provider : DEFAULT_SETTINGS.provider,
    keys,
    models,
    efforts,
    endpoint: (typeof r.endpoint === 'string' && normalizeBaseUrl(r.endpoint)) || '',
    sites,
    language: LANGUAGES.includes(r.language as Language) ? r.language as Language : 'auto',
  }
}

export const isSiteOn = (settings: Settings, site: Site): boolean => settings.sites[site.id] !== false

/** Whether Frizz is looking at prompts right now: 'watching', or why not: 'setup' (the chosen provider has no key / endpoint yet)
 *  or 'off' (every site is switched off). The side panel's status and the toolbar icon's green dot both follow it. */
export type WatchStatus = 'watching' | 'setup' | 'off'
export function watchStatus(settings: Settings): WatchStatus {
  if (!connection(settings)) return 'setup'
  return SITES.some((s) => isSiteOn(settings, s)) ? 'watching' : 'off'
}

/** The provider + key + model (+ effort) a rewrite goes with, or null while the chosen provider is not set up: a key (a typed
 *  endpoint may need none, but needs its address and a model id). `base` is the typed endpoint ('' for the platforms with their own). */
export interface Connection { provider: ProviderId; key: string; model: string; base: string; effort?: Effort }
export function connection(settings: Settings): Connection | null {
  const id = settings.provider
  const key = settings.keys[id] ?? ''
  const model = settings.models[id] ?? defaultModel(id)
  if (id === 'custom') {
    if (!settings.endpoint || !model) return null
  } else if (!key) {
    return null
  }
  const effort = settings.efforts[effortKey(id, model)]
  return { provider: id, key, model, base: id === 'custom' ? settings.endpoint : '', ...(effort ? { effort } : {}) }
}

/** The browser's language as one of ours (English when it is none of them) */
export function browserUiLanguage(browserLanguage: string): UiLanguage {
  const code = browserLanguage.toLowerCase().split(/[-_]/)[0]
  return UI_LANGUAGES.find((l) => l === code) ?? 'en'
}

/** The language of the box: the user's choice, else the browser's */
export function uiLanguage(settings: Settings, browserLanguage: string): UiLanguage {
  return settings.language !== 'auto' ? settings.language : browserUiLanguage(browserLanguage)
}

export async function loadSettings(): Promise<Settings> {
  const stored = await chrome.storage.local.get(STORAGE_KEY)
  return normalize(stored[STORAGE_KEY])
}

export async function saveSettings(settings: Settings): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEY]: normalize(settings) })
}
