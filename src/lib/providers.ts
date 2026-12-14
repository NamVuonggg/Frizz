/**
 * The AI providers the user can bring a key for. Claude speaks its own Messages API; the others speak the OpenAI-style
 * chat API (Gemini through its OpenAI-compatible endpoint). Pure data: no network here.
 *
 * Model suggestions are copied from Clank's table (checked there against each provider's docs on 2026-12-08); they were
 * NOT re-checked for Frizz, and the model picker takes any id ("Another model"), so a renamed model never blocks anyone.
 */

export type ProviderId = 'anthropic' | 'openai' | 'gemini' | 'xai' | 'deepseek'
export type ModelHint = 'strong' | 'balanced' | 'fast' | 'cheap'

export interface Provider {
  id: ProviderId
  name: string
  api: 'anthropic' | 'openai'
  /** API base: `/v1/messages` for Claude, `/chat/completions` for the others */
  base: string
  keyUrl: string
  keyPlaceholder: string
  models: { id: string; hint: ModelHint }[]
}

export const PROVIDERS: Provider[] = [
  { id: 'anthropic', name: 'Claude', api: 'anthropic', base: 'https://api.anthropic.com', keyUrl: 'https://console.anthropic.com/settings/keys', keyPlaceholder: 'sk-ant-…',
    models: [{ id: 'claude-haiku-5-5', hint: 'fast' }, { id: 'claude-sonnet-5-5', hint: 'balanced' }, { id: 'claude-opus-5-5', hint: 'strong' }] },
  { id: 'openai', name: 'ChatGPT', api: 'openai', base: 'https://api.openai.com/v1', keyUrl: 'https://platform.openai.com/api-keys', keyPlaceholder: 'sk-…',
    models: [{ id: 'gpt-6-luna', hint: 'cheap' }, { id: 'gpt-6.1-terra', hint: 'fast' }, { id: 'gpt-6.2-sol', hint: 'balanced' }, { id: 'gpt-6.2-astra', hint: 'strong' }] },
  { id: 'gemini', name: 'Gemini', api: 'openai', base: 'https://generativelanguage.googleapis.com/v1beta/openai', keyUrl: 'https://aistudio.google.com/apikey', keyPlaceholder: 'AIza…',
    models: [{ id: 'gemini-3.5-flash-lite', hint: 'fast' }, { id: 'gemini-4-hydrogen', hint: 'balanced' }, { id: 'gemini-4-carbon', hint: 'strong' }] },
  { id: 'xai', name: 'Grok', api: 'openai', base: 'https://api.x.ai/v1', keyUrl: 'https://console.x.ai', keyPlaceholder: 'xai-…',
    models: [{ id: 'grok-4.6', hint: 'balanced' }, { id: 'grok-4.7', hint: 'strong' }] },
  { id: 'deepseek', name: 'DeepSeek', api: 'openai', base: 'https://api.deepseek.com/v1', keyUrl: 'https://platform.deepseek.com/api_keys', keyPlaceholder: 'sk-…',
    models: [{ id: 'deepseek-flash', hint: 'fast' }, { id: 'deepseek-v4-pro', hint: 'strong' }] },
]

export const provider = (id: ProviderId): Provider => PROVIDERS.find((p) => p.id === id)!
export const isProviderId = (id: unknown): id is ProviderId => PROVIDERS.some((p) => p.id === id)

/** The model a provider starts with: the cheapest of its suggestions that is still good at rewording (a rewrite is short). */
export const defaultModel = (id: ProviderId): string => provider(id).models[0]!.id

/** The host permission a provider's API needs (asked from the settings page on Save, never up front). */
export const originOf = (p: Provider): string => `${new URL(p.base).origin}/*`
