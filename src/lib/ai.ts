import { provider } from './providers'
import type { Connection } from './settings'
import type { RewriteRequest } from './rewrite'

/**
 * One request to the user's model, straight from the browser (the service worker) to the provider's own API: no Frizz
 * server exists. Claude is spoken to in its Messages API, the others in the OpenAI-style chat API. The key is only ever
 * sent in a header, never in a URL or a body.
 *
 * Guard rails, because every call is the user's money: a cap per minute (`rate`, refused before the network), a time
 * limit (`timeout`), a cancel by the caller (`aborted`: typing on makes the answer stale), no retries (a failure is shown,
 * not repeated), and no streaming (a rewrite is a few sentences).
 */

export type AiErrorCode = 'key' | 'model' | 'network' | 'refused' | 'failed' | 'rate' | 'timeout' | 'aborted'

export class AiError extends Error {
  constructor(readonly code: AiErrorCode) {
    super(code)
  }
}

export const LIMITS = { perMinute: 12, timeoutMs: 45_000, maxTokens: 4096 }
const stamps: number[] = []

/** Test hook: forget past requests */
export function resetLimits(): void {
  stamps.length = 0
}

function admit(): void {
  const now = Date.now()
  while (stamps.length && now - stamps[0]! > 60_000) stamps.shift()
  if (stamps.length >= LIMITS.perMinute) throw new AiError('rate')
  stamps.push(now)
}

/** What a failed HTTP answer means. Providers disagree: Gemini says 400 for a bad key, others 400 for a bad model. */
async function failure(response: Response): Promise<AiError> {
  const { status } = response
  if (status === 401 || status === 403) return new AiError('key')
  if (status === 404) return new AiError('model')
  if (status === 429) return new AiError('rate')
  if (status === 400) {
    const text = await response.text().catch(() => '')
    if (/api[ _-]?key|unauthori[sz]ed|authentication/i.test(text)) return new AiError('key')
    if (/model/i.test(text) && /not found|does not exist|invalid|unknown|not supported|unsupported/i.test(text)) return new AiError('model')
  }
  return new AiError('failed')
}

const textOf = (value: unknown): string => {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map((part) => (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string' ? (part as { text: string }).text : '')).join('')
  return ''
}

async function send(conn: Connection, req: RewriteRequest, signal: AbortSignal): Promise<Response> {
  const p = provider(conn.provider)
  if (p.api === 'anthropic') {
    return fetch(`${p.base}/v1/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': conn.key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true', // the key is the user's own, in their own browser
      },
      body: JSON.stringify({ model: conn.model, max_tokens: LIMITS.maxTokens, system: req.system, messages: [{ role: 'user', content: req.user }] }),
      signal,
    })
  }
  return fetch(`${p.base}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Authorization: `Bearer ${conn.key}` },
    body: JSON.stringify({ model: conn.model, messages: [{ role: 'system', content: req.system }, { role: 'user', content: req.user }] }),
    signal,
  })
}

/** The model's answer as text. Errors are `AiError` codes the page can word. */
export async function complete(conn: Connection, req: RewriteRequest, caller?: AbortSignal, timeoutMs = LIMITS.timeoutMs): Promise<string> {
  if (caller?.aborted) throw new AiError('aborted')
  admit()
  const limit = AbortSignal.timeout(timeoutMs)
  const signal = caller ? AbortSignal.any([caller, limit]) : limit
  const stopped = () => new AiError(caller?.aborted ? 'aborted' : 'timeout')
  let response: Response
  try {
    response = await send(conn, req, signal)
  } catch {
    throw signal.aborted ? stopped() : new AiError('network')
  }
  if (!response.ok) throw await failure(response)
  let body: unknown
  try {
    body = await response.json()
  } catch {
    throw signal.aborted ? stopped() : new AiError('failed')
  }
  const b = (body ?? {}) as { stop_reason?: string; content?: unknown; choices?: { message?: { content?: unknown }; finish_reason?: string }[] }
  if (b.stop_reason === 'refusal') throw new AiError('refused')
  const blocks = Array.isArray(b.content) ? b.content as { type?: string; text?: unknown }[] : []
  const answer = (provider(conn.provider).api === 'anthropic'
    ? blocks.filter((c) => c?.type === 'text').map((c) => textOf(c.text)).join('')
    : textOf(b.choices?.[0]?.message?.content)).trim()
  if (!answer) throw new AiError(b.choices?.[0]?.finish_reason === 'content_filter' ? 'refused' : 'failed')
  return answer
}
