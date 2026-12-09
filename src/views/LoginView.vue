<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAuth } from '../composables/auth'
import { useI18n } from '../composables/i18n'

const router = useRouter()
const { login, register } = useAuth()
const { t } = useI18n()

const isRegister = ref(false)
const username = ref('')
const password = ref('')
const error = ref('')
const loading = ref(false)

async function submit() {
  if (!username.value || !password.value) {
    error.value = t('pleaseFillAll')
    return
  }
  loading.value = true
  error.value = ''
  try {
    const err = isRegister.value
      ? await register(username.value, password.value)
      : await login(username.value, password.value)
    if (err) {
      error.value = err
    } else if (isRegister.value) {
      isRegister.value = false
      error.value = ''
    } else {
      router.push('/admin')
    }
  } catch (e: any) {
    error.value = e.message
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="mx-auto mt-16 max-w-sm px-4">
    <form
      class="rounded-xl border border-border bg-surface p-6 shadow-sm"
      @submit.prevent="submit"
    >
      <h2 class="mb-4 text-xl font-bold text-heading">{{ isRegister ? t('register') : t('login') }}</h2>
      <div v-if="error" class="mb-3 text-sm text-danger">{{ error }}</div>
      <label class="label">
        {{ t('username') }}
        <input v-model="username" type="text" autocomplete="username" class="input" />
      </label>
      <label class="label">
        {{ t('password') }}
        <input v-model="password" type="password" autocomplete="current-password" class="input" />
      </label>
      <button type="submit" class="btn btn-primary mt-2 w-full py-2" :disabled="loading">
        {{ loading ? '...' : (isRegister ? t('register') : t('login')) }}
      </button>
      <p class="mt-4 text-center text-sm">
        <a
          href="#"
          class="text-brand hover:underline"
          @click.prevent="isRegister = !isRegister; error = ''"
        >
          {{ isRegister ? t('alreadyHaveAccount') : t('noAccount') }}
        </a>
      </p>
    </form>
  </div>
</template>
