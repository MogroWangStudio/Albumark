<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'

/**
 * 锚定浮层：触发器在下方展开一块自定义内容（默认插槽），与 AppDropdown 同构——
 * 同样的定位、外点关闭、Escape 关闭和进出场；区别是面板里放的是控件而不是菜单项。
 */
const props = withDefaults(
  defineProps<{
    align?: 'left' | 'right'
    /** 面板宽度（px） */
    width?: number
    /** 面板标题，空则不显示 */
    title?: string
    /** 触发器的可访问名：插槽里通常是纯图标，按钮的名字必须由这里给出 */
    label?: string
  }>(),
  { align: 'right', width: 296, title: '', label: '' },
)

const open = ref(false)
const trigger = ref<HTMLElement | null>(null)
const panel = ref<HTMLElement | null>(null)
const pos = ref({ top: 0, left: 0 })
/** 面板翻到触发器上方时，进场从下沿长出 */
const flipped = ref(false)

async function place(): Promise<void> {
  await nextTick()
  const el = trigger.value
  if (!el) return
  const r = el.getBoundingClientRect()
  const w = props.width
  const h = panel.value?.offsetHeight ?? 0
  let top = r.bottom + 6
  flipped.value = top + h > window.innerHeight - 8
  if (flipped.value) top = Math.max(8, r.top - h - 6)
  const left = props.align === 'right' ? r.right - w : r.left
  pos.value = { top, left: Math.max(8, Math.min(left, window.innerWidth - w - 8)) }
}

async function toggle(): Promise<void> {
  open.value = !open.value
  if (open.value) await place()
}

function close(): void {
  open.value = false
}

function onDocDown(e: Event): void {
  if (!open.value) return
  const t = e.target as Node | null
  if (!t) return
  if (trigger.value?.contains(t) || panel.value?.contains(t)) return
  close()
}

function onKey(e: KeyboardEvent): void {
  if (e.key === 'Escape') close()
}

function onReposition(): void {
  if (open.value) void place()
}

watch(open, (v) => {
  if (v) {
    document.addEventListener('pointerdown', onDocDown, true)
    document.addEventListener('keydown', onKey)
    window.addEventListener('resize', onReposition)
  } else {
    document.removeEventListener('pointerdown', onDocDown, true)
    document.removeEventListener('keydown', onKey)
    window.removeEventListener('resize', onReposition)
  }
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocDown, true)
  document.removeEventListener('keydown', onKey)
  window.removeEventListener('resize', onReposition)
})

defineExpose({ close, isOpen: () => open.value })
</script>

<template>
  <div class="dd">
    <button
      ref="trigger"
      class="dd-trigger"
      :aria-expanded="open"
      :aria-label="label || undefined"
      :title="label || undefined"
      @click.stop="toggle"
    >
      <slot name="trigger" />
    </button>
    <Teleport to="body">
      <Transition name="pop">
        <div
          v-if="open"
          ref="panel"
          class="popover"
          :class="[align, { flipped }]"
          :style="{ top: `${pos.top}px`, left: `${pos.left}px`, width: `${width}px` }"
        >
          <span v-if="title" class="pop-title">{{ title }}</span>
          <slot />
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
.dd {
  position: relative;
  display: inline-flex;
}
.dd-trigger {
  display: inline-flex;
}
.popover {
  position: fixed;
  z-index: 80;
  padding: 12px 14px 14px;
  background: var(--surface-solid);
  border: 1px solid var(--line);
  border-radius: var(--r-m);
  box-shadow: var(--shadow-2);
}
/* 从触发器所在的那一角长出：下方展开时顶点在触发器一侧，翻到上方时在下沿 */
.popover.right {
  transform-origin: top right;
}
.popover.left {
  transform-origin: top left;
}
.popover.flipped.right {
  transform-origin: bottom right;
}
.popover.flipped.left {
  transform-origin: bottom left;
}
.pop-title {
  display: block;
  margin-bottom: 10px;
  font-size: calc(12px * var(--ui-zoom, 1));
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--text-3);
}

.pop-enter-active {
  transition:
    opacity var(--dur) var(--ease),
    transform var(--dur) var(--ease-soft);
}
.pop-leave-active {
  transition:
    opacity var(--dur-fast) var(--ease),
    transform var(--dur-fast) var(--ease);
}
.pop-enter-from,
.pop-leave-to {
  opacity: 0;
  transform: scale(0.97) translateY(-4px);
}
.popover.flipped.pop-enter-from,
.popover.flipped.pop-leave-to {
  transform: scale(0.97) translateY(4px);
}
</style>
