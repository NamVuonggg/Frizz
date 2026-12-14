import { createI18n } from 'vue-i18n'
import en from './en'
import ja from './ja'
import vi from './vi'
import zh from './zh'

// Vietnamese is the source (the others are checked against it); the language in use is chosen in Settings → Display
// (src/lib/display.ts sets it before the page mounts)
export const messages = { vi, en, ja, zh }
export const i18n = createI18n({ legacy: false, locale: 'en', fallbackLocale: 'en', messages })
