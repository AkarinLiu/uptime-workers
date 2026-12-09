<script setup lang="ts">
defineProps<{ isUp: boolean; showText?: boolean }>()
</script>

<template>
  <span
    class="inline-flex items-center gap-1.5 text-xs font-semibold"
    :class="isUp ? 'text-ok' : 'text-danger'"
  >
    <span class="relative flex h-2.5 w-2.5">
      <span
        class="absolute inline-flex h-full w-full rounded-full opacity-60"
        :class="isUp ? 'animate-ping bg-ok' : 'animate-pulse bg-danger'"
      ></span>
      <span
        class="relative inline-flex h-2.5 w-2.5 rounded-full"
        :class="isUp ? 'bg-ok' : 'bg-danger'"
      ></span>
    </span>
    <span v-if="showText">{{ isUp ? 'Up' : 'Down' }}</span>
  </span>
</template>
