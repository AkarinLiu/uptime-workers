<script setup lang="ts">
import { ref, computed } from 'vue'
import { useAuth } from '../composables/auth'
import { useI18n } from '../composables/i18n'
import { REGION_IDS, regionKey } from '../composables/regions'

const { token } = useAuth()
const { t } = useI18n()
const props = defineProps<{ monitor: any | null }>()
const emit = defineEmits(['saved', 'cancel'])

const types = ['http', 'tcp'] as const

const name = ref(props.monitor?.name ?? '')
const slug = ref(props.monitor?.slug ?? '')
const type = ref(props.monitor?.type ?? 'http')
const url = ref(props.monitor?.url ?? '')
const notifyEnabled = ref(props.monitor?.notify_enabled ?? 0)
const notifyOn4xx = ref(props.monitor?.notify_on_4xx ?? 0)
const region = ref(props.monitor?.region ?? '')
const saving = ref(false)
const error = ref('')

const isTcp = computed(() => type.value === 'tcp')

function validateHostPort(v: string): boolean {
  const i = v.lastIndexOf(':')
  if (i === -1 || i === 0 || i === v.length - 1) return false
  const port = parseInt(v.substring(i + 1))
  return !isNaN(port) && port >= 1 && port <= 65535
}

async function submit() {
  if (!name.value || !url.value) {
    error.value = t('pleaseFillAll')
    return
  }
  if (isTcp.value && !validateHostPort(url.value)) {
    error.value = isTcp.value ? 'url must be host:port (e.g. example.com:80)' : t('pleaseFillAll')
    return
  }
  saving.value = true
  error.value = ''
  try {
    const isEdit = !!props.monitor
    const method = isEdit ? 'PUT' : 'POST'
    const path = isEdit ? `/api/monitors/${props.monitor.id}` : '/api/monitors'
    const body: Record<string, unknown> = { name: name.value, url: url.value, type: type.value, notify_enabled: notifyEnabled.value, notify_on_4xx: notifyOn4xx.value, region: region.value || null }
    if (slug.value) body.slug = slug.value
    const res = await fetch(path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token.value}`,
      },
      body: JSON.stringify(body),
    })
    if (!res.ok) {
      const data = await res.json()
      error.value = data.error || t('error')
      return
    }
    emit('saved')
  } catch (e: any) {
    error.value = e.message
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <form class="mb-4 max-w-lg rounded-lg border border-border bg-surface p-4" @submit.prevent="submit">
    <h3 class="mb-3 text-base font-semibold text-heading">{{ monitor ? t('editMonitor') : t('newMonitor') }}</h3>
    <div v-if="error" class="mb-2 text-sm text-danger">{{ error }}</div>

    <label class="label">{{ t('name') }}<input v-model="name" type="text" required class="input" /></label>
    <label class="label">
      Slug <span class="text-xs font-normal text-body opacity-50">({{ t('optional') }})</span>
      <input v-model="slug" type="text" placeholder="auto" class="input" />
    </label>
    <label class="label">
      {{ t('type') }}
      <select v-model="type" class="input cursor-pointer">
        <option v-for="tp in types" :key="tp" :value="tp">{{ t(tp) }}</option>
      </select>
    </label>
    <label class="label">
      {{ isTcp ? t('host') : t('url') }}
      <input
        v-model="url"
        :type="isTcp ? 'text' : 'url'"
        :placeholder="isTcp ? 'example.com:80' : 'https://example.com'"
        required
        class="input"
      />
    </label>
    <label class="label">
      {{ t('region') }}
      <select v-model="region" class="input cursor-pointer">
        <option value="">{{ t('regionAuto') }}</option>
        <option v-for="id in REGION_IDS" :key="id" :value="id">{{ t(regionKey(id)) }}</option>
      </select>
    </label>

    <fieldset class="mb-3 rounded border border-border px-3 py-2">
      <legend class="px-1 text-xs text-heading">{{ t('notify') }}</legend>
      <label class="mb-1 flex cursor-pointer items-center gap-2 text-sm text-heading">
        <input v-model.number="notifyEnabled" type="checkbox" :true-value="1" :false-value="0" class="h-4 w-4" />
        {{ t('notifyEnable') }}
      </label>
      <label v-if="notifyEnabled" class="ml-6 mb-1 flex cursor-pointer items-center gap-2 text-sm text-heading">
        <input v-model.number="notifyOn4xx" type="checkbox" :true-value="1" :false-value="0" class="h-4 w-4" />
        {{ t('notifyOn4xx') }}
      </label>
    </fieldset>

    <div class="mt-3 flex gap-2">
      <button type="submit" class="btn btn-primary" :disabled="saving">{{ saving ? t('saving') : t('save') }}</button>
      <button type="button" class="btn" @click="emit('cancel')">{{ t('cancel') }}</button>
    </div>
  </form>
</template>
