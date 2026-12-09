<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from '../composables/i18n'

const RANGES = ['1h', '6h', '24h', '7d', '30d'] as const

// Cap the number of rendered lights so a raw 24h range (up to 1440 checks)
// still reads as an indicator strip instead of a wall of pixels.
const MAX_LIGHTS = 60

interface CheckRow {
  created_at: string
  response_time_ms: number | null
  status_code: number | null
  error: string | null
  // Present only on aggregated (bucketed) rows from the status API.
  failures?: number
  warns?: number
}

type Level = 'up' | 'warn' | 'down' | 'none'

interface Light {
  level: Level
  from: string
  to: string
  count: number
  failed: number
  codes: string
  error: string | null
}

const props = defineProps<{
  checks: CheckRow[]
  uptimePct: number | null
}>()

const emit = defineEmits<{
  'range-change': [range: string]
}>()

const selectedRange = defineModel<string>({ default: '24h' })
const { t } = useI18n()

const LEVEL_RANK: Record<Level, number> = { none: 0, up: 1, warn: 2, down: 3 }

const LEVEL_CLASS: Record<Level, string> = {
  up: 'bg-ok',
  warn: 'bg-warn',
  down: 'bg-danger',
  none: 'bg-gray-400',
}

function levelOf(c: CheckRow): Level {
  // Aggregated buckets expose counts: any failure in the window tops it red.
  if (c.failures != null && c.failures > 0) return 'down'
  if (c.warns != null && c.warns > 0) return 'warn'
  if (c.error) return 'down'
  if (c.status_code == null) return 'none'
  if (c.status_code >= 500) return 'down'
  if (c.status_code >= 400) return 'warn'
  return 'up'
}

const lights = computed<Light[]>(() => {
  const checks = props.checks
  if (!checks.length) return []
  const slotCount = Math.min(checks.length, MAX_LIGHTS)
  const size = checks.length / slotCount
  const out: Light[] = []
  for (let s = 0; s < slotCount; s++) {
    const start = Math.floor(s * size)
    const end = s === slotCount - 1 ? checks.length : Math.floor((s + 1) * size)
    const slice = checks.slice(start, end)
    const first = slice[0]
    const last = slice[slice.length - 1]
    if (!first || !last) continue
    let level: Level = 'none'
    let error: string | null = null
    let failed = 0
    const codes = new Set<number>()
    for (const c of slice) {
      const l = levelOf(c)
      if (LEVEL_RANK[l] > LEVEL_RANK[level]) level = l
      if (c.status_code != null) codes.add(c.status_code)
      if (c.error && !error) error = c.error
      if (c.failures != null) failed += c.failures
      else if (l === 'down') failed += 1
    }
    out.push({
      level,
      from: first.created_at,
      to: last.created_at,
      count: slice.length,
      failed,
      codes: codes.size ? [...codes].join(', ') : '—',
      error,
    })
  }
  return out
})

function formatTime(ts: string): string {
  return new Date(ts + 'Z').toLocaleString()
}

function lightTitle(l: Light): string {
  const span = l.from === l.to ? formatTime(l.from) : `${formatTime(l.from)} – ${formatTime(l.to)}`
  const detail = l.error ? `Error: ${l.error}` : `${t('statusCode')}: ${l.codes}`
  const count = l.count > 1 ? ` · ${l.count} ${t('checks')}` : ''
  const failed = l.failed > 0 ? ` · ${l.failed} ${t('down')}` : ''
  return `${span} · ${detail}${count}${failed}`
}

function selectRange(r: string) {
  selectedRange.value = r
  emit('range-change', r)
}
</script>

<template>
  <div class="mb-4">
    <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div class="flex gap-1">
        <button
          v-for="r in RANGES"
          :key="r"
          class="cursor-pointer rounded border px-2.5 py-0.5 text-xs transition"
          :class="selectedRange === r
            ? 'border-transparent bg-brand text-white'
            : 'border-border bg-surface text-body hover:bg-surface-mute'"
          @click="selectRange(r)"
        >
          {{ r }}
        </button>
      </div>
      <span v-if="uptimePct != null" class="text-xs text-body">
        {{ t('uptimeOverall') }}: <strong class="text-heading">{{ uptimePct }}%</strong>
      </span>
    </div>

    <div
      v-if="lights.length"
      class="flex h-8 items-stretch gap-0.5 rounded-md border border-border bg-surface p-1"
      role="list"
    >
      <span
        v-for="(l, i) in lights"
        :key="i"
        class="min-w-0.5 flex-1 rounded-sm transition hover:scale-y-105 hover:brightness-110"
        :class="LEVEL_CLASS[l.level]"
        role="listitem"
        :title="lightTitle(l)"
      ></span>
    </div>
    <div v-else class="py-8 text-center text-sm text-body">{{ t('noData') }}</div>

    <div class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-body opacity-80">
      <span class="inline-flex items-center gap-1.5"><i class="inline-block h-2.5 w-2.5 rounded-sm bg-ok"></i>{{ t('up') }}</span>
      <span class="inline-flex items-center gap-1.5"><i class="inline-block h-2.5 w-2.5 rounded-sm bg-warn"></i>{{ t('degraded') }}</span>
      <span class="inline-flex items-center gap-1.5"><i class="inline-block h-2.5 w-2.5 rounded-sm bg-danger"></i>{{ t('down') }}</span>
      <span class="inline-flex items-center gap-1.5"><i class="inline-block h-2.5 w-2.5 rounded-sm bg-gray-400"></i>{{ t('unknown') }}</span>
    </div>
  </div>
</template>
