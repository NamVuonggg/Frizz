<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import BIcon from '@/components/BIcon.vue'
import SettingsGroup from '@/components/SettingsGroup.vue'
import { Button } from '@/components/ui/button'
import { DIAG_KEY, type DiagEvent } from '@/lib/diag'
import { siteById } from '@/lib/sites'

/** What Frizz did since the browser started, newest first (lib/diag.ts): the answer to "why did nothing show up?" */
const { t } = useI18n()
const events = ref<DiagEvent[]>([])
const shown = computed(() => [...events.value].reverse())
const BAD = new Set(['error', 'invalid', 'insertFailed', 'unconfigured', 'off'])

const siteName = (host: string) => siteById(host)?.name ?? (host === 'settings' ? t('settings.title') : host)
const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })

async function read() {
  const stored = await chrome.storage.session.get(DIAG_KEY)
  events.value = Array.isArray(stored[DIAG_KEY]) ? stored[DIAG_KEY] as DiagEvent[] : []
}
function onChanged(changes: Record<string, chrome.storage.StorageChange>, area: string) {
  if (area === 'session' && changes[DIAG_KEY]) events.value = Array.isArray(changes[DIAG_KEY].newValue) ? changes[DIAG_KEY].newValue as DiagEvent[] : []
}
async function clear() {
  await chrome.storage.session.remove(DIAG_KEY)
  events.value = []
}
onMounted(() => { void read(); chrome.storage.onChanged.addListener(onChanged) })
onBeforeUnmount(() => chrome.storage.onChanged.removeListener(onChanged))
</script>

<template>
  <SettingsGroup :title="t('settings.activity')" :hint="t('settings.activityHint')" data-section="activity">
    <p v-if="!shown.length" class="text-sm text-muted-foreground" data-activity-empty>{{ t('settings.activityEmpty') }}</p>
    <template v-else>
      <ul class="max-h-72 divide-y overflow-y-auto rounded-lg border bg-card text-xs" data-activity>
        <li v-for="(e, i) in shown" :key="`${e.at}-${i}`" class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 px-3 py-2" :data-step="e.step">
          <span class="text-muted-foreground tabular-nums">{{ clock(e.at) }}</span>
          <span class="min-w-0">
            <span class="font-medium" :class="BAD.has(e.step) ? 'text-destructive' : ''">{{ t(`settings.steps.${e.step}`) }}</span>
            <span class="text-muted-foreground"> · {{ siteName(e.host) }}</span>
            <span v-if="e.detail" class="block break-words text-muted-foreground">{{ e.detail }}</span>
          </span>
        </li>
      </ul>
      <Button variant="outline" size="sm" class="justify-self-start" data-activity-clear @click="clear"><BIcon name="trash3" />{{ t('settings.activityClear') }}</Button>
    </template>
  </SettingsGroup>
</template>
