import en from '../i18n/en'
import ja from '../i18n/ja'
import vi from '../i18n/vi'
import zh from '../i18n/zh'
import type { UiLanguage } from './settings'

/**
 * The box on the AI sites speaks the same four languages as the settings page, from the same message files, but a content
 * script cannot afford vue-i18n: this reads a dotted key (`box.accept`) and fills `{name}` holes, the only syntax the
 * messages use (`tests/i18n.test.cjs` keeps it so). Missing in a language → English.
 */
const TABLES: Record<UiLanguage, unknown> = { vi, en, ja, zh }

function find(table: unknown, key: string): string | undefined {
  let node = table
  for (const part of key.split('.')) {
    if (!node || typeof node !== 'object') return undefined
    node = (node as Record<string, unknown>)[part]
  }
  return typeof node === 'string' ? node : undefined
}

export function tr(lang: UiLanguage, key: string, params: Record<string, string> = {}): string {
  const message = find(TABLES[lang], key) ?? find(en, key) ?? key
  return message.replace(/\{(\w+)\}/g, (whole, name: string) => params[name] ?? whole)
}
