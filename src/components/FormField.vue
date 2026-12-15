<script setup lang="ts">
import { Label } from '@/components/ui/label'

defineProps<{ id: string; label: string; error?: string | null; hint?: string; optional?: string }>()
</script>

<template>
  <!-- content-start: in a row of fields, a taller sibling (one with a hint) must not push this one's input down -->
  <div class="grid content-start gap-1.5">
    <Label :for="id" class="text-[0.8125rem]">
      {{ label }}
      <span v-if="optional" class="font-normal text-muted-foreground">({{ optional }})</span>
    </Label>
    <slot />
    <p v-if="error" :id="`${id}-error`" class="text-xs text-destructive" role="alert">{{ error }}</p>
    <p v-else-if="hint" class="text-xs text-muted-foreground">{{ hint }}</p>
  </div>
</template>
