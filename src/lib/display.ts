import { ref, type Ref } from 'vue'
import { i18n } from '@/i18n'
import { UI_LANGUAGES, browserUiLanguage, type Language, type UiLanguage } from './settings'

/**
 * How Frizz's pages look: the language they speak (the browser's by default, or vi / en / ja / zh) and light / dark (or the
 * system's). Kept in this extension's localStorage, not chrome.storage: `public/theme.js` reads it synchronously before the
 * first paint, so a dark page never flashes light. Another open page of Frizz follows a change (the `storage` event);
 * "system" follows the system as it changes. The language is ALSO kept in the extension's settings (`App.vue` mirrors it):
 * the service worker needs it to ask for the note in that language, and the box on the AI sites speaks it.
 */
export type Theme = 'system' | 'light' | 'dark'
export const THEMES: Theme[] = ['system', 'light', 'dark']

interface Display { theme: Theme; language: Language }
const KEY = 'frizz.display' // also read by public/theme.js
const DEFAULT: Display = { theme: 'system', language: 'auto' }

function read(): Display {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Display>
    return {
      theme: THEMES.includes(saved.theme as Theme) ? (saved.theme as Theme) : DEFAULT.theme,
      language: saved.language === 'auto' || UI_LANGUAGES.includes(saved.language as UiLanguage) ? (saved.language as Language) : DEFAULT.language,
    }
  } catch {
    return { ...DEFAULT }
  }
}

export const display = ref<Display>(read())
export const dark = ref<boolean>(false) // what is shown now (the Toaster follows it)
const media = window.matchMedia('(prefers-color-scheme: dark)')

function apply() {
  const { theme, language } = display.value
  dark.value = theme === 'dark' || (theme === 'system' && media.matches)
  document.documentElement.classList.toggle('dark', dark.value)
  const locale = language === 'auto' ? browserUiLanguage(navigator.language) : language
  ;(i18n.global.locale as unknown as Ref<UiLanguage>).value = locale
  document.documentElement.lang = locale === 'zh' ? 'zh-CN' : locale
}

export function setDisplay(patch: Partial<Display>) {
  display.value = { ...display.value, ...patch }
  localStorage.setItem(KEY, JSON.stringify(display.value))
  apply()
}

media.addEventListener('change', apply)
window.addEventListener('storage', (event) => {
  if (event.key !== KEY) return
  display.value = read()
  apply()
})
apply()
