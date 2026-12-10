<script setup lang="ts">
import { computed, ref } from 'vue'
import { RouterLink, RouterView, useRouter } from 'vue-router'
import { useAuth } from './composables/auth'
import { useI18n } from './composables/i18n'
import { useTimezone } from './composables/timezone'

const { token, username, role, logout, changeOwnPassword } = useAuth()
const { locale, t, setLocale } = useI18n()
const { override: tzOverride, siteTimezone, setOverride: setTimezone, label: timezoneLabel, options: timezoneOptions } = useTimezone()
const router = useRouter()

const siteDefaultLabel = computed(() => `${t('siteDefault')} (${timezoneLabel(siteTimezone.value)})`)

function onTimezoneChange(e: Event) {
  setTimezone((e.target as HTMLSelectElement).value)
}

const showPwForm = ref(false)
const oldPassword = ref('')
const newPassword = ref('')
const pwError = ref('')

async function onSubmitPassword() {
  const err = await changeOwnPassword(oldPassword.value, newPassword.value)
  if (err) { pwError.value = err; return }
  showPwForm.value = false
  oldPassword.value = ''
  newPassword.value = ''
  pwError.value = ''
}

function openPwForm() {
  oldPassword.value = ''
  newPassword.value = ''
  pwError.value = ''
  showPwForm.value = true
}

async function onLogout() {
  await logout()
  router.push('/status')
}
</script>

<template>
  <header class="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur">
    <nav class="mx-auto flex max-w-5xl flex-wrap items-center gap-4 px-4 py-3 text-sm">
      <RouterLink
        to="/status"
        class="text-body transition hover:text-heading aria-[current=page]:font-semibold aria-[current=page]:text-heading"
      >{{ t('status') }}</RouterLink>
      <template v-if="token">
        <RouterLink
          v-if="role === 'admin'"
          to="/admin"
          class="text-body transition hover:text-heading aria-[current=page]:font-semibold aria-[current=page]:text-heading"
        >{{ t('admin') }}</RouterLink>
        <a href="#" class="cursor-pointer text-body transition hover:text-heading" @click.prevent="openPwForm">{{ t('myPassword') }}</a>
        <span class="ml-auto text-xs font-medium text-heading">{{ username }}</span>
        <a href="#" class="cursor-pointer text-xs text-body transition hover:text-heading" @click.prevent="onLogout">{{ t('logout') }}</a>
      </template>
      <template v-else>
        <RouterLink
          to="/login"
          class="text-body transition hover:text-heading aria-[current=page]:font-semibold aria-[current=page]:text-heading"
        >{{ t('login') }}</RouterLink>
      </template>
      <select
        class="cursor-pointer rounded border border-border bg-surface px-1.5 py-0.5 text-xs text-body outline-none transition hover:bg-surface-mute focus:border-brand"
        :value="tzOverride"
        :title="t('timezone')"
        @change="onTimezoneChange"
      >
        <option value="">{{ siteDefaultLabel }}</option>
        <option v-for="z in timezoneOptions()" :key="z.value" :value="z.value">{{ z.label }}</option>
      </select>
      <span class="flex items-center gap-2 text-xs" :class="token ? '' : 'ml-auto'">
        <a
          href="#"
          :class="locale === 'zh' ? 'font-semibold opacity-100' : 'opacity-50 transition hover:opacity-100'"
          @click.prevent="setLocale('zh')"
        >中文</a>
        <a
          href="#"
          :class="locale === 'en' ? 'font-semibold opacity-100' : 'opacity-50 transition hover:opacity-100'"
          @click.prevent="setLocale('en')"
        >EN</a>
      </span>
    </nav>
  </header>

  <RouterView />

  <div
    v-if="showPwForm"
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    @click.self="showPwForm = false"
  >
    <div class="w-full max-w-sm rounded-lg border border-border bg-background p-6 shadow-xl">
      <h3 class="mb-4 text-base font-semibold text-heading">{{ t('changePassword') }}</h3>
      <label class="label">{{ t('oldPassword') }}<input v-model="oldPassword" type="password" class="input" /></label>
      <label class="label">{{ t('newPassword') }}<input v-model="newPassword" type="password" class="input" /></label>
      <p v-if="pwError" class="mb-2 text-sm text-danger">{{ pwError }}</p>
      <div class="mt-3 flex gap-2">
        <button class="btn btn-primary" @click="onSubmitPassword">{{ t('save') }}</button>
        <button class="btn" @click="showPwForm = false">{{ t('cancel') }}</button>
      </div>
    </div>
  </div>
</template>
