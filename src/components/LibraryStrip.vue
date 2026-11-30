<script setup lang="ts">
import { computed, onBeforeUnmount, ref, toRaw, watch } from 'vue'
import {
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crop,
  Droplets,
  Link2,
  Link2Off,
  LoaderCircle,
  MapPin,
  SlidersHorizontal,
  Square,
  X,
} from 'lucide-vue-next'
import { exifSummaryLine } from '@/core/exif'
import { composeThumb } from '@/core/compose'
import { isTauri, pickDirectory } from '@/core/platform'
import { useI18n } from '@/i18n'
import { croppedSize, isPlainFullCrop } from '@/types/adjust'
import type { BackgroundLayer, BorderLayer } from '@/types/watermark'
import { useAdjustStore } from '@/stores/adjust'
import { useImagesStore } from '@/stores/images'
import { useWatermarkStore } from '@/stores/watermark'
import { useWorkspaceStore, type RelinkCandidate } from '@/stores/workspace'
import AppButton from '@/components/ui/AppButton.vue'
import AppDialog from '@/components/ui/AppDialog.vue'
import RelinkDialog from '@/components/RelinkDialog.vue'

/**
 * 照片列表栏。同一个组件两种形态（只能在设置里二选一）：
 * - bottom：预览下方的单行横条，横向滚动；
 * - side：与操作面板同款的悬浮卡片，贴在工作区一侧，网格纵向滚动，
 *   标题栏可按住拖动换边（指针事件交给 App.vue 的吸附手势处理）。
 */
const props = withDefaults(
  defineProps<{
    layout?: 'bottom' | 'side'
    /** 侧边形态：贴在哪一侧（决定收起时滑出的方向与箭头朝向） */
    side?: 'left' | 'right'
    /** 侧边形态：是否展开 */
    open?: boolean
    /** 侧边形态：标题栏正被按住拖动 */
    dragging?: boolean
    /** 侧边形态的列数 */
    columns?: number
    /** 缩略图边长（px），两种形态共用 */
    thumbSize?: number
  }>(),
  { layout: 'bottom', side: 'left', open: true, dragging: false, columns: 2, thumbSize: 60 },
)

const emit = defineEmits<{
  photoCtx: [e: MouseEvent, id: string]
  'update:open': [open: boolean]
  /** 标题栏的指针事件原样上交：拖动换边由 App.vue 统一处理 */
  headDown: [e: PointerEvent]
  headMove: [e: PointerEvent]
  headUp: [e: PointerEvent]
}>()

const images = useImagesStore()
const ws = useWorkspaceStore()
const adjust = useAdjustStore()
const wm = useWatermarkStore()
const { t } = useI18n()

/* 几何签名：裁剪 / 翻转 / 旋转 / 边框 / 背景水印变化后防抖重建缩略图，让图库与输出构图一致 */
const geoSig = computed(() =>
  JSON.stringify(
    images.items.map((i) => ({
      c: adjust.cropOf(i.id) ?? null,
      b: wm
        .effectiveLayers(i.id)
        .filter((l) => l.type === 'border' && l.visible)
        .map((l) => toRaw(l)),
      bg: wm
        .effectiveLayers(i.id)
        .filter((l) => l.type === 'background' && l.visible)
        .map((l) => toRaw(l)),
      ov: wm.bgOverrideFor(i.id)?.assetId ?? null,
    })),
  ),
)
let thumbTimer: number | null = null
/** 缩略图是否已被几何合成覆盖：清除裁剪 / 边框后要回到原图缩略图 */
const geoThumbs = new Set<string>()
onBeforeUnmount(() => {
  if (thumbTimer) window.clearTimeout(thumbTimer)
})
watch(geoSig, () => {
  if (thumbTimer) window.clearTimeout(thumbTimer)
  thumbTimer = window.setTimeout(async () => {
    for (const item of images.items) {
      if (!item.blob) continue
      const crop = adjust.cropOf(item.id)
      const layers = wm.effectiveLayers(item.id)
      const borders = layers
        .filter((l): l is BorderLayer => l.type === 'border' && l.visible)
        .map((l) => toRaw(l))
      // 背景水印（含「仅当前照片」覆盖）：素材 blob 惰性还原
      let background: BackgroundLayer | null = null
      let bgAsset: Blob | null = null
      const bgLayer = layers.find((l): l is BackgroundLayer => l.type === 'background' && l.visible)
      if (bgLayer) {
        background = structuredClone(toRaw(bgLayer))
        const ov = wm.bgOverrideFor(item.id)
        if (ov) {
          background.source = 'custom'
          background.assetId = ov.assetId
        }
        if (background.source === 'custom' && background.assetId) {
          const payloads = await wm.assetPayloads([background])
          bgAsset = payloads.find((p) => p.id === background!.assetId)?.blob ?? null
        }
      }
      if (!crop && !borders.length && !background) {
        // 曾经按裁剪 / 边框 / 背景合成过的缩略图必须换回原图，
        // 否则取消裁剪后照片条仍显示裁剪后的画面
        if (!geoThumbs.has(item.id)) continue
        const blob = await composeThumb(item.blob, undefined, [])
        if (blob) {
          images.setThumb(item.id, blob)
          geoThumbs.delete(item.id)
        }
        continue
      }
      const blob = await composeThumb(item.blob, crop, borders, background, bgAsset)
      if (blob) {
        images.setThumb(item.id, blob)
        geoThumbs.add(item.id)
      }
    }
  }, 500)
})

/** 照片启用的按张独立处理（单独调节 / 单独水印 / 裁剪），用于缩略图角标 */
function flags(id: string): ('adj' | 'wm' | 'crop')[] {
  const out: ('adj' | 'wm' | 'crop')[] = []
  if (adjust.isIndividual(id)) out.push('adj')
  if (wm.isIndividual(id)) out.push('wm')
  const c = adjust.cropOf(id)
  if (c && !isPlainFullCrop(c)) out.push('crop')
  return out
}

const active = computed(() => images.active)
const infoLine = computed(() => {
  const a = active.value
  if (!a) return ''
  const parts: string[] = []
  const size = croppedSize(a.width, a.height, adjust.cropOf(a.id))
  if (size.w && size.h) parts.push(`${size.w}×${size.h}`)
  parts.push(a.name)
  const ex = exifSummaryLine(a.exif)
  if (ex) parts.push(ex)
  return parts.join(' · ')
})

const missingCount = computed(() => images.items.filter((i) => i.missing).length)

/** 项目里复制与链接两种来源共存时，在缩略图上标出入库方式的小图标 */
const mixedKinds = computed(() => {
  let copy = false
  let link = false
  for (const i of images.items) {
    if (i.kind === 'link') link = true
    else copy = true
    if (copy && link) return true
  }
  return false
})

/* ---------- 失联重定位：选文件夹按文件名匹配，确认窗口里逐条勾选 ---------- */

const relinkOpen = ref(false)
/** 选文件夹后的扫描与确认后的批量执行都置忙：按钮与窗口按钮就地走字 */
const relinkBusy = ref(false)
const relinkCandidates = ref<RelinkCandidate[] | null>(null)

async function relinkFolder(): Promise<void> {
  if (relinkBusy.value) return
  const dir = await pickDirectory(t('选择可能包含源文件的文件夹（按文件名匹配）'))
  if (!dir) return
  relinkBusy.value = true
  try {
    relinkCandidates.value = await ws.matchMissing(dir)
    relinkOpen.value = true
  } finally {
    relinkBusy.value = false
  }
}

async function confirmRelink(list: { id: string; path: string; force: boolean }[]): Promise<void> {
  relinkBusy.value = true
  try {
    await ws.relinkBatch(list)
    relinkOpen.value = false
  } finally {
    relinkBusy.value = false
  }
}

async function removeSelected(): Promise<void> {
  for (const id of [...images.selectedIds]) await ws.removeImage(id)
}

/* ---------- 移除确认：单张 / 所选 / 清空都先询问 ---------- */

const confirmState = ref<{ kind: 'one' | 'selected' | 'all'; id?: string; name: string; count: number } | null>(null)
/** 桌面移入系统回收站可找回；安卓没有系统回收站（浏览器为会话临时项目），
 *  删除即直接从磁盘移除——警示文案必须如实区分，不能让用户以为还能找回 */
const confirmText = computed(() => {
  const c = confirmState.value
  if (!c) return ''
  const permanent = !isTauri
  const suffix = permanent ? t('将被直接删除，此操作不可撤销。') : t('将移入回收站，仍可从回收站找回。')
  if (c.kind === 'one') return t('移除「{0}」？照片{1}', c.name, suffix)
  if (c.kind === 'selected') return t('移除所选的 {0} 张照片？照片{1}', c.count, suffix)
  return t('清空全部 {0} 张照片？照片{1}', c.count, suffix)
})

function askRemoveOne(id: string): void {
  const it = images.items.find((i) => i.id === id)
  confirmState.value = { kind: 'one', id, name: it?.name ?? t('照片'), count: 1 }
}
function askRemoveSelected(): void {
  confirmState.value = { kind: 'selected', name: '', count: images.selectedIds.size }
}
function askRemoveAll(): void {
  confirmState.value = { kind: 'all', name: '', count: images.count }
}
async function confirmRemove(): Promise<void> {
  const c = confirmState.value
  confirmState.value = null
  if (!c) return
  if (c.kind === 'one' && c.id) await ws.removeImage(c.id)
  else if (c.kind === 'selected') await removeSelected()
  else images.clear()
}

/* ---------- 多选模式：点击勾选、Shift 范围、拖动框选 ---------- */

const thumbsEl = ref<HTMLElement | null>(null)
const marquee = ref<{ x: number; y: number; w: number; h: number } | null>(null)
let marqueeStart: { x: number; y: number } | null = null
let marqueeActive = false

function onThumbClick(e: MouseEvent, id: string): void {
  if (marqueeActive) {
    marqueeActive = false
    marquee.value = null
    return
  }
  if (images.multiSelect) {
    if (e.shiftKey && images.lastChecked) images.selectRange(images.lastChecked, id)
    else images.toggleSelect(id)
    return
  }
  images.select(id, e.metaKey || e.ctrlKey)
}

function onThumbDown(e: PointerEvent): void {
  if (!images.multiSelect) return
  if (e.pointerType === 'mouse' && e.button !== 0) return
  marqueeStart = { x: e.clientX, y: e.clientY }
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}

function onThumbMove(e: PointerEvent): void {
  if (!marqueeStart) return
  if (!marqueeActive && Math.abs(e.clientX - marqueeStart.x) + Math.abs(e.clientY - marqueeStart.y) < 8) return
  marqueeActive = true
  const x = Math.min(marqueeStart.x, e.clientX)
  const y = Math.min(marqueeStart.y, e.clientY)
  const w = Math.abs(e.clientX - marqueeStart.x)
  const h = Math.abs(e.clientY - marqueeStart.y)
  marquee.value = { x, y, w, h }
  // 实时预览：与选框相交的缩略图进入选中集合
  const ids = new Set<string>()
  thumbsEl.value?.querySelectorAll<HTMLElement>('.thumb').forEach((el) => {
    const r = el.getBoundingClientRect()
    if (r.right > x && r.left < x + w && r.bottom > y && r.top < y + h) {
      const id = el.dataset.id
      if (id) ids.add(id)
    }
  })
  images.selectedIds = ids
}

function onThumbUp(): void {
  marqueeStart = null
  // 结算留在 click 里：没有拖动时按勾选处理，拖动后忽略 click
}

const marqueeStyle = computed(() => {
  const m = marquee.value
  return m
    ? { left: `${m.x}px`, top: `${m.y}px`, width: `${m.w}px`, height: `${m.h}px` }
    : {}
})
</script>

<template>
  <div
    class="strip"
    :class="[
      props.layout === 'side' ? `side toward-${props.side}` : 'bottom material',
      { closed: props.layout === 'side' && !props.open },
    ]"
    :style="{ '--thumb': `${props.thumbSize}px`, '--cols': props.columns }"
  >
    <!-- 卡片本体：侧边形态的外框与收起动画都落在这一层，根节点只承担定位与拖动位移 -->
    <div class="card">
    <!-- 侧边形态的标题栏：按住拖动换边，箭头收起 -->
    <header
      v-if="props.layout === 'side'"
      class="side-head"
      :class="{ dragging: props.dragging }"
      @pointerdown="emit('headDown', $event)"
      @pointermove="emit('headMove', $event)"
      @pointerup="emit('headUp', $event)"
      @pointercancel="emit('headUp', $event)"
    >
      <span class="side-title">{{ t('照片') }}</span>
      <span class="side-count">{{ images.count }}</span>
      <span class="flex" />
      <button class="collapse" :title="t('收起照片列表')" @click="emit('update:open', false)">
        <ChevronRight v-if="props.side === 'right'" :size="14" />
        <ChevronLeft v-else :size="14" />
      </button>
    </header>
    <div
      ref="thumbsEl"
      class="thumbs"
      :class="{ choosing: images.multiSelect }"
    >
      <div
        v-for="(item, i) in images.items"
        :key="item.id"
        class="thumb"
        :class="{ active: item.id === images.activeId, selected: images.selectedIds.has(item.id), missing: item.missing }"
        :data-id="item.id"
        @click="onThumbClick($event, item.id)"
        @pointerdown="onThumbDown"
        @pointermove="onThumbMove"
        @pointerup="onThumbUp"
        @pointercancel="onThumbUp"
        @contextmenu.stop="emit('photoCtx', $event, item.id)"
      >
        <img
          v-if="item.thumbUrl"
          :src="item.thumbUrl"
          :alt="item.name"
          draggable="false"
          decoding="async"
        />
        <Link2Off v-else-if="item.missing" :size="18" class="missing-icon" />
        <span
          v-if="images.multiSelect && images.selectedIds.has(item.id)"
          class="pick"
        >
          <CheckSquare :size="13" />
        </span>
        <span v-if="mixedKinds && !item.missing" class="kind" :title="item.kind === 'link' ? t('链接源文件') : t('已复制原文件')">
          <Link2 v-if="item.kind === 'link'" :size="9" />
          <Copy v-else :size="9" />
        </span>
        <span
          v-for="(f, fi) in item.missing ? [] : flags(item.id)"
          :key="f"
          class="flag"
          :style="{ right: `${3 + fi * 17}px` }"
          :title="f === 'adj' ? t('这张照片已开启单独调节') : f === 'wm' ? t('这张照片已开启单独水印') : t('这张照片已裁剪 / 变换')"
        >
          <SlidersHorizontal v-if="f === 'adj'" :size="9" />
          <Droplets v-else-if="f === 'wm'" :size="9" />
          <Crop v-else :size="9" />
        </span>
        <span class="idx">{{ i + 1 }}</span>
        <button
          v-if="!images.multiSelect"
          class="rm"
          :aria-label="t('移除这张')"
          @click.stop="askRemoveOne(item.id)"
        >
          <X :size="11" />
        </button>
      </div>
    </div>
    <div class="foot">
      <span class="count">{{ t('{0} 张照片', images.count) }}</span>
      <template v-if="images.selectedIds.size > 1">
        <span class="sep">·</span>
        <span>{{ t('已选 {0} 张', images.selectedIds.size) }}</span>
      </template>
      <!-- 侧边栏太窄，长信息一行放不下：只留张数与已选 -->
      <template v-else-if="infoLine && props.layout === 'bottom'">
        <span class="sep">·</span>
        <span class="info" :title="infoLine">{{ infoLine }}</span>
      </template>
      <span class="flex" />
      <button
        v-if="isTauri && missingCount > 0"
        class="link warn"
        :disabled="relinkBusy"
        @click="relinkFolder()"
      >
        <LoaderCircle v-if="relinkBusy" :size="12" class="spin" />
        <MapPin v-else :size="12" />{{ t('{0} 张源文件失联，重新定位', missingCount) }}
      </button>
      <template v-if="images.multiSelect">
        <button class="link" @click="images.selectAll()"><Square :size="12" />{{ t('全选') }}</button>
        <button v-if="images.selectedIds.size" class="link warn" @click="askRemoveSelected">
          <X :size="12" />{{ t('移除所选') }}
        </button>
      </template>
      <button v-else-if="images.selectedIds.size > 1" class="link" @click="askRemoveSelected">{{ t('移除所选') }}</button>
      <button v-if="images.count && !images.multiSelect" class="link" @click="askRemoveAll">{{ t('清空') }}</button>
      <button class="link toggle" :class="{ on: images.multiSelect }" @click="images.toggleMultiSelect()">
        <CheckSquare :size="12" />{{ images.multiSelect ? t('完成') : t('选择') }}
      </button>
    </div>
    </div>
    <!-- 框选矩形挂到 body：.strip 的 backdrop-filter 会劫持 fixed 定位的包含块 -->
    <Teleport to="body">
      <div v-if="marquee" class="marquee" :style="marqueeStyle" aria-hidden="true" />
    </Teleport>
    <AppDialog :open="!!confirmState" :title="t('移除照片')" :width="400" @close="confirmState = null">
      <p class="confirm-text">{{ confirmText }}</p>
      <div class="confirm-btns">
        <AppButton variant="ghost" size="sm" @click="confirmState = null">{{ t('取消') }}</AppButton>
        <AppButton variant="danger" size="sm" @click="confirmRemove">{{ t('移除') }}</AppButton>
      </div>
    </AppDialog>

    <!-- 失联重定位：文件夹同名匹配结果确认（识别码一致默认勾选） -->
    <RelinkDialog
      :open="relinkOpen"
      :candidates="relinkCandidates ?? []"
      :busy="relinkBusy"
      @close="relinkOpen = false"
      @confirm="confirmRelink"
    />
  </div>
</template>

<style scoped>
/* 底部形态：预览下方的一条，半透明材质、内容从其下方滚过 */
.strip.bottom {
  flex: none;
  border-top: 1px solid var(--line);
  padding: 8px calc(12px + var(--safe-right)) calc(6px + var(--safe-bottom)) calc(12px + var(--safe-left));
}
/* 侧边形态：根节点只承担定位与拖动位移（位移由 App 的内联样式给出），
   卡片外观与收起动画都落在内层 .card——两者都用 transform，必须分层 */
.strip.side .card {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
  border: 1px solid var(--line);
  border-radius: var(--r-l);
  background: var(--panel);
  box-shadow: var(--shadow-panel);
  overflow: hidden;
  transition: transform 360ms var(--ease-soft), opacity 360ms var(--ease-soft);
}
/* 收起：朝吸附缘滑出（与展开同一路径可逆） */
.strip.side.closed .card {
  opacity: 0.35;
  visibility: hidden;
  pointer-events: none;
  transition:
    transform 260ms var(--ease),
    opacity 260ms var(--ease),
    visibility 0s 260ms;
}
.strip.side.toward-left.closed .card {
  transform: translateX(calc(-100% - 16px));
}
.strip.side.toward-right.closed .card {
  transform: translateX(calc(100% + 16px));
}
.side-head {
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 10px 10px 10px 12px;
  border-bottom: 1px solid var(--line);
  cursor: grab;
  touch-action: none;
}
.side-head.dragging {
  cursor: grabbing;
}
.side-title {
  font-size: calc(12.5px * var(--ui-zoom, 1));
  font-weight: 600;
}
.side-count {
  font-size: calc(11px * var(--ui-zoom, 1));
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}
.collapse {
  width: 24px;
  height: 24px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 7px;
  color: var(--text-3);
  transition: background var(--dur-hover) var(--ease-soft), color var(--dur-hover) var(--ease-soft);
}
.collapse:hover {
  background: var(--active);
  color: var(--text);
}
.thumbs {
  gap: 8px;
  align-items: flex-start;
}
.strip.bottom .thumbs {
  display: flex;
  overflow-x: auto;
  overflow-y: hidden;
  padding-bottom: 4px;
  /* 固定高度：横向滚动条出现 / 消失不再改变照片条高度。
     否则照片数量变化会把上方预览整体顶动一截（切页时尤其明显） */
  height: calc(var(--thumb) + 16px);
}
/* 侧边形态：固定列数的网格，纵向滚动；滚动条槽位常驻，列不会被挤动 */
.strip.side .thumbs {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: repeat(var(--cols), var(--thumb));
  grid-auto-rows: var(--thumb);
  align-content: start;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 10px;
  scrollbar-gutter: stable;
}
.thumb {
  position: relative;
  width: var(--thumb, 60px);
  height: var(--thumb, 60px);
  flex: none;
  border-radius: 8px;
  overflow: hidden;
  background: var(--canvas);
  border: 2px solid transparent;
  transition: border-color var(--dur-hover) var(--ease-soft), transform var(--dur-fast) var(--ease);
}
.thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.thumb.missing {
  display: grid;
  place-items: center;
  border-style: dashed;
  border-color: var(--line-strong);
  color: var(--text-3);
}
.thumb:hover {
  border-color: var(--line-strong);
}
.thumb.selected {
  border-color: var(--text-3);
}
.thumb.active {
  border-color: var(--accent);
}
/* 多选模式下的勾选角标 */
.pick {
  position: absolute;
  top: 3px;
  left: 3px;
  display: grid;
  place-items: center;
  color: var(--accent);
  filter: drop-shadow(0 1px 1.5px rgba(0, 0, 0, 0.6));
}
/* 框选矩形 */
.marquee {
  position: fixed;
  z-index: 70;
  border: 1px solid var(--accent);
  background: color-mix(in srgb, var(--accent) 14%, transparent);
  border-radius: 4px;
  pointer-events: none;
}
.link.toggle.on {
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 12%, transparent);
}
.confirm-text {
  font-size: calc(13px * var(--ui-zoom, 1));
  line-height: 1.6;
  color: var(--text);
  margin: 4px 0 14px;
}
.confirm-btns {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.missing-icon {
  opacity: 0.7;
}
.idx {
  position: absolute;
  left: 4px;
  bottom: 3px;
  font-size: calc(10px * var(--ui-zoom, 1));
  line-height: 1;
  padding: 2px 4px;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
  font-variant-numeric: tabular-nums;
}
.kind {
  position: absolute;
  right: 4px;
  bottom: 3px;
  width: 15px;
  height: 15px;
  display: grid;
  place-items: center;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.55);
  color: var(--accent);
}
/* 单独调节 / 单独水印 / 裁剪角标：右上角横排 */
.flag {
  position: absolute;
  top: 3px;
  width: 15px;
  height: 15px;
  display: grid;
  place-items: center;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.55);
  color: var(--accent);
}
.rm {
  position: absolute;
  top: 3px;
  right: 3px;
  width: 16px;
  height: 16px;
  display: grid;
  place-items: center;
  border-radius: 5px;
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
  opacity: 0;
  transition: opacity var(--dur-hover) var(--ease-soft);
}
.thumb:hover .rm {
  opacity: 1;
}
.foot {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-top: 4px;
  font-size: calc(12px * var(--ui-zoom, 1));
  color: var(--text-3);
  min-width: 0;
}
/* 侧边形态：工具按钮放不下一行就换行，首行留给张数 */
.strip.side .foot {
  flex: none;
  flex-wrap: wrap;
  row-gap: 2px;
  padding: 8px 10px;
  border-top: 1px solid var(--line);
}
.count {
  flex: none;
}
.info {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.flex {
  flex: 1;
}
.link {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--text-2);
  font-size: calc(12px * var(--ui-zoom, 1));
  padding: 2px 6px;
  border-radius: 5px;
  transition: color var(--dur-hover) var(--ease-soft), background var(--dur-hover) var(--ease-soft);
}
.link:hover {
  color: var(--text);
  background: var(--hover);
}
.link.warn {
  color: var(--accent);
}
.link.warn:hover {
  color: var(--accent-strong);
}
.link.warn:disabled {
  cursor: default;
}
.spin {
  animation: strip-spin 0.9s linear infinite;
}
@keyframes strip-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
