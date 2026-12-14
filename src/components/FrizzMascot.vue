<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useDocumentVisibility, usePreferredReducedMotion } from '@vueuse/core'
import { CLIPS, nextClip, type ClipName } from '@/lib/mascot'

/**
 * Frizz, playing one clip after another at random; a change of `cheer` (a successful test) makes him cheer next. The swap
 * happens when a clip's length is up, on the shared resting face, so it cannot be seen; the next clip is fetched while
 * the current plays. Still under reduced motion; while the panel is hidden the clock stops. One timer per clip.
 */
const props = defineProps<{ cheer?: number }>()
// public/mascot: also served to the content script (web_accessible_resources), so the files live in one place
const still = '/mascot/still.webp'
const URLS: Record<ClipName, string> = { blink: '/mascot/blink.webp', look: '/mascot/look.webp', curious: '/mascot/curious.webp', happy: '/mascot/happy.webp' }
const reducedMotion = usePreferredReducedMotion()
const visibility = useDocumentVisibility()
const moving = computed<boolean>(() => reducedMotion.value !== 'reduce' && visibility.value !== 'hidden')
const current = ref<ClipName>('blink')
let timer: number | undefined

function queue(upcoming: ClipName = nextClip(current.value)) {
  window.clearTimeout(timer)
  if (!moving.value) return
  new Image().src = URLS[upcoming] // into the cache, so it starts at once
  timer = window.setTimeout(() => {
    current.value = upcoming
    queue()
  }, CLIPS[current.value])
}

onMounted(() => queue())
onBeforeUnmount(() => window.clearTimeout(timer))
watch(moving, () => queue())
watch(() => props.cheer, () => {
  if (!moving.value || current.value === 'happy') return
  current.value = 'happy'
  queue()
})
</script>

<template>
  <img :src="moving ? URLS[current] : still" alt="" draggable="false" decoding="async" :data-clip="moving ? current : 'still'" />
</template>
