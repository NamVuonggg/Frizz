<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { WatchStatus } from '@/lib/settings'

/** The status line at the top of the side panel: "Watching" with a live green dot while Frizz is looking at prompts (the same
 *  green dot the toolbar icon wears), otherwise why it is not: no provider yet, or every site switched off. */
defineProps<{ status: WatchStatus }>()
const { t } = useI18n()
</script>

<template>
  <div class="flex items-center gap-3 rounded-lg border bg-card px-4 py-3" role="status" :data-watch="status">
    <span class="relative flex size-2.5 shrink-0" aria-hidden="true">
      <span v-if="status === 'watching'" class="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-60 motion-reduce:animate-none" />
      <span class="relative inline-flex size-2.5 rounded-full" :class="status === 'watching' ? 'bg-primary' : 'bg-muted-foreground/40'" />
    </span>
    <div class="grid min-w-0 gap-0.5">
      <span class="text-sm font-medium" data-watch-title>{{ t(`settings.status.${status}`) }}</span>
      <span class="text-xs text-muted-foreground">{{ t(`settings.status.${status}Hint`) }}</span>
    </div>
  </div>
</template>
