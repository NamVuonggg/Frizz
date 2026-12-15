/**
 * The AI platforms the user can bring a key for, ported from Pomorio (server/app/ai/providers.py: the same platforms, the
 * same way of filtering and ordering a platform's model list, the same reasoning-effort levels). Claude speaks its own
 * Messages API; the others the OpenAI-style chat API (Gemini through its compatible endpoint); "custom" is any
 * OpenAI-compatible endpoint the user types (OpenRouter, Ollama, LM Studio…) with a model id of their choosing.
 * Pure data and string logic: no network here (`ai.ts` asks the platforms), so `tests/providers.test.cjs` runs it in Node.
 */

export type ProviderId = 'anthropic' | 'openai' | 'gemini' | 'xai' | 'deepseek' | 'glm' | 'qwen' | 'custom'
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'
export const EFFORTS: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max'] // Claude's levels, lowest first
export const isEffort = (value: unknown): value is Effort => EFFORTS.includes(value as Effort)

/** A model the user may pick; `efforts` = the reasoning levels it takes, lowest first ([] = no effort setting) */
export interface ModelInfo { id: string; label: string; efforts: Effort[] }

export interface Provider {
  id: ProviderId
  /** The name in the provider list */
  label: string
  /** The short name in sentences ("Claude key saved") */
  name: string
  api: 'anthropic' | 'openai'
  /** API base ('' for custom: the user's own) */
  base: string
  keyUrl: string
  keyPlaceholder: string
  /** A chat model's id contains one of these… */
  include: string[]
  /** …and none of these */
  exclude: string[]
  /** Ordering: ids containing an earlier term come first */
  prefer: string[]
  /** …and ids containing these go after their peers */
  demote: string[]
  /** Frizz rewrites a sentence or two, so the default is the fast, cheap model: the first of these a list has (none = the list's first) */
  fast: string[]
  /** OpenAI's newer models only take `max_completion_tokens` */
  tokenParam: 'max_tokens' | 'max_completion_tokens'
  /** Offered when the platform's list cannot be fetched */
  known: { id: string; label: string }[]
}

const NON_CHAT = ['embedding', 'embed', 'tts', 'transcribe', 'whisper', 'audio', 'realtime', 'image', 'dall-e', 'moderation',
  'search', 'vision', 'aqa', 'imagen', 'veo', 'live', 'instruct', 'computer-use', 'deep-research']

const spec = (over: Partial<Provider> & Pick<Provider, 'id' | 'label' | 'name' | 'keyUrl' | 'keyPlaceholder'>): Provider =>
  ({ api: 'openai', base: '', include: [], exclude: [], prefer: [], demote: [], fast: [], tokenParam: 'max_tokens', known: [], ...over })

export const PROVIDERS: Provider[] = [
  spec({ id: 'anthropic', label: 'Anthropic (Claude)', name: 'Claude', api: 'anthropic', base: 'https://api.anthropic.com', keyUrl: 'https://console.anthropic.com/settings/keys', keyPlaceholder: 'sk-ant-…',
    fast: ['haiku'], known: [{ id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5' }, { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' }] }),
  spec({ id: 'openai', label: 'OpenAI (ChatGPT)', name: 'ChatGPT', base: 'https://api.openai.com/v1', keyUrl: 'https://platform.openai.com/api-keys', keyPlaceholder: 'sk-…',
    include: ['gpt-', 'o1', 'o3', 'o4', 'chatgpt'], exclude: [...NON_CHAT, 'codex', 'oss'], prefer: ['gpt-'], demote: ['nano', 'mini', 'preview', 'chat-latest'], fast: ['mini'], tokenParam: 'max_completion_tokens' }),
  spec({ id: 'gemini', label: 'Google Gemini', name: 'Gemini', base: 'https://generativelanguage.googleapis.com/v1beta/openai', keyUrl: 'https://aistudio.google.com/apikey', keyPlaceholder: 'AIza…',
    include: ['gemini'], exclude: [...NON_CHAT, 'gemma', 'thinking-exp', 'native'], prefer: ['flash', 'pro'], demote: ['lite', 'preview', 'exp', '8b'], fast: ['flash'] }),
  spec({ id: 'xai', label: 'xAI (Grok)', name: 'Grok', base: 'https://api.x.ai/v1', keyUrl: 'https://console.x.ai', keyPlaceholder: 'xai-…',
    include: ['grok'], exclude: NON_CHAT, prefer: ['grok'], demote: ['mini', 'fast', 'beta', 'code'], fast: ['fast', 'mini'] }),
  spec({ id: 'deepseek', label: 'DeepSeek', name: 'DeepSeek', base: 'https://api.deepseek.com/v1', keyUrl: 'https://platform.deepseek.com/api_keys', keyPlaceholder: 'sk-…',
    include: ['deepseek'], exclude: NON_CHAT, prefer: ['deepseek-chat', 'deepseek-reasoner'], fast: ['chat'],
    known: [{ id: 'deepseek-chat', label: 'deepseek-chat' }, { id: 'deepseek-reasoner', label: 'deepseek-reasoner' }] }),
  spec({ id: 'glm', label: 'GLM (Z.ai)', name: 'GLM', base: 'https://api.z.ai/api/paas/v4', keyUrl: 'https://z.ai/manage-apikey/apikey-list', keyPlaceholder: '…',
    include: ['glm-'], exclude: NON_CHAT, prefer: ['glm-5.3', 'glm-5.2', 'glm-5.1', 'glm-5', 'glm-4.7'], demote: ['flash', 'air', 'preview'], fast: ['flash'],
    known: [{ id: 'glm-5.3-flash', label: 'GLM-5.3-Flash' }, { id: 'glm-5.3', label: 'GLM-5.3' }] }),
  spec({ id: 'qwen', label: 'Qwen (Alibaba Cloud)', name: 'Qwen', base: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', keyUrl: 'https://modelstudio.console.alibabacloud.com/', keyPlaceholder: 'sk-…',
    include: ['qwen'], exclude: [...NON_CHAT.filter((term) => term !== 'instruct'), 'qwen-mt', 'ocr', 'rerank', 'math', 'omni', '-thinking'],
    prefer: ['qwen-plus', 'qwen3.8-max', 'qwen-max', 'qwen3-coder', 'qwen-turbo'], demote: ['preview', 'exp'], fast: ['flash', 'turbo'],
    known: [{ id: 'qwen-plus', label: 'Qwen Plus' }, { id: 'qwen-max', label: 'Qwen Max' }] }),
  spec({ id: 'custom', label: 'Other (OpenAI-compatible)', name: '', keyUrl: '', keyPlaceholder: 'sk-…' }),
]

export const provider = (id: ProviderId): Provider => PROVIDERS.find((p) => p.id === id)!
export const isProviderId = (id: unknown): id is ProviderId => PROVIDERS.some((p) => p.id === id)

/** The model a provider starts with, until its list says better (custom: none, the user types it) */
export const defaultModel = (id: ProviderId): string => provider(id).known[0]?.id ?? ''

/** The host permission a provider's API needs (asked from the settings page when its key is saved, never up front) */
export const originOf = (p: Provider): string => `${new URL(p.base).origin}/*`
/** What the manifest lists as OPTIONAL hosts for the platforms with a fixed address… */
export const FIXED_ORIGINS: string[] = PROVIDERS.filter((p) => p.base).map(originOf)
/** …and for a typed "other" endpoint: any https address, or Ollama / LM Studio on this computer. Asked per endpoint. */
export const CUSTOM_ORIGINS = ['https://*/*', 'http://localhost/*', 'http://127.0.0.1/*']

/** "https://openrouter.ai/api/v1/chat/completions/" → "https://openrouter.ai/api/v1"; null when it is not a http(s) address
 *  with a host (no query, fragment, or user:password@) — Pomorio's normalize_base_url */
export function normalizeBaseUrl(value: string): string | null {
  let url = (value ?? '').trim()
  if (!url) return null
  if (!url.includes('://')) url = `https://${url}`
  url = url.replace(/\/+$/, '')
  for (const suffix of ['/chat/completions', '/completions', '/models']) {
    if (url.toLowerCase().endsWith(suffix)) url = url.slice(0, -suffix.length).replace(/\/+$/, '')
  }
  try {
    const u = new URL(url)
    if ((u.protocol !== 'https:' && u.protocol !== 'http:') || !u.hostname || u.username || u.password || u.search || u.hash) return null
    return url
  } catch {
    return null
  }
}

/** The host permission a typed endpoint needs */
export const customOrigin = (base: string): string => `${new URL(base).origin}/*`
/** Is this an address the manifest allows asking for? (https anywhere, plain http only on this computer) */
export function customAllowed(base: string): boolean {
  try {
    const u = new URL(base)
    return u.protocol === 'https:' || (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1'))
  } catch {
    return false
  }
}

const CLAUDE_ID = /claude-([a-z]+)-(\d+)-(\d+)(?!\d)/
const THREE: Effort[] = ['low', 'medium', 'high']

/** The reasoning efforts `model` takes, lowest first; [] = none (no setting shown). Claude: what its model list said
 *  (`listed`), else by generation. The OpenAI-style platforms: their reasoning models by name (Pomorio's effort_levels). */
export function effortLevels(providerId: ProviderId, model: string, listed?: Effort[]): Effort[] {
  const mid = (model ?? '').toLowerCase()
  if (providerId === 'anthropic') {
    if (listed) return listed
    const m = CLAUDE_ID.exec(mid)
    if (!m) return []
    const family = m[1]
    const major = Number(m[2])
    const minor = Number(m[3])
    if (major > 4 || (major === 4 && minor >= 7)) return [...EFFORTS]
    if (major === 4 && minor === 6 && (family === 'opus' || family === 'sonnet')) return ['low', 'medium', 'high', 'max']
    return family === 'opus' && major === 4 && minor === 5 ? THREE : []
  }
  if (providerId === 'openai') return /^(o1|o3|o4|gpt-5)/.test(mid) && !mid.includes('chat') ? THREE : []
  if (providerId === 'gemini') return /^gemini-(2\.5|[3-9])/.test(mid) ? THREE : []
  if (providerId === 'xai') return mid.startsWith('grok-3-mini') ? ['low', 'high'] : []
  if (providerId === 'glm') {
    const v = /^glm-(\d+)(?:\.(\d+))?/.exec(mid)
    const major = v ? Number(v[1]) : 0
    const minor = v ? Number(v[2] ?? 0) : 0
    if (major > 5 || (major === 5 && minor >= 3)) return ['low', 'high', 'max']
    return major === 5 && minor === 2 ? ['high', 'max'] : []
  }
  if (providerId === 'custom') return THREE
  return [] // DeepSeek and Qwen: no reasoning_effort setting
}

/** A model as a platform listed it */
export interface ListedModel { id: string; label: string; created?: number; efforts?: Effort[] }

const withEfforts = (p: ProviderId, m: ListedModel): ModelInfo => ({ id: m.id, label: m.label, efforts: effortLevels(p, m.id, m.efforts) })

type Rank = [boolean, number, number, string]
function rank(p: Provider, m: ListedModel): Rank {
  const mid = m.id.toLowerCase()
  const at = p.prefer.findIndex((term) => mid.includes(term))
  return [p.demote.some((term) => mid.includes(term)), at < 0 ? p.prefer.length : at, -(m.created ?? 0), mid]
}

function compare(a: Rank, b: Rank): number {
  for (let i = 0; i < a.length; i++) {
    if (a[i]! < b[i]!) return -1
    if (a[i]! > b[i]!) return 1
  }
  return 0
}

/** The platform's chat models this job can use, best first (Pomorio's filter_models) */
export function filterModels(providerId: ProviderId, models: ListedModel[]): ModelInfo[] {
  const p = provider(providerId)
  if (providerId === 'anthropic') return models.map((m) => withEfforts(providerId, m)) // Claude lists only Claude models, newest first
  if (providerId === 'custom') return models.map((m) => withEfforts(providerId, m)).sort((a, b) => (a.id.toLowerCase() < b.id.toLowerCase() ? -1 : a.id.toLowerCase() > b.id.toLowerCase() ? 1 : 0))
  const keep = models
    .filter((m) => p.include.some((t) => m.id.toLowerCase().includes(t)) && !p.exclude.some((t) => m.id.toLowerCase().includes(t)))
    .sort((a, b) => compare(rank(p, a), rank(p, b)))
  const seen = new Set<string>()
  const out: ModelInfo[] = []
  for (const m of keep) {
    if (seen.has(m.id)) continue
    seen.add(m.id)
    out.push(withEfforts(providerId, m))
  }
  return out
}

const FAMILY_ORDER = ['haiku', 'sonnet', 'opus'] // Claude: the cheap, fast family first (a rewrite is a few sentences); then what to fall back to

/** `preferred` if the key can use it, else the platform's fast, cheap model (Claude: Haiku, then Sonnet, then Opus), else the list's first */
export function chooseModel(providerId: ProviderId, available: string[], preferred?: string): string | undefined {
  if (preferred && available.includes(preferred)) return preferred
  if (providerId === 'anthropic') {
    for (const family of FAMILY_ORDER) {
      const match = available.find((m) => m.includes(family))
      if (match) return match
    }
  }
  const fast = provider(providerId).fast
  for (const term of fast) {
    const match = available.find((m) => m.includes(term) && !/lite|nano|preview|exp/.test(m))
    if (match) return match
  }
  return available[0]
}

/** The models to show when the list cannot be fetched: the platform's known ones, plus the saved choice */
export function fallbackModels(providerId: ProviderId, saved?: string): ModelInfo[] {
  const known = provider(providerId).known.map((m) => withEfforts(providerId, m))
  return saved && !known.some((m) => m.id === saved) ? [withEfforts(providerId, { id: saved, label: saved }), ...known] : known
}

/** Speed / quality hint for a model id, when its name tells (Pomorio's modelHint) */
export function modelHint(id: string): 'fast' | 'accurate' | 'strong' | null {
  const m = id.toLowerCase()
  if (/(haiku|mini|nano|flash|lite|fast)/.test(m)) return 'fast'
  if (/(opus|pro|reasoner|o3|o4)/.test(m)) return 'strong'
  if (/(sonnet|gpt-|grok|chat)/.test(m)) return 'accurate'
  return null
}

/** "…abcd" — what is shown of a saved key */
export function keyHint(key: string): string {
  const k = key.trim()
  return k.length >= 8 ? `…${k.slice(-4)}` : k ? '…' : ''
}
