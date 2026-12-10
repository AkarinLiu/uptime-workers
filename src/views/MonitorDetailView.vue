<script setup lang="ts">
import { ref, onMounted } from 'vue'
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
const chartRange = ref('24h')

const headers = () => ({ Authorization: `Bearer ${token.value}` })

async function load() {
  const id = route.params.id
  try {
    const [mRes, cRes] = await Promise.all([
      fetch(`/api/monitors/${id}`, { headers: headers() }),
      fetch(`/api/checks?monitor_id=${id}&range=${chartRange.value}`, { headers: headers() }),
    ])
    monitor.value = await mRes.json()
    const cData = await cRes.json()
    checks.value = cData.checks
    uptime.value = cData.uptime_pct
  } finally { loading.value = false }
}

async function onRangeChange(range: string) {
  chartRange.value = range
  const id = route.params.id
  loading.value = true
  try {
    const cRes = await fetch(`/api/checks?monitor_id=${id}&range=${range}`, { headers: headers() })
    const cData = await cRes.json()
    checks.value = cData.checks
    uptime.value = cData.uptime_pct
  } finally { loading.value = false }
}

onMounted(load)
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
    </div>
  </div>
</template>
