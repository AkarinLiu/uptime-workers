<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'

const props = defineProps<{
  open: boolean
  anchor: HTMLElement | null
}>()

const emit = defineEmits<{ close: [] }>()

const GAP = 8
const box = ref<HTMLElement | null>(null)
const top = ref(0)
const left = ref(0)

// Fixed positioning avoids card overflow clipping and stacking-context traps.
function place() {
  const anchor = props.anchor
  const el = box.value
  if (!anchor || !el) return
  const r = anchor.getBoundingClientRect()
  const w = el.offsetWidth
  const h = el.offsetHeight
  const maxLeft = Math.max(GAP, window.innerWidth - w - GAP)
  left.value = Math.min(Math.max(GAP, r.left + r.width / 2 - w / 2), maxLeft)
  const above = r.top - h - GAP
  top.value = above >= GAP ? above : r.bottom + GAP
}

function onPointerDown(e: PointerEvent) {
  const target = e.target as Node | null
  if (target && (box.value?.contains(target) || props.anchor?.contains(target))) return
  emit('close')
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') emit('close')
}

// Any scroll invalidates the anchor position; closing is cleaner than chasing it.
function onScroll() {
  emit('close')
}

let listening = false
function listen(on: boolean) {
  if (on === listening) return
  listening = on
  if (on) {
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeydown, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', place)
  } else {
    window.removeEventListener('pointerdown', onPointerDown, true)
    window.removeEventListener('keydown', onKeydown, true)
    window.removeEventListener('scroll', onScroll, true)
    window.removeEventListener('resize', place)
  }
}

watch(
  () => props.open,
  async (open) => {
    listen(open)
    if (open) {
      await nextTick()
      place()
    }
  },
)

watch(
  () => props.anchor,
  () => {
    if (props.open) place()
  },
)

onBeforeUnmount(() => listen(false))
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      ref="box"
      role="tooltip"
      class="pointer-events-none fixed z-[60] max-w-[min(22rem,calc(100vw-1rem))] rounded-md border border-border bg-background px-2.5 py-1.5 text-xs leading-relaxed text-heading shadow-lg"
      :style="{ top: `${top}px`, left: `${left}px` }"
    >
      <slot />
    </div>
  </Teleport>
</template>
