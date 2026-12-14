<script setup lang="ts">
// One block inside a settings page: title + optional hint, then its controls.
// `inline` puts a single control (e.g. a switch) on the right of the text.
defineProps<{ title: string; hint?: string; inline?: boolean; labelFor?: string }>()
</script>

<template>
  <!-- Inline: the control beside the text, dropping under it when the text would get squeezed (narrow phones) -->
  <section class="py-5 first:pt-0 last:pb-0" :class="inline ? 'flex flex-wrap items-center justify-between gap-x-6 gap-y-3' : 'grid gap-3'">
    <div class="grid gap-0.5" :class="{ 'min-w-[min(12rem,100%)] flex-1': inline }">
      <component :is="labelFor ? 'label' : 'h3'" :for="labelFor" class="text-sm font-medium">{{ title }}</component>
      <p v-if="hint" class="text-xs text-muted-foreground">{{ hint }}</p>
    </div>
    <slot />
  </section>
</template>
