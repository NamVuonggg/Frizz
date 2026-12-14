import { complete } from './ai'
import { buildRequest, readReply, type Outcome } from './rewrite'
import type { Connection, UiLanguage } from './settings'

/**
 * Prompt in, outcome out: builds the request, asks the user's model, and checks the answer (`readReply`). The only thing
 * that can throw is `AiError` (key, model, network, rate, timeout, aborted…).
 */
export async function rewritePrompt(conn: Connection, text: string, lang: UiLanguage, signal?: AbortSignal): Promise<Outcome> {
  const raw = await complete(conn, buildRequest(text, lang), signal)
  return readReply(raw, text)
}

/** A fixed, plainly sloppy prompt for the settings page's "Test": the whole path (key, model, permission, reply) in one call */
export const SAMPLE_PROMPT = 'wat is the capitol of frnace and also tell me about its popluation please'
