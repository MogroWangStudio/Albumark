<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { createMarkFx } from '@/core/bgFx/mark'
import { createPhotosFx } from '@/core/bgFx/photos'
import { createRippleFx } from '@/core/bgFx/ripple'
import { readPalette } from '@/core/bgFx/color'
import type { FxPalette, WorkspaceFx } from '@/core/bgFx/types'
import { useSettingsStore } from '@/stores/settings'
import { useWorkspaceStore } from '@/stores/workspace'

/**
 * 工作目录 / 工作项目页的背景层：跟随主题 / 纯色 / 渐变 / canvas 动效。
 *
 * 组件只管三件事：帧循环（帧率由设置决定，空闲即停）、画布尺寸、
 * 什么时候该画（页面不可见、离开工作区、系统要求减少动态效果时一律停帧）。
 * 每帧画什么交给 core/bgFx 下的动效模块。
 */
const settings = useSettingsStore()
const ws = useWorkspaceStore()

const props = withDefaults(
  defineProps<{
    /** 页面是否可见：不可见时停帧 */
    active?: boolean
  }>(),
  { active: true },
)

const canvasEl = ref<HTMLCanvasElement | null>(null)

/** 纯色 / 渐变用样式算，不进 canvas */
const cssStyle = computed<Record<string, string> | null>(() => {
  if (settings.bgPreset === 'solid') return { background: settings.bgSolidColor }
  if (settings.bgPreset === 'gradient') {
    return {
      background: `linear-gradient(${settings.bgGradientAngle}deg, ${settings.bgGradientFrom}, ${settings.bgGradientTo})`,
    }
  }
  return null
})

/* ---------- 画布与帧循环 ---------- */

let raf = 0
let ro: ResizeObserver | null = null
let ctx: CanvasRenderingContext2D | null = null
let w = 0
let h = 0
let dpr = 1
let lastFrame = 0
let reduced = false

/** 主题色缓存：尺寸 / 主题变化时重取，不在每帧里调 getComputedStyle */
const palette: FxPalette = { canvas: '#000000', accent: '#ffa72f', surface: '#1a1a1a' }

const rippleFx = createRippleFx()
const photosFx = createPhotosFx()
const markFx = createMarkFx()

function currentFx(): WorkspaceFx | null {
  const e = settings.bgCanvasEffect
  return e === 'ripple' ? rippleFx : e === 'photos' ? photosFx : e === 'mark' ? markFx : null
}

/** 两帧之间的最小间隔：由设置里的帧率决定 */
function frameMs(): number {
  return 1000 / Math.min(60, Math.max(5, settings.bgCanvasFps))
}

function frame(now: number): void {
  raf = 0
  // 留几毫秒容差：60Hz 下按 30fps 跑时每隔一帧画一次，不会因为时间戳
  // 差零点几毫秒而跳成三帧一画（实际掉到 20fps）
  if (now - lastFrame < frameMs() - 4) {
    raf = requestAnimationFrame(frame)
    return
  }
  const dt = lastFrame ? Math.min(64, now - lastFrame) / 1000 : 0
  lastFrame = now
  const fx = currentFx()
  const alive = !!ctx && !!fx && fx.draw({ ctx, w, h, now, dt, palette })
  if (alive) raf = requestAnimationFrame(frame)
  else lastFrame = 0
}

function start(): void {
  if (raf) return
  lastFrame = 0
  raf = requestAnimationFrame(frame)
}

function stop(): void {
  if (raf) cancelAnimationFrame(raf)
  raf = 0
}

/** 动效自己停了帧（如波纹场上一圈不剩）之后，外部事件再来叫醒它 */
function wake(): void {
  if (shouldRun.value) start()
}

function clearAll(): void {
  if (!ctx) return
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)
}

function resize(): void {
  const el = canvasEl.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  // 动效背景不需要视网膜级精度：1.5 上限够看，也显著降低填充率
  dpr = Math.min(window.devicePixelRatio || 1, 1.5)
  w = Math.max(1, Math.round(rect.width))
  h = Math.max(1, Math.round(rect.height))
  const cw = Math.round(w * dpr)
  const ch = Math.round(h * dpr)
  if (el.width !== cw) el.width = cw
  if (el.height !== ch) el.height = ch
  ctx = el.getContext('2d')
  ctx?.setTransform(dpr, 0, 0, dpr, 0, 0)
  refreshPalette()
  // 尺寸变了：各动效丢弃与旧尺寸绑定的状态（画布重设尺寸后内容已清空）
  rippleFx.reset()
  photosFx.reset()
  markFx.reset()
  lastFrame = 0
}

function refreshPalette(): void {
  Object.assign(palette, readPalette())
}

/* ---------- 波纹：指针反馈 + 静置自动泛起 ---------- */

let lastPointerAt = 0
let lastRing = { x: -1e9, y: -1e9 }
/** 静置这么久后自己泛起一圈：页面不至于死气沉沉 */
const AUTO_RIPPLE_MS = 3500
let autoTimer = 0

/** 视口坐标 → 画布坐标（背景层相对页面偏移，标题栏高度不能算进去） */
function toLocal(clientX: number, clientY: number): { x: number; y: number } {
  const r = canvasEl.value?.getBoundingClientRect()
  return r ? { x: clientX - r.left, y: clientY - r.top } : { x: clientX, y: clientY }
}

function addRipple(clientX: number, clientY: number, strength: number): void {
  const p = toLocal(clientX, clientY)
  rippleFx.add(p.x, p.y, strength, performance.now())
  wake()
  scheduleAuto()
}

function onPointerMove(e: PointerEvent): void {
  const now = performance.now()
  // 生成节流：90ms 内不重复起环，且要真的走出一段距离
  if (now - lastPointerAt < 90) return
  if (Math.hypot(e.clientX - lastRing.x, e.clientY - lastRing.y) < 56) return
  lastPointerAt = now
  lastRing = { x: e.clientX, y: e.clientY }
  addRipple(e.clientX, e.clientY, 1)
}

function onPointerDown(e: PointerEvent): void {
  // 触屏没有移动轨迹，点按本身起一圈
  addRipple(e.clientX, e.clientY, 1.15)
}

/** 只在波纹模式下挂指针监听：其他动效下指针移动零开销 */
function setPointerListening(on: boolean): void {
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerdown', onPointerDown)
  if (!on) return
  window.addEventListener('pointermove', onPointerMove, { passive: true })
  window.addEventListener('pointerdown', onPointerDown, { passive: true })
}

function scheduleAuto(): void {
  window.clearTimeout(autoTimer)
  autoTimer = window.setTimeout(() => {
    autoTimer = 0
    if (!shouldRun.value || settings.bgCanvasEffect !== 'ripple') return
    const r = canvasEl.value?.getBoundingClientRect()
    if (!r) return
    addRipple(r.left + w * (0.3 + Math.random() * 0.4), r.top + h * (0.35 + Math.random() * 0.3), 0.8)
  }, AUTO_RIPPLE_MS)
}

function stopAuto(): void {
  window.clearTimeout(autoTimer)
  autoTimer = 0
}

/** 什么时候真的画：预设是动效 + 页面可见 + 系统没要求减少动态效果 */
const shouldRun = computed(() => settings.bgPreset === 'canvas' && props.active && !reduced)

function sync(): void {
  if (!shouldRun.value) {
    stop()
    stopAuto()
    setPointerListening(false)
    clearAll()
    return
  }
  resize()
  // 动效款式切换（如标志 → 波纹）时整屏清一次：局部重绘的动效只清自己的
  // 包围盒，上一个动效留下的像素不会自己消失
  clearAll()
  const isRipple = settings.bgCanvasEffect === 'ripple'
  setPointerListening(isRipple)
  if (isRipple) scheduleAuto()
  else stopAuto()
  start()
}

/* ---------- 生命周期 ---------- */

const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
function onMotionChange(e: MediaQueryListEvent): void {
  reduced = e.matches
  sync()
}
function onVisibility(): void {
  if (document.visibilityState === 'hidden') {
    stop()
    // 后台标签页的定时器会被浏览器拉长：停掉，回前台再重新计时
    stopAuto()
  } else if (shouldRun.value) {
    start()
    if (settings.bgCanvasEffect === 'ripple') scheduleAuto()
  }
}

onMounted(() => {
  reduced = motionQuery.matches
  ro = new ResizeObserver(() => {
    if (!shouldRun.value) return
    // 尺寸变化后立刻补一帧，避免重建期间留下空白
    resize()
    start()
  })
  if (canvasEl.value) ro.observe(canvasEl.value)
  motionQuery.addEventListener('change', onMotionChange)
  document.addEventListener('visibilitychange', onVisibility)
  sync()
})

onBeforeUnmount(() => {
  stop()
  stopAuto()
  ro?.disconnect()
  ro = null
  setPointerListening(false)
  motionQuery.removeEventListener('change', onMotionChange)
  document.removeEventListener('visibilitychange', onVisibility)
})

// 预设 / 动效款式 / 页面可见性变化：重设画布并重开帧循环
watch([shouldRun, () => settings.bgCanvasEffect], sync)

// 照片墙换了一批照片：标记过期，下一帧在后台重建条带
watch(
  () => ws.wallPhotos,
  (urls) => {
    photosFx.setPhotos(urls)
    wake()
  },
  { immediate: true },
)

// 主题切换：遮罩与线条颜色跟着换（各动效每帧从 palette 取色，无需重置）
watch(
  () => settings.theme,
  refreshPalette,
)
</script>

<template>
  <div class="wm-bg" :style="cssStyle" aria-hidden="true">
    <canvas
      v-show="settings.bgPreset === 'canvas'"
      ref="canvasEl"
      class="layer"
      :style="{ opacity: String(settings.bgCanvasOpacity / 100) }"
    />
  </div>
</template>

<style scoped>
/* 背景层铺满页面、不吃指针：所有交互都发生在内容层 */
.wm-bg {
  position: absolute;
  inset: 0;
  z-index: 0;
  overflow: hidden;
  pointer-events: none;
}
.layer {
  display: block;
  width: 100%;
  height: 100%;
  transition: opacity var(--dur) var(--ease-soft);
}
</style>
