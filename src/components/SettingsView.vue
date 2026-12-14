<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import BIcon from '@/components/BIcon.vue'
import ProviderRow from '@/components/ProviderRow.vue'
import SettingsGroup from '@/components/SettingsGroup.vue'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { THEMES, display, setDisplay, type Theme } from '@/lib/display'
import { PROVIDERS, type ProviderId } from '@/lib/providers'
import { DEFAULT_SETTINGS, LANGUAGES, STORAGE_KEY, isSiteOn, loadSettings, normalize, saveSettings, uiLanguage, type Language, type Settings } from '@/lib/settings'
import { SITES, type Site } from '@/lib/sites'

/** Frizz's one settings page: display (language, theme: applied at once), the AI provider with its key and model, the sites
 *  Frizz runs on, and how it decides when to look at a prompt. Every change is saved at once. */
const { t } = useI18n()
const settings = ref<Settings>(normalize(DEFAULT_SETTINGS))
const loaded = ref(false)

/** The page's language: the saved choice, else the browser's (mirrored into `display`, which the i18n locale follows) */
function follow(next: Settings) {
  if (display.value.language !== next.language) setDisplay({ language: next.language })
}

/** Every change is saved at once; the storage event then keeps other open settings tabs in step */
async function change(patch: (s: Settings) => void) {
  const next = normalize(settings.value) // a fresh plain copy (a Vue proxy cannot be structured-cloned)
  patch(next)
  settings.value = normalize(next)
  await saveSettings(settings.value)
}

function onStorage(changes: Record<string, chrome.storage.StorageChange>, area: string) {
  if (area !== 'local' || !changes[STORAGE_KEY]) return
  const next = normalize(changes[STORAGE_KEY].newValue)
  if (JSON.stringify(next) === JSON.stringify(settings.value)) return
  settings.value = next
  follow(next)
}

onMounted(async () => {
  settings.value = await loadSettings()
  follow(settings.value)
  loaded.value = true
  chrome.storage.onChanged.addListener(onStorage)
})
onUnmounted(() => chrome.storage.onChanged.removeListener(onStorage))

const setKey = (id: ProviderId, key: string | undefined) => change((s) => { if (key) s.keys[id] = key; else delete s.keys[id] })
const setModel = (id: ProviderId, model: string) => change((s) => { s.models[id] = model })
const setSite = (site: Site, on: boolean) => change((s) => { s.sites[site.id] = on })
function setLanguage(value: unknown) {
  if (!LANGUAGES.includes(value as Language)) return
  setDisplay({ language: value as Language })
  void change((s) => { s.language = value as Language })
}
</script>

<template>
  <div v-if="loaded" class="grid gap-5" data-settings>
    <p class="text-sm text-muted-foreground">{{ t('settings.intro') }}</p>

    <div class="divide-y">
      <SettingsGroup :title="t('settings.display')" :hint="t('settings.displayHint')">
        <div class="grid grid-cols-2 gap-3">
          <div class="grid min-w-0 gap-1.5">
            <Label for="frizz-ui-language">{{ t('settings.uiLanguage') }}</Label>
            <Select :model-value="settings.language" @update:model-value="setLanguage">
              <SelectTrigger id="frizz-ui-language" class="w-full min-w-0" data-ui-language><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem v-for="l in LANGUAGES" :key="l" :value="l">{{ t(`settings.languages.${l}`) }}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div class="grid min-w-0 gap-1.5">
            <Label for="frizz-theme">{{ t('settings.theme') }}</Label>
            <!-- keyed by the language: the trigger keeps the chosen item's text, so it is drawn again in the new language -->
            <Select :key="uiLanguage(settings, 'en')" :model-value="display.theme" @update:model-value="(v) => setDisplay({ theme: v as Theme })">
              <SelectTrigger id="frizz-theme" class="w-full min-w-0" data-ui-theme><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem v-for="th in THEMES" :key="th" :value="th">
                  <BIcon :name="th === 'dark' ? 'moon-stars' : th === 'light' ? 'sun' : 'circle-half'" />{{ t(`settings.themes.${th}`) }}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </SettingsGroup>

      <SettingsGroup :title="t('settings.provider')" :hint="t('settings.providerHint')" data-section="provider">
        <ul class="divide-y overflow-hidden rounded-lg border bg-card">
          <li v-for="p in PROVIDERS" :key="p.id">
            <ProviderRow
              :provider="p" :lang="uiLanguage(settings, 'en')"
              :api-key="settings.keys[p.id] ?? ''" :model="settings.models[p.id]" :active="settings.provider === p.id"
              @use="change((s) => { s.provider = p.id })"
              @save-key="(key) => setKey(p.id, key)" @remove-key="setKey(p.id, undefined)" @set-model="(m) => setModel(p.id, m)"
            />
          </li>
        </ul>
      </SettingsGroup>

      <SettingsGroup :title="t('settings.sites')" :hint="t('settings.sitesHint')" data-section="sites">
        <ul class="divide-y overflow-hidden rounded-lg border bg-card">
          <li v-for="s in SITES" :key="s.id" class="flex items-center justify-between gap-3 px-4 py-2.5" :data-site="s.id">
            <Label :for="`site-${s.id}`" class="flex min-w-0 flex-col items-start gap-0.5">
              <span class="text-sm font-medium">{{ s.name }}</span>
              <span class="truncate text-xs font-normal text-muted-foreground">{{ s.hosts[0] }}</span>
            </Label>
            <Switch :id="`site-${s.id}`" :model-value="isSiteOn(settings, s)" :aria-label="s.name" @update:model-value="(on: boolean) => setSite(s, on)" />
          </li>
        </ul>
      </SettingsGroup>

      <SettingsGroup :title="t('settings.how')">
        <ul class="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
          <li>{{ t('settings.howPause') }}</li>
          <li>{{ t('settings.howOnce') }}</li>
          <li>{{ t('settings.howCap') }}</li>
        </ul>
      </SettingsGroup>
    </div>
  </div>
</template>
