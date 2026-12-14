<script lang="ts" setup>
import type { ToasterProps } from 'vue-sonner'

import BIcon from '@/components/BIcon.vue'
import LoadingDots from '@/components/LoadingDots.vue'
import { reactiveOmit } from '@vueuse/core'
import { cn } from 'cn'
import { Toaster as Sonner } from 'vue-sonner'

const props = defineProps<ToasterProps>()
const delegatedProps = reactiveOmit(props, 'class', 'toastOptions')
</script>

<template>
  <Sonner
    :class="cn('toaster group', props.class)"
    :style="{
      '--normal-bg': 'var(--popover)',
      '--normal-text': 'var(--popover-foreground)',
      '--normal-border': 'var(--border)',
      '--border-radius': 'var(--radius)',
      '--gray2': 'hsl(var(--popover) / 0.9)',
      '--gray3': 'var(--border)',
      '--gray4': 'var(--border)',
      '--gray5': 'var(--border)',
      '--gray12': 'var(--popover-foreground)',
      // Every toast is one solid surface (the popover colour, never a tint): the type shows in the icon alone (main.css)
      '--success-bg': 'var(--popover)',
      '--success-border': 'var(--border)',
      '--success-text': 'var(--popover-foreground)',
      '--error-bg': 'var(--popover)',
      '--error-border': 'var(--border)',
      '--error-text': 'var(--popover-foreground)',
      '--warning-bg': 'var(--popover)',
      '--warning-border': 'var(--border)',
      '--warning-text': 'var(--popover-foreground)',
      '--info-bg': 'var(--popover)',
      '--info-border': 'var(--border)',
      '--info-text': 'var(--popover-foreground)',
    }"
    :toast-options="props.toastOptions ?? {
      classes: {
        toast: 'rounded-2xl',
      },
    }"
    v-bind="delegatedProps"
  >
    <template #success-icon>
      <BIcon name="check-circle" class="size-4" />
    </template>
    <template #info-icon>
      <BIcon name="info-circle" class="size-4" />
    </template>
    <template #warning-icon>
      <BIcon name="exclamation-triangle" class="size-4" />
    </template>
    <template #error-icon>
      <BIcon name="x-octagon" class="size-4" />
    </template>
    <template #loading-icon>
      <div>
        <LoadingDots :size="16" />
      </div>
    </template>
    <template #close-icon>
      <BIcon name="x-lg" class="size-3 text-[0.625rem]" />
    </template>
  </Sonner>
</template>
