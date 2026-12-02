<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, toRaw, watch } from 'vue'
import { ChevronUp, Link2Off, MapPin, Minus, Pipette, Plus } from 'lucide-vue-next'
import AppButton from '@/components/ui/AppButton.vue'
import { useI18n } from '@/i18n'
import type { BackgroundLayer, ImageLayer, TextLayer, WatermarkLayer } from '@/types/watermark'
import {
  clamp01,
  CROP_MIN,
  cropQuad,
  cropRatioOf,
  cropRot,
  cropSourceSize,
  fitRectInQuad,
  fitScaleInQuad,
  FULL_CROP,
  moveRectInQuad,
  isCropRotated,
  type Crop,
  type CropQuad,
  type CropRect,
} from '@/types/adjust'
import { hitTest, layerAnchor, layerPivot, measureLayer } from '@/core/layout'
import { wmUnit } from '@/core/wmUnits'
import { drawLayers, type AssetMap } from '@/core/draw'
import {
  backgroundAspect,
  blurRadiusPx,
  layoutBackgroundFrame,
  paintOverlay,
  paintPhotoOnBackground,
  renderBlurredCover,
  type BgFrameLayout,
} from '@/core/bg'
import { renderClient } from '@/core/renderer'
import { isCapacitor } from '@/core/platform'
import { mobileLandscape } from '@/core/viewport'
import { resolveTokens } from '@/core/tokens'
import { clampPanAxis, rubberband } from '@/core/viewmotion'
import { useAdjustStore } from '@/stores/adjust'
import { toast } from '@/stores/toast'
import { useImagesStore } from '@/stores/images'
import { PREVIEW_CUSTOM_MAX, PREVIEW_CUSTOM_MIN, useSettingsStore } from '@/stores/settings'
import { useWatermarkStore } from '@/stores/watermark'
import { useWorkspaceStore } from '@/stores/workspace'

const props = withDefaults(
  defineProps<{
    /** 左侧被悬浮面板占用的宽度（CSS px），0 = 该侧没有展开的面板 */
    insetLeft?: number
    /** 右侧被悬浮面板占用的宽度（CSS px） */
    insetRight?: number
    /** 移动端底部抽屉占用的高度（CSS px），0 = 未弹起；预览中心相应上移 */
    panelBottomInset?: number
  }>(),
  { insetLeft: 0, insetRight: 0, panelBottomInset: 0 },
)

const emit = defineEmits<{ ctx: [e: MouseEvent]; relink: [id: string] }>()

const images = useImagesStore()
const wm = useWatermarkStore()
const adjust = useAdjustStore()
const settings = useSettingsStore()
const ws = useWorkspaceStore()
const { t } = useI18n()

const MAX_ZOOM = 12
const DBL_TAP_ZOOM = 2.5

/** 预设档位 → 精修长边上限 / 草稿长边上限 / 叠加层 DPR 上限 */
const PERF: Record<string, { final: number; draft: number; dprCap: number }> = {
  ultra: { final: 2400, draft: 1080, dprCap: 2 },
  high: { final: 1600, draft: 720, dprCap: 2 },
  balanced: { final: 1200, draft: 560, dprCap: 1.5 },
  eco: { final: 880, draft: 440, dprCap: 1 },
  minimal: { final: 640, draft: 320, dprCap: 1 },
}

/**
 * 自适应档的渲染长边范围：下限保证缩到很小时仍有可用清晰度，
 * 上限约束内存与解码开销（再高的倍率也不会无限吃显存）。
 */
const ADAPTIVE_MIN = 640
const ADAPTIVE_MAX = 3200

/** 自定义档位：精度（精修长边）无极可调，即时档与叠加层密度随之派生 */
function perfFor(q: string, custom: number): { final: number; draft: number; dprCap: number } {
  if (q === 'adaptive') return { final: ADAPTIVE_MAX, draft: 480, dprCap: 2 }
  if (q === 'custom') {
    const final = Math.min(PREVIEW_CUSTOM_MAX, Math.max(PREVIEW_CUSTOM_MIN, custom))
    return {
      final,
      draft: Math.max(320, Math.round(final * 0.45)),
      dprCap: final >= 1600 ? 2 : final >= 1200 ? 1.5 : 1,
    }
  }
  return PERF[q] ?? PERF.high!
}

/**
 * 自适应档当前需要的渲染长边：按「照片在屏幕上的实际像素」取景。
 * 放大时目标随之变大（≤ 源图原生长边 / ADAPTIVE_MAX），缩小时随之变小；
 * 不做这个换算的话，放大只是把同一张位图拉大，细节永远是糊的。
 */
function adaptiveLong(): number {
  const a = active.value
  const dpr = view.dpr || 1
  const fw = avail.w || view.w
  const fh = avail.h || view.h
  if (!a?.width || !a.height || !fw || !fh) return ADAPTIVE_MIN
  const geom = adjust.cropMode ? adjust.cropDraft : adjust.cropOf(a.id)
  const src = cropSourceSize(a.width, a.height, geom ?? undefined)
  // 裁剪编辑时显示整张变换后源图；其余情况画面只包含裁剪矩形
  const outW = Math.max(1, src.w * (adjust.cropMode ? 1 : (geom?.w ?? 1)))
  const outH = Math.max(1, src.h * (adjust.cropMode ? 1 : (geom?.h ?? 1)))
  const aspect = outW / outH
  // 适应窗口时照片的显示长边（CSS px）：等比放进可用区域
  const fitW = Math.min(fw, fh * aspect)
  const fitLong = Math.max(fitW, fitW / aspect)
  const wanted = Math.round(fitLong * zoom.value * dpr)
  const native = Math.max(outW, outH)
  return Math.max(320, Math.min(ADAPTIVE_MAX, native || ADAPTIVE_MAX, Math.max(ADAPTIVE_MIN, wanted)))
}

/** 即时（低清）渲染的自适应目标：约为精修目标的一半，拖动滑杆时先给一版能看的 */
function adaptiveDraftLong(): number {
  if (settings.previewQuality !== 'adaptive') return perf.value.draft
  return Math.min(1200, Math.max(480, Math.round(adaptiveLong() * 0.5)))
}

const frame = ref<HTMLDivElement | null>(null)
const cvBase = ref<HTMLCanvasElement | null>(null)
const cvOverlay = ref<HTMLCanvasElement | null>(null)

const view = reactive({ w: 0, h: 0, dpr: 1 })
/**
 * 可用区域（CSS px，相对 frame）：左右两侧的悬浮面板各让出自己那一侧，
 * 图片的适应与居中都以这块区域为基准，面板收起后平滑归位。
 */
const avail = reactive({ x: 0, y: 0, w: 0, h: 0 })
let availAnim = 0
/** 视图缩放：1 = 适应窗口，下限见 minZoom */
const zoom = ref(1)
/** 平移（CSS px，相对可用区域中心） */
const pan = reactive({ x: 0, y: 0 })

/** 最近一次绘制结果在画布（设备像素）中的映射，用于命中测试与选框换算。 */
const resultMap = reactive({ w: 0, h: 0, scale: 1, ox: 0, oy: 0 })

const selRect = ref<{
  left: number
  top: number
  width: number
  height: number
  rotate: number
} | null>(null)
/** 底图正在渲染（低清刷新或精修进行中），用于加载提示 */
const rendering = ref(false)
/** 吸附参考线（图片坐标系中的 x/y），拖动中显示 */
const snapLines = ref<{ x?: number; y?: number } | null>(null)

let mctx: CanvasRenderingContext2D | null = null
let srcBitmap: ImageBitmap | null = null
let srcId: string | null = null
/** 合成结果位图缓存：缩放/平移只重绘，不重新渲染 */
let resultBmp: ImageBitmap | null = null
/** resultBmp/resultMap 所属的照片：与 active 不一致时交互手势必须停用 */
let resultId: string | null = null
/** 照片（不含边框环带）在 resultBmp 中的几何：背景水印的主线程组合用 */
const resultPhoto = reactive({
  offset: { x: 0, y: 0 },
  size: { w: 0, h: 0 },
})
/** 背景水印组合布局：照片矩形在画布（resultMap 坐标系）中的位置，拖动照片手势用 */
let bgLayout: BgFrameLayout | null = null
/** 背景模糊位图缓存：key = 源标识|模糊量|尺寸，拖模糊滑杆时按 LRU 淘汰 */
const bgBlurCache = new Map<string, OffscreenCanvas>()
let baseSeq = 0
let finalTimer: number | null = null
let settleTimer: number | null = null
let overlayRaf = false
let viewAnim = 0
let ro: ResizeObserver | null = null
/** 水印素材位图缓存：叠加层在主线程直接绘制 */
const assetBmps: AssetMap = new Map()

const active = computed(() => images.active)
/** 当前照片的原文件还没读入（安卓大图从磁盘流式读取需要时间） */
const activeLoading = computed(() => !!active.value && !active.value.blob && !active.value.missing)

/**
 * 预览上屏状态：loading = 原文件读入中；rendering = 已读入、首帧合成还没画出来；
 * ready = 结果已上屏（之后的精修只做无感替换）；failed = 解码 / 渲染失败，
 * 画面留空、不再转圈；idle = 没有可渲染的照片
 */
type PaintState = 'idle' | 'loading' | 'rendering' | 'ready' | 'failed'
const paint = ref<PaintState>('idle')

/** 居中加载动画对应的状态：原文件读入中或首帧合成中 */
const showLoader = computed(() => paint.value === 'loading' || paint.value === 'rendering')

/**
 * 加载动画的宽限期（ms）：合成够快（桌面切小图）时不出动画，画布直接替换，
 * 不然每切一张都要闪一下；超过这个时间还没好才淡入动画、隐藏画布，
 * 结果就绪后画布再淡入
 */
const LOADER_GRACE = 140
const loaderVisible = ref(false)
let loaderTimer = 0
watch(
  showLoader,
  (on) => {
    window.clearTimeout(loaderTimer)
    if (on) {
      loaderTimer = window.setTimeout(() => (loaderVisible.value = true), LOADER_GRACE)
    } else {
      loaderVisible.value = false
    }
  },
  { immediate: true },
)
const loaderText = computed(() =>
  paint.value === 'loading' ? t('正在载入照片…') : t('正在渲染…'),
)
/** 当前照片源文件失联：底图渲染不出内容，占位视图说明原因并给重定位入口 */
const activeMissing = computed(() => active.value?.missing === true)
const hasSelection = computed(() => !!wm.selectedId)
/** 可缩放 / 旋转的选中层：边框与背景层没有独立几何，不显示变换手柄 */
const transformableSel = computed(() => {
  const s = wm.selected
  return !!s && s.type !== 'border' && s.type !== 'background'
})
// 最小缩放只由「最小缩放」设置决定（30%–100%）。默认缩放不参与这里：
// 它只管首次打开项目时停在哪一档，两者各管各的
const minZoom = computed(() => Math.min(1, Math.max(0.3, settings.minZoom)))
const perf = computed(() => perfFor(settings.previewQuality, settings.previewQualityValue))

/* ---------- 可用区域：悬浮面板让位，中心偏移到剩余空白 ---------- */

interface Rect {
  x: number
  y: number
  w: number
  h: number
}

function targetAvail(): Rect {
  // 两侧合计最多让到只剩 160px：窗口很窄、操作面板与侧边照片栏都在时，
  // 照片不至于被挤没（按比例各让一步）
  const room = Math.max(0, view.w - 160)
  let left = Math.max(0, props.insetLeft)
  let right = Math.max(0, props.insetRight)
  const sum = left + right
  if (sum > room && sum > 0) {
    left = (left / sum) * room
    right = (right / sum) * room
  }
  const maxBottom = Math.max(0, view.h - 80)
  const bottom = Math.min(Math.max(0, props.panelBottomInset), maxBottom)
  return {
    x: left,
    y: 0,
    w: view.w - left - right,
    h: view.h - bottom,
  }
}

/** 面板展开/收起/换边时可用区域平滑过渡（可被下一次变化接管） */
function startAvailAnim(target: Rect): void {
  if (availAnim) cancelAnimationFrame(availAnim)
  const from = { x: avail.x, y: avail.y, w: avail.w, h: avail.h }
  const t0 = performance.now()
  const dur = 220
  const step = (t: number): void => {
    const k = Math.min(1, (t - t0) / dur)
    const e = 1 - Math.pow(1 - k, 3)
    avail.x = from.x + (target.x - from.x) * e
    avail.y = from.y + (target.y - from.y) * e
    avail.w = from.w + (target.w - from.w) * e
    avail.h = from.h + (target.h - from.h) * e
    drawBase()
    drawOverlay()
    if (k < 1) availAnim = requestAnimationFrame(step)
    else {
      availAnim = 0
      // 让位动画结束后按新基准收紧一次，避免图片停到面板底下
      hardClampPan()
      drawBase()
      drawOverlay()
    }
  }
  availAnim = requestAnimationFrame(step)
}

const availCx = (): number => avail.x + avail.w / 2
const availCy = (): number => avail.y + avail.h / 2

/**
 * 加载动画的位置框：与底图共用同一块「可用区域」——竖屏让开底部面板，
 * 横屏让开左右两块面板，动画就落在照片将要出现的那片空白中心。
 * 可用区域尚未量出时返回 undefined，退回 CSS 的整框居中。
 */
const loaderBox = computed(() => {
  if (avail.w <= 0 || avail.h <= 0) return undefined
  return {
    left: `${avail.x}px`,
    top: `${avail.y}px`,
    right: 'auto',
    bottom: 'auto',
    width: `${avail.w}px`,
    height: `${avail.h}px`,
  }
})

watch(
  [() => props.insetLeft, () => props.insetRight, () => props.panelBottomInset, () => view.w, () => view.h],
  () => {
    // 局部变量避开 useI18n 的 t()，避免同名遮蔽
    const target = targetAvail()
    // 首次（或从无到有）直接就位，之后的变化平滑过渡
    if (!view.w || avail.w <= 0) {
      Object.assign(avail, target)
      return
    }
    startAvailAnim(target)
  },
  { immediate: true },
)

/* ---------- 缩放预设 ---------- */

const zoomMenuOpen = ref(false)

const ZOOM_PRESETS: { label: string; value: number | 'fit' }[] = [
  { label: '50%', value: 0.5 },
  { label: '100%', value: 1 },
  { label: '125%', value: 1.25 },
  { label: '150%', value: 1.5 },
  { label: '适应窗口', value: 'fit' },
]

/** 缩放档位：药丸的加减按钮在相邻档位间移动，放大越多步子越大 */
const ZOOM_STEPS = [0.3, 0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4, 6, 8, MAX_ZOOM]

/**
 * 药丸加减一档：以视图中心为锚缩放（中心下的内容不动），平移量按比例跟随，
 * 再由边界钳制收住。当前值正好在档位上时取相邻档，落在两档之间时取更近的
 * 那一档方向上的下一档。
 */
function stepZoom(dir: 1 | -1): void {
  zoomMenuOpen.value = false
  const cur = zoom.value
  const next =
    dir > 0
      ? ZOOM_STEPS.find((z) => z > cur + 0.001)
      : [...ZOOM_STEPS].reverse().find((z) => z < cur - 0.001)
  const target = Math.min(MAX_ZOOM, Math.max(minZoom.value, next ?? (dir > 0 ? MAX_ZOOM : minZoom.value)))
  if (Math.abs(target - cur) < 0.0005) return
  // 动画过程中不做边界钳制，目标平移量先按新缩放收进合法范围
  const k = target / cur
  const d = displaySize()
  const tx = clampPanAxis(pan.x * k, d.w, avail.w, target, false, settings.panMargin)
  const ty = clampPanAxis(pan.y * k, d.h, avail.h, target, false, settings.panMargin)
  animateViewTo(target, tx, ty)
}

/** 药丸加减按钮的可用态：已到最小缩放 / 最大倍率时对应一侧禁用 */
const canZoomOut = computed(() => zoom.value > minZoom.value + 0.001)
const canZoomIn = computed(() => zoom.value < MAX_ZOOM - 0.001)

/**
 * 左下角浮层（缩放药丸 / 渲染与取样提示）的水平位置：让开左侧展开的悬浮面板，
 * 否则会被面板盖住点不到；过渡与可用区域的让位动画同拍（220ms）。
 */
const cornerStyle = computed(() => ({
  left: `calc(${props.insetLeft}px + 10px${mobileLandscape.value ? '' : ' + var(--safe-left)'})`,
}))

/** 提供给右键菜单等外部调用 */
function setZoom(z: number): void {
  zoomMenuOpen.value = false
  stopViewAnim()
  zoom.value = Math.min(MAX_ZOOM, Math.max(minZoom.value, z))
  hardClampPan()
  drawBase()
  drawOverlay()
  scheduleHiRes()
}

function fitView(): void {
  zoomMenuOpen.value = false
  stopViewAnim()
  animateViewTo(1, 0, 0)
}

function applyPreset(v: number | 'fit'): void {
  if (v === 'fit') fitView()
  else setZoom(v)
}

/**
 * 把选中的水印图层对齐到照片中线（右键「水平 / 垂直居中」用）。
 * 定位点 = 锚点 + 偏移，这里按当前像素尺度反算出让 pivot 落在中线上的 offset。
 */
function centerSelected(axis: 'x' | 'y'): void {
  const region = wmRect()
  const list = resolvedLayers()
  const unit = wmUnit(region.w, region.h)
  const ids = [...wm.selection]
  for (const id of ids) {
    const l = wm.editTarget().find((x) => x.id === id)
    if (!l || l.type === 'border' || l.type === 'background') continue
    const a = layerAnchor(l, region.w, region.h, list, measureContext())
    const mid = axis === 'x' ? region.w / 2 : region.h / 2
    const patch =
      axis === 'x'
        ? { offsetX: Math.round((mid - a.x) / unit) }
        : { offsetY: Math.round((mid - a.y) / unit) }
    wm.update(id, patch)
  }
  scheduleOverlay()
}

defineExpose({ fitView, setZoom, resetView, centerSelected })

function closeZoomMenu(): void {
  zoomMenuOpen.value = false
}
function onZoomKey(e: KeyboardEvent): void {
  if (e.key === 'Escape') zoomMenuOpen.value = false
}
watch(zoomMenuOpen, (v) => {
  if (v) {
    window.setTimeout(() => document.addEventListener('click', closeZoomMenu), 0)
    document.addEventListener('keydown', onZoomKey)
  } else {
    document.removeEventListener('click', closeZoomMenu)
    document.removeEventListener('keydown', onZoomKey)
  }
})

function measureContext(): CanvasRenderingContext2D {
  if (!mctx) {
    mctx = document.createElement('canvas').getContext('2d') as CanvasRenderingContext2D
  }
  return mctx
}

/** 当前主题的强调色：随主题切换（画布上的参考线 / 锚点都用它） */
function accentCss(): string {
  return getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#ffa72f'
}

function resolvedLayer(l: WatermarkLayer): WatermarkLayer {
  if (l.type !== 'text') return l
  const a = active.value
  return { ...l, content: resolveTokens(l.content, a?.exif, a?.baseName) }
}

function resolvedLayers(): WatermarkLayer[] {
  // 先取纯数据副本，再做令牌替换（响应式 Proxy 无法直接用于克隆）；
  // 用当前照片生效的图层（单独水印优先，否则全局）
  const a = active.value
  const list = wm.effectiveLayers(a?.id ?? null)
  return list.map((l) =>
    l.type === 'text'
      ? { ...l, content: resolveTokens(l.content, a?.exif, a?.baseName) }
      : l,
  )
}

/* ---------- 背景水印：主线程组合（背景与照片效果不进 Worker，拖动零往返） ---------- */

/** 当前照片生效的可见背景层（含「仅当前照片」覆盖应用）。列表靠前者在上。 */
function backgroundLayers(): BackgroundLayer[] {
  const a = active.value
  const list = resolvedLayers().filter(
    (l): l is BackgroundLayer => l.type === 'background' && l.visible,
  )
  const ov = wm.bgOverrideFor(a?.id ?? null)
  if (!ov) return list
  // 覆盖作用于第一层（布局层）：这张照片的背景图改用覆盖素材
  return list.map((l, i) =>
    i === 0
      ? { ...l, source: 'custom' as const, assetId: ov.assetId, aspect: ov.aspect ?? l.aspect }
      : l,
  )
}

/** 背景位图来源：custom 取素材缓存；self 取当前照片（resultBmp 的照片部分）。 */
function backgroundSource(l: BackgroundLayer): {
  bmp: ImageBitmap
  rect?: { x: number; y: number; w: number; h: number }
} | null {
  if (l.source === 'custom' && l.assetId) {
    const bmp = assetBmps.get(l.assetId)
    return bmp ? { bmp } : null
  }
  if (!resultBmp || !resultPhoto.size.w || !resultPhoto.size.h) return null
  return {
    bmp: resultBmp,
    rect: {
      x: resultPhoto.offset.x,
      y: resultPhoto.offset.y,
      w: resultPhoto.size.w,
      h: resultPhoto.size.h,
    },
  }
}

/** 带缓存的模糊背景：key = 源标识 | 模糊量 | 尺寸，拖滑杆时 LRU 淘汰。 */
function blurredCover(l: BackgroundLayer, fw: number, fh: number): OffscreenCanvas | null {
  const src = backgroundSource(l)
  if (!src) return null
  const blur = blurRadiusPx(l, fw, fh)
  const ident = l.source === 'custom' ? `a:${l.assetId}` : `p:${resultId ?? ''}`
  const key = `${ident}|${blur.toFixed(1)}|${fw}x${fh}`
  const hit = bgBlurCache.get(key)
  if (hit) return hit
  const out = renderBlurredCover(src.bmp, fw, fh, blur, src.rect)
  if (bgBlurCache.size >= 4) {
    const oldest = bgBlurCache.keys().next().value as string | undefined
    if (oldest) bgBlurCache.delete(oldest)
  }
  bgBlurCache.set(key, out)
  return out
}

/* ---------- 分层渲染：Worker 只负责底图（解码+调节），水印叠加层在主线程 ---------- */

let draftInFlight = false
let draftQueued = false

/**
 * 低清即时渲染：同一时刻只允许一个在途任务。
 * 拖动滑杆时逐帧请求会被合并——在途任务完成后若参数又变过，用最新参数补一帧，
 * 避免任务在 Worker 里排队堆积、延迟越滚越大。
 */
function scheduleDraft(): void {
  if (draftInFlight) {
    draftQueued = true
    return
  }
  draftInFlight = true
  void renderBase(true).finally(() => {
    draftInFlight = false
    if (draftQueued) {
      draftQueued = false
      scheduleDraft()
    }
  })
}

let finalInFlight = false
let finalQueued = false

/**
 * 精修渲染：同一时刻只保留一趟在途。两条触发路径叠在一起（切图未完成又
 * 缩放、旋转未完成又改参数）会把同一张大图并发解码两次，是安卓卡顿的
 * 来源之一；在途期间的新请求等它结束后补一趟
 */
function runFinal(delay: number): void {
  if (finalTimer) window.clearTimeout(finalTimer)
  finalTimer = window.setTimeout(() => {
    finalTimer = null
    if (finalInFlight) {
      finalQueued = true
      return
    }
    finalInFlight = true
    rendering.value = true
    void renderBase(false)
      .catch(() => undefined)
      .finally(() => {
        finalInFlight = false
        if (finalQueued) {
          finalQueued = false
          runFinal(0)
          return
        }
        rendering.value = false
      })
  }, delay)
}

function scheduleBase(): void {
  if (!active.value) return
  rendering.value = true
  // 安卓换图只走一趟精修：「低清 + 精修」要把同一张大图解码两次，第二趟
  // 恰好压在加载动画淡入的工夫上。屏上还没有这张照片的结果时直接解码到目标
  // 尺寸；已有结果在屏上（拖滑杆 / 进出裁剪）仍走低清即时刷新
  if (isCapacitor && resultId !== active.value.id) {
    runFinal(0)
    return
  }
  scheduleDraft()
  // 停顿 300ms 后再请求一次全分辨率精修
  runFinal(300)
}

function scheduleOverlay(): void {
  if (overlayRaf) return
  overlayRaf = true
  requestAnimationFrame(() => {
    overlayRaf = false
    // 素材齐备时同步绘制（即时反馈）；缺素材先画已有内容，加载后补一帧
    if (!hasMissingAssets()) {
      drawBase()
      drawOverlay()
      return
    }
    void syncAssets().then(() => {
      drawBase()
      drawOverlay()
    })
  })
}

function hasMissingAssets(): boolean {
  const list = resolvedLayers()
  if (list.some((l) => l.type === 'image' && !assetBmps.has((l as { assetId: string }).assetId)))
    return true
  for (const l of list) {
    if (l.type === 'background' && l.visible && l.source === 'custom' && l.assetId) {
      if (!assetBmps.has(l.assetId)) return true
    }
  }
  const ov = wm.bgOverrideFor(active.value?.id ?? null)
  return !!ov && !assetBmps.has(ov.assetId)
}

/**
 * 当前照片的源位图（按需解码到 targetLong 长边，不超过原生尺寸）。
 * 安卓 WebView 上解码一张 50MP 要数秒、RGBA 位图上百 MB，而预览输出长边
 * 有上限（≤ 精修档位），按目标尺寸解码后位图只有几 MB，Worker 侧的
 * 缩放与传输也随之变轻。缓存长边够用即复用，放大到更高需求才重解码。
 */
async function ensureBitmap(targetLong: number): Promise<ImageBitmap | null> {
  const a = active.value
  if (!a || !a.blob) return null
  if (
    srcBitmap &&
    srcId === a.id &&
    Math.max(srcBitmap.width, srcBitmap.height) >= Math.max(1, targetLong) - 2
  ) {
    return srcBitmap
  }
  if (srcBitmap) {
    srcBitmap.close()
    srcBitmap = null
    srcId = null
  }
  try {
    const long = Math.max(a.width, a.height) || 0
    const k = long > targetLong ? targetLong / long : 1
    srcBitmap = await createImageBitmap(
      a.blob,
      k < 1
        ? {
            imageOrientation: 'from-image',
            resizeWidth: Math.max(1, Math.round(a.width * k)),
            resizeHeight: Math.max(1, Math.round(a.height * k)),
          }
        : { imageOrientation: 'from-image' },
    )
    srcId = a.id
    return srcBitmap
  } catch {
    return null
  }
}

/** 清空底图与映射：画面保留旧照片内容会误导交互（尤其裁剪按旧画面取框） */
function clearResult(): void {
  resultBmp?.close()
  resultBmp = null
  resultId = null
  resultPhoto.offset = { x: 0, y: 0 }
  resultPhoto.size = { w: 0, h: 0 }
  bgLayout = null
  resultMap.w = 0
  resultMap.h = 0
  resultMap.scale = 1
  resultMap.ox = 0
  resultMap.oy = 0
  selRect.value = null
  for (const c of [cvBase.value, cvOverlay.value]) {
    const ctx = c?.getContext('2d')
    if (ctx) ctx.clearRect(0, 0, c!.width, c!.height)
  }
}

async function renderBase(draft: boolean): Promise<void> {
  const a = active.value
  if (!a || !cvBase.value) return
  const seq = ++baseSeq
  const viewLong = Math.max(view.w, view.h) * view.dpr || 800
  const adaptive = settings.previewQuality === 'adaptive'
  // 即时刷新用「不低于当前显示分辨率」的档位：替换位图时尺寸不变，避免画面忽糊忽清地闪烁
  const currentLong = resultBmp ? Math.max(resultBmp.width, resultBmp.height) : 0
  const maxLong = draft
    ? Math.max(adaptiveDraftLong(), currentLong)
    : adaptive
      ? adaptiveLong()
      : Math.min(perf.value.final, viewLong)
  const bmp = await ensureBitmap(maxLong)
  if (!bmp) {
    // 照片文件未装载（后台渐进补齐中）或解码失败：清掉旧画面，
    // 新照片渲染出来之前不允许按旧画面取裁剪框 / 拖图层。
    // 已被更新的请求取代时不能动画面——屏上可能是新照片刚画好的结果
    if (seq !== baseSeq) return
    clearResult()
    paint.value = a.blob ? 'failed' : 'loading'
    return
  }
  srcBitmap = null // 即将转移给 Worker
  try {
    // 裁剪编辑中渲染「变换后全图」（框外要可见），确认后按矩形取样；
    // 翻转与旋转在两种状态下都生效。crops 里存的是响应式代理，
    // 传 Worker 前必须拍平为纯数据，否则结构化克隆失败、渲染静默中断
    const d = adjust.cropMode ? adjust.cropDraft : undefined
    const sel = adjust.cropMode
      ? { x: 0, y: 0, w: 1, h: 1, rot: d?.rot, flipH: d?.flipH, flipV: d?.flipV }
      : adjust.cropOf(a.id)
    const crop = sel ? { ...sel } : undefined
    // 边框与背景层由 Worker 处理（拍平为纯数据）：边框有背景时画环带、
    // 无背景时扩展画布；背景位图本身预览阶段由主线程组合。裁剪编辑时
    // 两者都不加，保持裁剪框坐标系
    const baseLayers = adjust.cropMode
      ? []
      : resolvedLayers()
          .filter((l) => l.type === 'border' || l.type === 'background')
          .map((l) => structuredClone(toRaw(l)))
    const res = await renderClient.renderPreview(
      bmp,
      [],
      baseLayers,
      adjust.snapshotFor(a.id),
      maxLong,
      crop,
    )
    if (seq !== baseSeq || a.id !== active.value?.id) {
      // 已被更新的请求取代（或用户已切走）：本次输出作废，归还的源位图与
      // 输出位图都要释放，否则既泄漏内存，丢失的 srcBack 还会迫使下一次
      // 渲染重新解码
      res.bitmap.close()
      res.srcBack.close()
      return
    }
    srcBitmap = res.srcBack
    srcId = a.id
    if (resultBmp) resultBmp.close()
    resultBmp = res.bitmap
    resultId = a.id
    resultPhoto.offset = { ...res.photoOffset }
    resultPhoto.size = { ...res.photoSize }
    // 新几何（换照片 / 进出裁剪）可能让当前平移越界：按新画面夹紧一次
    hardClampPan()
    drawBase()
    // 首帧合成上屏：画布从加载动画下淡入（见 paint / loaderVisible）
    paint.value = 'ready'
    // 走 scheduleOverlay 而不是直接 drawOverlay：首次渲染时素材位图尚未加载，
    // 需要它内部的 syncAssets 补齐后再画一帧，否则要点一下画布才出水印
    scheduleOverlay()
  } catch (err) {
    console.error("底图渲染失败", err)
    srcBitmap = null
    srcId = null
    if (seq === baseSeq) paint.value = 'failed'
  }
}

/* ---------- 旋转 / 翻转的即时粗渲：低清位图缓存 + 主线程绘制 ---------- */

/** 裁剪模式下的一次性低清解码：拖动旋转时主线程逐帧绘制，不再每帧进 Worker */
let cropPreviewBmp: ImageBitmap | null = null
let cropPreviewId: string | null = null

async function ensureCropPreview(): Promise<ImageBitmap | null> {
  const a = active.value
  // 尺寸未知（照片还没装载）时不解码，等装载后由渲染流程补
  if (!a?.blob || !a.width || !a.height) return null
  if (cropPreviewBmp && cropPreviewId === a.id) return cropPreviewBmp
  releaseCropPreview()
  try {
    const long = Math.max(a.width, a.height) || 1
    const target = Math.min(1100, long)
    cropPreviewBmp = await createImageBitmap(a.blob, {
      resizeWidth: Math.max(1, Math.round((a.width / long) * target)),
      resizeHeight: Math.max(1, Math.round((a.height / long) * target)),
    })
    cropPreviewId = a.id
  } catch {
    cropPreviewBmp = null
  }
  return cropPreviewBmp
}

function releaseCropPreview(): void {
  cropPreviewBmp?.close()
  cropPreviewBmp = null
  cropPreviewId = null
}

/**
 * 旋转 / 翻转的即时粗渲：按 Worker 同一几何（翻转 → 旋转 → 轴对齐包围盒）
 * 把低清全图画到底图画布并更新映射，拖动中实时跟手；停顿后仍由 Worker 精修。
 */
function drawRotatedDraft(): void {
  const canvas = cvBase.value
  const a = active.value
  const d = adjust.cropDraft
  if (!canvas || !d || !a) return
  // 低清位图必须属于当前照片：切照片后缓存还挂着旧图时，
  // 旋转粗渲会把上一张画出来旋转（随后精修又跳回，肉眼可见串图）
  if (!cropPreviewBmp || cropPreviewId !== a.id) {
    void ensureCropPreview().then((bmp) => {
      if (bmp && adjust.cropDraft) drawRotatedDraft()
    })
    return
  }
  const bmp = cropPreviewBmp
  const dpr = view.dpr || 1
  const cw = Math.max(1, Math.round(view.w * dpr))
  const ch = Math.max(1, Math.round(view.h * dpr))
  if (canvas.width !== cw) canvas.width = cw
  if (canvas.height !== ch) canvas.height = ch
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const s = cropSourceSize(bmp.width, bmp.height, d)
  const fit = Math.min((avail.w * dpr) / s.w, (avail.h * dpr) / s.h)
  const scale = fit * zoom.value
  const ox = avail.x * dpr + (avail.w * dpr - s.w * scale) / 2 + pan.x * dpr
  const oy = avail.y * dpr + (avail.h * dpr - s.h * scale) / 2 + pan.y * dpr
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, cw, ch)
  ctx.imageSmoothingQuality = 'high'
  ctx.translate(ox + (s.w * scale) / 2, oy + (s.h * scale) / 2)
  ctx.scale(scale, scale)
  ctx.rotate((cropRot(d) * Math.PI) / 180)
  ctx.scale(d.flipH ? -1 : 1, d.flipV ? -1 : 1)
  ctx.drawImage(bmp, -bmp.width / 2, -bmp.height / 2)
  resultMap.w = s.w
  resultMap.h = s.h
  resultMap.scale = scale
  resultMap.ox = ox
  resultMap.oy = oy
  bgLayout = null
  drawOverlay()
}

/** 保持素材位图缓存与图层引用一致（异步加载缺失项后重绘叠加层）。 */
async function syncAssets(): Promise<void> {
  const needed = new Set<string>()
  for (const l of resolvedLayers()) {
    if (l.type === 'image') needed.add((l as { assetId: string }).assetId)
    else if (l.type === 'background' && l.visible && l.source === 'custom' && l.assetId)
      needed.add(l.assetId)
  }
  // 「仅当前照片」的背景覆盖图同样参与预览组合
  const ov = wm.bgOverrideFor(active.value?.id ?? null)
  if (ov) needed.add(ov.assetId)
  let dirty = false
  for (const key of [...assetBmps.keys()]) {
    if (!needed.has(key)) {
      assetBmps.get(key)?.close()
      assetBmps.delete(key)
      dirty = true
    }
  }
  const missing = [...needed].filter((id) => !assetBmps.has(id))
  if (missing.length) {
    // 以当前照片实际生效的图层为准收集（独立水印副本可能引用别的素材）
    const payloads = await wm.assetPayloads(resolvedLayers())
    for (const p of payloads) {
      if (!assetBmps.has(p.id)) {
        try {
          assetBmps.set(p.id, await createImageBitmap(p.blob))
        } catch {
          /* 无效素材跳过 */
        }
      }
    }
    dirty = true
  }
  if (dirty) {
    drawBase()
    drawOverlay()
  }
}

/** 把缓存的结果位图绘制到底图画布，并更新映射。有背景水印时主线程组合
 *  背景与照片（Worker 只输出照片 + 边框环带），拖动 / 滑杆即时跟手。 */
function drawBase(): void {
  const canvas = cvBase.value
  const bmp = resultBmp
  if (!canvas || !bmp) return
  const dpr = view.dpr || 1
  const cw = Math.max(1, Math.round(view.w * dpr))
  const ch = Math.max(1, Math.round(view.h * dpr))
  if (canvas.width !== cw) canvas.width = cw
  if (canvas.height !== ch) canvas.height = ch
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  // 背景水印布局：画布尺寸与照片矩形由第一个可见背景层决定（与导出一致）
  const bgList = adjust.cropMode ? [] : backgroundLayers()
  const layout =
    bgList.length > 0 && resultPhoto.size.w > 0 && resultPhoto.size.h > 0
      ? layoutBackgroundFrame(
          bgList[0],
          resultPhoto.size.w,
          resultPhoto.size.h,
          backgroundAspect(bgList[0], resultPhoto.size.w, resultPhoto.size.h),
        )
      : null
  const W = layout ? layout.frameW : bmp.width
  const H = layout ? layout.frameH : bmp.height
  // 适应与居中都基于可用区域：面板占住一侧时，中心偏移到剩余空白
  const fit = Math.min((avail.w * dpr) / W, (avail.h * dpr) / H)
  const scale = fit * zoom.value
  const ox = avail.x * dpr + (avail.w * dpr - W * scale) / 2 + pan.x * dpr
  const oy = avail.y * dpr + (avail.h * dpr - H * scale) / 2 + pan.y * dpr
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, cw, ch)
  ctx.imageSmoothingQuality = 'high'
  ctx.translate(ox, oy)
  ctx.scale(scale, scale)

  const light = document.documentElement.dataset.mode === 'light'
  if (layout) {
    bgLayout = layout
    // 背景（列表靠前者更贴近照片 → 从末尾往前铺），模糊位图走缓存；
    // 每层铺完后叠各自的颜色遮罩（照片之下）
    for (let i = bgList.length - 1; i >= 0; i--) {
      const blurred = blurredCover(bgList[i], layout.frameW, layout.frameH)
      if (blurred) ctx.drawImage(blurred, 0, 0, layout.frameW, layout.frameH)
      paintOverlay(ctx, bgList[i], layout.frameW, layout.frameH)
    }
    const borders = resolvedLayers().filter(
      (l): l is import('@/types/watermark').BorderLayer => l.type === 'border' && l.visible,
    )
    paintPhotoOnBackground(
      ctx,
      bmp,
      resultPhoto.size.w,
      resultPhoto.size.h,
      layout,
      bgList[0],
      borders,
    )
  } else {
    bgLayout = null
    ctx.save()
    if (isCapacitor) {
      // 安卓不带投影：阴影要逐帧模糊整张位图，平移 / 缩放时是掉帧的直接来源
      ctx.drawImage(bmp, 0, 0)
    } else {
      // 投影让照片贴在底色上仍有层次（明暗随主题 mode）
      ctx.shadowColor = light ? 'rgba(0, 0, 0, 0.2)' : 'rgba(0, 0, 0, 0.55)'
      ctx.shadowBlur = 22 / scale
      ctx.shadowOffsetY = 5 / scale
      ctx.drawImage(bmp, 0, 0)
    }
    ctx.restore()
  }
  // 1px 细描边：极浅照片在纯白底上也能看清边界
  ctx.strokeStyle = light ? 'rgba(0, 0, 0, 0.14)' : 'rgba(255, 255, 255, 0.1)'
  ctx.lineWidth = 1 / scale
  ctx.strokeRect(0, 0, W, H)
  resultMap.w = W
  resultMap.h = H
  resultMap.scale = scale
  resultMap.ox = ox
  resultMap.oy = oy
}

/** 水印叠加层：主线程矢量绘制，拖动时只重绘这一层，不再经过 Worker。 */
function drawOverlay(): void {
  const canvas = cvOverlay.value
  // 映射始终基于 resultMap：正常路径为 Worker 输出位图，旋转粗渲时为
  // 「旋转包围盒 × 低清尺寸」——保证叠加层与底图共用同一坐标系不错位
  if (!canvas || !resultMap.w || !resultMap.h) return
  const dpr = Math.min(view.dpr || 1, perf.value.dprCap)
  const cw = Math.max(1, Math.round(view.w * dpr))
  const ch = Math.max(1, Math.round(view.h * dpr))
  if (canvas.width !== cw) canvas.width = cw
  if (canvas.height !== ch) canvas.height = ch
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const fit = Math.min((avail.w * dpr) / resultMap.w, (avail.h * dpr) / resultMap.h)
  const scale = fit * zoom.value
  const ox = avail.x * dpr + (avail.w * dpr - resultMap.w * scale) / 2 + pan.x * dpr
  const oy = avail.y * dpr + (avail.h * dpr - resultMap.h * scale) / 2 + pan.y * dpr
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, cw, ch)
  ctx.translate(ox, oy)
  ctx.scale(scale, scale)

  const layers = resolvedLayers()
  // 水印坐标系：背景水印存在时是照片区域，否则是整幅画面（含边框环带）
  const wmRect = bgLayout
    ? { x: bgLayout.photoX, y: bgLayout.photoY, w: bgLayout.photoW, h: bgLayout.photoH }
    : { x: 0, y: 0, w: resultMap.w, h: resultMap.h }
  const draft = adjust.cropMode ? adjust.cropDraft : null
  if (draft) {
    // 裁剪编辑时不渲染任何水印：边框 / 背景已在底图侧排除，文字 / 图片层
    // 也整体跳过，画面上只剩照片与裁剪框，取景不被水印干扰
    drawCropChrome(ctx, draft, scale, dpr)
    selRect.value = null
    return
  }

  ctx.save()
  ctx.translate(wmRect.x, wmRect.y)
  drawLayers(ctx, wmRect.w, wmRect.h, layers, assetBmps)
  ctx.restore()

  // 吸附参考线（画在水印坐标系里，随照片区域偏移）
  const snap = snapLines.value
  if (snap) {
    ctx.save()
    ctx.translate(wmRect.x, wmRect.y)
    ctx.strokeStyle = accentCss()
    ctx.globalAlpha = 0.9
    ctx.lineWidth = 1 / scale
    ctx.setLineDash([6 / scale, 4 / scale])
    if (snap.x !== undefined) {
      ctx.beginPath()
      ctx.moveTo(snap.x, 0)
      ctx.lineTo(snap.x, wmRect.h)
      ctx.stroke()
    }
    if (snap.y !== undefined) {
      ctx.beginPath()
      ctx.moveTo(0, snap.y)
      ctx.lineTo(wmRect.w, snap.y)
      ctx.stroke()
    }
    ctx.restore()
  }

  // 选中图层的锚点十字（边框 / 背景层覆盖全画布、无定位锚点）
  const sel = wm.selected
  if (sel && sel.type !== 'border' && sel.type !== 'background') {
    // 与绘制一致：父级锚点依赖解析令牌后的文字尺寸，选中框与锚点十字也用解析副本
    const resolvedSel =
      resolvedLayers().find(
        (l): l is TextLayer | ImageLayer =>
          l.id === sel.id && l.type !== 'border' && l.type !== 'background',
      ) ?? (sel as TextLayer | ImageLayer)
    const a = layerAnchor(resolvedSel, wmRect.w, wmRect.h, resolvedLayers(), measureContext())
    ctx.save()
    ctx.translate(wmRect.x, wmRect.y)
    ctx.strokeStyle = accentCss()
    ctx.globalAlpha = 0.75
    ctx.lineWidth = 1 / scale
    const r = 7 / scale
    ctx.beginPath()
    ctx.arc(a.x, a.y, r, 0, Math.PI * 2)
    ctx.moveTo(a.x - r * 1.8, a.y)
    ctx.lineTo(a.x + r * 1.8, a.y)
    ctx.moveTo(a.x, a.y - r * 1.8)
    ctx.lineTo(a.x, a.y + r * 1.8)
    ctx.stroke()
    ctx.restore()
  }

  // 多选：其余成员各一圈细框；框选进行中再画选框本身
  drawGroupBoxes(ctx, { x: wmRect.x, y: wmRect.y, w: wmRect.w, h: wmRect.h }, scale)
  if (gesture.type === 'marquee' && gesture.armed) {
    const g = gesture
    ctx.save()
    ctx.translate(wmRect.x, wmRect.y)
    drawMarquee(
      ctx,
      {
        x: Math.min(g.x0, g.x1),
        y: Math.min(g.y0, g.y1),
        w: Math.abs(g.x1 - g.x0),
        h: Math.abs(g.y1 - g.y0),
      },
      scale,
    )
    ctx.restore()
  }

  updateSelRect()
}

/** 框选进行中的选框（水印坐标系里画，随照片区域偏移） */
function drawMarquee(ctx: CanvasRenderingContext2D, rect: { x: number; y: number; w: number; h: number }, scale: number): void {
  const accent = accentCss()
  ctx.save()
  ctx.fillStyle = accent
  ctx.globalAlpha = 0.1
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h)
  ctx.globalAlpha = 0.9
  ctx.strokeStyle = accent
  ctx.lineWidth = 1 / scale
  ctx.setLineDash([5 / scale, 4 / scale])
  ctx.strokeRect(rect.x, rect.y, rect.w, rect.h)
  ctx.restore()
}

/** 多选成员框：选中集合里除主选中项之外的图层，各画一圈细框 */
function drawGroupBoxes(ctx: CanvasRenderingContext2D, region: { x: number; y: number; w: number; h: number }, scale: number): void {
  const sel = wm.selection
  if (sel.size < 2) return
  const primary = wm.selectedId
  const list = resolvedLayers()
  const accent = accentCss()
  ctx.save()
  ctx.translate(region.x, region.y)
  ctx.strokeStyle = accent
  ctx.globalAlpha = 0.55
  ctx.lineWidth = 1 / scale
  for (const l of list) {
    if (!sel.has(l.id) || l.id === primary) continue
    if (l.type === 'border' || l.type === 'background') continue
    const b = measureLayer(l, region.w, region.h, measureContext(), list)
    ctx.save()
    ctx.translate(b.cx, b.cy)
    ctx.rotate((b.rotation * Math.PI) / 180)
    ctx.strokeRect(-b.w / 2, -b.h / 2, b.w, b.h)
    ctx.restore()
  }
  ctx.restore()
}

/** 裁剪覆盖层：框外压暗、三分网格、白色边框与角标、裁剪后像素尺寸。 */
function drawCropChrome(ctx: CanvasRenderingContext2D, d: Crop, scale: number, oDpr: number): void {
  const W = resultMap.w
  const H = resultMap.h
  const x0 = d.x * W
  const y0 = d.y * H
  const x1 = (d.x + d.w) * W
  const y1 = (d.y + d.h) * H
  const img = active.value

  ctx.save()
  ctx.fillStyle = 'rgba(0, 0, 0, 0.55)'
  ctx.fillRect(0, 0, W, y0)
  ctx.fillRect(0, y1, W, H - y1)
  ctx.fillRect(0, y0, x0, y1 - y0)
  ctx.fillRect(x1, y0, W - x1, y1 - y0)

  // 旋转后图片是一块斜着的四边形：虚线勾出真实边界，提示框能贴到这条线为止
  if (img?.width && img.height && isCropRotated(d)) {
    const quad = cropQuad(img.width, img.height, d)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)'
    ctx.lineWidth = 1 / scale
    ctx.setLineDash([5 / scale, 4 / scale])
    ctx.beginPath()
    quad.forEach((pt, i) => {
      const px = pt.x * W
      const py = pt.y * H
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    })
    ctx.closePath()
    ctx.stroke()
    ctx.setLineDash([])
  }

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)'
  ctx.lineWidth = 1 / scale
  ctx.beginPath()
  for (let i = 1; i <= 2; i++) {
    const gx = x0 + ((x1 - x0) * i) / 3
    const gy = y0 + ((y1 - y0) * i) / 3
    ctx.moveTo(gx, y0)
    ctx.lineTo(gx, y1)
    ctx.moveTo(x0, gy)
    ctx.lineTo(x1, gy)
  }
  ctx.stroke()

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)'
  ctx.lineWidth = 1.5 / scale
  ctx.strokeRect(x0, y0, x1 - x0, y1 - y0)

  // 四角 L 形与四边中点短线：握点暗示
  const arm = Math.min(18 / scale, (x1 - x0) / 3, (y1 - y0) / 3)
  const notch = Math.min(10 / scale, (x1 - x0) / 4, (y1 - y0) / 4)
  ctx.lineWidth = 2.5 / scale
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(x0, y0 + arm); ctx.lineTo(x0, y0); ctx.lineTo(x0 + arm, y0)
  ctx.moveTo(x1 - arm, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + arm)
  ctx.moveTo(x1, y1 - arm); ctx.lineTo(x1, y1); ctx.lineTo(x1 - arm, y1)
  ctx.moveTo(x0 + arm, y1); ctx.lineTo(x0, y1); ctx.lineTo(x0, y1 - arm)
  ctx.moveTo((x0 + x1) / 2, y0); ctx.lineTo((x0 + x1) / 2, y0 + notch)
  ctx.moveTo((x0 + x1) / 2, y1); ctx.lineTo((x0 + x1) / 2, y1 - notch)
  ctx.moveTo(x0, (y0 + y1) / 2); ctx.lineTo(x0 + notch, (y0 + y1) / 2)
  ctx.moveTo(x1, (y0 + y1) / 2); ctx.lineTo(x1 - notch, (y0 + y1) / 2)
  ctx.stroke()
  ctx.restore()

  // 裁剪后尺寸（原图像素）：按叠加层自身密度绘制，保证任何缩放下字号一致。
  // 图片坐标 → 底图设备像素（resultMap）→ 乘 k（叠加层/底图密度比）→ 叠加层像素
  if (!img?.width || !img.height) return
  const k = oDpr / (view.dpr || 1)
  const cx = (resultMap.ox + ((x0 + x1) / 2) * scale) * k
  const devY = (resultMap.oy + y0 * scale) * k
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  // 尺寸按「旋转后源图」换算：裁剪矩形定义在旋转包围盒上，直接乘原图宽高
  // 在转过角度后会把包围盒放大 / 换向的那部分算漏，角标与面板数值对不上
  const src = cropSourceSize(img.width, img.height, d)
  const text = `${Math.round(d.w * src.w)} × ${Math.round(d.h * src.h)}`
  ctx.font = `600 ${10.5 * oDpr}px ${getComputedStyle(document.documentElement).fontFamily}`
  const tw = ctx.measureText(text).width
  const chipW = tw + 14 * oDpr
  const chipH = 19 * oDpr
  const bx = cx - chipW / 2
  const by = devY + 8 * oDpr
  ctx.fillStyle = 'rgba(0, 0, 0, 0.62)'
  ctx.beginPath()
  ctx.roundRect(bx, by, chipW, chipH, chipH / 2)
  ctx.fill()
  ctx.fillStyle = 'rgba(255, 255, 255, 0.95)'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, cx, by + chipH / 2 + 0.5 * oDpr)
  ctx.restore()
}

function updateSelRect(): void {
  const sel = wm.selected
  if (!sel || !resultMap.w) {
    selRect.value = null
    return
  }
  // 背景水印下选框/锚点都属于照片区域，与叠加层绘制同一坐标系
  const rect = bgLayout
    ? { x: bgLayout.photoX, y: bgLayout.photoY, w: bgLayout.photoW, h: bgLayout.photoH }
    : { x: 0, y: 0, w: resultMap.w, h: resultMap.h }
  const box = measureLayer(
    resolvedLayers().find((l) => l.id === sel.id) ?? sel,
    rect.w,
    rect.h,
    measureContext(),
    resolvedLayers(),
  )
  const dpr = view.dpr || 1
  const s = resultMap.scale
  selRect.value = {
    left: (resultMap.ox + (rect.x + box.cx - box.w / 2) * s) / dpr,
    top: (resultMap.oy + (rect.y + box.cy - box.h / 2) * s) / dpr,
    width: (box.w * s) / dpr,
    height: (box.h * s) / dpr,
    rotate: box.rotation,
  }
}

/* ---------- 选中框手柄：缩放 / 旋转 ---------- */

type SelHandle = 'nw' | 'ne' | 'se' | 'sw' | 'rotate'
const SEL_HANDLES: SelHandle[] = ['nw', 'ne', 'se', 'sw']

type SelGesture =
  | {
      type: 'scale'
      id: string
      center: { x: number; y: number }
      startDist: number
      startScale: number
      minScale: number
      maxScale: number
    }
  | {
      type: 'rotate'
      id: string
      center: { x: number; y: number }
      startAngle: number
      startRotation: number
    }
let selGesture: SelGesture | null = null

function normDeg(v: number): number {
  let r = v
  while (r > 180) r -= 360
  while (r <= -180) r += 360
  return r
}

/** 手柄按下：以选中框中心为基准开始缩放 / 旋转（DOM 手柄，不进入画布手势） */
function startSelHandle(handle: SelHandle, e: PointerEvent): void {
  const s = wm.selected
  const rect = selRect.value
  const canvas = cvBase.value
  if (!s || !rect || !canvas || s.type === 'border' || s.type === 'background') return
  const layer = wm.editTarget().find((l) => l.id === s.id)
  if (!layer || layer.type === 'border' || layer.type === 'background') return
  stopViewAnim()
  const cRect = canvas.getBoundingClientRect()
  const center = {
    x: cRect.left + rect.left + rect.width / 2,
    y: cRect.top + rect.top + rect.height / 2,
  }
  const dist = Math.hypot(e.clientX - center.x, e.clientY - center.y) || 1
  selGesture =
    handle === 'rotate'
      ? {
          type: 'rotate',
          id: layer.id,
          center,
          startAngle: Math.atan2(e.clientY - center.y, e.clientX - center.x),
          startRotation: layer.rotation,
        }
      : {
          type: 'scale',
          id: layer.id,
          center,
          startDist: dist,
          startScale: layer.scale,
          minScale: 0.5,
          maxScale: layer.type === 'text' ? 40 : 100,
        }
  window.addEventListener('pointermove', onSelMove)
  window.addEventListener('pointerup', onSelUp)
  window.addEventListener('pointercancel', onSelUp)
}

function onSelMove(e: PointerEvent): void {
  const g = selGesture
  if (!g) return
  e.preventDefault()
  if (g.type === 'scale') {
    const dist = Math.hypot(e.clientX - g.center.x, e.clientY - g.center.y) || 1
    const scale = Math.min(g.maxScale, Math.max(g.minScale, g.startScale * (dist / g.startDist)))
    wm.update(g.id, { scale })
  } else {
    const cur = Math.atan2(e.clientY - g.center.y, e.clientX - g.center.x)
    let delta = cur - g.startAngle
    if (delta > Math.PI) delta -= Math.PI * 2
    else if (delta < -Math.PI) delta += Math.PI * 2
    const rot = normDeg(g.startRotation + (delta * 180) / Math.PI)
    wm.update(g.id, { rotation: Math.round(rot * 10) / 10 })
  }
  drawOverlay()
}

function onSelUp(): void {
  const g = selGesture
  selGesture = null
  window.removeEventListener('pointermove', onSelMove)
  window.removeEventListener('pointerup', onSelUp)
  window.removeEventListener('pointercancel', onSelUp)
  if (!g) return
  const layer = wm.editTarget().find((l) => l.id === g.id)
  if (layer && layer.type !== 'border' && layer.type !== 'background') {
    if (g.type === 'scale') wm.update(g.id, { scale: Math.round(layer.scale * 10) / 10 })
    else wm.update(g.id, { rotation: Math.round(normDeg(layer.rotation)) })
  }
  drawOverlay()
}

function toImagePx(clientX: number, clientY: number): { x: number; y: number } {
  const canvas = cvBase.value!
  const dpr = view.dpr || 1
  const rect = canvas.getBoundingClientRect()
  const dx = (clientX - rect.left) * dpr
  const dy = (clientY - rect.top) * dpr
  return { x: (dx - resultMap.ox) / resultMap.scale, y: (dy - resultMap.oy) / resultMap.scale }
}

/** 水印坐标系矩形：有背景时是照片区域，否则是整幅画面 */
function wmRect(): { x: number; y: number; w: number; h: number } {
  return bgLayout
    ? { x: bgLayout.photoX, y: bgLayout.photoY, w: bgLayout.photoW, h: bgLayout.photoH }
    : { x: 0, y: 0, w: resultMap.w, h: resultMap.h }
}

/** 指针 → 水印坐标系（背景模式下扣掉照片偏移，拖拽 / 吸附都在照片内） */
function toLayerPx(clientX: number, clientY: number): { x: number; y: number } {
  const p = toImagePx(clientX, clientY)
  const r = wmRect()
  return { x: p.x - r.x, y: p.y - r.y }
}

/* ---------- 白平衡取样 ---------- */

let wbCanvas: HTMLCanvasElement | null = null
/** 取 5×5 邻域均值：单像素容易把噪点当偏色，取一小块更稳 */
const WB_SAMPLE = 5

function sampleResult(x: number, y: number): { r: number; g: number; b: number } | null {
  const bmp = resultBmp
  if (!bmp) return null
  // 小图（缩略级）按实际边长取样，避免源矩形越界被拉伸
  const S = Math.max(1, Math.min(WB_SAMPLE, bmp.width, bmp.height))
  if (!wbCanvas) wbCanvas = document.createElement('canvas')
  wbCanvas.width = S
  wbCanvas.height = S
  const ctx = wbCanvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  // 贴边时把取样框整体收进图内，避免把透明像素平均进去
  const sx = Math.min(Math.max(0, Math.round(x) - (S >> 1)), Math.max(0, bmp.width - S))
  const sy = Math.min(Math.max(0, Math.round(y) - (S >> 1)), Math.max(0, bmp.height - S))
  ctx.clearRect(0, 0, S, S)
  ctx.drawImage(bmp, sx, sy, S, S, 0, 0, S, S)
  const d = ctx.getImageData(0, 0, S, S).data
  let r = 0
  let g = 0
  let b = 0
  for (let i = 0; i < d.length; i += 4) {
    r += d[i]
    g += d[i + 1]
    b += d[i + 2]
  }
  const n = d.length / 4
  return { r: r / n, g: g / n, b: b / n }
}

/* ---------- 视图变换：缩放 / 平移 / 橡皮筋 ---------- */

/** 放大平移时图片边缘与面板/顶栏/底栏保留的呼吸边距 */

/** 图像在当前 zoom 下的显示尺寸（CSS px）：以画布实际映射为准。
 *  有背景水印时 resultMap 是「背景画布」而不是照片位图，用 resultBmp
 *  会把平移边界算小，放大后照片可以顶到面板底下回不来。 */
function displaySize(): { w: number; h: number } {
  if (!resultMap.w || !resultMap.h) return { w: avail.w, h: avail.h }
  const dpr = view.dpr || 1
  const fit =
    Math.min((avail.w * dpr) / resultMap.w, (avail.h * dpr) / resultMap.h) / dpr
  return { w: resultMap.w * fit, h: resultMap.h * fit }
}

function hardClampPan(): void {
  const d = displaySize()
  pan.x = clampPanAxis(pan.x, d.w, avail.w, zoom.value, false, settings.panMargin)
  pan.y = clampPanAxis(pan.y, d.h, avail.h, zoom.value, false, settings.panMargin)
}

function stopViewAnim(): void {
  if (viewAnim) {
    cancelAnimationFrame(viewAnim)
    viewAnim = 0
  }
}

function animateViewTo(tz: number, tpx: number, tpy: number): void {
  stopViewAnim()
  const sz = zoom.value
  const spx = pan.x
  const spy = pan.y
  const t0 = performance.now()
  const dur = 260
  const step = (t: number): void => {
    const k = Math.min(1, (t - t0) / dur)
    const e = 1 - Math.pow(1 - k, 3)
    zoom.value = sz + (tz - sz) * e
    pan.x = spx + (tpx - spx) * e
    pan.y = spy + (tpy - spy) * e
    drawBase()
    drawOverlay()
    if (k < 1) viewAnim = requestAnimationFrame(step)
    else {
      viewAnim = 0
      scheduleHiRes()
    }
  }
  viewAnim = requestAnimationFrame(step)
}

/** 以某点（视口 CSS 坐标）为锚改变缩放，保持该点下的图像位置不动 */
function zoomAt(cx: number, cy: number, nextZoom: number): void {
  const z0 = zoom.value
  const z1 = Math.min(MAX_ZOOM, Math.max(minZoom.value, nextZoom))
  if (z1 === z0) return
  const rcx = cx - availCx()
  const rcy = cy - availCy()
  pan.x = rcx - ((rcx - pan.x) / z0) * z1
  pan.y = rcy - ((rcy - pan.y) / z0) * z1
  zoom.value = z1
  hardClampPan()
  drawBase()
  drawOverlay()
}

function onWheel(e: WheelEvent): void {
  if (!resultBmp) return
  e.preventDefault()
  stopViewAnim()
  const rect = cvBase.value!.getBoundingClientRect()
  // 触控板捏合带 ctrlKey，增量小、更细腻
  const k = e.ctrlKey ? 0.01 : 0.0016
  zoomAt(e.clientX - rect.left, e.clientY - rect.top, zoom.value * Math.exp(-e.deltaY * k))
  scheduleHiRes()
}

/** 中键按下时阻止 Chromium 的自动滚动光标 */
function onMouseDown(e: MouseEvent): void {
  if (e.button === 1) e.preventDefault()
}

/* ---------- 指针手势：图层拖拽 / 平移 / 双指捏合 / 双击 ---------- */

interface PointerState {
  x: number
  y: number
  downT: number
  moved: boolean
}
const pointers = new Map<number, PointerState>()

type Gesture =
  | { type: 'idle' }
  | {
      type: 'layer'
      /** 主拖动层 */
      id: string
      /** 整组拖动时的全部成员（含主层）；单选时只有它自己 */
      group: string[]
      startClient: { x: number; y: number }
      startCx: number
      startCy: number
      /** 整组拖动：每个成员的起始 pivot，松手前都按同一位移写回 */
      starts: { id: string; cx: number; cy: number }[]
    }
  | { type: 'photo'; id: string; startClient: { x: number; y: number }; startX: number; startY: number }
  | { type: 'pan'; startPan: { x: number; y: number }; startClient: { x: number; y: number } }
  | {
      type: 'pinch'
      startDist: number
      startZoom: number
      startMid: { x: number; y: number }
      startPan: { x: number; y: number }
    }
  | {
      type: 'crop'
      handle: CropHandle
      startCrop: Crop
      startNx: number
      startNy: number
    }
  /** 框选：起点与当前点都在水印坐标系（照片区域） */
  | {
      type: 'marquee'
      x0: number
      y0: number
      x1: number
      y1: number
      /** 起始已选中的图层（框选是在它上面追加/替换） */
      base: string[]
      /** 是否已越过起框阈值 */
      armed: boolean
      /** 按下时的客户端坐标，用于判断阈值 */
      startClient: { x: number; y: number }
    }

type CropHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'move'

let gesture: Gesture = { type: 'idle' }
let lastTap: { t: number; x: number; y: number } | null = null

/**
 * 空格键按下时左键拖动 = 平移视图：左键在画布上现在用于框选，
 * 平移改由中键 / 空格 + 左键 / 触控板承担
 */
const spaceHeld = ref(false)
function onSpaceDown(e: KeyboardEvent): void {
  if (e.code !== 'Space') return
  const t = e.target as HTMLElement | null
  // 输入框里空格是正文字符，不能拿来当平移修饰键
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
  // 拦下空格默认的滚动：按住空格时用户在拖画面，不是想滚面板
  e.preventDefault()
  spaceHeld.value = true
}
function onSpaceUp(e: KeyboardEvent): void {
  if (e.code === 'Space') spaceHeld.value = false
}
function onWindowBlur(): void {
  spaceHeld.value = false
}

function relCenter(clientX: number, clientY: number): { x: number; y: number } {
  const rect = cvBase.value!.getBoundingClientRect()
  return { x: clientX - rect.left - availCx(), y: clientY - rect.top - availCy() }
}

function pinchInfo(): { dist: number; mid: { x: number; y: number } } {
  const pts = [...pointers.values()]
  const [a, b] = pts
  return {
    dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
    mid: { x: (a.x + b.x) / 2 - availCx(), y: (a.y + b.y) / 2 - availCy() },
  }
}

/**
 * 拖动中的吸附：把图层中心吸附到图片中线、安全边距线与其他图层中心。
 * 带磁滞——进入吸附用 8px 容差，脱离要超出容差再 6px：没有这段滞回，
 * 手指在吸附线边缘微动时「吸住与释放」逐帧翻转，位置 0~8px 高频跳变
 * （表现为拖动抖动）。吸附状态按轴记在 dragSnap，整个手势期间共享。
 */
const SNAP_HYSTERESIS = 6 // CSS px：脱离吸附的额外距离

let dragSnap: { x: number | null; y: number | null } = { x: null, y: null }

function applySnap(cx: number, cy: number, excludeId: string): { cx: number; cy: number; lines: { x?: number; y?: number } } {
  const out: { cx: number; cy: number; lines: { x?: number; y?: number } } = { cx, cy, lines: {} }
  if (!settings.wmSnap || !resultMap.w) return out
  const dpr = view.dpr || 1
  const cssPerImg = resultMap.scale / dpr
  const threshold = 8 / cssPerImg // 进入吸附的容差（图片 px）
  const leaveThreshold = (8 + SNAP_HYSTERESIS) / cssPerImg
  const region = wmRect()
  const imgW = region.w
  const imgH = region.h
  const xs: number[] = [imgW / 2, imgW * 0.04, imgW * 0.96]
  const ys: number[] = [imgH / 2, imgH * 0.04, imgH * 0.96]
  for (const l of resolvedLayers()) {
    if (l.id === excludeId || !l.visible || l.type === 'border' || l.type === 'background') continue
    const c = layerPivot(l, imgW, imgH, resolvedLayers(), measureContext())
    xs.push(c.x)
    ys.push(c.y)
  }
  // X 轴：已吸附则先给脱离机会（手指真实位置对吸附线的距离），仍吸附就强制对齐
  if (dragSnap.x !== null) {
    if (Math.abs(cx - dragSnap.x) > leaveThreshold) dragSnap.x = null
    else {
      out.cx = dragSnap.x
      out.lines.x = dragSnap.x
    }
  }
  if (dragSnap.x === null) {
    let best = threshold
    for (const x of xs) {
      const d = Math.abs(cx - x)
      if (d < best) {
        best = d
        dragSnap.x = x
        out.cx = x
        out.lines.x = x
      }
    }
  }
  // Y 轴同理
  if (dragSnap.y !== null) {
    if (Math.abs(cy - dragSnap.y) > leaveThreshold) dragSnap.y = null
    else {
      out.cy = dragSnap.y
      out.lines.y = dragSnap.y
    }
  }
  if (dragSnap.y === null) {
    let best = threshold
    for (const y of ys) {
      const d = Math.abs(cy - y)
      if (d < best) {
        best = d
        dragSnap.y = y
        out.cy = y
        out.lines.y = y
      }
    }
  }
  return out
}

/* ---------- 裁剪：框几何 ---------- */

/** 单位方形：框的允许范围上限（真正的边界是旋转后的图片多边形） */
const UNIT_BOUNDS = { x0: 0, y0: 0, x1: 1, y1: 1 }

/** 当前照片旋转后的图片多边形（归一化）：裁剪框必须完整落在里面 */
function cropQuadOf(): CropQuad {
  const d = adjust.cropDraft
  const a = active.value
  if (!d || !a?.width || !a.height) return [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ]
  return cropQuad(a.width, a.height, d)
}

/**
 * 把矩形收敛到 [0,1] 内（含最小边）。
 * base 用于保留矩形之外的几何量（旋转角度 / 翻转）：只调整选框时绝不能
 * 把 rot 丢掉——旧实现返回裸矩形，拖动选框或换比例就等于「旋转归零」。
 */
function clampRect(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  bd: { x0: number; y0: number; x1: number; y1: number },
  base?: Pick<Crop, 'rot' | 'flipH' | 'flipV'>,
): Crop {
  const left = Math.min(Math.max(bd.x0, x0), bd.x1 - CROP_MIN)
  const top = Math.min(Math.max(bd.y0, y0), bd.y1 - CROP_MIN)
  const right = Math.min(Math.max(left + CROP_MIN, x1), bd.x1)
  const bottom = Math.min(Math.max(top + CROP_MIN, y1), bd.y1)
  return { ...base, x: left, y: top, w: right - left, h: bottom - top }
}

/**
 * 拖动手柄后的新裁剪框（归一化坐标）。比例锁定（ratio 为像素宽高比）时
 * 以锚定边/对角为基准联动另一维，可用空间不足时回缩，比例始终严格成立。
 */
function resizeCrop(
  start: Crop,
  handle: CropHandle,
  nx: number,
  ny: number,
  ratio: number | null,
  imgAspect: number,
  bd: { x0: number; y0: number; x1: number; y1: number },
): Crop {
  let left = start.x
  let top = start.y
  let right = start.x + start.w
  let bottom = start.y + start.h
  if (handle.includes('w')) left = Math.min(nx, right - CROP_MIN)
  if (handle.includes('e')) right = Math.max(nx, left + CROP_MIN)
  if (handle.includes('n')) top = Math.min(ny, bottom - CROP_MIN)
  if (handle.includes('s')) bottom = Math.max(ny, top + CROP_MIN)
  if (!ratio) return clampRect(left, top, right, bottom, bd, start)

  const k = imgAspect / ratio // 归一化高 = 归一化宽 × k
  const hasN = handle.includes('n')
  const hasS = handle.includes('s')
  const hasW = handle.includes('w')
  const hasE = handle.includes('e')
  if (!hasN && !hasS) {
    // 横边：垂直方向以框中心对称伸缩
    const cx = (left + right) / 2
    const cy = (top + bottom) / 2
    const availW = Math.min(2 * (cx - bd.x0), 2 * (bd.x1 - cx))
    const availH = Math.min(2 * (cy - bd.y0), 2 * (bd.y1 - cy))
    let w = Math.min(Math.max(CROP_MIN, right - left), Math.max(CROP_MIN, availW))
    let h = w * k
    if (h > availH) {
      h = Math.max(CROP_MIN, availH)
      w = h / k
    }
    return clampRect(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2, bd, start)
  }
  if (!hasW && !hasE) {
    // 纵边：水平方向以框中心对称伸缩
    const cx = (left + right) / 2
    const cy = (top + bottom) / 2
    const availW = Math.min(2 * (cx - bd.x0), 2 * (bd.x1 - cx))
    const availH = Math.min(2 * (cy - bd.y0), 2 * (bd.y1 - cy))
    let h = Math.min(Math.max(CROP_MIN, bottom - top), Math.max(CROP_MIN, availH))
    let w = h / k
    if (w > availW) {
      w = Math.max(CROP_MIN, availW)
      h = w * k
    }
    return clampRect(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2, bd, start)
  }
  // 角：对角为锚
  const ax = hasW ? right : left
  const ay = hasN ? bottom : top
  const availW = hasW ? ax - bd.x0 : bd.x1 - ax
  const availH = hasN ? ay - bd.y0 : bd.y1 - ay
  let w = Math.min(
    Math.max(CROP_MIN, hasW ? ax - left : right - ax),
    Math.max(CROP_MIN, availW),
  )
  let h = w * k
  if (h > availH) {
    h = Math.max(CROP_MIN, availH)
    w = h / k
  }
  return {
    ...start,
    x: hasW ? ax - w : ax,
    y: hasN ? ay - h : ay,
    w,
    h,
  }
}

/** 手柄在图片坐标系中的位置（角优先于边做命中）。 */
function cropHandles(d: Crop): { id: CropHandle; x: number; y: number }[] {
  const x0 = d.x * resultMap.w
  const x1 = (d.x + d.w) * resultMap.w
  const y0 = d.y * resultMap.h
  const y1 = (d.y + d.h) * resultMap.h
  const xm = (x0 + x1) / 2
  const ym = (y0 + y1) / 2
  return [
    { id: 'nw', x: x0, y: y0 },
    { id: 'ne', x: x1, y: y0 },
    { id: 'se', x: x1, y: y1 },
    { id: 'sw', x: x0, y: y1 },
    { id: 'n', x: xm, y: y0 },
    { id: 'e', x: x1, y: ym },
    { id: 's', x: xm, y: y1 },
    { id: 'w', x: x0, y: ym },
  ]
}

/** 命中裁剪手柄；框内整体返回 move，框外返回 null（交给平移手势）。 */
function hitCropHandle(p: { x: number; y: number }): CropHandle | null {
  const d = adjust.cropDraft
  if (!d || !resultMap.w) return null
  const dpr = view.dpr || 1
  const cssPerImg = resultMap.scale / dpr
  // 命中半径约 16 CSS px，小框时收进框内避免角/边重叠
  const r = Math.min(16 / cssPerImg, d.w * resultMap.w * 0.45, d.h * resultMap.h * 0.45)
  const hs = cropHandles(d)
  for (const h of hs) {
    if (h.id.length === 2 && Math.hypot(p.x - h.x, p.y - h.y) <= r) return h.id
  }
  for (const h of hs) {
    if (h.id.length === 1 && Math.hypot(p.x - h.x, p.y - h.y) <= r) return h.id
  }
  if (p.x >= d.x * resultMap.w && p.x <= (d.x + d.w) * resultMap.w && p.y >= d.y * resultMap.h && p.y <= (d.y + d.h) * resultMap.h) {
    return 'move'
  }
  return null
}

/** 选择比例后把当前框调整为该比例（保持中心，收进图片内）。 */
function applyRatioToDraft(): void {
  const d = adjust.cropDraft
  const a = active.value
  const ratio = cropRatioOf(adjust.cropRatio)
  if (!d || !ratio) return
  // 比例换算用「旋转后源图」的宽高比，而不是当前画面映射：
  // 刚改完旋转、精修位图还没回来时，resultMap 仍是旧角度的尺寸
  const src = a?.width && a.height ? cropSourceSize(a.width, a.height, d) : { w: resultMap.w, h: resultMap.h }
  if (!src.w || !src.h) return
  const k = src.w / src.h / ratio // 归一化高 = 归一化宽 × k
  const quad = cropQuadOf()
  const cx = d.x + d.w / 2
  const cy = d.y + d.h / 2
  // 以现有宽度换算高度，放不下就绕中心等比收缩——比例始终保持严格成立
  const s = fitScaleInQuad(cx, cy, d.w, d.w * k, quad)
  const w = Math.max(CROP_MIN, d.w * s)
  const h = Math.max(CROP_MIN, w * k)
  const rect: CropRect = { x: cx - w / 2, y: cy - h / 2, w, h }
  // 只换比例，旋转角度与翻转必须原样带走（否则换比例等于把旋转清空）
  adjust.cropDraft = { ...d, ...fitRectInQuad(d, rect, quad) }
}

function onPointerDown(e: PointerEvent): void {
  const canvas = cvBase.value
  if (!canvas || !resultMap.w) return
  stopViewAnim()
  if (settleTimer) {
    window.clearTimeout(settleTimer)
    settleTimer = null
  }
  // 白平衡吸管：这一次点击只取色，不进入平移 / 选层 / 裁剪手势
  if (adjust.pickingWb) {
    if (resultId !== (active.value?.id ?? null)) return
    if (e.button === 1) {
      adjust.setPickingWb(false)
      return
    }
    const p = toImagePx(e.clientX, e.clientY)
    const s = sampleResult(p.x, p.y)
    if (s) {
      adjust.applyWhiteBalanceSample(s.r, s.g, s.b)
      const cur = adjust.snapshotFor(active.value?.id ?? null)
      toast(t('白平衡已取样：色温 {0}，色调 {1}', cur.temperature, cur.tint), 'success')
    }
    adjust.setPickingWb(false)
    return
  }
  // 自定义锚点拾取：这一次点击只落锚点，不进入平移 / 选层 / 裁剪手势
  if (wm.pickingAnchor) {
    if (e.button === 1) {
      wm.pickingAnchor = false
      return
    }
    const p = toLayerPx(e.clientX, e.clientY)
    const r = wmRect()
    wm.placeCustomAnchor((p.x / r.w) * 100, (p.y / r.h) * 100)
    return
  }
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, downT: performance.now(), moved: false })
  // 指针已失活（极端时序 / 合成事件）时 capture 会抛错：降级为就近跟踪，不让手势建不起来
  try {
    canvas.setPointerCapture(e.pointerId)
  } catch {
    /* 忽略：move/up 仍会派发到画布元素本身 */
  }

  if (pointers.size === 2) {
    const { dist, mid } = pinchInfo()
    gesture = {
      type: 'pinch',
      startDist: dist,
      startZoom: zoom.value,
      startMid: mid,
      startPan: { x: pan.x, y: pan.y },
    }
    snapLines.value = null
    return
  }
  if (pointers.size > 2) return

  // 渲染结果尚未对应当前照片（新照片解码中）：只允许平移视图，
  // 裁剪 / 图层手势会把旧画面的几何与坐标写到新照片上
  const stale = resultId !== (active.value?.id ?? null)

  // 裁剪模式：手柄/框内交给裁剪手势，其余区域仍可平移视图
  if (adjust.cropMode && adjust.cropDraft && !stale) {
    if (e.button === 1) {
      gesture = { type: 'pan', startPan: { x: pan.x, y: pan.y }, startClient: { x: e.clientX, y: e.clientY } }
      return
    }
    const p = toImagePx(e.clientX, e.clientY)
    const hit = hitCropHandle(p)
    if (hit) {
      gesture = {
        type: 'crop',
        handle: hit,
        startCrop: { ...adjust.cropDraft },
        startNx: clamp01(p.x / resultMap.w),
        startNy: clamp01(p.y / resultMap.h),
      }
    } else {
      gesture = { type: 'pan', startPan: { x: pan.x, y: pan.y }, startClient: { x: e.clientX, y: e.clientY } }
    }
    return
  }

  const pFrame = toImagePx(e.clientX, e.clientY)
  const p = toLayerPx(e.clientX, e.clientY)
  const region = wmRect()
  const list = stale ? [] : resolvedLayers()
  // 中键、或按住空格时的左键：只平移视图，不选中 / 不拖图层
  if (e.button === 1 || (e.button === 0 && spaceHeld.value)) {
    gesture = { type: 'pan', startPan: { x: pan.x, y: pan.y }, startClient: { x: e.clientX, y: e.clientY } }
    return
  }
  // 左键命中图层：选中并按「整组」拖动（命中未选中的层则该层单独选中）
  for (let i = list.length - 1; i >= 0; i--) {
    const l = list[i]
    // 边框层覆盖全画布、无独立位置，只能从图层列表选中
    if (l.type === 'border' || l.type === 'background' || !l.visible) continue
    const box = measureLayer(resolvedLayer(l), region.w, region.h, measureContext(), list)
    if (hitTest(box, p.x, p.y)) {
      const sel = wm.selection
      // 命中已在选中集合里的层：整组拖动；否则单选它
      const group = sel.has(l.id) && sel.size > 1 ? [...sel] : [l.id]
      if (!sel.has(l.id) || sel.size === 1) wm.selectOnly(l.id)
      const starts = groupStarts(group)
      const c = layerPivot(l, region.w, region.h, list, measureContext())
      dragSnap = { x: null, y: null }
      gesture = {
        type: 'layer',
        id: l.id,
        group,
        startClient: { x: e.clientX, y: e.clientY },
        startCx: c.x,
        startCy: c.y,
        starts,
      }
      return
    }
  }
  // 背景水印存在时，点按照片区域 = 拖动照片在背景上的位置（背景空白仍平移视图）
  if (bgLayout) {
    const r = bgLayout
    if (
      pFrame.x >= r.photoX &&
      pFrame.x <= r.photoX + r.photoW &&
      pFrame.y >= r.photoY &&
      pFrame.y <= r.photoY + r.photoH
    ) {
      const bg = backgroundLayers()[0]
      if (bg) {
        wm.selectOnly(bg.id)
        dragSnap = { x: null, y: null }
        gesture = {
          type: 'photo',
          id: bg.id,
          startClient: { x: e.clientX, y: e.clientY },
          startX: bg.offsetX,
          startY: bg.offsetY,
        }
        return
      }
    }
  }
  // 空白处左键：起框（框到即多选），松手时若没越过阈值则视为空白点击、清空选中
  dragSnap = { x: null, y: null }
  snapLines.value = null
  gesture = {
    type: 'marquee',
    x0: p.x,
    y0: p.y,
    x1: p.x,
    y1: p.y,
    base: [...wm.selection],
    armed: false,
    startClient: { x: e.clientX, y: e.clientY },
  }
}

/** 整组拖动的成员起始 pivot：跳过绑定到组内父级的子图层（它们跟随父级走） */
function groupStarts(ids: string[]): { id: string; cx: number; cy: number }[] {
  const region = wmRect()
  const list = resolvedLayers()
  const set = new Set(ids)
  const out: { id: string; cx: number; cy: number }[] = []
  for (const id of ids) {
    const l = wm.editTarget().find((x) => x.id === id)
    if (!l || l.type === 'border' || l.type === 'background') continue
    if (l.anchorMode === 'layer' && l.anchorParentId && set.has(l.anchorParentId)) continue
    const c = layerPivot(l, region.w, region.h, list, measureContext())
    out.push({ id, cx: c.x, cy: c.y })
  }
  return out
}

/** 框选命中：与选框相交的文本 / 图片图层（边框与背景层没有独立位置，不参与） */
function marqueeHits(x0: number, y0: number, x1: number, y1: number): string[] {
  const region = wmRect()
  const list = resolvedLayers()
  const left = Math.min(x0, x1)
  const right = Math.max(x0, x1)
  const top = Math.min(y0, y1)
  const bottom = Math.max(y0, y1)
  const out: string[] = []
  for (const l of list) {
    if (l.type === 'border' || l.type === 'background' || !l.visible) continue
    const b = measureLayer(l, region.w, region.h, measureContext(), list)
    // 用旋转后包围盒做粗判：斜置的图层也能被框到
    const rad = (b.rotation * Math.PI) / 180
    const hw = (Math.abs(b.w * Math.cos(rad)) + Math.abs(b.h * Math.sin(rad))) / 2
    const hh = (Math.abs(b.w * Math.sin(rad)) + Math.abs(b.h * Math.cos(rad))) / 2
    if (b.cx + hw > left && b.cx - hw < right && b.cy + hh > top && b.cy - hh < bottom) out.push(l.id)
  }
  return out
}

function onPointerMove(e: PointerEvent): void {
  const pt = pointers.get(e.pointerId)
  if (!pt) return
  const dx = e.clientX - pt.x
  const dy = e.clientY - pt.y
  if (Math.abs(dx) + Math.abs(dy) > 3) pt.moved = true
  pt.x = e.clientX
  pt.y = e.clientY

  if (gesture.type === 'pinch' && pointers.size >= 2) {
    const { dist, mid } = pinchInfo()
    const raw = gesture.startZoom * (dist / gesture.startDist)
    // 捏合允许短暂越过边界，松手回弹
    let z = raw
    if (z < minZoom.value) z = minZoom.value - rubberband(minZoom.value - z, MAX_ZOOM - minZoom.value)
    else if (z > MAX_ZOOM) z = MAX_ZOOM + rubberband(z - MAX_ZOOM, MAX_ZOOM - minZoom.value)
    zoom.value = z
    // 捏合中点下的图像点保持不动（1:1 跟手）
    const u = {
      x: (gesture.startMid.x - gesture.startPan.x) / gesture.startZoom,
      y: (gesture.startMid.y - gesture.startPan.y) / gesture.startZoom,
    }
    pan.x = mid.x - u.x * z
    pan.y = mid.y - u.y * z
    drawBase()
    drawOverlay()
    return
  }

  if (gesture.type === 'crop') {
    if (!resultMap.w) return
    const p = toImagePx(e.clientX, e.clientY)
    const nx = clamp01(p.x / resultMap.w)
    const ny = clamp01(p.y / resultMap.h)
    const d = gesture.startCrop
    const quad = cropQuadOf()
    if (gesture.handle === 'move') {
      // 自由拖动：整块平移、尺寸不变，贴到图片边界才停住。
      // 旧实现把框锁在居中的内接矩形里，旋转后几乎无处可动。
      const target: CropRect = {
        x: d.x + nx - gesture.startNx,
        y: d.y + ny - gesture.startNy,
        w: d.w,
        h: d.h,
      }
      adjust.cropDraft = { ...d, ...moveRectInQuad(d, target, quad) }
    } else {
      const ratio = cropRatioOf(adjust.cropRatio)
      // 与比例换算同源：以旋转后源图为准，避免精修位图未回来时用到旧角度尺寸
      const img = active.value
      const src =
        img?.width && img.height
          ? cropSourceSize(img.width, img.height, d)
          : { w: resultMap.w, h: resultMap.h }
      const imgAspect = src.w / Math.max(1, src.h)
      const raw = resizeCrop(d, gesture.handle, nx, ny, ratio, imgAspect, UNIT_BOUNDS)
      // 手柄拖到图片外时沿拖动方向收到边界上（比例仍然严格成立）
      adjust.cropDraft = { ...raw, ...fitRectInQuad(d, raw, quad) }
    }
    drawOverlay()
    return
  }

  if (gesture.type === 'layer') {
    const canvas = cvBase.value
    if (!canvas || !resultMap.w) return
    const gid = gesture.id
    const dpr = view.dpr || 1
    const cssPerImg = resultMap.scale / dpr
    const region = wmRect()
    const imgW = region.w
    const imgH = region.h
    const proposedX = gesture.startCx + (e.clientX - gesture.startClient.x) / cssPerImg
    const proposedY = gesture.startCy + (e.clientY - gesture.startClient.y) / cssPerImg
    const snapped = applySnap(proposedX, proposedY, gid)
    // 钳制基准是整幅合成画布而不是照片区域：有背景水印时，跟随照片锚点的
    // 水印也应该能拖到背景区（照片矩形之外），否则外扩区域永远用不上
    const minX = -region.x
    const maxX = resultMap.w - region.x
    const minY = -region.y
    const maxY = resultMap.h - region.y
    const cx = Math.min(maxX, Math.max(minX, snapped.cx))
    const cy = Math.min(maxY, Math.max(minY, snapped.cy))
    // 整组拖动：所有成员按主拖动层同一位移写回（吸附只跟主层）
    const dx = cx - gesture.startCx
    const dy = cy - gesture.startCy
    // 设计像素 → 叠加层像素：与 measureLayer / 字号同一个基准
    const unit = wmUnit(imgW, imgH)
    const layersList = resolvedLayers()
    for (const s of gesture.starts) {
      const layer = wm.editTarget().find((l) => l.id === s.id)
      if (!layer || layer.type === 'border' || layer.type === 'background') continue
      const a = layerAnchor(layer, imgW, imgH, layersList, measureContext())
      // 定位点与位移都在叠加层坐标系：写入前折算回设计像素（长边 1000 基准）。
      // 拖动中保留浮点不取整——折算系数 <1 时 round 的量化步长在屏幕上
      // 放大且不均匀（1px、2px 交替），是拖动抖动的来源之一；松手时统一取整
      wm.update(s.id, {
        offsetX: (s.cx + dx - a.x) / unit,
        offsetY: (s.cy + dy - a.y) / unit,
      })
    }
    snapLines.value = snapped.lines.x !== undefined || snapped.lines.y !== undefined ? snapped.lines : null
    return
  }

  if (gesture.type === 'marquee') {
    const dx = Math.abs(e.clientX - gesture.startClient.x)
    const dy = Math.abs(e.clientY - gesture.startClient.y)
    if (!gesture.armed && Math.hypot(dx, dy) < 4) return
    gesture.armed = true
    const p = toLayerPx(e.clientX, e.clientY)
    gesture.x1 = p.x
    gesture.y1 = p.y
    drawOverlay()
    return
  }

  if (gesture.type === 'photo') {
    // 拖动照片在背景上的位置：主线程即时组合，Worker 不参与。
    // bg.offsetX 按照片长边 1000 的设计像素存放：屏幕位移按同一基准折算；
    // 吸附与水印拖动共用同一套磁滞（dragSnap），拖动中保持浮点、松手时取整
    if (!resultMap.w || !bgLayout) return
    const dpr = view.dpr || 1
    const cssPerImg = resultMap.scale / dpr
    const unit = wmUnit(resultPhoto.size.w, resultPhoto.size.h)
    let nx = gesture.startX + (e.clientX - gesture.startClient.x) / cssPerImg / unit
    let ny = gesture.startY + (e.clientY - gesture.startClient.y) / cssPerImg / unit
    if (settings.wmSnap) {
      const threshold = 8 / cssPerImg
      const leaveThreshold = (8 + SNAP_HYSTERESIS) / cssPerImg
      // 照片中心（未吸附）= 画布中线 + 当前 offset（绝对式）。不能用
      // bgLayout.photoX + 增量：photoX 已含上一帧 offset，再叠加增量会
      // 把吸附修正重复计入形成正反馈——吸附状态逐帧振荡（拖动抖动主因）
      const cx = bgLayout.frameW / 2 + nx * unit
      const cy = bgLayout.frameH / 2 + ny * unit
      const lines: { x?: number; y?: number } = {}
      // 磁滞：已吸附的轴先判断脱离（按手指真实位置），仍吸附则强制对齐
      if (dragSnap.x !== null) {
        if (Math.abs(cx - dragSnap.x) > leaveThreshold) dragSnap.x = null
        else {
          nx += (dragSnap.x - cx) / unit
          lines.x = dragSnap.x
        }
      }
      if (dragSnap.x === null) {
        let best = threshold
        for (const x of [bgLayout.frameW / 2, bgLayout.frameW * 0.04, bgLayout.frameW * 0.96]) {
          const d = Math.abs(cx - x)
          if (d < best) {
            best = d
            dragSnap.x = x
            nx += (x - cx) / unit
            lines.x = x
          }
        }
      }
      if (dragSnap.y !== null) {
        if (Math.abs(cy - dragSnap.y) > leaveThreshold) dragSnap.y = null
        else {
          ny += (dragSnap.y - cy) / unit
          lines.y = dragSnap.y
        }
      }
      if (dragSnap.y === null) {
        let best = threshold
        for (const y of [bgLayout.frameH / 2, bgLayout.frameH * 0.04, bgLayout.frameH * 0.96]) {
          const d = Math.abs(cy - y)
          if (d < best) {
            best = d
            dragSnap.y = y
            ny += (y - cy) / unit
            lines.y = y
          }
        }
      }
      snapLines.value = lines.x !== undefined || lines.y !== undefined ? lines : null
    }
    wm.update(gesture.id, { offsetX: nx, offsetY: ny })
    drawBase()
    drawOverlay()
    return
  }

  if (gesture.type === 'pan') {
    const d = displaySize()
    pan.x = clampPanAxis(
      gesture.startPan.x + (e.clientX - gesture.startClient.x),
      d.w,
      avail.w,
      zoom.value,
      true,
      settings.panMargin,
    )
    pan.y = clampPanAxis(
      gesture.startPan.y + (e.clientY - gesture.startClient.y),
      d.h,
      avail.h,
      zoom.value,
      true,
      settings.panMargin,
    )
    drawBase()
    drawOverlay()
  }
}

/**
 * 拖动结束：把拖动产生的浮点 offset 取整落库。拖动中为平滑跟手不取整
 * （round 的量化步长经设计像素折算会在屏幕上放大且不均匀——抖动来源），
 * 数据落盘仍保持整数。
 */
function settleDragGesture(g: Gesture): void {
  if (g.type !== 'photo' && g.type !== 'layer') return
  // 整组拖动：每个成员各自取整落库
  const ids = g.type === 'layer' ? g.group : [g.id]
  for (const id of ids) {
    const l = wm.editTarget().find((x) => x.id === id)
    if (!l || !('offsetX' in l) || !('offsetY' in l)) continue
    wm.update(id, { offsetX: Math.round(l.offsetX), offsetY: Math.round(l.offsetY) })
  }
}

/** 框选松手：越过阈值则把相交的图层设为选中（起始已选中的并入），否则清空选中 */
function settleMarquee(g: Extract<Gesture, { type: 'marquee' }>): void {
  if (!g.armed) {
    // 空白处的一次点击：清空选中（与「点空白取消选择」一致）
    wm.clearSelection()
    return
  }
  const hits = marqueeHits(g.x0, g.y0, g.x1, g.y1)
  wm.selectMany([...new Set([...g.base, ...hits])])
}

function onPointerUp(e: PointerEvent): void {
  const pt = pointers.get(e.pointerId)
  pointers.delete(e.pointerId)
  const g = gesture

  if (g.type === 'pinch') {
    if (pointers.size < 2) {
      gesture = { type: 'idle' }
      // 松手回弹：缩放回到合法区间，平移回到边界内
      const tz = Math.min(MAX_ZOOM, Math.max(minZoom.value, zoom.value))
      const d = displaySize()
      zoom.value = tz
      const tx = clampPanAxis(pan.x, d.w, avail.w, zoom.value, false, settings.panMargin)
      const ty = clampPanAxis(pan.y, d.h, avail.h, zoom.value, false, settings.panMargin)
      if (Math.abs(tx - pan.x) > 0.5 || Math.abs(ty - pan.y) > 0.5) {
        animateViewTo(tz, tx, ty)
      } else {
        hardClampPan()
        drawBase()
        drawOverlay()
      }
      scheduleHiRes()
    }
    return
  }

  if (pointers.size > 0) {
    if (g.type === 'layer' || g.type === 'photo' || g.type === 'pan') {
      // 多指接管（如拖动中第二指落下）：本手势结束，位移量取整落库
      settleDragGesture(g)
      gesture = { type: 'idle' }
      snapLines.value = null
      scheduleOverlay()
    } else if (g.type === 'marquee') {
      settleMarquee(g)
      gesture = { type: 'idle' }
      scheduleOverlay()
    }
    return
  }

  if (g.type === 'marquee') {
    settleMarquee(g)
    gesture = { type: 'idle' }
    scheduleOverlay()
    return
  }

  gesture = { type: 'idle' }
  snapLines.value = null
  settleDragGesture(g)
  scheduleOverlay()

  // 双击/双触：快速且几乎未移动的两次点按 → 回到适应窗口 / 放大
  const now = performance.now()
  const isTap = pt && !pt.moved && now - pt.downT < 300
  if (isTap && lastTap && now - lastTap.t < 340 && Math.hypot(pt!.x - lastTap.x, pt!.y - lastTap.y) < 28) {
    lastTap = null
    // 不在适应窗口（放大或缩小于它）就回到适应窗口；已经在适应窗口则放大。
    // 不能拿最小缩放当复位目标：最小缩放低于 100% 时，双击会把照片缩小而不是放大
    if (Math.abs(zoom.value - 1) > 0.01) {
      animateViewTo(1, 0, 0)
    } else {
      // 计算锚定该点、且已约束到边界内的目标视图，再从当前值动画过去
      const c = relCenter(pt!.x, pt!.y)
      const u = { x: (c.x - pan.x) / zoom.value, y: (c.y - pan.y) / zoom.value }
      const z0 = zoom.value
      const p0 = { x: pan.x, y: pan.y }
      zoom.value = DBL_TAP_ZOOM
      pan.x = c.x - u.x * DBL_TAP_ZOOM
      pan.y = c.y - u.y * DBL_TAP_ZOOM
      hardClampPan()
      const target = { x: pan.x, y: pan.y }
      zoom.value = z0
      pan.x = p0.x
      pan.y = p0.y
      animateViewTo(DBL_TAP_ZOOM, target.x, target.y)
    }
    return
  }
  if (isTap) lastTap = { t: now, x: pt!.x, y: pt!.y }

  // 平移结束：越界回弹（与拖动中、硬夹紧一样以让位后的可用区域为基准，
  // 面板展开时全视口基准会把图片放行到面板底下，造成部分内容无法拖回）
  if (g.type === 'pan') {
    const d = displaySize()
    const tx = clampPanAxis(pan.x, d.w, avail.w, zoom.value, false, settings.panMargin)
    const ty = clampPanAxis(pan.y, d.h, avail.h, zoom.value, false, settings.panMargin)
    if (Math.abs(tx - pan.x) > 0.5 || Math.abs(ty - pan.y) > 0.5) {
      animateViewTo(zoom.value, tx, ty)
    }
  }
}

/**
 * 缩放结束后按需重渲：自适应档跟随缩放双向调整（放大补精度、缩小降开销），
 * 固定档位只向上补到档位上限，不会主动降分辨率。
 */
function scheduleHiRes(): void {
  if (settleTimer) window.clearTimeout(settleTimer)
  settleTimer = window.setTimeout(() => {
    settleTimer = null
    if (!resultBmp || !active.value) return
    // 固定档位的期望分辨率同样受精修档位封顶：放大到大倍率时若按缩放值计算，
    // 每次停顿都会触发一次输出完全相同的全管线渲染（安卓上一次要数秒）
    const adaptive = settings.previewQuality === 'adaptive'
    const desired = adaptive
      ? adaptiveLong()
      : Math.min(
          perf.value.final,
          Math.round(Math.max(view.w, view.h) * zoom.value * (view.dpr || 1)),
        )
    const current = Math.max(resultBmp.width, resultBmp.height)
    // 放大：差出可见的一档才补渲；缩小：明显超出需求才降一档。
    // 75% 的滞回避免在阈值附近反复重渲（安卓上一次全管线要数秒）
    const needMore = desired > current + (adaptive ? 80 : 100)
    const needLess = adaptive && desired < current * 0.75
    if (!needMore && !needLess) return
    runFinal(0)
  }, 280)
}

function resetView(): void {
  stopViewAnim()
  // 默认缩放（100 = 适应窗口）只在「首次查看」时应用：打开项目后的第一张、
  // 或重新进入照片；浏览中切图由 lastActiveId 守卫保持当前缩放。
  // 不受最小缩放钳制——它只决定打开时停在哪一档，之后一旦缩放才受下限约束
  zoom.value = Math.min(MAX_ZOOM, Math.max(0.3, settings.defaultZoom / 100))
  pan.x = 0
  pan.y = 0
}

/* ---------- 渲染调度 ---------- */

// 底图相关变化才走 Worker；水印图层变化只重绘叠加层。
// 边框参数与背景层的存在性决定 Worker 输出（扩展画布 vs 环带）；背景层
// 其余参数只作用于主线程组合，拖动 / 滑杆不需要进 Worker
let lastBaseSig = ""
function baseSignature(): string {
  const list = wm.effectiveLayers(active.value?.id ?? null)
  return JSON.stringify([
    list.filter((l) => l.type === "border").map((l) => toRaw(l)),
    list
      .filter((l) => l.type === "background")
      .map((l) => ({ id: l.id, visible: l.visible })),
  ])
}

// 背景层的布局参数（外扩 / 画幅比例 / 偏移 / 模糊 / 缩放等）只作用于主线程
// 组合——签名变了重画底图（画布尺寸、模糊缓存键、照片矩形都随之变），
// 不需要进 Worker；其余图层变化只重绘叠加层
let lastBgLayoutSig = ""
function bgLayoutSignature(): string {
  return JSON.stringify(
    wm
      .effectiveLayers(active.value?.id ?? null)
      .filter((l) => l.type === "background")
      .map((l) => toRaw(l)),
  )
}
watch(
  [
    active,
    () => adjust.values,
    () => adjust.perImage,
    () => settings.previewQuality,
    () => settings.previewQualityValue,
    () => adjust.cropMode,
    () => adjust.crops,
  ],
  () => scheduleBase(),
  { deep: true },
)
watch(
  [() => wm.layers, () => wm.perImage, () => wm.bgOverrides, () => wm.selectedId],
  () => {
    const sig = baseSignature()
    if (sig !== lastBaseSig) {
      lastBaseSig = sig
      scheduleBase()
    } else {
      const bgSig = bgLayoutSignature()
      if (bgSig !== lastBgLayoutSig) {
        lastBgLayoutSig = bgSig
        drawBase()
      }
      scheduleOverlay()
    }
  },
  { deep: true },
)

// 打开项目后的第一张照片回到「默认缩放」；浏览中切换照片保持当前缩放与
// 视角（对比同一张的不同部位、或按固定比例过片时，视图不该被打断）。
// 照片还没装载（渐进补齐未轮到）就按需读取这一张，预览不必等整批队列，
// 装载完成后 watch 自动渲染。
// immediate：组件挂载时若已有当前照片（先有项目、后挂载预览），首次渲染
// 同样应用默认缩放，而不是停留在初始的适应窗口
let lastActiveId: string | null = null
watch(
  () => active.value?.id,
  (id) => {
    // 换照片即结束取样：吸管是「当前这张」的动作，跨图保留会误点
    adjust.setPickingWb(false)
    if (!lastActiveId && id) resetView()
    lastActiveId = id ?? null
    // 换照片：上一张的画面不再属于当前照片，重新进入加载 / 渲染态
    const a = active.value
    paint.value = !a || a.missing ? 'idle' : a.blob ? 'rendering' : 'loading'
    void ws.ensureImageLoaded(id)
  },
  { immediate: true },
)

// 原文件读入完成：加载态推进到渲染态；读不到（失联 / 已清空）则收起动画
watch(activeLoading, (loading) => {
  if (loading) return
  const a = active.value
  paint.value = !a || a.missing ? 'idle' : 'rendering'
})

// 离开调节页也结束取样，避免十字光标残留在裁剪 / 导出页
watch(
  () => adjust.panel,
  (p) => {
    if (p !== 'adjust') adjust.setPickingWb(false)
  },
)

/* ---------- 裁剪模式 ---------- */

// 进入裁剪页以当前裁剪为起点（无则整图）；进出都保持当前缩放与位置——
// 裁剪是在同一张照片上微调取景，回弹到适应窗口会把正在对比的细节甩走。
// 新几何（整图 / 裁剪结果）画出来后由 renderBase 夹紧平移边界。
watch(
  () => adjust.cropMode,
  (on) => {
    if (on) {
      const a = active.value
      adjust.cropRatio = 'free'
      adjust.cropDraft = { ...(a ? (adjust.cropOf(a.id) ?? FULL_CROP) : FULL_CROP) }
      void ensureCropPreview()
    } else {
      adjust.cropDraft = null
      releaseCropPreview()
    }
    hardClampPan()
    drawBase()
    drawOverlay()
  },
)

// 编辑中切换照片：先把草稿存给旧照片（自动保存，与切面板同一语义），
// 再把框带到新照片（已裁剪用其裁剪，否则整图）
watch(
  [() => adjust.cropMode, () => active.value?.id],
  ([on], [prevOn, prevId]) => {
    if (prevOn && prevId && prevId !== active.value?.id) {
      adjust.commitCropDraft(prevId)
    }
    if (!on) return
    const a = active.value
    adjust.cropDraft = { ...(a ? (adjust.cropOf(a.id) ?? FULL_CROP) : FULL_CROP) }
  },
)

// 比例切换：立即把框调整为该比例的最大内接矩形
watch(
  () => adjust.cropRatio,
  () => {
    applyRatioToDraft()
    drawOverlay()
  },
)

// 草稿被指针以外的来源改动（撤销 / 重做回填）时重绘裁剪叠加层：
// 拖动路径自己会调用 drawOverlay，这里兜住其余入口，避免框与照片状态不一致
watch(
  () => adjust.cropDraft,
  () => {
    if (adjust.cropMode) drawOverlay()
  },
  { deep: true },
)

// 翻转 / 旋转变化：先在主线程用低清位图即时粗渲（拖动中实时跟手），
// 停顿 140ms 后再交给 Worker 精修（保留防抖，只在停顿时渲染一次）
watch(
  () => {
    const d = adjust.cropDraft
    return d ? `${d.rot ?? 0}|${d.flipH ? 1 : 0}|${d.flipV ? 1 : 0}` : ''
  },
  () => {
    if (!adjust.cropMode) return
    drawRotatedDraft()
    runFinal(140)
  },
)

function onCropKey(e: KeyboardEvent): void {
  if (e.key !== 'Escape') return
  if (adjust.pickingWb) {
    adjust.setPickingWb(false)
    return
  }
  if (adjust.cropMode) adjust.exitCrop()
}

onMounted(() => {
  window.addEventListener('keydown', onCropKey)
  // 空格 + 左键平移：左键已用于框选，平移改由空格 / 中键 / 触控板承担
  window.addEventListener('keydown', onSpaceDown)
  window.addEventListener('keyup', onSpaceUp)
  window.addEventListener('blur', onWindowBlur)
  // 首帧前先把水印素材位图加载好：首次渲染完成后会直接画叠加层
  void syncAssets()
  if (frame.value) {
    ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect
      if (!r) return
      view.w = r.width
      view.h = r.height
      view.dpr = window.devicePixelRatio || 1
      hardClampPan()
      drawBase()
      drawOverlay()
      scheduleBase()
    })
    ro.observe(frame.value)
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onCropKey)
  window.removeEventListener('keydown', onSpaceDown)
  window.removeEventListener('keyup', onSpaceUp)
  window.removeEventListener('blur', onWindowBlur)
  ro?.disconnect()
  if (finalTimer) window.clearTimeout(finalTimer)
  if (settleTimer) window.clearTimeout(settleTimer)
  window.clearTimeout(loaderTimer)
  if (availAnim) cancelAnimationFrame(availAnim)
  stopViewAnim()
  releaseCropPreview()
  document.removeEventListener('click', closeZoomMenu)
  document.removeEventListener('keydown', onZoomKey)
  if (srcBitmap) {
    srcBitmap.close()
    srcBitmap = null
  }
  if (resultBmp) {
    resultBmp.close()
    resultBmp = null
  }
  for (const bmp of assetBmps.values()) bmp.close()
  assetBmps.clear()
})
</script>

<template>
  <div class="canvas-wrap">
    <div ref="frame" class="frame" :class="{ 'edge-to-edge': mobileLandscape }">
      <!-- 两层画布同进同出：加载动画出现时立即隐藏（旧照片不拖尾），首帧合成完成后淡入 -->
      <div class="canvas-stack" :class="{ hidden: loaderVisible }">
        <canvas
          ref="cvBase"
          class="canvas"
          :class="{ picking: adjust.pickingWb, 'anchor-pick': wm.pickingAnchor, pan: spaceHeld }"
          @pointerdown="onPointerDown"
          @pointermove="onPointerMove"
          @pointerup="onPointerUp"
          @pointercancel="onPointerUp"
          @wheel="onWheel"
          @mousedown="onMouseDown"
          @auxclick.prevent
          @contextmenu="emit('ctx', $event)"
        />
        <canvas ref="cvOverlay" class="canvas overlay" aria-hidden="true" />
      </div>
      <!-- 原文件读入中 / 首帧合成中：过了宽限期还没好才出现的加载态，
           居中于「可用区域」而非整个画框 -->
      <Transition name="fade">
        <div v-if="loaderVisible" class="load-view" :style="loaderBox" role="status">
          <span class="load-ring" aria-hidden="true" />
          <p>{{ loaderText }}</p>
        </div>
      </Transition>
      <!-- 源文件失联：底图无内容可渲染，占位说明原因并给重定位入口 -->
      <div
        v-if="activeMissing"
        class="missing-view"
        @contextmenu="emit('ctx', $event)"
      >
        <Link2Off :size="30" :stroke-width="1.6" class="missing-glyph" />
        <h2>{{ t('源文件失联') }}</h2>
        <p v-if="active?.sourcePath" class="missing-path" :title="active.sourcePath">
          {{ active.sourcePath }}
        </p>
        <p class="missing-hint">{{ t('照片以链接方式入库，源文件被移动 / 删除或暂不可读') }}</p>
        <AppButton size="sm" variant="primary" @click="emit('relink', active!.id)">
          <MapPin :size="13" />{{ t('重新定位源文件…') }}
        </AppButton>
      </div>
      <div
        v-if="hasSelection && selRect"
        class="sel"
        :style="{
          left: `${selRect.left}px`,
          top: `${selRect.top}px`,
          width: `${selRect.width}px`,
          height: `${selRect.height}px`,
          transform: `rotate(${selRect.rotate}deg)`,
        }"
      >
        <template v-if="transformableSel">
          <span class="sel-stem" aria-hidden="true" />
          <span
            v-for="h in SEL_HANDLES"
            :key="h"
            class="sel-handle"
            :class="`h-${h}`"
            :aria-label="t('调整大小')"
            @pointerdown.stop.prevent="startSelHandle(h, $event)"
          />
          <span
            class="sel-handle sel-rot"
            :aria-label="t('旋转')"
            @pointerdown.stop.prevent="startSelHandle('rotate', $event)"
          />
        </template>
      </div>
    </div>
    <Transition name="fade">
      <div
        v-if="rendering && !adjust.pickingWb && paint === 'ready'"
        class="render-hint"
        :style="cornerStyle"
        aria-hidden="true"
      >
        <span class="render-spin" />{{ t('渲染中') }}
      </div>
    </Transition>
    <Transition name="fade">
      <div v-if="adjust.pickingWb" class="pick-hint" :style="cornerStyle" aria-hidden="true">
        <Pipette :size="12" />{{ t('点按画面中的中性灰或白色') }}
      </div>
    </Transition>
    <!-- 缩放药丸：左右加减一档，中间数值点开预设菜单 -->
    <div class="zoom-pill" :style="cornerStyle">
      <button
        class="zoom-step"
        :title="t('缩小')"
        :aria-label="t('缩小')"
        :disabled="!canZoomOut"
        @click="stepZoom(-1)"
      >
        <Minus :size="12" />
      </button>
      <button
        class="zoom-badge"
        :class="{ open: zoomMenuOpen }"
        :title="t('缩放预设')"
        @click.stop="zoomMenuOpen = !zoomMenuOpen"
      >
        <span class="zoom-val">{{ Math.round(zoom * 100) }}%</span>
        <ChevronUp class="zoom-caret" :size="11" />
      </button>
      <button
        class="zoom-step"
        :title="t('放大')"
        :aria-label="t('放大')"
        :disabled="!canZoomIn"
        @click="stepZoom(1)"
      >
        <Plus :size="12" />
      </button>
      <Transition name="zoom-pop">
        <div v-if="zoomMenuOpen" class="zoom-pop" @click.stop>
          <button
            v-for="p in ZOOM_PRESETS"
            :key="p.label"
            class="zoom-item"
            :class="{ on: p.value !== 'fit' && Math.abs(p.value - zoom) < 0.001 }"
            @click.stop="zoomMenuOpen = false; applyPreset(p.value)"
          >
            {{ t(p.label) }}
          </button>
        </div>
      </Transition>
    </div>
  </div>
</template>

<style scoped>
.canvas-wrap {
  position: absolute;
  inset: 0;
  background: var(--canvas);
}
/* 预览安全区：图片适配与命中计算都基于这一帧，移动端避开系统手势条 */
.frame {
  position: absolute;
  inset: var(--safe-top) var(--safe-right) var(--safe-bottom) var(--safe-left);
}
/* 移动端横屏：预览铺满左右两侧，不再为刘海让出一条空白（与悬浮面板同一做法） */
.frame.edge-to-edge {
  inset: var(--safe-top) 0 var(--safe-bottom);
}
/* 两层画布的公共容器：加载动画出现时立即隐藏（旧照片不拖尾），
   首帧合成完成后淡入。隐藏不走过渡，出现才走 */
.canvas-stack {
  position: absolute;
  inset: 0;
  transition: opacity 260ms var(--ease-soft);
}
.canvas-stack.hidden {
  opacity: 0;
  transition: none;
}
/* 左键在画布上用于框选，光标用十字提示「可以拉框」；
   按住空格（或中键）时回到抓手，表示此刻拖动是平移视图 */
.canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
  cursor: crosshair;
  touch-action: none;
}
.overlay {
  pointer-events: none;
}
.canvas.picking {
  cursor: crosshair;
}
.canvas.anchor-pick {
  cursor: crosshair;
}
.canvas.pan {
  cursor: grab;
}
.canvas.pan:active {
  cursor: grabbing;
}
/* 吸管提示：与渲染提示同位置同风格，同一时刻只会出现一个 */
.pick-hint {
  position: absolute;
  /* left 由内联样式给出：让开左侧的悬浮面板，过渡与可用区域的让位动画同拍 */
  transition: left 220ms var(--ease-soft);
  bottom: calc(40px + var(--safe-bottom));
  z-index: 5;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 10px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--accent) 40%, transparent);
  background: var(--surface);
  backdrop-filter: var(--blur-material);
  -webkit-backdrop-filter: var(--blur-material);
  font-size: calc(11px * var(--ui-zoom, 1));
  color: var(--accent);
  pointer-events: none;
}
.sel {
  position: absolute;
  pointer-events: none;
  border: 1.5px solid var(--accent);
  border-radius: 3px;
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.35);
  transition: box-shadow var(--dur-fast) var(--ease);
}
/* 四角缩放手柄 + 顶部旋转手柄：父级选框仍不拦截画布手势，只有手柄可点 */
.sel-handle {
  position: absolute;
  width: 13px;
  height: 13px;
  margin: -6.5px 0 0 -6.5px;
  border-radius: 3px;
  background: var(--accent);
  border: 1.5px solid rgba(255, 255, 255, 0.9);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.35);
  pointer-events: auto;
  touch-action: none;
}
.h-nw {
  left: 0;
  top: 0;
  cursor: nwse-resize;
}
.h-ne {
  left: 100%;
  top: 0;
  cursor: nesw-resize;
}
.h-se {
  left: 100%;
  top: 100%;
  cursor: nwse-resize;
}
.h-sw {
  left: 0;
  top: 100%;
  cursor: nesw-resize;
}
.sel-rot {
  left: 50%;
  top: -28px;
  width: 15px;
  height: 15px;
  margin: -7.5px 0 0 -7.5px;
  border-radius: 50%;
  cursor: grab;
}
.sel-stem {
  position: absolute;
  left: 50%;
  top: -28px;
  width: 1px;
  height: 28px;
  margin-left: -0.5px;
  background: var(--accent);
  opacity: 0.6;
  pointer-events: none;
}
/* 渲染中提示：与缩放药丸同风格的小徽章 */
.render-hint {
  position: absolute;
  /* left 由内联样式给出：让开左侧的悬浮面板，过渡与可用区域的让位动画同拍 */
  transition: left 220ms var(--ease-soft);
  bottom: calc(40px + var(--safe-bottom));
  z-index: 5;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 10px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--surface);
  backdrop-filter: var(--blur-material);
  -webkit-backdrop-filter: var(--blur-material);
  font-size: calc(11px * var(--ui-zoom, 1));
  color: var(--text-2);
}
/* 加载态：在照片将要出现的空白区域居中（位置由内联样式给出） */
.load-view {
  position: absolute;
  /* 兜底铺满画框；量出可用区域后由内联 left/top/width/height 接管 */
  inset: 0;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  pointer-events: none;
  color: var(--text-3);
  font-size: calc(12px * var(--ui-zoom, 1));
}
/* 加载视图 / 渲染与取样提示的出现与消失：短淡入淡出，与画布的淡入交叉进行 */
.fade-enter-active,
.fade-leave-active {
  transition: opacity 180ms var(--ease);
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
.load-ring {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 2px solid var(--line-strong);
  border-top-color: var(--accent);
  animation: load-spin 0.8s linear infinite;
}
@keyframes load-spin {
  to {
    transform: rotate(360deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .load-ring {
    animation: none;
    border-top-color: var(--line-strong);
    border-left-color: var(--accent);
  }
}
/* 源文件失联占位：居中说明 + 重定位入口，压住无内容可渲染的画布 */
.missing-view {
  position: absolute;
  inset: 0;
  z-index: 6;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  text-align: center;
  padding: 24px;
}
.missing-glyph {
  color: var(--text-3);
  margin-bottom: 2px;
}
.missing-view h2 {
  font-size: calc(15px * var(--ui-zoom, 1));
  font-weight: 600;
  color: var(--text);
}
.missing-path {
  max-width: min(72%, 520px);
  /* deslop-ignore-next-line 34 —— 文件路径属代码类内容，与设置页数据位置的 mono 同语义 */
  font-family: var(--font-mono);
  font-size: calc(12px * var(--ui-zoom, 1));
  color: var(--text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.missing-hint {
  font-size: calc(12px * var(--ui-zoom, 1));
  color: var(--text-3);
  margin-bottom: 6px;
}
.render-spin {
  width: 10px;
  height: 10px;
  flex: none;
  border-radius: 50%;
  border: 1.5px solid var(--line-strong);
  border-top-color: var(--accent);
  animation: render-spin 0.9s linear infinite;
}
@keyframes render-spin {
  to {
    transform: rotate(360deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .render-spin {
    animation-duration: 2s;
  }
}
/* 缩放药丸：一枚材质胶囊里并排「减 / 数值 / 加」，三者各有独立点击区 */
.zoom-pill {
  position: absolute;
  /* left 由内联样式给出：让开左侧的悬浮面板，过渡与可用区域的让位动画同拍 */
  bottom: calc(10px + var(--safe-bottom));
  z-index: 5;
  display: inline-flex;
  align-items: center;
  padding: 2px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--surface);
  backdrop-filter: var(--blur-material);
  -webkit-backdrop-filter: var(--blur-material);
  transition:
    left 220ms var(--ease-soft),
    border-color var(--dur-hover) var(--ease-soft);
}
.zoom-pill:hover {
  border-color: var(--line-strong);
}
.zoom-step {
  width: 22px;
  height: 20px;
  display: grid;
  place-items: center;
  border-radius: 999px;
  color: var(--text-3);
  transition:
    color var(--dur-hover) var(--ease-soft),
    background var(--dur-hover) var(--ease-soft),
    transform var(--dur-fast) var(--ease),
    opacity var(--dur-hover) var(--ease-soft);
}
.zoom-step:hover:not(:disabled) {
  color: var(--text);
  background: var(--hover);
}
/* 按下即缩：反馈落在 pointer-down，不等松手 */
.zoom-step:active:not(:disabled) {
  transform: scale(0.84);
}
.zoom-step:disabled {
  opacity: 0.35;
}
/* 箭头位宽 = 箭头自身 + 与数值的间距。箭头绝对定位、不占布局位，
   这段宽度由徽章的最小宽度补回来——药丸总宽不变，两侧按钮不左右跳 */
.zoom-badge {
  --caret-w: 13px;
  position: relative;
  display: inline-flex;
  align-items: center;
  /* 数值默认在徽章里居中（箭头隐藏时看起来才是正中） */
  justify-content: center;
  height: 20px;
  /* 数值区留足四位数宽度：75% → 100% 位数变化时两侧按钮不左右跳 */
  min-width: calc(2.7em + var(--caret-w) + 10px);
  padding: 0 5px;
  border-radius: 999px;
  font-size: calc(11px * var(--ui-zoom, 1));
  font-variant-numeric: tabular-nums;
  color: var(--text-2);
  transition:
    color var(--dur-hover) var(--ease-soft),
    background var(--dur-hover) var(--ease-soft);
}
.zoom-badge:hover,
.zoom-badge.open {
  color: var(--text);
  background: var(--hover);
}
.zoom-val {
  min-width: 2.7em;
  text-align: center;
  transition: transform var(--dur-hover) var(--ease-soft);
}
/* 悬停 / 展开时箭头显现：数值左移半个箭头位宽，贴到内容区左侧让位 */
.zoom-badge:hover .zoom-val,
.zoom-badge.open .zoom-val {
  transform: translateX(calc(var(--caret-w) / -2));
}
/* 箭头常驻在徽章右侧、只切透明度；用 margin 而不是 transform 做垂直居中，
   transform 留给下面的位移与翻转 */
.zoom-caret {
  position: absolute;
  right: 5px;
  top: 50%;
  width: 11px;
  height: 11px;
  margin-top: -5.5px;
  opacity: 0;
  transform: translateY(1px);
  transition:
    opacity var(--dur-hover) var(--ease-soft),
    transform var(--dur-hover) var(--ease-soft);
}
.zoom-badge:hover .zoom-caret,
.zoom-badge.open .zoom-caret {
  opacity: 0.75;
  transform: translateY(0);
}
.zoom-badge.open .zoom-caret {
  transform: rotate(-180deg);
}
/* 缩放预设：在数值上方弹出 */
.zoom-pop {
  position: absolute;
  left: 0;
  bottom: calc(100% + 6px);
  min-width: 118px;
  padding: 5px;
  border-radius: var(--r-m);
  border: 1px solid var(--line);
  background: var(--surface-solid);
  box-shadow: var(--shadow-2);
  transform-origin: bottom left;
}
.zoom-item {
  display: block;
  width: 100%;
  padding: 6px 10px;
  border-radius: 7px;
  text-align: left;
  font-size: calc(12.5px * var(--ui-zoom, 1));
  color: var(--text-2);
  font-variant-numeric: tabular-nums;
  transition: background var(--dur-hover) var(--ease-soft), color var(--dur-hover) var(--ease-soft);
}
.zoom-item:hover {
  background: var(--hover);
  color: var(--text);
}
.zoom-item.on {
  color: var(--accent);
  font-weight: 600;
}
.zoom-pop-enter-active,
.zoom-pop-leave-active {
  transition: opacity var(--dur-fast) var(--ease), transform var(--dur-fast) var(--ease);
}
.zoom-pop-enter-from,
.zoom-pop-leave-to {
  opacity: 0;
  transform: translateY(4px) scale(0.97);
}
</style>
