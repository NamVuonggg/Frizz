<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { ref } from 'vue'
import { cn } from 'cn'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

/** One line of text cut with "…" when it doesn't fit; hovering it shows the whole text in a tooltip — only when it
 *  was cut (measured as the tooltip opens), so a text that fits never shows a copy of itself */
defineOptions({ inheritAttrs: false }) // data-* and other attributes go on the text, not the tooltip root (which renders nothing)
const props = withDefaults(defineProps<{ text: string; as?: string; class?: HTMLAttributes['class'] }>(), { as: 'span' })
const el = ref<{ $el: HTMLElement } | null>(null)
const open = ref<boolean>(false)

function toggle(next: boolean) {
  const node = el.value?.$el
  open.value = next && !!node && node.scrollWidth > node.clientWidth
}
</script>

<template>
  <Tooltip :open="open" @update:open="toggle">
    <TooltipTrigger ref="el" :as="props.as" v-bind="$attrs" :class="cn('truncate', props.class)">{{ text }}</TooltipTrigger>
    <TooltipContent class="wrap-anywhere">{{ text }}</TooltipContent>
  </Tooltip>
</template>
