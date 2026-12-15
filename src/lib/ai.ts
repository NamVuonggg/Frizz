import { chooseModel, effortLevels, filterModels, isEffort, provider, type Effort, type ListedModel, type ModelInfo, type ProviderId } from './providers'
import type { Connection } from './settings'
import type { RewriteRequest } from './rewrite'

/**
 * One request to the user's model, straight from the browser (the service worker, or the settings page for the model list)
 * to the provider's own API: no Frizz server exists. Claude is spoken to in its Messages API, the others in the OpenAI-style
 * chat API (Pomorio's server/app/ai/claude.py and openai_compat.py are the model: same headers, same effort fields, same
 * model list calls, same refusal-then-retry-without handling). The key is only ever sent in a header, never in a URL or a body.
 *
 * Guard rails, because every call is the user's money: a cap per minute (`rate`, refused before the network), a time
 * limit (`timeout`), a cancel by the caller (`aborted`: typing on makes the answer stale), no retries of a failure (it is
 * shown, not repeated; the one exception is a model that turns the effort setting down: asked once more without it), and no
 * streaming (a rewrite is a few sentences).
 */

export type AiErrorCode = 'key' | 'model' | 'network' | 'refused' | 'failed' | 'rate' | 'timeout' | 'aborted' | 'billing'

export class AiError extends Error {
  /** What the provider said (its HTTP status and its own words, never the key): for the activity log, not for the page */
  constructor(readonly code: AiErrorCode, readonly detail = '') {
    super(code)
  }
}

/** `maxTokens`: a rewrite is a few hundred tokens; the cap only stops a runaway answer from costing more */
export const LIMITS = { perMinute: 12, timeoutMs: 45_000, listTimeoutMs: 20_000, maxTokens: 2048, highEffortTokens: 16_000 }
const stamps: number[] = []

/** Test hook: forget past requests */
export function resetLimits(): void {
  stamps.length = 0
  NO_EFFORT.clear()
}

/** "provider:model" pairs that turned the effort setting down: asked without it from then on (until the worker sleeps) */
const NO_EFFORT = new Set<string>()

function admit(): void {
  const now = Date.now()
  while (stamps.length && now - stamps[0]! > 60_000) stamps.shift()
  if (stamps.length >= LIMITS.perMinute) throw new AiError('rate', `more than ${LIMITS.perMinute} calls in a minute`)
  stamps.push(now)
}

/** The provider's own words for an error answer (Gemini wraps it in a list), cut short; never anything but its message */
export function errorMessage(text: string): string {
  try {
    let body: unknown = JSON.parse(text)
    if (Array.isArray(body)) body = body[0]
    const b = (body ?? {}) as { error?: unknown; message?: unknown; msg?: unknown }
    const e = typeof b.error === 'string' ? { message: b.error } : (b.error as { message?: unknown } | undefined)
    const message = e?.message ?? b.message ?? b.msg
    if (typeof message === 'string') return message.slice(0, 300)
  } catch { /* not JSON */ }
  return text.replace(/\s+/g, ' ').slice(0, 200)
}

/** What a failed HTTP answer means. Providers disagree: Gemini says 400 for a bad key, others 400 for a bad model. */
function failure(status: number, text: string): AiError {
  const message = errorMessage(text)
  const detail = `HTTP ${status}${message ? `: ${message}` : ''}`
  const lower = `${text}`.toLowerCase()
  if (status === 402 || /insufficient_quota|insufficient balance|credit balance|billing/.test(lower)) return new AiError('billing', detail)
  if (status === 401 || status === 403) return new AiError('key', detail)
  if (status === 404) return new AiError('model', detail)
  if (status === 429) return new AiError('rate', detail)
  if (status === 400) {
    if (/api[ _-]?key|unauthori[sz]ed|authentication/i.test(text)) return new AiError('key', detail)
    if (/model/i.test(text) && /not found|does not exist|invalid|unknown|not supported|unsupported|not available/i.test(text)) return new AiError('model', detail)
  }
  return new AiError('failed', detail)
}

const textOf = (value: unknown): string => {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map((part) => (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string' ? (part as { text: string }).text : '')).join('')
  return ''
}

/** The address of a connection's API: the platform's own, or the typed endpoint */
const baseOf = (conn: Pick<Connection, 'provider' | 'base'>): string => (conn.base || provider(conn.provider).base).replace(/\/+$/, '')

function headers(conn: Pick<Connection, 'provider' | 'key'>): Record<string, string> {
  if (provider(conn.provider).api === 'anthropic') {
    return {
      'content-type': 'application/json',
      'x-api-key': conn.key,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true', // the key is the user's own, in their own browser
    }
  }
  return { 'content-type': 'application/json', ...(conn.key ? { Authorization: `Bearer ${conn.key}` } : {}) } // a local server may need no key
}

/**
 * The effort this call carries: the saved one, else "low" for a model that takes an effort (a rewrite is a few sentences:
 * thinking longer only costs time and money; Haiku 5.5 would otherwise think at "medium" by default), unless this model
 * already turned the setting down. A typed "other" endpoint gets none unless the person chose one.
 */
function effortFor(conn: Connection): Effort | undefined {
  if (NO_EFFORT.has(`${conn.provider}:${conn.model}`)) return undefined
  if (conn.effort && isEffort(conn.effort)) return conn.effort
  return conn.provider !== 'custom' && effortLevels(conn.provider, conn.model).includes('low') ? 'low' : undefined
}

function body(conn: Connection, req: RewriteRequest, effort: Effort | undefined): string {
  const p = provider(conn.provider)
  const maxTokens = effort === 'xhigh' || effort === 'max' ? LIMITS.highEffortTokens : LIMITS.maxTokens // thinking counts against the limit
  if (p.api === 'anthropic') {
    return JSON.stringify({ model: conn.model, max_tokens: maxTokens, system: [{ type: 'text', text: req.system, cache_control: { type: 'ephemeral' } }], messages: [{ role: 'user', content: req.user }], ...(effort ? { output_config: { effort } } : {}) })
  }
  return JSON.stringify({
    model: conn.model,
    [p.tokenParam]: maxTokens,
    messages: [{ role: 'system', content: req.system }, { role: 'user', content: req.user }],
    ...(effort ? { reasoning_effort: effort } : {}),
    ...(conn.provider === 'qwen' ? { enable_thinking: false } : {}), // Qwen's synchronous calls require non-thinking mode
  })
}

async function post(conn: Connection, req: RewriteRequest, effort: Effort | undefined, signal: AbortSignal): Promise<Response> {
  const path = provider(conn.provider).api === 'anthropic' ? '/v1/messages' : '/chat/completions'
  return fetch(`${baseOf(conn)}${path}`, { method: 'POST', headers: headers(conn), body: body(conn, req, effort), signal })
}

/** The model's answer as text. Errors are `AiError` codes the page can word. */
export async function complete(conn: Connection, req: RewriteRequest, caller?: AbortSignal, timeoutMs = LIMITS.timeoutMs): Promise<string> {
  if (caller?.aborted) throw new AiError('aborted')
  admit()
  const limit = AbortSignal.timeout(timeoutMs)
  const signal = caller ? AbortSignal.any([caller, limit]) : limit
  const stopped = () => new AiError(caller?.aborted ? 'aborted' : 'timeout', caller?.aborted ? '' : `no answer in ${Math.round(timeoutMs / 1000)} s`)
  const effort = effortFor(conn)
  let response: Response
  try {
    response = await post(conn, req, effort, signal)
    if (!response.ok && effort) { // a model that does not take the effort setting: asked once more without it, and remembered
      const text = await response.clone().text().catch(() => '')
      if (response.status === 400 && /reasoning|effort/i.test(text)) {
        NO_EFFORT.add(`${conn.provider}:${conn.model}`)
        response = await post(conn, req, undefined, signal)
      }
    }
  } catch (err) {
    throw signal.aborted ? stopped() : new AiError('network', err instanceof Error ? err.message.slice(0, 120) : '')
  }
  if (!response.ok) throw failure(response.status, await response.text().catch(() => ''))
  let data: unknown
  try {
    data = await response.json()
  } catch {
    throw signal.aborted ? stopped() : new AiError('failed', 'the answer was not JSON')
  }
  const b = (data ?? {}) as { stop_reason?: string; content?: unknown; choices?: { message?: { content?: unknown }; finish_reason?: string }[] }
  if (b.stop_reason === 'refusal') throw new AiError('refused', 'the model declined (stop_reason refusal)')
  const blocks = Array.isArray(b.content) ? b.content as { type?: string; text?: unknown }[] : []
  const answer = (provider(conn.provider).api === 'anthropic'
    ? blocks.filter((c) => c?.type === 'text').map((c) => textOf(c.text)).join('')
    : textOf(b.choices?.[0]?.message?.content)).trim()
  if (!answer) {
    const why = b.stop_reason ?? b.choices?.[0]?.finish_reason ?? ''
    throw new AiError(why === 'content_filter' ? 'refused' : 'failed', `empty answer${why ? ` (${why})` : ''}`)
  }
  return answer
}

// ---- the model list (also proves the key) --------------------------------------------------------------------------

async function get(conn: Pick<Connection, 'provider' | 'key' | 'base'>, url: string): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(url, { headers: headers(conn), signal: AbortSignal.timeout(LIMITS.listTimeoutMs) })
  } catch (err) {
    throw new AiError(err instanceof DOMException && err.name === 'TimeoutError' ? 'timeout' : 'network', err instanceof Error ? err.message.slice(0, 120) : '')
  }
  if (!response.ok) throw failure(response.status, await response.text().catch(() => ''))
  try {
    return await response.json()
  } catch {
    throw new AiError('failed', 'the model list was not JSON')
  }
}

const rows = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter((r): r is Record<string, unknown> => !!r && typeof r === 'object') : [])

/** Model Studio keeps a paginated catalog beside its OpenAI-compatible inference API (Pomorio's _qwen_models) */
async function qwenModels(conn: Pick<Connection, 'provider' | 'key' | 'base'>): Promise<ListedModel[]> {
  const origin = new URL(baseOf(conn)).origin
  const out: ListedModel[] = []
  for (let page = 1; page <= 20; page++) {
    const data = (await get(conn, `${origin}/api/v1/models?providers=qwen&features=function-calling&page_no=${page}&page_size=100`) ?? {}) as { output?: { models?: unknown; total?: unknown } }
    const list = rows(data.output?.models)
    const total = data.output?.total
    if (typeof total !== 'number') throw new AiError('failed', 'unexpected model catalog from Qwen')
    for (const m of list) if (m.model) out.push({ id: String(m.model), label: String(m.name ?? m.model) })
    if (out.length >= total || !list.length) break
  }
  return out
}

/**
 * The chat models this key can use, best first (`filterModels`: Pomorio's way). Asked from the platform itself, so an account
 * without access to a model never sees it; a wrong key is refused here, not on first use. A typed endpoint may not list
 * models at all (404, odd answer): that is fine, the user types the id — only a refused key or an unreachable server is an error.
 */
export async function listModels(conn: Pick<Connection, 'provider' | 'key' | 'base'>): Promise<ModelInfo[]> {
  const p = provider(conn.provider)
  try {
    let listed: ListedModel[]
    if (p.api === 'anthropic') {
      const data = (await get(conn, `${baseOf(conn)}/v1/models?limit=100`) ?? {}) as { data?: unknown }
      listed = rows(data.data).filter((m) => String(m.id ?? '').startsWith('claude')).map((m) => {
        const effort = (m.capabilities as { effort?: Record<string, { supported?: boolean } | boolean> } | undefined)?.effort
        const known = p.known.find((k) => k.id === m.id)?.label
        const model: ListedModel = { id: String(m.id), label: String(m.display_name ?? known ?? m.id) }
        if (effort && typeof effort === 'object') {
          model.efforts = (['low', 'medium', 'high', 'xhigh', 'max'] as const).filter((level) => (effort as { supported?: boolean }).supported && (effort[level] as { supported?: boolean } | undefined)?.supported)
        }
        return model
      })
    } else if (conn.provider === 'qwen' && baseOf(conn).endsWith('/compatible-mode/v1')) {
      listed = await qwenModels(conn)
    } else {
      const data = (await get(conn, `${baseOf(conn)}/models`) ?? {}) as { data?: unknown }
      listed = rows(data.data).filter((m) => m.id).map((m) => {
        const id = String(m.id).replace(/^models\//, '') // Gemini lists "models/gemini-…"
        return { id, label: String(m.display_name ?? id), created: Number(m.created ?? 0) || 0 }
      })
    }
    return filterModels(conn.provider, listed)
  } catch (err) {
    if (conn.provider === 'custom' && err instanceof AiError && !['key', 'network', 'billing', 'timeout'].includes(err.code)) return []
    throw err
  }
}

/** The model to use among `models`: the saved one if the key still has it, else the platform's best */
export const pick = (providerId: ProviderId, models: ModelInfo[], saved?: string): string | undefined => chooseModel(providerId, models.map((m) => m.id), saved)
