<script setup lang="ts">
import { ConfigProvider } from 'reka-ui'
import { useI18n } from 'vue-i18n'
import FrizzMascot from '@/components/FrizzMascot.vue'
import SettingsView from '@/components/SettingsView.vue'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { dark } from '@/lib/display'

/** Frizz's settings page (the extension's options tab). The header stays at the top; only `main` scrolls: the page itself never does (main.css) */
const { t } = useI18n()
</script>

<template>
  <!-- scroll-body=false: the page never scrolls (main.css), so there is nothing for reka-ui to lock or pad -->
  <ConfigProvider :scroll-body="false">
    <TooltipProvider :delay-duration="300">
      <div class="flex h-dvh flex-col">
        <header class="panel-fade shrink-0 border-b">
          <div class="mx-auto flex w-full max-w-2xl items-center gap-3 px-4 py-3">
            <FrizzMascot class="-my-1 size-10 shrink-0" />
            <!-- Icon and name only, as Pomorio's: the wordmark in the brand face, the full stop in the text colour -->
            <h1 class="min-w-0 flex-1 font-brand text-2xl leading-tight font-semibold tracking-wide" data-wordmark>Frizz.</h1>
            <span class="text-sm text-muted-foreground">{{ t('settings.title') }}</span>
          </div>
        </header>
        <main class="panel-in min-h-0 flex-1 overflow-y-scroll [scrollbar-gutter:stable]" data-scroll>
          <div class="mx-auto w-full max-w-2xl p-4"><SettingsView /></div>
        </main>
      </div>
      <Toaster :theme="dark ? 'dark' : 'light'" position="bottom-center" close-button />
    </TooltipProvider>
  </ConfigProvider>
</template>
