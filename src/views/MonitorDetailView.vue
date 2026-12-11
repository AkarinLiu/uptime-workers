<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuth } from '../composables/auth'
import { useI18n } from '../composables/i18n'
import { regionKey } from '../composables/regions'
import StatusBadge from '../components/StatusBadge.vue'
import UptimeChart from '../components/UptimeChart.vue'

const route = useRoute()
const router = useRouter()
const { token } = useAuth()
const { t } = useI18n()
const monitor = ref<any>(null)
const checks = ref<any[]>([])
const uptime = ref<number | null>(null)
const loading = ref(true)
const chartLoading = ref(false)
const chartRange = ref('24h')

const headers = () => ({ Authorization: `Bearer ${token.value}` })

// Switching ranges used to blank the whole page and refetch from D1. Cache the
// per-range response instead so flipping back and forth is instant, and keep
// the header on screen while a new range loads.
const CACHE_TTL = 30_000
const checksCache = new Map<string, { at: number; checks: any[]; uptime: number | null }>()
let checksAbort: AbortController | null = null

async function loadChecks(range: string, force = false) {
  const id = route.params.id as string
  const key = `${id}|${range}`
  // A range clicked later always wins over a slower response still in flight.
  checksAbort?.abort()
  checksAbort = null

  const cached = checksCache.get(key)
  if (cached) {
    checks.value = cached.checks
    uptime.value = cached.uptime
    chartLoading.value = false
    if (!force && Date.now() - cached.at < CACHE_TTL) return
  } else {
    chartLoading.value = true
  }

  const ac = new AbortController()
  checksAbort = ac
  try {
    const res = await fetch(`/api/checks?monitor_id=${id}&range=${range}`, { headers: headers(), signal: ac.signal })
    const data = await res.json()
    if (ac.signal.aborted) return
    checks.value = data.checks
    uptime.value = data.uptime_pct
    checksCache.set(key, { at: Date.now(), checks: data.checks, uptime: data.uptime_pct })
  } catch (e: any) {
    if (e?.name !== 'AbortError') throw e
  } finally {
    if (checksAbort === ac) {
      checksAbort = null
      chartLoading.value = false
    }
  }
}

async function load() {
  const id = route.params.id
  try {
    const mRes = await fetch(`/api/monitors/${id}`, { headers: headers() })
    monitor.value = await mRes.json()
    await loadChecks(chartRange.value)
  } finally { loading.value = false }
}

function onRangeChange(range: string) {
  chartRange.value = range
  loadChecks(range).catch(() => { /* keep the previous chart on failure */ })
}

onMounted(load)

onBeforeUnmount(() => checksAbort?.abort())
</script>

<template>
  <div class="page">
    <button class="btn btn-sm mb-4" @click="router.push('/admin')">{{ t('back') }}</button>

    <div v-if="loading" class="text-sm text-body">{{ t('loading') }}</div>
    <div v-else-if="monitor">
      <h1 class="mb-2 text-2xl font-bold text-heading">{{ monitor.name }}</h1>
      <div class="mb-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <span class="badge">{{ t(monitor.type || 'http') }}</span>
        <span v-if="!monitor.enabled" class="badge-paused">{{ t('paused') }}</span>
        <span v-if="monitor.region" class="badge">{{ t(regionKey(monitor.region)) }}</span>
        <a
          v-if="!monitor.type || monitor.type === 'http'"
          :href="monitor.url"
          target="_blank"
          class="break-all text-body hover:underline"
        >{{ monitor.url }}</a>
        <span v-else class="font-mono">tcp://{{ monitor.url }}</span>
        <span>{{ t('interval') }}: {{ monitor.interval_seconds }}s</span>
        <span>{{ t('retention') }}: {{ monitor.retention_days }}d</span>
        <StatusBadge
          :is-up="monitor.last_status_code != null && monitor.last_status_code >= 200 && monitor.last_status_code < 400 && !monitor.last_error"
          :show-text="true"
        />
      </div>
      <UptimeChart
        v-model="chartRange"
        :checks="checks"
        :uptime-pct="uptime"
        @range-change="onRangeChange"
      />
      <div v-if="chartLoading" class="py-2 text-center text-sm text-body">{{ t('loading') }}</div>
    </div>
  </div>
</template>
