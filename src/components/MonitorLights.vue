<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from '../composables/i18n'
import LightStrip from './LightStrip.vue'
import type { LightLevel, StripLight } from './strip-light'

interface Bucket {
  from_at: string
  to_at: string
  status_code: number | null
  response_time_ms: number | null
  error: string | null
  failures: number
  warns: number
  n: number
}

const props = defineProps<{
  lights: Bucket[]
  range: string
}>()

const { t } = useI18n()

function levelOf(l: Bucket): LightLevel {
  if (l.failures > 0) return 'down'
  if (l.warns > 0) return 'warn'
  if (l.n > 0) return 'up'
  return 'none'
}

const strip = computed<StripLight[]>(() => props.lights.map((l) => ({
  level: levelOf(l),
  from: l.from_at,
  to: l.to_at,
  count: l.n,
  failed: l.failures,
  detail: l.error ? `Error: ${l.error}` : `${t('statusCode')}: ${l.status_code ?? '—'}`,
})))
</script>

<template>
  <LightStrip :lights="strip" :range="range" />
</template>
