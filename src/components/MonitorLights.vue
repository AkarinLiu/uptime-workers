<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from '../composables/i18n'
import { formatDateTime, timezoneLabel } from '../composables/timezone'
import HoverTooltip from './HoverTooltip.vue'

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

type Level = 'up' | 'warn' | 'down' | 'none'

const props = defineProps<{
  lights: Bucket[]
  range: string
}>()

const { t } = useI18n()

const LEVEL_CLASS: Record<Level, string> = {
  up: 'bg-ok',
  warn: 'bg-warn',
  down: 'bg-danger',
  none: 'bg-gray-400',
}

function levelOf(l: Bucket | null): Level {
  if (!l) return 'none'
  if (l.failures > 0) return 'down'
  if (l.warns > 0) return 'warn'
  if (l.n > 0) return 'up'
  return 'none'
}

function titleOf(l: Bucket | null): string {
  if (!l) return t('noDataInRange')
  const from = formatDateTime(l.from_at)
  const to = formatDateTime(l.to_at)
  const span = `${from === to ? from : `${from} – ${to}`} (${timezoneLabel()})`
  const detail = l.error ? `Error: ${l.error}` : `${t('statusCode')}: ${l.status_code ?? '—'}`
  const failed = l.failures > 0 ? ` · ${l.failures} ${t('down')}` : ''
  return `${span} · ${detail} · ${l.n} ${t('checks')}${failed}`
}

// A monitor with no checks in the window still renders one gray placeholder
// so "no data" cannot be mistaken for "all good".
const slots = computed<Array<Bucket | null>>(() => (props.lights.length ? props.lights : [null]))

const active = ref(0)
const open = ref(false)
const anchor = ref<HTMLElement | null>(null)
const items = ref<Array<HTMLElement | null>>([])

const openTitle = computed(() => titleOf(slots.value[active.value] ?? null))

function setItem(el: Element | null, i: number) {
  items.value[i] = (el as HTMLElement | null) ?? null
}

function show(i: number, el: HTMLElement) {
  active.value = i
  anchor.value = el
  open.value = true
}

function hide() {
  open.value = false
}

function onPointerEnter(e: PointerEvent, i: number) {
  if (e.pointerType !== 'mouse') return
  show(i, e.currentTarget as HTMLElement)
}

function onPointerLeave(e: PointerEvent) {
  if (e.pointerType !== 'mouse') return
  hide()
}

function onFocus(e: FocusEvent, i: number) {
  show(i, e.currentTarget as HTMLElement)
}

function onTap(e: MouseEvent, i: number) {
  if (open.value && active.value === i) {
    hide()
    return
  }
  show(i, e.currentTarget as HTMLElement)
}

// roving tabindex: the strip is one tab stop, arrows move between lights
function onKey(e: KeyboardEvent, i: number) {
  const last = slots.value.length - 1
  let next: number
  switch (e.key) {
    case 'ArrowRight':
    case 'ArrowDown':
      next = Math.min(i + 1, last)
      break
    case 'ArrowLeft':
    case 'ArrowUp':
      next = Math.max(i - 1, 0)
      break
    case 'Home':
      next = 0
      break
    case 'End':
      next = last
      break
    case 'Escape':
      hide()
      return
    default:
      return
  }
  e.preventDefault()
  active.value = next
  items.value[next]?.focus()
}
</script>

<template>
  <div class="relative">
    <div
      class="flex h-8 items-stretch gap-0.5 rounded-md border border-border bg-surface p-1"
      role="list"
      :aria-label="`${range} ${t('history')}`"
    >
      <span
        v-for="(l, i) in slots"
        :key="i"
        :ref="(el) => setItem(el as Element | null, i)"
        role="listitem"
        :tabindex="i === active ? 0 : -1"
        :aria-label="titleOf(l)"
        class="min-w-0.5 flex-1 cursor-pointer rounded-sm transition hover:scale-y-105 hover:brightness-110 focus:outline-none focus:ring-2 focus:ring-brand/60"
        :class="LEVEL_CLASS[levelOf(l)]"
        @pointerenter="onPointerEnter($event, i)"
        @pointerleave="onPointerLeave"
        @click="onTap($event, i)"
        @focus="onFocus($event, i)"
        @blur="hide"
        @keydown="onKey($event, i)"
      ></span>
    </div>
    <HoverTooltip :open="open" :anchor="anchor" @close="hide">{{ openTitle }}</HoverTooltip>
  </div>
</template>
