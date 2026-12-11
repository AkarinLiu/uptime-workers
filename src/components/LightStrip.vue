<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from '../composables/i18n'
import { formatDateTime, timezoneLabel } from '../composables/timezone'
import HoverTooltip from './HoverTooltip.vue'
import type { LightLevel, StripLight } from './strip-light'

const props = defineProps<{
  lights: StripLight[]
  range: string
}>()

const { t } = useI18n()

const LEVEL_CLASS: Record<LightLevel, string> = {
  up: 'bg-ok',
  warn: 'bg-warn',
  down: 'bg-danger',
  none: 'bg-gray-400',
}

function titleOf(l: StripLight | null): string {
  if (!l) return t('noDataInRange')
  const from = formatDateTime(l.from)
  const to = formatDateTime(l.to)
  const span = `${from === to ? from : `${from} – ${to}`} (${timezoneLabel()})`
  const failed = l.failed > 0 ? ` · ${l.failed} ${t('down')}` : ''
  return `${span} · ${l.detail} · ${l.count} ${t('checks')}${failed}`
}

// A monitor with no checks in the window still renders one gray placeholder
// so "no data" cannot be mistaken for "all good".
const slots = computed<Array<StripLight | null>>(() => (props.lights.length ? props.lights : [null]))

// Precompute the tooltip/labels once per data change. Rendering the strip used
// to format two timestamps per light on every render, and hovering re-rendered
// the whole strip; with ~60 lights per monitor that added up across a page.
const labels = computed(() => slots.value.map((l) => titleOf(l)))

const active = ref(0)
const open = ref(false)
const anchor = ref<HTMLElement | null>(null)
const items = ref<Array<HTMLElement | null>>([])

const openTitle = computed(
  () => labels.value[active.value] ?? titleOf(slots.value[active.value] ?? null)
)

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
        :aria-label="labels[i]"
        class="min-w-0.5 flex-1 cursor-pointer rounded-sm transition hover:scale-y-105 hover:brightness-110 focus:outline-none focus:ring-2 focus:ring-brand/60"
        :class="LEVEL_CLASS[l?.level ?? 'none']"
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
