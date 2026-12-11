<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useAuth } from '../composables/auth'
import { useI18n } from '../composables/i18n'
import { bumpDataVersion } from '../composables/data-version'
import { regionKey } from '../composables/regions'
import { TIMEZONES } from '../composables/timezone'
import { renderMarkdown } from '../composables/markdown'
import StatusBadge from '../components/StatusBadge.vue'
import MonitorForm from '../components/MonitorForm.vue'

const router = useRouter()
const { token } = useAuth()
const { t } = useI18n()
const monitors = ref<any[]>([])
const announcements = ref<any[]>([])
const users = ref<any[]>([])
const logStats = ref<any[]>([])
const loading = ref(true)
const showForm = ref(false)
const editMonitor = ref<any>(null)
const showAnnForm = ref(false)
const editAnn = ref<any>(null)
const annTitle = ref('')
const annContent = ref('')
const showUserForm = ref(false)
const newUsername = ref('')
const newPassword = ref('')
const changingPwUserId = ref<number | null>(null)
const changingPwValue = ref('')
const settingsSiteName = ref('')
const settingsSiteDescription = ref('')
const settingsWebhookUrl = ref('')
const settingsInterval = ref(60)
const settingsRetention = ref(30)
const settingsTimezone = ref('UTC')
const settingsSaving = ref(false)
const testWebhookSending = ref(false)
const testWebhookMsg = ref('')

function isUp(m: any) {
  return m.last_status_code != null && m.last_status_code >= 200 && m.last_status_code < 400 && !m.last_error
}

function monitorUrl(m: any): string {
  if (m.type === 'tcp') return `tcp://${m.url}`
  return m.url
}

function isHttp(m: any): boolean {
  return !m.type || m.type === 'http'
}

function timeAgo(ts: string) {
  if (!ts) return t('neverChecked')
  const diff = (Date.now() - new Date(ts + 'Z').getTime()) / 1000
  if (diff < 60) return t('secsAgo', { n: Math.floor(diff) })
  if (diff < 3600) return t('minsAgo', { n: Math.floor(diff / 60) })
  if (diff < 86400) return t('hoursAgo', { n: Math.floor(diff / 3600) })
  return t('daysAgo', { n: Math.floor(diff / 86400) })
}

const headers = () => ({ Authorization: `Bearer ${token.value}` })

async function loadMonitors() {
  try {
    const res = await fetch('/api/monitors', { headers: headers() })
    monitors.value = await res.json()
  } finally { loading.value = false }
}

async function loadAnnouncements() {
  const res = await fetch('/api/announcements', { headers: headers() })
  announcements.value = await res.json()
}

async function loadUsers() {
  const res = await fetch('/api/users', { headers: headers() })
  if (res.ok) users.value = await res.json()
}

async function loadLogStats() {
  const res = await fetch('/api/checks/stats', { headers: headers() })
  if (res.ok) logStats.value = await res.json()
}

async function loadSettings() {
  const res = await fetch('/api/settings', { headers: headers() })
  if (res.ok) {
    const s = await res.json()
    settingsSiteName.value = s.site_name ?? ''
    settingsSiteDescription.value = s.site_description ?? ''
    settingsWebhookUrl.value = s.webhook_url
    settingsInterval.value = s.interval_seconds
    settingsRetention.value = s.retention_days
    settingsTimezone.value = s.timezone ?? 'UTC'
  }
}

async function saveSettings() {
  settingsSaving.value = true
  try {
    await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...headers() },
      body: JSON.stringify({
        site_name: settingsSiteName.value,
        site_description: settingsSiteDescription.value,
        webhook_url: settingsWebhookUrl.value,
        interval_seconds: settingsInterval.value,
        retention_days: settingsRetention.value,
        timezone: settingsTimezone.value,
      }),
    })
    bumpDataVersion()
  } finally { settingsSaving.value = false }
}

async function testWebhook() {
  testWebhookSending.value = true
  testWebhookMsg.value = ''
  try {
    const res = await fetch('/api/settings/test-webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers() },
      body: JSON.stringify({ webhook_url: settingsWebhookUrl.value }),
    })
    const data = await res.json()
    testWebhookMsg.value = data.success ? t('testWebhookSuccess') : (data.error || t('testWebhookFailed'))
  } catch {
    testWebhookMsg.value = t('testWebhookFailed')
  } finally { testWebhookSending.value = false }
}

async function toggle(monitor: any) {
  const res = await fetch(`/api/monitors/${monitor.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...headers() },
    body: JSON.stringify({ enabled: monitor.enabled ? 0 : 1 }),
  })
  if (!res.ok) return
  // Patch the one row from the response instead of refetching every monitor.
  const updated = await res.json()
  const i = monitors.value.findIndex((m) => m.id === updated.id)
  if (i !== -1) monitors.value[i] = updated
  // The public pages hold an in-memory copy of the status payload; tagging it
  // stale here is what makes "pause" show up immediately on the status page.
  bumpDataVersion()
}

async function remove(monitor: any) {
  if (!confirm(t('confirmDelete', { name: monitor.name }))) return
  const res = await fetch(`/api/monitors/${monitor.id}`, { method: 'DELETE', headers: headers() })
  if (!res.ok) return
  monitors.value = monitors.value.filter((m) => m.id !== monitor.id)
  logStats.value = logStats.value.filter((s: any) => s.id !== monitor.id)
  bumpDataVersion()
}

async function toggleAnn(a: any) {
  const next = a.active ? 0 : 1
  const res = await fetch(`/api/announcements/${a.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...headers() },
    body: JSON.stringify({ active: next }),
  })
  if (res.ok) { a.active = next; bumpDataVersion() }
}

async function removeAnn(a: any) {
  if (!confirm(t('confirmDelete', { name: a.title }))) return
  const res = await fetch(`/api/announcements/${a.id}`, { method: 'DELETE', headers: headers() })
  if (res.ok) { announcements.value = announcements.value.filter((x) => x.id !== a.id); bumpDataVersion() }
}

async function saveAnn() {
  if (!annTitle.value) return
  if (editAnn.value) {
    await fetch(`/api/announcements/${editAnn.value.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...headers() },
      body: JSON.stringify({ title: annTitle.value, content: annContent.value }),
    })
  } else {
    await fetch('/api/announcements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers() },
      body: JSON.stringify({ title: annTitle.value, content: annContent.value }),
    })
  }
  showAnnForm.value = false
  editAnn.value = null
  annTitle.value = ''
  annContent.value = ''
  bumpDataVersion()
  await loadAnnouncements()
}

async function onSaved() {
  showForm.value = false
  editMonitor.value = null
  bumpDataVersion()
  await loadMonitors()
}

async function createUser() {
  if (!newUsername.value || !newPassword.value) return
  const res = await fetch('/api/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers() },
    body: JSON.stringify({ username: newUsername.value, password: newPassword.value }),
  })
  if (res.ok) {
    showUserForm.value = false
    newUsername.value = ''
    newPassword.value = ''
    await loadUsers()
  } else {
    const data = await res.json()
    alert(data.error || t('error'))
  }
}

async function removeUser(u: any) {
  if (!confirm(t('confirmDelete', { name: u.username }))) return
  const res = await fetch(`/api/users/${u.id}`, { method: 'DELETE', headers: headers() })
  if (res.ok) {
    users.value = users.value.filter((x) => x.id !== u.id)
  } else {
    const data = await res.json()
    alert(data.error || t('error'))
  }
}

async function changeUserPassword() {
  if (!changingPwValue.value || changingPwUserId.value == null) return
  const res = await fetch(`/api/users/${changingPwUserId.value}/password`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...headers() },
    body: JSON.stringify({ password: changingPwValue.value }),
  })
  if (res.ok) {
    changingPwUserId.value = null
    changingPwValue.value = ''
  } else {
    const data = await res.json()
    alert(data.error || t('error'))
  }
}

const logCounts = computed(
  () => new Map<number, number>(logStats.value.map((s: any) => [s.id, s.log_count]))
)

function getLogCount(monitorId: number): number {
  return logCounts.value.get(monitorId) ?? 0
}

async function purgeLogs(monitorId?: number) {
  const body = monitorId ? { monitor_id: monitorId } : {}
  const res = await fetch('/api/checks/purge', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers() },
    body: JSON.stringify(body),
  })
  const data = await res.json()
  if (!res.ok) return
  if (monitorId) {
    const stat = logStats.value.find((s: any) => s.id === monitorId)
    if (stat) stat.log_count = Math.max(0, stat.log_count - (data.deleted ?? 0))
  } else {
    // The endpoint only deletes rows past retention, so counts do not
    // necessarily drop to zero; the server-side stats cache was invalidated,
    // so one refetch is both cheap and correct.
    await loadLogStats()
  }
  bumpDataVersion()
}

onMounted(() => Promise.all([
  loadMonitors(),
  loadAnnouncements(),
  loadUsers(),
  loadLogStats(),
  loadSettings(),
]))
</script>

<template>
  <div class="page">
    <h1 class="mb-6 text-2xl font-bold text-heading">{{ t('dashboard') }}</h1>

    <section class="mb-8">
      <h2 class="mb-3 text-lg font-semibold text-heading">{{ t('announcements') }}</h2>
      <button
        class="btn btn-primary"
        @click="showAnnForm = true; editAnn = null; annTitle = ''; annContent = ''"
      >{{ t('newAnnouncement') }}</button>

      <div v-if="showAnnForm" class="mb-4 mt-3 rounded-lg border border-border bg-surface p-4">
        <div class="flex flex-col gap-6 md:flex-row">
          <div class="min-w-0 flex-1">
            <label class="label">{{ t('title') }}<input v-model="annTitle" type="text" class="input" /></label>
            <label class="label">
              {{ t('content') }}
              <span class="text-xs font-normal text-body opacity-50">(Markdown)</span>
              <textarea v-model="annContent" rows="5" class="input"></textarea>
            </label>
          </div>
          <div class="min-w-0 flex-1 border-t-2 border-brand pt-4 md:border-l-2 md:border-t-0 md:pl-4 md:pt-0">
            <strong class="mb-2 block text-base font-semibold text-heading">{{ annTitle || t('title') }}</strong>
            <div class="markdown max-h-64 overflow-y-auto" v-html="renderMarkdown(annContent)"></div>
          </div>
        </div>
        <div class="mt-3 flex gap-2">
          <button class="btn btn-primary" @click="saveAnn">{{ t('save') }}</button>
          <button class="btn" @click="showAnnForm = false">{{ t('cancel') }}</button>
        </div>
      </div>

      <div
        v-for="a in announcements"
        :key="a.id"
        class="mb-2 flex items-start justify-between gap-4 rounded border border-border bg-surface px-3 py-2 text-sm"
      >
        <div class="min-w-0 flex-1">
          <strong :class="a.active ? 'text-heading' : 'text-body line-through opacity-40'">{{ a.title }}</strong>
          <span v-if="a.content" class="markdown mt-1 block text-xs opacity-70" v-html="renderMarkdown(a.content)"></span>
        </div>
        <div class="flex shrink-0 gap-2">
          <button class="btn btn-sm" @click="toggleAnn(a)">{{ a.active ? t('pause') : t('resume') }}</button>
          <button class="btn btn-sm" @click="editAnn = a; annTitle = a.title; annContent = a.content; showAnnForm = true">{{ t('edit') }}</button>
          <button class="btn btn-danger btn-sm" @click="removeAnn(a)">{{ t('delete') }}</button>
        </div>
      </div>
    </section>

    <section class="mb-8">
      <h2 class="mb-3 text-lg font-semibold text-heading">{{ t('userManagement') }}</h2>
      <button class="btn btn-primary" @click="showUserForm = true; newUsername = ''; newPassword = ''">{{ t('newUser') }}</button>

      <div v-if="showUserForm" class="mb-4 mt-3 max-w-sm rounded-lg border border-border bg-surface p-4">
        <label class="label">{{ t('username') }}<input v-model="newUsername" type="text" class="input" /></label>
        <label class="label">{{ t('password') }}<input v-model="newPassword" type="password" class="input" /></label>
        <div class="mt-3 flex gap-2">
          <button class="btn btn-primary" @click="createUser">{{ t('save') }}</button>
          <button class="btn" @click="showUserForm = false">{{ t('cancel') }}</button>
        </div>
      </div>

      <div
        v-for="u in users"
        :key="u.id"
        class="mb-2 flex items-center justify-between gap-4 rounded border border-border bg-surface px-3 py-2 text-sm"
      >
        <div class="min-w-0 flex-1">
          <strong class="text-heading">{{ u.username }}</strong>
          <span class="ml-2 text-xs text-body opacity-60">{{ u.role === 'admin' ? t('admin_') : t('user_') }}</span>
        </div>
        <div class="flex shrink-0 gap-2">
          <button class="btn btn-sm" @click="changingPwUserId = u.id; changingPwValue = ''">{{ t('changePassword') }}</button>
          <button class="btn btn-danger btn-sm" @click="removeUser(u)">{{ t('delete') }}</button>
        </div>
      </div>

      <div v-if="changingPwUserId != null" class="mt-3 max-w-sm rounded-lg border border-border bg-surface p-4">
        <h3 class="mb-2 text-sm font-semibold text-heading">{{ t('changePasswordFor', { name: users.find(u => u.id === changingPwUserId)?.username || '' }) }}</h3>
        <label class="label">{{ t('newPassword') }}<input v-model="changingPwValue" type="password" class="input" /></label>
        <div class="mt-3 flex gap-2">
          <button class="btn btn-primary" @click="changeUserPassword">{{ t('save') }}</button>
          <button class="btn" @click="changingPwUserId = null; changingPwValue = ''">{{ t('cancel') }}</button>
        </div>
      </div>
    </section>

    <section class="mb-8">
      <h2 class="mb-3 text-lg font-semibold text-heading">{{ t('settings') }}</h2>
      <div class="max-w-lg">
        <label class="label">{{ t('siteName') }}<input v-model="settingsSiteName" type="text" maxlength="100" class="input" /></label>
        <label class="label">{{ t('siteDescription') }}<textarea v-model="settingsSiteDescription" rows="3" maxlength="1000" class="input"></textarea></label>
        <label class="label">{{ t('timezone') }}
          <select v-model="settingsTimezone" class="input">
            <option v-for="tz in TIMEZONES" :key="tz" :value="tz">{{ tz }}</option>
          </select>
        </label>
        <label class="label">{{ t('webhookUrl') }}</label>
        <div class="flex gap-2">
          <input v-model="settingsWebhookUrl" type="url" placeholder="https://..." class="input flex-1" />
          <button
            class="btn whitespace-nowrap"
            :disabled="testWebhookSending || !settingsWebhookUrl"
            @click="testWebhook"
          >{{ testWebhookSending ? t('testWebhookSending') : t('testWebhook') }}</button>
        </div>
        <p v-if="testWebhookMsg" class="mt-1 text-xs text-brand">{{ testWebhookMsg }}</p>
        <div class="mt-3 flex gap-4">
          <label class="label flex-1">{{ t('intervalSeconds') }}<input v-model.number="settingsInterval" type="number" min="10" class="input" /></label>
          <label class="label flex-1">{{ t('retentionDays') }}<input v-model.number="settingsRetention" type="number" min="1" class="input" /></label>
        </div>
        <button class="btn btn-primary mt-3" :disabled="settingsSaving" @click="saveSettings">{{ settingsSaving ? t('saving') : t('save') }}</button>
      </div>
    </section>

    <section class="mb-8">
      <h2 class="mb-3 text-lg font-semibold text-heading">{{ t('status') }}</h2>
      <div class="mb-4 flex flex-wrap gap-2">
        <button class="btn btn-primary" @click="showForm = true; editMonitor = null">{{ t('addMonitor') }}</button>
        <button class="btn" @click="purgeLogs()">{{ t('purgeAll') }}</button>
      </div>

      <MonitorForm v-if="showForm" :monitor="editMonitor" @saved="onSaved" @cancel="showForm = false; editMonitor = null" />

      <div v-if="loading" class="text-sm text-body">{{ t('loading') }}</div>
      <div v-else class="flex flex-col gap-3">
        <div v-for="m in monitors" :key="m.id" class="card">
          <div class="mb-1 flex flex-wrap items-center gap-2">
            <StatusBadge :is-up="isUp(m)" />
            <strong class="text-heading">{{ m.name }}</strong>
            <span class="badge">{{ t(m.type || 'http') }}</span>
            <span v-if="!m.enabled" class="badge-paused">{{ t('paused') }}</span>
            <span v-if="m.region" class="badge">{{ t(regionKey(m.region)) }}</span>
            <span class="text-xs text-body opacity-70">/status/{{ m.slug }}</span>
          </div>
          <div class="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-body">
            <a v-if="isHttp(m)" :href="m.url" target="_blank" class="break-all text-body hover:underline">{{ m.url }}</a>
            <span v-else class="font-mono">{{ monitorUrl(m) }}</span>
            <span>{{ isUp(m) ? `${m.last_response_time_ms}ms` : (m.last_error || t('nA')) }}</span>
            <span>{{ t('checked') }} {{ timeAgo(m.last_checked_at) }}</span>
            <span class="text-xs opacity-60">{{ getLogCount(m.id) }} {{ t('logs') }} &middot; {{ t('untilRetention', { n: settingsRetention }) }}</span>
          </div>
          <div class="flex flex-wrap gap-2">
            <button class="btn btn-sm" @click="router.push(`/admin/monitors/${m.id}`)">{{ t('history') }}</button>
            <button class="btn btn-sm" @click="showForm = true; editMonitor = m">{{ t('edit') }}</button>
            <button class="btn btn-sm" @click="toggle(m)">{{ m.enabled ? t('pause') : t('resume') }}</button>
            <button class="btn btn-sm" @click="purgeLogs(m.id)">{{ t('purgeSingle') }}</button>
            <button class="btn btn-danger btn-sm" @click="remove(m)">{{ t('delete') }}</button>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
