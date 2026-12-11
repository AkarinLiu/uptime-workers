<script setup lang="ts">
import { ref, computed, watch, onBeforeUnmount } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from '../composables/i18n'
import { renderMarkdown } from '../composables/markdown'
import StatusBadge from '../components/StatusBadge.vue'
import StatusLights from '../components/StatusLights.vue'
import MonitorLights from '../components/MonitorLights.vue'
import RangePicker from '../components/RangePicker.vue'
import { formatDateTime, setSiteTimezone } from '../composables/timezone'
import { dataVersion } from '../composables/data-version'

const route = useRoute()
const { t } = useI18n()
const monitors = ref<any[]>([])
const announcements = ref<any[]>([])
const site = ref<{ name: string; description: string }>({ name: '', description: '' })
const detail = ref<any>(null)
const loading = ref(false)
const error = ref('')
const chartRange = ref('24h')
const chartLoading = ref(false)
const listRange = ref('24h')
const listRangeLoading = ref(false)
const lastUpdated = ref<string | null>(null)
const polling = ref(false)
let pollTimer: ReturnType<typeof setInterval> | null = null

// Responses are cached per range/slug in memory. Switching a range or opening
// a monitor and coming straight back then renders instantly instead of paying
// another D1 aggregation scan. Entries stay usable after the TTL: they render
// immediately while a background revalidation runs. Each entry also records the
// admin data version so a pause/rename made from the dashboard invalidates it.
const CACHE_TTL = 30_000
const listCache = new Map<string, { at: number; v: number; data: any }>()
const detailCache = new Map<string, { at: number; v: number; data: any }>()
let listAbort: AbortController | null = null
let detailAbort: AbortController | null = null

function isUp(m: any) {
  return m.last_status_code != null && m.last_status_code >= 200 && m.last_status_code < 400 && !m.last_error
}

function isHttp(m: any): boolean {
  return !m.type || m.type === 'http'
}

function failureText(m: any) {
  if (m.last_error) return m.last_error
  if (m.last_status_code != null) return `HTTP ${m.last_status_code}`
  return t('unknown')
}

function incidentTime(ts: string) {
  return formatDateTime(ts)
}

function codeClass(code: number | null) {
  if (code == null) return 'text-body opacity-50'
  if (code >= 500) return 'text-danger font-semibold'
  if (code >= 400) return 'text-warn font-semibold'
  return 'text-ok'
}

function timeAgo(ts: string) {
  if (!ts) return t('neverChecked')
  const diff = (Date.now() - new Date(ts + 'Z').getTime()) / 1000
  if (diff < 60) return t('secsAgo', { n: Math.floor(diff) })
  if (diff < 3600) return t('minsAgo', { n: Math.floor(diff / 60) })
  if (diff < 86400) return t('hoursAgo', { n: Math.floor(diff / 3600) })
  return t('daysAgo', { n: Math.floor(diff / 86400) })
}

function fmtDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds))
  if (s < 60) return `${s}s`
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (d > 0) return `${d}d ${h}h`
  if (h > 0) return `${h}h ${m}m`
  return `${m}m ${s % 60}s`
}

function elapsedText(ts: string): string {
  return fmtDuration((Date.now() - new Date(ts + 'Z').getTime()) / 1000)
}

function incidentDuration(inc: any): string {
  if (inc.resolved_at) {
    if (inc.duration_seconds != null) return fmtDuration(inc.duration_seconds)
    return fmtDuration((new Date(inc.resolved_at + 'Z').getTime() - new Date(inc.created_at + 'Z').getTime()) / 1000)
  }
  return `${elapsedText(inc.created_at)} (${t('ongoing')})`
}

const activeIncident = computed(() =>
  (detail.value?.incidents ?? []).find((i: any) => !i.resolved_at) ?? null
)

async function load(slug: string | undefined) {
  error.value = ''
  const cached = slug
    ? detailCache.has(`${slug}|${chartRange.value}`)
    : listCache.has(listRange.value)
  loading.value = !cached
  try {
    if (slug) {
      await loadDetail(slug)
    } else {
      await loadList()
    }
  } catch (e: any) {
    if (e?.name !== 'AbortError') error.value = e.message
  } finally {
    loading.value = false
  }
}

function applyList(data: any) {
  monitors.value = data.monitors || data
  announcements.value = data.announcements || []
  if (data.site) site.value = data.site
  setSiteTimezone(data.site?.timezone)
  document.title = site.value.name || t('status')
  lastUpdated.value = data.updated_at || new Date().toISOString()
}

function applyDetail(data: any) {
  detail.value = data
  if (data.site) site.value = data.site
  setSiteTimezone(data.site?.timezone)
  document.title = data.site?.name ? `${data.name} · ${data.site.name}` : data.name
  lastUpdated.value = data.updated_at || new Date().toISOString()
}

async function loadList(force = false) {
  const range = listRange.value
  // A newer load always wins: drop any in-flight request even when this call
  // is served from cache, so a slow older response cannot overwrite it later.
  listAbort?.abort()
  listAbort = null
  const cached = listCache.get(range)
  if (cached) {
    applyList(cached.data)
    listRangeLoading.value = false
    if (!force && cached.v === dataVersion.value && Date.now() - cached.at < CACHE_TTL) return
  }

  const ac = new AbortController()
  listAbort = ac
  listRangeLoading.value = true
  try {
    const res = await fetch(`/api/status/?range=${range}`, { signal: ac.signal })
    const data = await res.json()
    if (ac.signal.aborted) return
    if (!res.ok) throw new Error(data.error || t('error'))
    listCache.set(range, { at: Date.now(), v: dataVersion.value, data })
    applyList(data)
  } catch (e: any) {
    if (e?.name !== 'AbortError') throw e
  } finally {
    if (listAbort === ac) {
      listAbort = null
      listRangeLoading.value = false
    }
  }
}

async function loadDetail(slug: string, force = false) {
  const range = chartRange.value
  const key = `${slug}|${range}`
  // Same as the list: a cached render still cancels whatever range is still
  // in flight for this monitor.
  detailAbort?.abort()
  detailAbort = null
  const cached = detailCache.get(key)
  if (cached) {
    applyDetail(cached.data)
    chartLoading.value = false
    if (!force && cached.v === dataVersion.value && Date.now() - cached.at < CACHE_TTL) return
  } else {
    chartLoading.value = true
  }

  const ac = new AbortController()
  detailAbort = ac
  try {
    const res = await fetch(`/api/status/${slug}?range=${range}`, { signal: ac.signal })
    const data = await res.json()
    if (ac.signal.aborted) return
    if (!res.ok) {
      error.value = data.error || t('error')
      return
    }
    detailCache.set(key, { at: Date.now(), v: dataVersion.value, data })
    applyDetail(data)
  } catch (e: any) {
    if (e?.name !== 'AbortError') throw e
  } finally {
    if (detailAbort === ac) {
      detailAbort = null
      chartLoading.value = false
    }
  }
}

async function poll() {
  if (polling.value) return
  polling.value = true
  try {
    const slug = route.params.slug as string | undefined
    if (slug) {
      await loadDetail(slug, true)
    } else {
      await loadList(true)
    }
  } catch { /* silent on poll errors */ }
  finally { polling.value = false }
}

function startPolling() {
  stopPolling()
  // ponytail: 60s refresh — a 24h raw chart poll scans ~1440 D1 rows, so keep the rate low
  pollTimer = setInterval(poll, 60_000)
}

function stopPolling() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null }
}

function onRangeChange(range: string) {
  chartRange.value = range
  const slug = route.params.slug as string | undefined
  if (slug) loadDetail(slug).catch((e) => { error.value = e.message })
}

watch(() => route.params.slug, (slug) => {
  stopPolling()
  detailAbort?.abort()
  detail.value = null
  error.value = ''
  load(slug as string | undefined)
  startPolling()
}, { immediate: true })

watch(listRange, () => {
  if (route.params.slug) return
  loadList().catch((e) => { error.value = e.message })
})

onBeforeUnmount(() => {
  stopPolling()
  listAbort?.abort()
  detailAbort?.abort()
})
</script>

<template>
  <div class="page">
    <template v-if="!route.params.slug">
      <div class="mb-4">
        <h1 class="text-2xl font-bold text-heading">{{ site.name || t('status') }}</h1>
        <p v-if="site.description" class="mt-1 text-sm text-body">{{ site.description }}</p>
      </div>

      <div v-if="announcements.length" class="mb-4 flex flex-col gap-2">
        <div
          v-for="a in announcements"
          :key="a.id"
          class="flex flex-col gap-1 rounded-r border-l-4 border-brand bg-surface px-3 py-2 text-sm"
        >
          <strong class="text-heading">{{ a.title }}</strong>
          <span v-if="a.content" class="markdown block text-xs opacity-80" v-html="renderMarkdown(a.content)"></span>
        </div>
      </div>

      <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
        <RangePicker v-model="listRange" />
      </div>

      <div v-if="loading && monitors.length === 0" class="flex flex-col gap-3">
        <div v-for="i in 3" :key="i" class="h-16 animate-pulse rounded-lg bg-surface"></div>
      </div>
      <div v-else-if="error" class="text-sm text-danger">{{ error }}</div>
      <TransitionGroup
        v-else
        tag="div"
        class="flex flex-col gap-3 transition-opacity"
        :class="listRangeLoading ? 'opacity-50' : ''"
        enter-from-class="translate-y-2 opacity-0"
        enter-active-class="transition duration-300 ease-out"
        move-class="transition-transform duration-300"
      >
        <div
          v-for="m in monitors"
          :key="m.id"
          class="card transition hover:border-border hover:shadow-md"
        >
          <div class="mb-1 flex flex-wrap items-center gap-2">
            <StatusBadge v-if="m.enabled !== 0" :is-up="isUp(m)" />
            <span v-else class="badge-paused">{{ t('paused') }}</span>
            <strong class="text-heading">{{ m.name }}</strong>
            <span class="badge">{{ t(m.type || 'http') }}</span>
          </div>
          <div class="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-body">
            <a v-if="isHttp(m)" :href="m.url" target="_blank" class="break-all text-body hover:underline">{{ m.url }}</a>
            <span v-else class="font-mono">tcp://{{ m.url }}</span>
            <span v-if="m.enabled !== 0">{{ isUp(m) ? `${m.last_response_time_ms}ms` : failureText(m) }}</span>
            <span v-if="m.enabled !== 0 && !isUp(m) && m.incident_started_at" class="font-medium text-danger">
              {{ t('outageFor') }} {{ elapsedText(m.incident_started_at) }}
            </span>
            <span>{{ t('checked') }} {{ timeAgo(m.last_checked_at) }}</span>
          </div>
          <MonitorLights class="mb-2" :lights="m.lights ?? []" :range="listRange" />
          <router-link :to="`/status/${m.slug}`" class="text-sm text-brand hover:underline">{{ t('details') }}</router-link>
        </div>
      </TransitionGroup>
      <div v-if="lastUpdated" :key="lastUpdated" class="mt-4 text-center text-xs text-body opacity-50">
        {{ t('lastUpdated') }}: {{ formatDateTime(lastUpdated) }}
      </div>
    </template>

    <template v-else>
      <div v-if="loading" class="text-sm text-body">{{ t('loading') }}</div>
      <div v-else-if="error" class="text-sm text-danger">{{ error }}</div>
      <div v-else-if="detail">
        <h1 class="mb-2 text-2xl font-bold text-heading">{{ detail.name }}</h1>
        <div class="mb-2 flex flex-wrap items-center gap-2">
          <template v-if="detail.enabled === 0">
            <span class="badge-paused">{{ t('paused') }}</span>
            <span class="text-sm text-body opacity-70">{{ t('checked') }} {{ timeAgo(detail.last_checked_at) }}</span>
          </template>
          <template v-else>
            <StatusBadge :is-up="isUp(detail)" />
            <span class="break-all text-lg font-bold text-heading">
              {{ isUp(detail) ? `${detail.last_status_code} - ${detail.last_response_time_ms}ms` : failureText(detail) }}
            </span>
            <span v-if="!isUp(detail) && activeIncident" class="text-sm font-medium text-danger">
              {{ t('outageFor') }} {{ incidentDuration(activeIncident) }}
            </span>
          </template>
        </div>

        <StatusLights
          v-model="chartRange"
          :checks="detail.recent_checks ?? []"
          :uptime-pct="detail.uptime_pct"
          @range-change="onRangeChange"
        />
        <div v-if="chartLoading" class="py-4 text-center text-sm text-body">{{ t('loading') }}</div>

        <section class="mt-6">
          <h2 class="mb-2 flex items-center gap-2 text-base font-semibold text-heading">
            {{ t('incidentLog') }}
            <span class="rounded bg-danger/10 px-1.5 py-0.5 text-[0.65rem] font-semibold text-danger">{{ t('permanent') }}</span>
          </h2>
          <div v-if="!detail.incidents?.length" class="py-2 text-sm text-body opacity-70">{{ t('noIncidents') }}</div>
          <div v-else class="overflow-x-auto">
            <table class="w-full border-collapse text-sm">
              <thead>
                <tr class="text-body">
                  <th class="border-b border-border px-2 py-1.5 text-left font-semibold opacity-70">{{ t('time') }}</th>
                  <th class="border-b border-border px-2 py-1.5 text-left font-semibold opacity-70">{{ t('statusCode') }}</th>
                  <th class="border-b border-border px-2 py-1.5 text-left font-semibold opacity-70">{{ t('errorDetail') }}</th>
                  <th class="border-b border-border px-2 py-1.5 text-left font-semibold opacity-70">{{ t('duration') }}</th>
                  <th class="border-b border-border px-2 py-1.5 text-left font-semibold opacity-70">{{ t('response') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="inc in detail.incidents" :key="inc.id">
                  <td class="border-b border-border px-2 py-2 align-top font-mono text-xs">{{ incidentTime(inc.created_at) }}</td>
                  <td class="border-b border-border px-2 py-2 align-top font-mono" :class="codeClass(inc.status_code)">{{ inc.status_code ?? '—' }}</td>
                  <td class="border-b border-border px-2 py-2 align-top text-danger break-words">{{ inc.error || '—' }}</td>
                  <td class="border-b border-border px-2 py-2 align-top font-mono" :class="inc.resolved_at ? '' : 'text-danger'">{{ incidentDuration(inc) }}</td>
                  <td class="border-b border-border px-2 py-2 align-top font-mono">{{ inc.response_time_ms != null ? `${inc.response_time_ms}ms` : '—' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <div v-if="lastUpdated" :key="lastUpdated" class="mt-4 text-center text-xs text-body opacity-50">
          {{ t('lastUpdated') }}: {{ formatDateTime(lastUpdated) }}
        </div>
        <router-link to="/status" class="mt-4 inline-block text-sm text-brand hover:underline">{{ t('allStatus') }}</router-link>
      </div>
    </template>
  </div>
</template>
