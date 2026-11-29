<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { buildMarkPaths, MARK_COLORS, MARK_VIEWBOX, type MarkPaths } from '@/core/brandMark'
import { useSettingsStore } from '@/stores/settings'
import { useWorkspaceStore } from '@/stores/workspace'

/**
 * 工作目录 / 工作项目页的背景层：跟随主题 / 纯色 / 渐变 / canvas 动效。
 *
 * 动效只用 requestAnimationFrame 画合成友好的内容，并守住三条约束：
 * 页面不可见、离开工作区、系统要求减少动态效果时一律停帧；帧率封顶约 30fps；
 * 主题色只在尺寸 / 主题变化时解析一次，不在每帧里调 getComputedStyle。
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

/* ---------- canvas 动效 ---------- */

let raf = 0
let ro: ResizeObserver | null = null
let ctx: CanvasRenderingContext2D | null = null
let w = 0
let h = 0
let dpr = 1
/** 帧率封顶：30fps 足够这些缓慢动效，CPU 占用减半 */
const FRAME_MS = 1000 / 30
let lastFrame = 0
let reduced = false

/** 主题色缓存：尺寸 / 主题变化时重取 */
const palette = { canvas: '#000000', accent: '#ffa72f', surface: '#1a1a1a' }

const mark: MarkPaths = buildMarkPaths()

/* 波纹 */
interface Ripple {
  x: number
  y: number
  born: number
  strength: number
}
const ripples: Ripple[] = []
const RIPPLE_LIFE = 2600
let lastPointerAt = 0
let lastAutoAt = 0
let lastRing = { x: -1e9, y: -1e9 }

/* 照片墙 */
interface Band {
  strip: CanvasImageSource | null
  stripW: number
  cellH: number
  y: number
  speed: number
  offset: number
  angle: number
}
let bands: Band[] = []
let bandKey = ''
let bandSeq = 0

function cssVar(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return v || fallback
}

/** 任意 CSS 颜色 → 带透明度的 rgba（同色系压暗遮罩用） */
function withAlpha(color: string, alpha: number): string {
  const probe = document.createElement('canvas').getContext('2d')
  if (!probe) return `rgba(0,0,0,${alpha})`
  probe.fillStyle = '#000'
  probe.fillStyle = color
  const v = probe.fillStyle
  if (v.startsWith('#')) {
    const n = parseInt(v.slice(1), 16)
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`
  }
  const m = v.match(/rgba?\(([^)]+)\)/)
  if (!m) return `rgba(0,0,0,${alpha})`
  const [r, g, b] = m[1].split(',').map((s) => parseFloat(s))
  return `rgba(${r},${g},${b},${alpha})`
}

function refreshPalette(): void {
  palette.canvas = cssVar('--canvas', '#000000')
  palette.accent = cssVar('--accent', '#ffa72f')
  palette.surface = cssVar('--surface-solid', '#1a1a1a')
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
  // 尺寸变了：照片墙条带要按新宽度重建
  bandKey = ''
}

function clear(): void {
  if (!ctx) return
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)
}

/** 视口坐标 → 画布坐标（背景层相对页面偏移，标题栏高度不能算进去） */
function toLocal(clientX: number, clientY: number): { x: number; y: number } {
  const r = canvasEl.value?.getBoundingClientRect()
  return r ? { x: clientX - r.left, y: clientY - r.top } : { x: clientX, y: clientY }
}

/* ---------- 波纹 ---------- */

function addRipple(clientX: number, clientY: number, strength: number): void {
  const p = toLocal(clientX, clientY)
  ripples.push({ x: p.x, y: p.y, born: performance.now(), strength })
  // 上限保护：极端快速划动时不堆积
  if (ripples.length > 24) ripples.splice(0, ripples.length - 24)
}

function drawRipples(now: number): void {
  if (!ctx) return
  clear()
  ctx.strokeStyle = palette.accent
  ctx.lineWidth = 1.2
  for (let i = ripples.length - 1; i >= 0; i--) {
    const r = ripples[i]
    const k = (now - r.born) / RIPPLE_LIFE
    if (k >= 1) {
      ripples.splice(i, 1)
      continue
    }
    // 半径按 ease-out 扩散、透明度线性衰减：起初快、末端慢
    const radius = 8 + (1 - Math.pow(1 - k, 3)) * 150 * r.strength
    ctx.globalAlpha = (1 - k) * 0.5 * r.strength
    ctx.beginPath()
    ctx.arc(r.x, r.y, radius, 0, Math.PI * 2)
    ctx.stroke()
    // 内圈稍晚出现：两层环叠出水面的层次
    if (k > 0.12) {
      ctx.globalAlpha = (1 - k) * 0.22 * r.strength
      ctx.beginPath()
      ctx.arc(r.x, r.y, radius * 0.55, 0, Math.PI * 2)
      ctx.stroke()
    }
  }
  ctx.globalAlpha = 1
}

function onPointerMove(e: PointerEvent): void {
  if (!shouldRun.value || settings.bgCanvasEffect !== 'ripple') return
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
  if (!shouldRun.value || settings.bgCanvasEffect !== 'ripple') return
  addRipple(e.clientX, e.clientY, 1.15)
}

/* ---------- 照片墙 ---------- */

function thumbUrls(): string[] {
  return Object.values(ws.projectThumbs).filter(Boolean)
}

/** 与尺寸 / 封面集合绑定：变了才重建条带 */
function bandSignature(urls: string[]): string {
  return `${w}x${h}|${urls.length}|${urls.slice(0, 4).join(',')}`
}

/** 一次性把一行封面画进离屏条带，之后每帧只需平铺这张图 */
function buildBand(
  imgs: HTMLImageElement[],
  cellH: number,
  y: number,
  speed: number,
  angle: number,
): Band {
  const cellW = Math.round((cellH * 4) / 3)
  const count = Math.max(3, Math.ceil((w + cellH * 3) / cellW) + 2)
  const stripW = cellW * count
  const strip =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(stripW, cellH)
      : Object.assign(document.createElement('canvas'), { width: stripW, height: cellH })
  const sc = strip.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
  if (sc) {
    // 格间留缝：不留缝的话整面墙会连成一片色块，读不出「一张张照片」
    const gap = Math.max(4, Math.round(cellH * 0.05))
    const iw = cellW - gap * 2
    const ih = cellH - gap * 2
    for (let i = 0; i < count; i++) {
      const img = imgs[i % imgs.length]
      const x = i * cellW + gap
      sc.save()
      sc.beginPath()
      if (typeof sc.roundRect === 'function') sc.roundRect(x, gap, iw, ih, 6)
      else sc.rect(x, gap, iw, ih)
      sc.clip()
      if (img) {
        // cover 裁切进格子
        const s = Math.max(iw / img.naturalWidth, ih / img.naturalHeight)
        const dw = img.naturalWidth * s
        const dh = img.naturalHeight * s
        sc.drawImage(img, x + (iw - dw) / 2, gap + (ih - dh) / 2, dw, dh)
      } else {
        sc.fillStyle = palette.surface
        sc.fillRect(x, gap, iw, ih)
      }
      sc.restore()
    }
  }
  return { strip, stripW, cellH, y, speed, offset: Math.random() * stripW, angle }
}

async function ensureBands(): Promise<void> {
  if (!ctx) return
  const urls = thumbUrls()
  const key = bandSignature(urls)
  if (key === bandKey) return
  bandKey = key
  const seq = ++bandSeq
  if (!urls.length) {
    bands = []
    return
  }
  // 解码一次，多行共用；失败的直接丢弃
  const imgs = (
    await Promise.all(
      urls.slice(0, 12).map(
        (u) =>
          new Promise<HTMLImageElement | null>((resolve) => {
            const im = new Image()
            im.onload = () => resolve(im)
            im.onerror = () => resolve(null)
            im.src = u
          }),
      ),
    )
  ).filter((x): x is HTMLImageElement => !!x)
  if (seq !== bandSeq || !imgs.length) return
  const rows = h > 800 ? 5 : 4
  const cellH = Math.max(64, Math.round((h * 1.1) / rows))
  bands = Array.from({ length: rows }, (_, i) => {
    const dir = i % 2 === 0 ? 1 : -1
    return buildBand(imgs, cellH, -cellH * 0.3 + i * cellH * 0.9, dir * (9 + i * 3), (i % 2 === 0 ? -1 : 1) * 2.6)
  })
}

function drawPhotos(dt: number): void {
  if (!ctx) return
  clear()
  ctx.fillStyle = palette.canvas
  ctx.fillRect(0, 0, w, h)
  for (const band of bands) {
    if (!band.strip) continue
    band.offset = (((band.offset + band.speed * dt) % band.stripW) + band.stripW) % band.stripW
    ctx.save()
    // 每行绕自身中心轻微倾斜，行与行交错成「墙」
    const cy = band.y + band.cellH / 2
    ctx.translate(w / 2, cy)
    ctx.rotate((band.angle * Math.PI) / 180)
    ctx.translate(-w / 2, -cy)
    for (let x = -band.offset; x < w; x += band.stripW) {
      ctx.drawImage(band.strip, x, band.y)
    }
    ctx.restore()
  }
  // 主题色遮罩：把照片压回背景，卡片与文字才是主角
  const g = ctx.createLinearGradient(0, 0, 0, h)
  g.addColorStop(0, withAlpha(palette.canvas, 0.55))
  g.addColorStop(0.5, withAlpha(palette.canvas, 0.32))
  g.addColorStop(1, withAlpha(palette.canvas, 0.62))
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, h)
}

/* ---------- 标志 ---------- */

const MARK_PERIOD = 4200
let markStart = 0

function drawMark(now: number): void {
  if (!ctx) return
  clear()
  if (!markStart) markStart = now
  const k = ((now - markStart) % MARK_PERIOD) / MARK_PERIOD
  // 阶段：0–.14 浮现 → .14–.4 双三角甩出回位 → .4–.74 静止 → .74–1 淡出放大
  const fadeIn = Math.min(1, k / 0.14)
  const fadeOut = k > 0.74 ? 1 - (k - 0.74) / 0.26 : 1
  const alpha = Math.max(0, Math.min(fadeIn, fadeOut))
  if (alpha <= 0.001) return
  const breathing = 0.94 + 0.06 * Math.min(1, k / 0.3)
  const exit = k > 0.74 ? 1 + (k - 0.74) * 0.35 : 1
  const scale = Math.min(w, h) * 0.0011 * breathing * exit
  const vb = MARK_VIEWBOX
  const ox = w / 2 - (vb.w * scale) / 2
  const oy = h / 2 - (vb.h * scale) / 2
  // 双三角甩出：快出慢收再回位，与 LogoMark 的 dash-a / dash-b 同拍
  const triA = k > 0.14 && k < 0.32 ? Math.sin(((k - 0.14) / 0.18) * Math.PI) * 12 : 0
  const triB = k > 0.18 && k < 0.4 ? Math.sin(((k - 0.18) / 0.22) * Math.PI) * 12 : 0
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.translate(ox, oy)
  ctx.scale(scale, scale)
  ctx.fillStyle = MARK_COLORS.main
  ctx.fill(mark.wingLeft)
  ctx.fill(mark.wingRight)
  ctx.save()
  ctx.translate(triA * 0.6, -triA * 0.32)
  ctx.fill(mark.triLeft)
  ctx.restore()
  ctx.save()
  ctx.translate(triB * 0.6, triB * 0.32)
  ctx.fill(mark.triRight)
  ctx.restore()
  ctx.fillStyle = MARK_COLORS.bar
  ctx.fill(mark.bar)
  ctx.restore()
}

/* ---------- 帧循环 ---------- */

function frame(now: number): void {
  raf = requestAnimationFrame(frame)
  if (now - lastFrame < FRAME_MS) return
  const dt = lastFrame ? Math.min(64, now - lastFrame) : 16
  lastFrame = now
  const effect = settings.bgCanvasEffect
  if (effect === 'ripple') {
    // 静置 3.5 秒自动泛起一圈：页面不至于死气沉沉
    if (now - lastAutoAt > 3500) {
      lastAutoAt = now
      addRipple(
        (canvasEl.value?.getBoundingClientRect().left ?? 0) + w * (0.3 + Math.random() * 0.4),
        (canvasEl.value?.getBoundingClientRect().top ?? 0) + h * (0.35 + Math.random() * 0.3),
        0.8,
      )
    }
    drawRipples(now)
  } else if (effect === 'photos') {
    if (!bands.length) void ensureBands()
    drawPhotos(dt / 1000)
  } else {
    drawMark(now)
  }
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

/** 什么时候真的画：预设是动效 + 页面可见 + 系统没要求减少动态效果 */
const shouldRun = computed(() => settings.bgPreset === 'canvas' && props.active && !reduced)

function sync(): void {
  if (!shouldRun.value) {
    stop()
    clear()
    return
  }
  resize()
  start()
}

/* ---------- 生命周期 ---------- */

const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
function onMotionChange(e: MediaQueryListEvent): void {
  reduced = e.matches
  sync()
}
function onVisibility(): void {
  if (document.visibilityState === 'hidden') stop()
  else if (shouldRun.value) start()
}

onMounted(() => {
  reduced = motionQuery.matches
  ro = new ResizeObserver(() => {
    resize()
    if (!shouldRun.value) return
    // 尺寸变化后立刻补一帧，避免停帧 / 重建期间留下空白
    if (settings.bgCanvasEffect === 'mark') drawMark(performance.now())
  })
  if (canvasEl.value) ro.observe(canvasEl.value)
  window.addEventListener('pointermove', onPointerMove, { passive: true })
  window.addEventListener('pointerdown', onPointerDown, { passive: true })
  motionQuery.addEventListener('change', onMotionChange)
  document.addEventListener('visibilitychange', onVisibility)
  sync()
})

onBeforeUnmount(() => {
  stop()
  ro?.disconnect()
  ro = null
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerdown', onPointerDown)
  motionQuery.removeEventListener('change', onMotionChange)
  document.removeEventListener('visibilitychange', onVisibility)
  bands = []
  ripples.length = 0
})

// 预设 / 动效款式 / 页面可见性变化：重设画布并重开帧循环
watch([shouldRun, () => settings.bgCanvasEffect], () => {
  bandKey = ''
  markStart = 0
  sync()
})

// 新增封面（刷新统计后到位）：照片墙重建条带
watch(
  () => Object.keys(ws.projectThumbs).length,
  () => {
    bandKey = ''
  },
)

// 主题切换：遮罩与线条颜色跟着换
watch(
  () => settings.theme,
  () => {
    refreshPalette()
    bandKey = ''
  },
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
