<script setup lang="ts">
import { computed } from 'vue'
import anthropic from '@/assets/ai/anthropic.webp'
import custom from '@/assets/ai/custom.webp'
import deepseek from '@/assets/ai/deepseek.webp'
import gemini from '@/assets/ai/gemini.webp'
import glm from '@/assets/ai/glm.png'
import openaiBlack from '@/assets/ai/openai-black.webp'
import openaiWhite from '@/assets/ai/openai-white.webp'
import qwen from '@/assets/ai/qwen.png'
import xaiBlack from '@/assets/ai/xai-black.webp'
import xaiWhite from '@/assets/ai/xai-white.webp'

/** An AI platform's logo, the same pictures as Pomorio's Settings → AI (square, sized by `class`, 1em by default); black marks
 *  (OpenAI, xAI) switch to their white twin in dark mode. */
const LOGOS: Record<string, { logo: string; dark?: string }> = {
  anthropic: { logo: anthropic },
  openai: { logo: openaiBlack, dark: openaiWhite },
  gemini: { logo: gemini },
  xai: { logo: xaiBlack, dark: xaiWhite },
  deepseek: { logo: deepseek },
  glm: { logo: glm },
  qwen: { logo: qwen },
  custom: { logo: custom },
}
const props = defineProps<{ provider: string }>()
const ui = computed(() => LOGOS[props.provider])
</script>

<template>
  <span v-if="ui" class="inline-flex size-[1em] shrink-0" :data-ai-provider-icon="provider" aria-hidden="true">
    <img :src="ui.logo" alt="" class="size-full object-contain" :class="ui.dark ? 'dark:hidden' : ''" draggable="false" />
    <img v-if="ui.dark" :src="ui.dark" alt="" class="hidden size-full object-contain dark:block" draggable="false" />
  </span>
</template>
