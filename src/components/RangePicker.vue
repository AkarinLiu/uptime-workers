<script setup lang="ts">
const RANGES = ['1h', '6h', '24h', '7d', '30d'] as const

const model = defineModel<string>({ default: '24h' })
</script>

<template>
  <div class="flex gap-1">
    <button
      v-for="r in RANGES"
      :key="r"
      class="cursor-pointer rounded border px-2.5 py-0.5 text-xs transition"
      :class="model === r
        ? 'border-transparent bg-brand text-white'
        : 'border-border bg-surface text-body hover:bg-surface-mute'"
      @click="model = r"
    >
      {{ r }}
    </button>
  </div>
</template>
