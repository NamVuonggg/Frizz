<script setup lang="ts">
// Bootstrap Icons wrapper — `name` is the icon name without the `bi-` prefix
// (see https://icons.getbootstrap.com). Sized by font-size, so use `text-*` classes.
defineProps<{ name: string }>()
</script>

<template>
  <i :class="['bi', `bi-${name}`]" aria-hidden="true" />
</template>
