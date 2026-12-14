<script setup lang="ts">
import { leapfrog } from 'ldrs'
import { usePreferredReducedMotion } from '@vueuse/core'
import BIcon from '@/components/BIcon.vue'

// ldrs marks JS as side-effect free, so a registration-only import can disappear from production builds.
leapfrog.register()

/**
 * The app's one "working…" mark: three dots hopping over each other (ldrs "leapfrog", a web component drawn with
 * CSS — no gif, no spinning arrow). Takes the text colour; `size` is the drawn width in the library's own unit (px).
 * Under reduced motion a still "…" glyph instead (the global 0.01ms animation rule can't reach into its shadow DOM).
 */
withDefaults(defineProps<{ size?: number }>(), { size: 18 })
const reducedMotion = usePreferredReducedMotion()
</script>

<template>
  <BIcon v-if="reducedMotion === 'reduce'" name="three-dots" class="shrink-0" data-loading-dots />
  <l-leapfrog v-else :size="size" speed="2" color="currentColor" class="shrink-0" aria-hidden="true" data-loading-dots />
</template>
