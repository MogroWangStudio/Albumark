<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import {
  CopyPlus,
  Eye,
  EyeOff,
  Folder,
  Frame,
  GripVertical,
  Image as ImageIcon,
  Info,
  LocateFixed,
  Pencil,
  Replace,
  RotateCcw,
  TriangleAlert,
  Trash2,
  Type,
  Wallpaper,
} from 'lucide-vue-next'
import AppButton from '@/components/ui/AppButton.vue'
import AppDialog from '@/components/ui/AppDialog.vue'
import AppSegment from '@/components/ui/AppSegment.vue'
import AppSlider from '@/components/ui/AppSlider.vue'
import AppSwitch from '@/components/ui/AppSwitch.vue'
import FontPickerDialog from '@/components/FontPickerDialog.vue'
import { TOKENS, eqFocalNote, missingTokens } from '@/core/tokens'
import { BG_RATIO_PRESETS } from '@/core/bg'
import { useI18n } from '@/i18n'
import { renderTemplateThumb } from '@/core/sample'
import { toast } from '@/stores/toast'
import { useFontsStore, FONT_CATEGORY_LABELS } from '@/stores/fonts'
import { useTemplatesStore } from '@/stores/templates'
import { WM_REF_LONG } from '@/core/wmUnits'
import { useWatermarkStore } from '@/stores/watermark'
import type {
  AnchorPreset,
  BackgroundLayer,
  BorderLayer,
  ImageLayer,
  TextLayer,
  WatermarkLayer,
} from '@/types/watermark'
import type { ExifSummary } from '@/types/image'

const props = withDefaults(
  defineProps<{
    /** 像素距离换算用的图片尺寸（预览样张或当前照片） */
    imgW?: number
    imgH?: number
    /** 当前照片 EXIF（用于缺失令牌警告与令牌替换预览） */
    exif?: ExifSummary
    baseName?: string
    /** 隐藏模板/预设相关入口（工作室里由页面自己管理） */
    showTemplates?: boolean
    /** 当前照片 id：背景水印的「仅当前照片使用」作用域依赖它（工作室为空） */
    activeId?: string | null
  }>(),
  {
    imgW: 1600,
    imgH: 1067,
    exif: undefined,
    baseName: undefined,
    showTemplates: true,
    activeId: null,
  },
)

const wm = useWatermarkStore()
const templates = useTemplatesStore()
const fonts = useFontsStore()
const { t } = useI18n()

onMounted(() => fonts.ensureFallback())

const fileInput = ref<HTMLInputElement | null>(null)
const replaceTargetId = ref<string | null>(null)
/** 素材选择的用途：给图片水印层换图 / 给背景水印挑背景图 */
const pickMode = ref<'image' | 'background'>('image')
const showSave = ref(false)
const saveName = ref('')
const contentEl = ref<HTMLTextAreaElement | null>(null)
const fontPickerOpen = ref(false)

// 切换选中图层即退出锚点拾取，避免下一次无关点击被当成落锚
watch(
  () => wm.selectedId,
  () => {
    wm.pickingAnchor = false
  },
)

const selectedText = computed(() =>
  wm.selected?.type === 'text' ? (wm.selected as TextLayer) : null,
)
const selectedImage = computed(() =>
  wm.selected?.type === 'image' ? (wm.selected as ImageLayer) : null,
)
const selectedBorder = computed(() =>
  wm.selected?.type === 'border' ? (wm.selected as BorderLayer) : null,
)
const selectedBackground = computed(() =>
  wm.selected?.type === 'background' ? (wm.selected as BackgroundLayer) : null,
)

/* ---------- 自定义锚点：参照物（当前图片 / 其他水印）+ 自由坐标 ---------- */

const anchorMode = computed<'image' | 'layer' | 'custom'>(() => {
  const l = wm.selected
  if (!l || l.type === 'border' || l.type === 'background') return 'image'
  return l.anchorMode ?? 'image'
})

/** 可绑定为父级的水印：文本 / 图片图层（边框与背景没有独立包围盒） */
const parentCandidates = computed(() =>
  editLayers.value.filter(
    (l) => l.id !== wm.selectedId && (l.type === 'text' || l.type === 'image'),
  ),
)

const anchorParentId = computed(() => {
  const l = wm.selected
  return l && l.type !== 'border' && l.type !== 'background' ? (l.anchorParentId ?? '') : ''
})

const anchorParentPreset = computed(() => {
  const l = wm.selected
  return l && l.type !== 'border' && l.type !== 'background'
    ? (l.anchorParent ?? l.anchor)
    : 'middle-center'
})

const customX = computed(() => {
  const l = wm.selected
  if (!l || l.type === 'border' || l.type === 'background') return 50
  return Math.round(l.anchorX ?? 50)
})
const customY = computed(() => {
  const l = wm.selected
  if (!l || l.type === 'border' || l.type === 'background') return 50
  return Math.round(l.anchorY ?? 50)
})

function setParent(id: string): void {
  const l = wm.selected
  if (!l || l.type === 'border' || l.type === 'background') return
  wm.update(l.id, {
    anchorMode: 'layer',
    anchorParentId: id || undefined,
    anchorParent: l.anchorParent ?? l.anchor,
  })
}

function setParentAnchor(a: AnchorPreset): void {
  const l = wm.selected
  if (!l || l.type === 'border' || l.type === 'background') return
  wm.update(l.id, { anchorMode: 'layer', anchorParent: a })
}

/* ---------- 边框四边同步：链接时统一调整，各边不同则自动断开 ---------- */

const SIDES = ['top', 'right', 'bottom', 'left'] as const
type Side = (typeof SIDES)[number]
const SIDE_LABELS: Record<Side, string> = { top: '上', right: '右', bottom: '下', left: '左' }
const COLOR_KEYS: Record<Side, 'colorTop' | 'colorRight' | 'colorBottom' | 'colorLeft'> = {
  top: 'colorTop',
  right: 'colorRight',
  bottom: 'colorBottom',
  left: 'colorLeft',
}
const lastSide = ref<Side>('top')

const borderLinked = computed(() => selectedBorder.value?.linked !== false)

// 自动断开在 store.update 里统一处理：四边不一致即置 linked=false

const borderLinkedModel = computed({
  get: () => borderLinked.value,
  set: (v: boolean) => {
    const b = selectedBorder.value
    if (!b) return
    if (!v) {
      wm.update(b.id, { linked: false })
      return
    }
    // 重新链接：以最近编辑的一边为准统一四边（宽度与颜色）
    const side = lastSide.value
    const w = b[side]
    const c = b[COLOR_KEYS[side]]
    wm.update(b.id, {
      top: w,
      right: w,
      bottom: w,
      left: w,
      colorTop: c,
      colorRight: c,
      colorBottom: c,
      colorLeft: c,
      linked: true,
    })
  },
})

function setBorderWidth(side: Side, v: number): void {
  const b = selectedBorder.value
  if (!b) return
  lastSide.value = side
  if (borderLinked.value) {
    wm.update(b.id, { top: v, right: v, bottom: v, left: v })
  } else {
    wm.update(b.id, { [side]: Math.round(v) })
  }
}

function setBorderColor(side: Side, c: string): void {
  const b = selectedBorder.value
  if (!b) return
  lastSide.value = side
  if (borderLinked.value) {
    wm.update(b.id, { colorTop: c, colorRight: c, colorBottom: c, colorLeft: c })
  } else {
    wm.update(b.id, { [COLOR_KEYS[side]]: c })
  }
}

function borderColor(side: Side): string {
  const b = selectedBorder.value
  return b ? b[COLOR_KEYS[side]] : '#FFFFFF'
}

/** 当前编辑目标图层列表（全局或单独水印副本），供图层列表渲染 */
const editLayers = computed(() => wm.editTarget())

/* ---------- 模板选择：卡片网格（带缩略图），选模板后询问覆盖还是追加 ---------- */

const tplOpen = ref(false)
const tplPending = ref<{ id: string; name: string; layers: WatermarkLayer[]; assets: unknown[]; builtin?: boolean } | null>(null)
/** 模板选择弹窗的文件夹筛选：'all' 全部 / null 未分类 / 文件夹 id */
const tplFolder = ref<string | null | 'all'>('all')
const tplCanvases = new Map<string, HTMLCanvasElement>()
let tplRenderSeq = 0

/** 筛选条：全部 → 未分类 → 各文件夹，带模板数量 */
const tplFolderTabs = computed(() => [
  { key: 'all' as const, name: t('全部'), count: templates.all.length, folder: false },
  { key: null, name: t('未分类'), count: templates.inFolder(null).length, folder: false },
  ...templates.folders.map((f) => ({
    key: f.id as string | null,
    name: f.name,
    count: templates.inFolder(f.id).length,
    folder: true,
  })),
])

/** 当前筛选下要显示的模板 */
const tplShown = computed(() =>
  tplFolder.value === 'all' ? templates.all : templates.inFolder(tplFolder.value),
)

function openTplPicker(): void {
  tplPending.value = null
  tplFolder.value = 'all'
  tplOpen.value = true
}

function setTplCanvas(id: string): (el: unknown) => void {
  return (el) => {
    if (el) tplCanvases.set(id, el as HTMLCanvasElement)
    else tplCanvases.delete(id)
  }
}

watch([tplOpen, tplFolder], async ([open]) => {
  if (!open) return
  const seq = ++tplRenderSeq
  await nextTick()
  for (const tpl of tplShown.value) {
    const canvas = tplCanvases.get(tpl.id)
    if (!canvas) continue
    await renderTemplateThumb(canvas, tpl.layers, tpl.assets as never[])
    if (seq !== tplRenderSeq) return
  }
})

function applyTpl(mode: 'replace' | 'append'): void {
  const tpl = tplPending.value
  if (!tpl) return
  try {
    wm.applyToTarget(tpl.layers, tpl.assets as never[], mode)
  } catch {
    toast(t('应用模板失败，请重试'), 'error')
    return
  }
  toast(
    mode === 'replace'
      ? t('已覆盖为模板「{0}」', tpl.name)
      : t('已追加模板「{0}」', tpl.name),
    'success',
  )
  tplOpen.value = false
}

const DEFAULT_FONT = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif'

const isCustomFont = computed(
  () => !!selectedText.value && selectedText.value.fontFamily !== DEFAULT_FONT && !fontInList(selectedText.value.fontFamily),
)

function fontInList(fontFamily: string): boolean {
  return fonts.fonts.some((f) => `"${f.family}"` === fontFamily) || fontLabelOf(fontFamily) !== null
}

/** 内置分组里按值反查显示名（兜底清单场景） */
function fontLabelOf(value: string): string | null {
  for (const g of fonts.grouped()) {
    const hit = g.items.find((f) => `"${f.family}"` === value)
    if (hit) return hit.family
  }
  return null
}

const BLEND_OPTIONS = [
  { value: 'normal', label: '正常' },
  { value: 'multiply', label: '正片叠底' },
  { value: 'screen', label: '滤色' },
  { value: 'overlay', label: '叠加' },
  { value: 'soft-light', label: '柔光' },
  { value: 'difference', label: '差值' },
  { value: 'luminosity', label: '明度' },
]

const anchors: { key: AnchorPreset; label: string }[] = [
  { key: 'top-left', label: '左上' },
  { key: 'top-center', label: '上中' },
  { key: 'top-right', label: '右上' },
  { key: 'middle-left', label: '左中' },
  { key: 'middle-center', label: '居中' },
  { key: 'middle-right', label: '右中' },
  { key: 'bottom-left', label: '左下' },
  { key: 'bottom-center', label: '下中' },
  { key: 'bottom-right', label: '右下' },
]

/** 内容里用到等效焦距令牌时，按当前照片的换算结果给出说明（见 core/tokens.ts eqFocalNote） */
const eqNote = computed(() => eqFocalNote(selectedText.value?.content ?? '', props.exif))
const eqNoteText = computed(() => {
  switch (eqNote.value) {
    case 'same':
      return t(
        '这张照片的等效焦距与物理焦距相同（{0}mm），两个令牌的输出一致。',
        Math.round(props.exif?.focalLength35 ?? 0),
      )
    case 'unknown':
      return t('无法判断这台相机的画幅，等效焦距留空。')
    default:
      return ''
  }
})

/** 内容里用到的 EXIF 令牌在当前照片上解析不出值 → 常驻警告 */
const missing = computed(() => {
  const txt = selectedText.value
  if (!txt) return []
  const list = missingTokens(txt.content, props.exif, props.baseName)
  // 画幅判断不出时有更具体的说明，不再重复列进「缺少」
  return eqNote.value === 'unknown' ? list.filter((m) => m.key !== 'FocalLength35') : list
})

/* 偏移是长边 1000px 基准的设计像素：同一套水印在任意照片上边距比例一致
   （边框、背景层没有这组通用偏移） */
const offX = computed(() =>
  wm.selected && wm.selected.type !== 'border' && wm.selected.type !== 'background' ? wm.selected.offsetX : 0,
)
const offY = computed(() =>
  wm.selected && wm.selected.type !== 'border' && wm.selected.type !== 'background' ? wm.selected.offsetY : 0,
)
function setOffsetX(px: number): void {
  if (!wm.selected || wm.selected.type === 'border' || wm.selected.type === 'background') return
  wm.update(wm.selected.id, { offsetX: Math.round(px) })
}
function setOffsetY(px: number): void {
  if (!wm.selected || wm.selected.type === 'border' || wm.selected.type === 'background') return
  wm.update(wm.selected.id, { offsetY: Math.round(px) })
}

/* 文字大小：与其它水印数值同一基准——长边 1000px 参考画布上的像素，
   在任何照片上都显示同一个数，渲染时按照片长边等比换算 */
const fontPx = computed(() =>
  selectedText.value ? (selectedText.value.scale / 100) * WM_REF_LONG : 0,
)
function setFontPx(px: number): void {
  if (!selectedText.value) return
  wm.update(selectedText.value.id, { scale: (px / WM_REF_LONG) * 100 })
}

function pickImage(replaceId: string | null): void {
  pickMode.value = 'image'
  replaceTargetId.value = replaceId
  fileInput.value?.click()
}

function pickBackground(): void {
  pickMode.value = 'background'
  fileInput.value?.click()
}

async function onImageFile(e: Event): Promise<void> {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    if (pickMode.value === 'background') {
      await onBackgroundFile(file)
    } else if (replaceTargetId.value) {
      await wm.replaceImageFile(replaceTargetId.value, file)
      toast(t('素材已替换'))
    } else {
      await wm.addImageFile(file)
    }
  } catch (err) {
    toast(err instanceof Error ? err.message : t('素材导入失败'), 'error')
  }
  replaceTargetId.value = null
}

/* ---------- 背景水印：背景图选择与「仅当前照片」作用域 ---------- */

/** 当前照片的背景覆盖（有覆盖 = 自定义背景图仅当前照片使用） */
const bgOverride = computed(() => wm.bgOverrideFor(props.activeId))

/** 表单展示的背景图名：覆盖优先，其次按层配置（self = 当前照片） */
const bgSourceName = computed(() => {
  const bg = selectedBackground.value
  if (!bg) return ''
  if (bgOverride.value) return wm.assets[bgOverride.value.assetId]?.name ?? t('自定义背景')
  if (bg.source === 'custom' && bg.assetId) return wm.assets[bg.assetId]?.name ?? t('自定义背景')
  return t('当前照片')
})

const bgIsCustom = computed(() => {
  const bg = selectedBackground.value
  return !!bg && (bgOverride.value != null || bg.source === 'custom')
})

/** 背景素材入库后落到图层（覆盖开启时同步覆盖与 self，见下） */
async function onBackgroundFile(file: File): Promise<void> {
  const bg = selectedBackground.value
  if (!bg) return
  const assetId = await wm.addBackgroundAsset(file)
  if (bgOverride.value && props.activeId) {
    // 覆盖开启中换图：覆盖指向新图，层保持 self（其他照片仍用各自照片）
    wm.setBgOverride(props.activeId, assetId)
    wm.update(bg.id, { source: 'self', assetId, aspect: wm.assets[assetId]?.aspect })
  } else {
    wm.update(bg.id, { source: 'custom', assetId, aspect: wm.assets[assetId]?.aspect })
  }
}

/** 恢复为当前照片：清掉自定义图与覆盖 */
function bgResetSelf(): void {
  const bg = selectedBackground.value
  if (!bg) return
  if (props.activeId) wm.setBgOverride(props.activeId, null)
  wm.update(bg.id, { source: 'self' })
}

const bgPerImageModel = computed({
  get: () => bgOverride.value != null,
  set: (on: boolean) => {
    const bg = selectedBackground.value
    if (!bg || !props.activeId) return
    if (on) {
      // 仅当前照片：覆盖指向层上的自定义图，层回到 self（其余照片用各自照片）
      if (!bg.assetId) {
        toast(t('先选择一张背景图'), 'error')
        return
      }
      wm.setBgOverride(props.activeId, bg.assetId)
      wm.update(bg.id, { source: 'self' })
    } else {
      wm.setBgOverride(props.activeId, null)
      // 关闭恢复为「所有照片」：层上有自定义图就回到 custom
      if (bg.assetId) wm.update(bg.id, { source: 'custom' })
    }
  },
})

const bgFitModel = computed({
  get: () => selectedBackground.value?.fit ?? 'background',
  set: (v: unknown) => {
    if (selectedBackground.value) wm.update(selectedBackground.value.id, { fit: v as 'background' | 'custom' })
  },
})

/* 画幅比例预设：free = 按背景图比例（与旧版一致），其余锁定字面宽高比 */
const bgRatioModel = computed({
  get: () => selectedBackground.value?.ratio ?? 'free',
  set: (v: unknown) => {
    if (selectedBackground.value) wm.update(selectedBackground.value.id, { ratio: v as string })
  },
})

/* 背景颜色遮罩：开关 = 不透明度是否大于 0；开启时给一个看得到的起点，
   关闭时保留颜色只归零不透明度（再次开启回到原色调） */
const bgOverlayOn = computed(() => (selectedBackground.value?.overlayOpacity ?? 0) > 0)
function setOverlayOn(on: unknown): void {
  if (!selectedBackground.value) return
  if (on) {
    wm.update(selectedBackground.value.id, {
      overlayColor: selectedBackground.value.overlayColor ?? '#000000',
      overlayOpacity: 35,
    })
  } else {
    wm.update(selectedBackground.value.id, { overlayOpacity: 0 })
  }
}

/** 各图层类型的默认名称（存储值固定为中文，显示时再按当前语言翻译；图片图层用文件名，无默认名） */
const DEFAULT_LAYER_NAMES: Partial<Record<WatermarkLayer['type'], string>> = {
  text: '文本水印',
  border: '边框',
  background: '背景水印',
}

function layerName(l: WatermarkLayer): string {
  // 自定义名称优先（默认名「文本水印」视为未命名，继续显示内容前缀）
  if (l.name.trim() && l.name !== DEFAULT_LAYER_NAMES.text) {
    // 默认名（边框 / 背景水印）原样存的是中文串：只在显示侧翻译
    return DEFAULT_LAYER_NAMES[l.type] === l.name ? t(l.name) : l.name
  }
  if (l.type === 'text') return l.content.split('\n')[0]?.slice(0, 16) || t('文本水印')
  return l.name
}

/* 双击图层名称：行内重命名（Enter/失焦确认，Escape 取消） */
const renamingId = ref<string | null>(null)
const renameValue = ref('')

function startRename(l: WatermarkLayer): void {
  renamingId.value = l.id
  renameValue.value = layerName(l)
}

function commitRename(): void {
  const l = wm.layers.find((x) => x.id === renamingId.value)
  if (l) wm.update(l.id, { name: renameValue.value.trim() })
  renamingId.value = null
}

/* ---------- 图层拖拽排序：按住手柄 1:1 跟手，其余项平滑让位，松手一步提交 ----------
   拖拽期间不改数组（store 顺序保持不动），被拖项与让位项都用 transform 位移；
   松手时一次性 moveTo——key 复用下 DOM 重排与 transform 清除同帧完成，
   被拖项从拖放位置经 160ms 过渡滑进最终位置，不跳变 */

const listEl = ref<HTMLUListElement | null>(null)
const dragId = ref<string | null>(null)
const dragFrom = ref(0)
const dragTo = ref(0)
const dragDy = ref(0)
/** 行高（含列表间距）：拖起时按相邻项 offsetTop 实测 */
const rowH = ref(1)

let dragPointer = -1
let dragStartY = 0

function onDragStart(e: PointerEvent, index: number, id: string): void {
  const list = listEl.value
  if (!list) return
  const items = [...list.children] as HTMLElement[]
  const item = items[index]
  const next = items[index + 1]
  rowH.value = next ? next.offsetTop - item.offsetTop : item.offsetHeight
  dragPointer = e.pointerId
  dragStartY = e.clientY
  dragFrom.value = index
  dragTo.value = index
  dragDy.value = 0
  dragId.value = id
  // capture 在手柄自身：move/up 持续派发到这里，指针离开手柄也不断线；
  // 个别环境指针可能已失活，失败时降级为手柄就近跟踪，不让手势崩掉
  try {
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  } catch {
    /* 指针不活跃：忽略，跟随手柄本身的 move 即可 */
  }
  // 拖起与跨行落位各一次轻震：因果明确、不喧宾夺主
  navigator.vibrate?.(10)
}

function onDragMove(e: PointerEvent): void {
  if (dragId.value === null || e.pointerId !== dragPointer) return
  const n = editLayers.value.length
  // 夹在列表范围内：不拖出首尾之外
  const raw = e.clientY - dragStartY
  dragDy.value = Math.min((n - 1 - dragFrom.value) * rowH.value, Math.max(-dragFrom.value * rowH.value, raw))
  const to = Math.min(n - 1, Math.max(0, dragFrom.value + Math.round(dragDy.value / rowH.value)))
  if (to !== dragTo.value) {
    dragTo.value = to
    navigator.vibrate?.(5)
  }
}

function onDragEnd(e: PointerEvent): void {
  if (dragId.value === null || e.pointerId !== dragPointer) return
  const from = dragFrom.value
  const to = dragTo.value
  dragPointer = -1
  dragId.value = null
  if (to !== from) wm.moveTo(from, to)
}

/** 非拖拽项在拖拽期间的让位位移：被跨过的项向目标方向平移一行 */
function shiftOf(index: number): number {
  if (dragId.value === null) return 0
  const from = dragFrom.value
  const to = dragTo.value
  if (from < to && index > from && index <= to) return -rowH.value
  if (to < from && index >= to && index < from) return rowH.value
  return 0
}

/* ---------- 图层行多选：与画布框选共用同一份选中集合 ----------
   点一下 = 只选它；Cmd/Ctrl 点 = 加减选；Shift 点 = 从主选中项连选到这一行 */
let anchorIndex = -1

function onLayerRowClick(id: string, index: number, e: MouseEvent): void {
  if (e.metaKey || e.ctrlKey) {
    wm.toggleSelect(id)
    anchorIndex = index
    return
  }
  // Shift 范围选：以主选中项为锚，按列表顺序取闭区间
  if (e.shiftKey && anchorIndex >= 0) {
    const from = Math.min(anchorIndex, index)
    const to = Math.max(anchorIndex, index)
    wm.selectMany(editLayers.value.slice(from, to + 1).map((l) => l.id))
    return
  }
  wm.selectOnly(id)
  anchorIndex = index
}

async function saveTemplate(): Promise<void> {
  const name = saveName.value.trim()
  if (!name) return
  if (!templates.save(name)) {
    toast(t('模板过大，保存失败'), 'error')
    return
  }
  showSave.value = false
  saveName.value = ''
  toast(t('已保存模板「{0}」', name), 'success')
}

function insertToken(key: string): void {
  const layer = selectedText.value
  if (!layer) return
  const token = `{${key}}`
  const el = contentEl.value
  if (el && el.selectionStart != null && el.selectionEnd != null) {
    const s = el.selectionStart
    const e2 = el.selectionEnd
    wm.update(layer.id, { content: layer.content.slice(0, s) + token + layer.content.slice(e2) })
    void nextTick(() => {
      el.focus()
      el.setSelectionRange(s + token.length, s + token.length)
    })
  } else {
    wm.update(layer.id, { content: layer.content + token })
  }
}

/* 字体选择窗口：全量系统字体按语言分类浏览，也支持键入清单外的名称 */
function onFontPicked(family: string): void {
  const txt = selectedText.value
  if (txt) wm.update(txt.id, { fontFamily: `"${family}"` })
}

/** 窗口高亮当前字体：水印值带引号包裹，去掉后与清单比对 */
const currentFontName = computed(() => selectedText.value?.fontFamily.replace(/"/g, '') ?? '')
</script>

<template>
  <div class="panel-scroll">
    <div class="row adds">
      <AppButton size="sm" @click="wm.addText()"><Type :size="13" />{{ t('文本') }}</AppButton>
      <AppButton size="sm" @click="pickImage(null)"><ImageIcon :size="13" />{{ t('图片 / SVG') }}</AppButton>
      <AppButton size="sm" @click="wm.addBorderLayer()"><Frame :size="13" />{{ t('边框') }}</AppButton>
      <AppButton size="sm" @click="wm.addBackgroundLayer()"><Wallpaper :size="13" />{{ t('背景') }}</AppButton>
    </div>
    <div v-if="showTemplates" class="row">
      <AppButton size="sm" @click="openTplPicker">{{ t('应用模板') }}</AppButton>
      <AppButton size="sm" variant="ghost" @click="showSave = true">{{ t('保存为模板') }}</AppButton>
    </div>

    <div v-if="showSave" class="save-row">
      <input v-model="saveName" class="text-input" :placeholder="t('模板名称')" @keyup.enter="saveTemplate" />
      <AppButton size="sm" variant="primary" @click="saveTemplate">{{ t('保存') }}</AppButton>
      <AppButton size="sm" variant="ghost" @click="showSave = false">{{ t('取消') }}</AppButton>
    </div>

    <ul class="layers" ref="listEl" v-if="editLayers.length">
      <li
        v-for="(l, i) in editLayers"
        :key="l.id"
        class="layer"
        :class="{
          active: l.id === wm.selectedId,
          'in-group': wm.selection.has(l.id) && l.id !== wm.selectedId,
          dragging: l.id === dragId,
        }"
        :style="dragId !== null ? { transform: `translateY(${l.id === dragId ? dragDy : shiftOf(i)}px)` } : undefined"
        @click="onLayerRowClick(l.id, i, $event)"
      >
        <button
          class="drag"
          :aria-label="t('拖动调整顺序')"
          @pointerdown="onDragStart($event, i, l.id)"
          @pointermove="onDragMove"
          @pointerup="onDragEnd"
          @pointercancel="onDragEnd"
        >
          <GripVertical :size="13" />
        </button>
        <Type v-if="l.type === 'text'" :size="13" class="icon" />
        <Frame v-else-if="l.type === 'border'" :size="13" class="icon" />
        <Wallpaper v-else-if="l.type === 'background'" :size="13" class="icon" />
        <ImageIcon v-else :size="13" class="icon" />
        <input
          v-if="renamingId === l.id"
          v-model="renameValue"
          class="name-edit"
          spellcheck="false"
          @click.stop
          @keyup.enter="commitRename"
          @keyup.escape="renamingId = null"
          @blur="commitRename"
        />
        <span v-else class="name" :title="t('双击重命名')" @dblclick.stop="startRename(l)">{{ layerName(l) }}</span>
        <button class="tool" :aria-label="t('重命名图层')" :title="t('重命名')" @click.stop="startRename(l)">
          <Pencil :size="13" />
        </button>
        <button class="tool" :aria-label="t('原地复制图层')" :title="t('原地复制')" @click.stop="wm.duplicate(l.id)">
          <CopyPlus :size="13" />
        </button>
        <button
          class="tool"
          :aria-label="l.visible ? t('隐藏图层') : t('显示图层')"
          @click.stop="wm.update(l.id, { visible: !l.visible })"
        >
          <Eye v-if="l.visible" :size="13" />
          <EyeOff v-else :size="13" />
        </button>
        <button class="tool danger" :aria-label="t('删除图层')" @click.stop="wm.remove(l.id)">
          <Trash2 :size="13" />
        </button>
      </li>
    </ul>
    <p v-else class="empty">{{ t('还没有图层') }}</p>

    <template v-if="selectedText">
      <section>
        <h3>{{ t('内容') }}</h3>
        <div v-if="missing.length" class="warn" role="alert">
          <TriangleAlert :size="13" />
          <span>{{ t('这张照片缺少：{0}，对应令牌会留空。', missing.map((m) => t(m.label)).join(t('、'))) }}</span>
        </div>
        <div v-if="eqNoteText" class="note" role="status">
          <Info :size="13" />
          <span>{{ eqNoteText }}</span>
        </div>
        <textarea
          ref="contentEl"
          :value="selectedText.content"
          rows="3"
          class="text-input area"
          spellcheck="false"
          @input="wm.update(selectedText!.id, { content: ($event.target as HTMLTextAreaElement).value })"
        />
        <div class="tokens">
          <button v-for="tok in TOKENS" :key="tok.key" class="chip" @click="insertToken(tok.key)">
            {{ t(tok.label) }}
          </button>
        </div>

        <div class="field">
          <span>{{ t('字体') }}</span>
          <div class="font-row">
            <select
              class="select"
              :value="isCustomFont ? '__current__' : selectedText!.fontFamily"
              @focus="fonts.ensureFonts()"
              @pointerdown="fonts.ensureFonts()"
              @change="wm.update(selectedText!.id, { fontFamily: ($event.target as HTMLSelectElement).value })"
            >
              <option v-if="isCustomFont" value="__current__">
                {{ t('自定义：{0}', selectedText!.fontFamily.replace(/"/g, '')) }}
              </option>
              <option :value="DEFAULT_FONT">{{ t('系统默认') }}</option>
              <optgroup
                v-for="g in fonts.grouped()"
                :key="g.category"
                :label="t(FONT_CATEGORY_LABELS[g.category])"
              >
                <option v-for="f in g.items" :key="f.family" :value="`&quot;${f.family}&quot;`">
                  {{ f.family }}
                </option>
              </optgroup>
            </select>
            <button
              class="pick-btn"
              :title="t('浏览全部字体')"
              :aria-label="t('浏览全部字体')"
              @click="fontPickerOpen = true"
            >
              <Type :size="15" />
            </button>
          </div>
        </div>
        <AppSlider
          :model-value="selectedText!.fontWeight"
          :min="100"
          :max="900"
          :step="1"
          :label="t('字重')"
          :default="600"
          @update:model-value="wm.update(selectedText!.id, { fontWeight: $event })"
          @reset="wm.update(selectedText!.id, { fontWeight: 600 })"
        />
        <p v-if="fonts.loading" class="hint">{{ t('正在读取系统字体…') }}</p>
        <p v-else-if="fonts.denied" class="hint">{{ t('浏览器未授权读取系统字体，以下为常用字体清单，也可在字体窗口中键入名称。') }}</p>
        <div class="row-inline">
          <span class="fl">{{ t('颜色') }}</span>
          <input
            type="color"
            class="color"
            :value="selectedText.color"
            @input="wm.update(selectedText!.id, { color: ($event.target as HTMLInputElement).value })"
          />
          <AppSwitch
            :model-value="selectedText.italic"
            @update:model-value="wm.update(selectedText!.id, { italic: $event })"
          />
          <span class="fl">{{ t('斜体') }}</span>
          <span class="flex" />
          <AppSegment
            small
            :model-value="selectedText.align"
            :options="[
              { value: 'left', label: t('左') },
              { value: 'center', label: t('中') },
              { value: 'right', label: t('右') },
            ]"
            @update:model-value="wm.update(selectedText!.id, { align: $event as TextLayer['align'] })"
          />
        </div>
        <AppSlider
          :model-value="selectedText.letterSpacing"
          :min="0"
          :max="30"
          :step="0.5"
          :label="t('字距')"
          @update:model-value="wm.update(selectedText!.id, { letterSpacing: $event })"
          @reset="wm.update(selectedText!.id, { letterSpacing: 4 })"
        />
        <AppSlider
          :model-value="selectedText.lineHeight"
          :min="1"
          :max="2.5"
          :step="0.05"
          :label="t('行高')"
          :format="(v) => v.toFixed(2)"
          @update:model-value="wm.update(selectedText!.id, { lineHeight: $event })"
          @reset="wm.update(selectedText!.id, { lineHeight: 1.45 })"
        />

        <details class="group">
          <summary>{{ t('描边') }}</summary>
          <AppSwitch
            :model-value="selectedText.stroke.enabled"
            @update:model-value="wm.update(selectedText!.id, { stroke: { ...selectedText!.stroke, enabled: $event } })"
          />
          <template v-if="selectedText.stroke.enabled">
            <AppSlider
              :model-value="selectedText.stroke.width"
              :min="0"
              :max="20"
              :step="0.5"
              :label="t('描边宽度')"
              @update:model-value="wm.update(selectedText!.id, { stroke: { ...selectedText!.stroke, width: $event } })"
              @reset="wm.update(selectedText!.id, { stroke: { ...selectedText!.stroke, width: 6 } })"
            />
            <input
              type="color"
              class="color"
              :value="selectedText.stroke.color"
              @input="wm.update(selectedText!.id, { stroke: { ...selectedText!.stroke, color: ($event.target as HTMLInputElement).value } })"
            />
          </template>
        </details>

        <details class="group">
          <summary>{{ t('阴影') }}</summary>
          <AppSwitch
            :model-value="selectedText.shadow.enabled"
            @update:model-value="wm.update(selectedText!.id, { shadow: { ...selectedText!.shadow, enabled: $event } })"
          />
          <template v-if="selectedText.shadow.enabled">
            <AppSlider
              :model-value="selectedText.shadow.blur"
              :min="0"
              :max="60"
              :label="t('模糊')"
              @update:model-value="wm.update(selectedText!.id, { shadow: { ...selectedText!.shadow, blur: $event } })"
              @reset="wm.update(selectedText!.id, { shadow: { ...selectedText!.shadow, blur: 18 } })"
            />
            <AppSlider
              :model-value="selectedText.shadow.opacity"
              :min="0"
              :max="100"
              :label="t('不透明度')"
              @update:model-value="wm.update(selectedText!.id, { shadow: { ...selectedText!.shadow, opacity: $event } })"
              @reset="wm.update(selectedText!.id, { shadow: { ...selectedText!.shadow, opacity: 55 } })"
            />
            <AppSlider
              :model-value="selectedText.shadow.x"
              :min="-40"
              :max="40"
              :label="t('水平偏移')"
              @update:model-value="wm.update(selectedText!.id, { shadow: { ...selectedText!.shadow, x: $event } })"
              @reset="wm.update(selectedText!.id, { shadow: { ...selectedText!.shadow, x: 0 } })"
            />
            <AppSlider
              :model-value="selectedText.shadow.y"
              :min="-40"
              :max="40"
              :label="t('垂直偏移')"
              @update:model-value="wm.update(selectedText!.id, { shadow: { ...selectedText!.shadow, y: $event } })"
              @reset="wm.update(selectedText!.id, { shadow: { ...selectedText!.shadow, y: 8 } })"
            />
          </template>
        </details>

        <details class="group">
          <summary>{{ t('背景填充') }}</summary>
          <AppSwitch
            :model-value="selectedText.background.enabled"
            @update:model-value="wm.update(selectedText!.id, { background: { ...selectedText!.background, enabled: $event } })"
          />
          <template v-if="selectedText.background.enabled">
            <div class="row-inline">
              <span class="fl">{{ t('颜色') }}</span>
              <input
                type="color"
                class="color"
                :value="selectedText.background.color"
                @input="wm.update(selectedText!.id, { background: { ...selectedText!.background, color: ($event.target as HTMLInputElement).value } })"
              />
            </div>
            <AppSlider
              :model-value="selectedText.background.opacity"
              :min="0"
              :max="100"
              :label="t('不透明度')"
              @update:model-value="wm.update(selectedText!.id, { background: { ...selectedText!.background, opacity: $event } })"
              @reset="wm.update(selectedText!.id, { background: { ...selectedText!.background, opacity: 45 } })"
            />
            <AppSlider
              :model-value="selectedText.background.padding"
              :min="0"
              :max="30"
              :step="0.5"
              :label="t('内边距')"
              @update:model-value="wm.update(selectedText!.id, { background: { ...selectedText!.background, padding: $event } })"
              @reset="wm.update(selectedText!.id, { background: { ...selectedText!.background, padding: 6 } })"
            />
            <AppSlider
              :model-value="selectedText.background.radius"
              :min="0"
              :max="50"
              :label="t('圆角')"
              @update:model-value="wm.update(selectedText!.id, { background: { ...selectedText!.background, radius: $event } })"
              @reset="wm.update(selectedText!.id, { background: { ...selectedText!.background, radius: 14 } })"
            />
          </template>
        </details>
      </section>
    </template>

    <template v-if="selectedImage">
      <section>
        <h3>{{ t('素材') }}</h3>
        <p class="asset-name">{{ selectedImage.name }}</p>
        <AppButton size="sm" @click="pickImage(selectedImage.id)">
          <Replace :size="13" />{{ t('替换图片') }}
        </AppButton>
      </section>
    </template>

    <!-- 背景水印：照片浮在背景图上，背景可模糊；自定义图可仅当前照片使用 -->
    <template v-if="selectedBackground">
      <section>
        <h3>{{ t('背景图') }}</h3>
        <p class="asset-name">{{ bgSourceName }}</p>
        <div class="row">
          <AppButton size="sm" @click="pickBackground"><Replace :size="13" />{{ t('选择图片') }}</AppButton>
          <AppButton v-if="bgIsCustom" size="sm" @click="bgResetSelf">
            <RotateCcw :size="13" />{{ t('恢复当前照片') }}
          </AppButton>
        </div>
        <div v-if="(props.activeId && selectedBackground.source !== 'self') || bgOverride" class="linked-row">
          <div class="text">
            <span class="fl">{{ t('仅当前照片使用') }}</span>
            <p class="mode-hint">{{ t('开启后其他照片仍以各自照片作为背景') }}</p>
          </div>
          <AppSwitch v-model="bgPerImageModel" />
        </div>
      </section>
      <section>
        <h3>{{ t('画布外扩') }}</h3>
        <AppSegment v-model="bgFitModel" small :options="[
          { value: 'background', label: t('按背景比例') },
          { value: 'custom', label: t('自定义') },
        ]" />
        <template v-if="selectedBackground.fit === 'background'">
          <div class="field">
            <span class="fl">{{ t('画幅比例') }}</span>
            <AppSegment
              v-model="bgRatioModel"
              small
              wrap
              :options="BG_RATIO_PRESETS.map((p) => ({ value: p.value, label: t(p.label) }))"
            />
            <p class="mode-hint">{{ t('画幅按所选比例锁定，方向跟随照片（横照片取横版）。') }}</p>
          </div>
          <AppSlider
            :model-value="selectedBackground.expand"
            :min="0"
            :max="100"
            :label="t('外扩程度')"
            :format="(v) => `${Math.round(v)}%`"
            @update:model-value="wm.update(selectedBackground!.id, { expand: $event })"
            @reset="wm.update(selectedBackground!.id, { expand: 30 })"
          />
        </template>
        <template v-else>
          <AppSlider
            :model-value="selectedBackground.expandX"
            :min="0"
            :max="60"
            :label="t('水平外扩')"
            :format="(v) => `${v.toFixed(1)}%`"
            @update:model-value="wm.update(selectedBackground!.id, { expandX: $event })"
            @reset="wm.update(selectedBackground!.id, { expandX: 12 })"
          />
          <AppSlider
            :model-value="selectedBackground.expandY"
            :min="0"
            :max="60"
            :label="t('垂直外扩')"
            :format="(v) => `${v.toFixed(1)}%`"
            @update:model-value="wm.update(selectedBackground!.id, { expandY: $event })"
            @reset="wm.update(selectedBackground!.id, { expandY: 12 })"
          />
        </template>
      </section>
      <section>
        <h3>{{ t('背景遮罩') }}</h3>
        <div class="switch-row">
          <div class="text">
            <span class="fl">{{ t('颜色遮罩') }}</span>
            <p class="mode-hint">{{ t('在背景图上叠一层纯色，压暗或统一背景色调；照片不受影响') }}</p>
          </div>
          <AppSwitch
            :model-value="bgOverlayOn"
            @update:model-value="setOverlayOn($event)"
          />
        </div>
        <template v-if="bgOverlayOn">
          <div class="row-inline">
            <span class="fl">{{ t('遮罩颜色') }}</span>
            <span class="flex" />
            <input
              type="color"
              class="color"
              :value="selectedBackground.overlayColor ?? '#000000'"
              @input="wm.update(selectedBackground!.id, { overlayColor: ($event.target as HTMLInputElement).value })"
            />
          </div>
          <AppSlider
            :model-value="selectedBackground.overlayOpacity ?? 0"
            :min="0"
            :max="100"
            :label="t('遮罩不透明度')"
            :format="(v) => `${Math.round(v)}%`"
            @update:model-value="wm.update(selectedBackground!.id, { overlayOpacity: $event })"
            @reset="wm.update(selectedBackground!.id, { overlayOpacity: 35 })"
          />
        </template>
      </section>
      <section>
        <h3>{{ t('照片效果') }}</h3>
        <AppSlider
          :model-value="selectedBackground.blur"
          :min="0"
          :max="100"
          :label="t('背景高斯模糊')"
          @update:model-value="wm.update(selectedBackground!.id, { blur: $event })"
          @reset="wm.update(selectedBackground!.id, { blur: 35 })"
        />
        <AppSlider
          :model-value="selectedBackground.photoScale"
          :min="30"
          :max="150"
          :label="t('图片大小')"
          :format="(v) => `${Math.round(v)}%`"
          @update:model-value="wm.update(selectedBackground!.id, { photoScale: $event })"
          @reset="wm.update(selectedBackground!.id, { photoScale: 100 })"
        />
        <AppSlider
          :model-value="selectedBackground.radius"
          :min="0"
          :max="300"
          :label="t('图片圆角')"
          :format="(v) => `${Math.round(v)} px`"
          @update:model-value="wm.update(selectedBackground!.id, { radius: $event })"
          @reset="wm.update(selectedBackground!.id, { radius: 0 })"
        />
        <AppSlider
          :model-value="selectedBackground.shadow"
          :min="0"
          :max="100"
          :label="t('图片阴影')"
          @update:model-value="wm.update(selectedBackground!.id, { shadow: $event })"
          @reset="wm.update(selectedBackground!.id, { shadow: 25 })"
        />
      </section>
      <section>
        <h3>{{ t('图片位置') }}</h3>
        <p class="mode-hint">{{ t('也可以在预览中直接拖动照片调整位置') }}</p>
        <AppSlider
          :model-value="selectedBackground.offsetX"
          :min="-400"
          :max="400"
          :label="t('水平')"
          :format="(v) => `${Math.round(v)} px`"
          @update:model-value="wm.update(selectedBackground!.id, { offsetX: Math.round($event) })"
          @reset="wm.update(selectedBackground!.id, { offsetX: 0 })"
        />
        <AppSlider
          :model-value="selectedBackground.offsetY"
          :min="-400"
          :max="400"
          :label="t('垂直')"
          :format="(v) => `${Math.round(v)} px`"
          @update:model-value="wm.update(selectedBackground!.id, { offsetY: Math.round($event) })"
          @reset="wm.update(selectedBackground!.id, { offsetY: 0 })"
        />
      </section>
    </template>

    <!-- 边框层：同步模式下统一调整，断开后四边独立 -->
    <template v-if="selectedBorder">
      <section>
        <h3>{{ t('边框') }}</h3>
        <div class="linked-row">
          <span class="fl">{{ t('四边同步') }}</span>
          <AppSwitch
            :model-value="borderLinkedModel"
            @update:model-value="borderLinkedModel = $event"
          />
        </div>
        <div v-if="borderLinked" class="border-row">
          <span class="border-label">{{ t('四边') }}</span>
          <AppSlider
            class="border-width"
            :model-value="selectedBorder.top"
            :min="0"
            :max="400"
            label=""
            :format="(v) => `${Math.round(v)} px`"
            @update:model-value="setBorderWidth('top', $event)"
            @reset="setBorderWidth('top', 0)"
          />
          <input
            class="color-input"
            type="color"
            :value="selectedBorder.colorTop"
            :title="t('四边颜色')"
            @input="setBorderColor('top', ($event.target as HTMLInputElement).value)"
          />
        </div>
        <template v-else>
          <div v-for="side in SIDES" :key="side" class="border-row">
            <span class="border-label">{{ t(SIDE_LABELS[side]) }}</span>
            <AppSlider
              class="border-width"
              :model-value="selectedBorder[side]"
              :min="0"
              :max="400"
              label=""
              :format="(v) => `${Math.round(v)} px`"
              @update:model-value="setBorderWidth(side, $event)"
              @reset="setBorderWidth(side, 0)"
            />
            <input
              class="color-input"
              type="color"
              :value="borderColor(side)"
              :title="t('{0}边颜色', t(SIDE_LABELS[side]))"
              @input="setBorderColor(side, ($event.target as HTMLInputElement).value)"
            />
          </div>
        </template>
      </section>
    </template>

    <template v-if="wm.selected && wm.selected.type !== 'border' && wm.selected.type !== 'background'">
      <section>
        <h3>{{ t('位置与变换') }}</h3>
        <div class="anchor-mode">
          <AppSegment
            small
            :model-value="anchorMode"
            :options="[
              { value: 'image', label: t('当前图片') },
              { value: 'layer', label: t('其他水印') },
              { value: 'custom', label: t('自由坐标') },
            ]"
            @update:model-value="wm.setAnchorMode($event as 'image' | 'layer' | 'custom')"
          />
        </div>

        <!-- 参照当前图片：原有九宫格定位 -->
        <template v-if="anchorMode === 'image'">
          <p class="anchor-label">{{ t('定位锚点') }}</p>
          <div class="anchor-grid" role="group" :aria-label="t('定位锚点')">
            <button
              v-for="a in anchors"
              :key="a.key"
              :title="t(a.label)"
              :class="{ on: wm.selected!.anchor === a.key }"
              @click="wm.positionPreset(a.key)"
            >
              <span />
            </button>
          </div>
        </template>

        <!-- 参照其他水印：选父图层 + 父级包围盒上的参考点，位置随之联动 -->
        <template v-else-if="anchorMode === 'layer'">
          <div class="field">
            <span>{{ t('参照水印') }}</span>
            <select
              class="select"
              :value="anchorParentId"
              @change="setParent(($event.target as HTMLSelectElement).value)"
            >
              <option value="" disabled>{{ t('选择一个水印图层') }}</option>
              <option v-for="p in parentCandidates" :key="p.id" :value="p.id">
                {{ layerName(p) }}
              </option>
            </select>
          </div>
          <p v-if="!parentCandidates.length" class="hint">{{ t('添加第二个水印后即可互相绑定。') }}</p>
          <p v-else-if="!anchorParentId" class="hint">{{ t('选择父级水印，位置会跟着它移动与旋转。') }}</p>
          <template v-else>
            <p class="anchor-label">{{ t('父级参考点') }}</p>
            <div class="anchor-grid" role="group" :aria-label="t('父级参考点')">
              <button
                v-for="a in anchors"
                :key="a.key"
                :title="t(a.label)"
                :class="{ on: anchorParentPreset === a.key }"
                @click="setParentAnchor(a.key)"
              >
                <span />
              </button>
            </div>
          </template>
        </template>

        <!-- 自由坐标：在图片内任意位置落点，也可直接在预览画布上点选 -->
        <template v-else>
          <AppSlider
            :model-value="customX"
            :min="0"
            :max="100"
            :label="t('横向位置')"
            :format="(v) => `${v}%`"
            :default="50"
            @update:model-value="wm.update(wm.selected!.id, { anchorMode: 'custom', anchorX: $event })"
            @reset="wm.update(wm.selected!.id, { anchorMode: 'custom', anchorX: 50 })"
          />
          <AppSlider
            :model-value="customY"
            :min="0"
            :max="100"
            :label="t('纵向位置')"
            :format="(v) => `${v}%`"
            :default="50"
            @update:model-value="wm.update(wm.selected!.id, { anchorMode: 'custom', anchorY: $event })"
            @reset="wm.update(wm.selected!.id, { anchorMode: 'custom', anchorY: 50 })"
          />
          <AppButton
            size="sm"
            :variant="wm.pickingAnchor ? 'primary' : 'ghost'"
            @click="wm.pickingAnchor = !wm.pickingAnchor"
          >
            <LocateFixed :size="13" />{{ wm.pickingAnchor ? t('取消点选') : t('在预览中点选位置') }}
          </AppButton>
          <p v-if="wm.pickingAnchor" class="hint">{{ t('在预览画布上点击目标位置即可落锚。') }}</p>
        </template>

        <template v-if="wm.selected!.type === 'text'">
          <p class="anchor-label">{{ t('文字框锚点') }}</p>          <div class="anchor-grid" role="group" :aria-label="t('文字框锚点')">
            <button
              v-for="a in anchors"
              :key="a.key"
              :title="t(a.label)"
              :class="{ on: (selectedText!.boxAnchor ?? 'middle-center') === a.key }"
              @click="wm.update(selectedText!.id, { boxAnchor: a.key })"
            >
              <span />
            </button>
          </div>
        </template>
        <AppSlider
          :model-value="offX"
          :min="-1200"
          :max="1200"
          :label="t('距锚点 · 水平')"
          :format="(v) => `${Math.round(v)} px`"
          @update:model-value="setOffsetX"
          @reset="setOffsetX(0)"
        />
        <AppSlider
          :model-value="offY"
          :min="-1200"
          :max="1200"
          :label="t('距锚点 · 垂直')"
          :format="(v) => `${Math.round(v)} px`"
          @update:model-value="setOffsetY"
          @reset="setOffsetY(0)"
        />
        <AppSlider
          v-if="wm.selected!.type === 'text'"
          :model-value="fontPx"
          :min="8"
          :max="Math.round(WM_REF_LONG * 0.35)"
          :step="0.5"
          :label="t('文字大小')"
          :format="(v) => `${Math.round(v)} px`"
          @update:model-value="setFontPx"
          @reset="setFontPx(Math.round(WM_REF_LONG * 0.036))"
        />
        <AppSlider
          v-else
          :model-value="wm.selected!.scale"
          :min="1"
          :max="80"
          :step="0.1"
          :label="t('素材高度')"
          :format="(v) => `${v.toFixed(1)}%`"
          @update:model-value="wm.update(wm.selected!.id, { scale: $event })"
          @reset="wm.update(wm.selected!.id, { scale: 20 })"
        />
        <AppSlider
          :model-value="wm.selected.rotation"
          :min="-180"
          :max="180"
          :label="t('旋转')"
          :format="(v) => `${v}°`"
          @update:model-value="wm.update(wm.selected!.id, { rotation: $event })"
          @reset="wm.update(wm.selected!.id, { rotation: 0 })"
        />
        <AppSlider
          :model-value="wm.selected.opacity"
          :min="0"
          :max="100"
          :label="t('不透明度')"
          @update:model-value="wm.update(wm.selected!.id, { opacity: $event })"
          @reset="wm.update(wm.selected!.id, { opacity: 100 })"
        />
        <div class="row-inline">
          <span class="fl">{{ t('混合') }}</span>
          <select
            class="select grow"
            :value="(wm.selected as ImageLayer).blend"
            @change="wm.update(wm.selected!.id, { blend: ($event.target as HTMLSelectElement).value as ImageLayer['blend'] })"
          >
            <option v-for="b in BLEND_OPTIONS" :key="b.value" :value="b.value">{{ t(b.label) }}</option>
          </select>
        </div>

        <details class="group" :open="wm.selected.tile.enabled">
          <summary>{{ t('平铺整图') }}</summary>
          <div class="row-inline">
            <AppSwitch
              :model-value="wm.selected.tile.enabled"
              @update:model-value="wm.update(wm.selected!.id, { tile: { ...wm.selected!.tile, enabled: $event } })"
            />
            <span class="fl">{{ t('铺满整张照片') }}</span>
          </div>
          <template v-if="wm.selected.tile.enabled">
            <AppSlider
              :model-value="wm.selected.tile.gapX"
              :min="0"
              :max="300"
              :label="t('水平间距')"
              :format="(v) => `${v}%`"
              @update:model-value="wm.update(wm.selected!.id, { tile: { ...wm.selected!.tile, gapX: $event } })"
              @reset="wm.update(wm.selected!.id, { tile: { ...wm.selected!.tile, gapX: 120 } })"
            />
            <AppSlider
              :model-value="wm.selected.tile.gapY"
              :min="0"
              :max="300"
              :label="t('垂直间距')"
              :format="(v) => `${v}%`"
              @update:model-value="wm.update(wm.selected!.id, { tile: { ...wm.selected!.tile, gapY: $event } })"
              @reset="wm.update(wm.selected!.id, { tile: { ...wm.selected!.tile, gapY: 90 } })"
            />
          </template>
        </details>
      </section>
    </template>

    <input
      ref="fileInput"
      type="file"
      accept=".svg,image/svg+xml,image/png,image/jpeg,image/webp"
      hidden
      @change="onImageFile"
    />

    <!-- 模板选择：按文件夹筛选，卡片网格带缩略图，选模板后决定完全覆盖还是追加水印层 -->
    <AppDialog :open="tplOpen" :title="t('选择水印模板')" :width="480" @close="tplOpen = false">
      <div v-if="!tplPending" class="tpl-picker">
        <!-- 文件夹筛选：只在模板库已有文件夹时出现，没有文件夹就不占一行 -->
        <div v-if="templates.folders.length" class="tpl-folders" role="tablist" :aria-label="t('模板文件夹')">
          <button
            v-for="f in tplFolderTabs"
            :key="String(f.key)"
            class="tpl-folder"
            :class="{ on: tplFolder === f.key }"
            role="tab"
            :aria-selected="tplFolder === f.key"
            @click="tplFolder = f.key"
          >
            <Folder v-if="f.folder" :size="12" />
            <span class="tpl-folder-name">{{ f.name }}</span>
            <span class="tpl-count">{{ f.count }}</span>
          </button>
        </div>
        <div class="tpl-grid">
          <button v-for="tpl in tplShown" :key="tpl.id" class="tpl-card" @click="tplPending = tpl">
            <canvas :ref="setTplCanvas(tpl.id)" class="tpl-thumb" />
            <span class="tpl-name">{{ t(tpl.name) }}</span>
            <span class="tpl-meta">{{ t('{0} 个图层', tpl.layers.length) }}<template v-if="tpl.builtin"> · {{ t('内置') }}</template></span>
          </button>
          <p v-if="!tplShown.length" class="empty">
            {{ templates.all.length ? t('这个文件夹里还没有模板') : t('还没有模板。先把当前配置存为模板。') }}
          </p>
        </div>
      </div>
      <div v-else class="tpl-confirm">
        <p class="tpl-question">
          {{ t('应用模板「{0}」（{1} 个图层）：', tplPending.name, tplPending.layers.length) }}
        </p>
        <div class="tpl-btns">
          <AppButton variant="ghost" size="sm" @click="tplPending = null">{{ t('返回') }}</AppButton>
          <span class="flex" />
          <AppButton size="sm" @click="applyTpl('append')">{{ t('追加水印层') }}</AppButton>
          <AppButton variant="primary" size="sm" @click="applyTpl('replace')">{{ t('完全覆盖') }}</AppButton>
        </div>
      </div>
    </AppDialog>
    <FontPickerDialog
      :open="fontPickerOpen"
      :current="currentFontName"
      @close="fontPickerOpen = false"
      @select="onFontPicked"
    />
  </div>
</template>

<style scoped>
/* 边框层的四边控制 */
.linked-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}
.linked-row .fl {
  font-size: calc(12px * var(--ui-zoom, 1));
  color: var(--text-2);
}
.mode-hint {
  margin: 2px 0 0;
  font-size: calc(11px * var(--ui-zoom, 1));
  color: var(--text-3);
  line-height: 1.5;
}
.border-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}
.border-label {
  flex: none;
  width: 16px;
  font-size: calc(12px * var(--ui-zoom, 1));
  color: var(--text-2);
}
.border-width {
  flex: 1;
}
.color-input {
  flex: none;
  width: 30px;
  height: 24px;
  padding: 1px;
  border: 1px solid var(--line-strong);
  border-radius: 6px;
  background: var(--bg);
  cursor: pointer;
}
/* 模板选择：文件夹筛选条 */
.tpl-folders {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 12px;
}
.tpl-folder {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 9px;
  border: 1px solid var(--line);
  border-radius: 999px;
  color: var(--text-2);
  font-size: calc(11.5px * var(--ui-zoom, 1));
  transition: color var(--dur-hover) var(--ease-soft), border-color var(--dur-hover) var(--ease-soft),
    background var(--dur-hover) var(--ease-soft);
}
.tpl-folder:hover {
  border-color: var(--accent);
  color: var(--accent);
}
.tpl-folder.on {
  background: var(--accent-soft);
  border-color: var(--accent);
  color: var(--accent);
}
.tpl-folder-name {
  max-width: 140px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tpl-count {
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}
.tpl-folder.on .tpl-count {
  color: var(--accent);
}
/* 模板选择：卡片网格 */
.tpl-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  max-height: 380px;
  overflow-y: auto;
}
.tpl-grid .empty {
  grid-column: 1 / -1;
}
.tpl-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px;
  border: 1px solid var(--line);
  border-radius: var(--r-m);
  background: var(--bg);
  text-align: left;
  transition: border-color var(--dur-hover) var(--ease-soft), background var(--dur-hover) var(--ease-soft);
}
.tpl-card:hover {
  border-color: var(--accent);
  background: var(--hover);
}
.tpl-thumb {
  width: 100%;
  aspect-ratio: 16 / 10;
  border-radius: var(--r-s);
  background: var(--canvas);
  display: block;
}
.tpl-name {
  font-size: calc(12.5px * var(--ui-zoom, 1));
  font-weight: 500;
}
.tpl-meta {
  font-size: calc(11px * var(--ui-zoom, 1));
  color: var(--text-3);
}
.tpl-question {
  font-size: calc(13px * var(--ui-zoom, 1));
  font-weight: 500;
}
.tpl-btns {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 14px;
}
.tpl-btns .flex {
  flex: 1;
}
.row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 10px;
}
/* 新增水印动作组：四种类型两行两列等宽排列——内容水印（文本 / 图片）
   与画布装饰（边框 / 背景）各占一行，窄面板 / 大字号下也不会溢出或孤行 */
.row.adds {
  display: grid;
  grid-template-columns: 1fr 1fr;
}
.flex {
  flex: 1;
}
.save-row {
  display: flex;
  gap: 6px;
  margin-bottom: 10px;
}
.text-input {
  flex: 1;
  min-width: 0;
  height: var(--control-h);
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--line-strong);
  background: var(--bg);
  font-size: calc(12.5px * var(--ui-zoom, 1));
}
.text-input:focus-visible {
  outline: none;
  border-color: var(--accent);
}
.text-input.area {
  width: 100%;
  height: auto;
  padding: 8px 10px;
  line-height: 1.6;
  resize: vertical;
}
.warn {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 7px 9px;
  margin-bottom: 8px;
  border-radius: var(--r-s);
  border: 1px solid color-mix(in srgb, var(--accent) 40%, transparent);
  background: var(--accent-soft);
  color: var(--text-2);
  font-size: calc(11.5px * var(--ui-zoom, 1));
  line-height: 1.5;
}
.warn svg {
  flex: none;
  margin-top: 1px;
  color: var(--accent);
}
.note {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 7px 9px;
  margin-bottom: 8px;
  border-radius: var(--r-s);
  border: 1px solid var(--line);
  background: var(--hover);
  color: var(--text-2);
  font-size: calc(11.5px * var(--ui-zoom, 1));
  line-height: 1.5;
}
.note svg {
  flex: none;
  margin-top: 1px;
  color: var(--text-3);
}
.font-row {
  display: flex;
  gap: 6px;
}
.font-row .select {
  flex: 1;
  min-width: 0;
}
.pick-btn {
  flex: none;
  display: grid;
  place-items: center;
  width: var(--control-h);
  height: var(--control-h);
  border-radius: 8px;
  border: 1px solid var(--line-strong);
  background: var(--bg);
  color: var(--text-2);
  transition: color var(--dur-hover) var(--ease-soft), border-color var(--dur-hover) var(--ease-soft),
    background var(--dur-hover) var(--ease-soft);
}
.pick-btn:hover {
  color: var(--accent);
  border-color: var(--accent);
  background: var(--accent-soft);
}
.pick-btn:focus-visible {
  outline: none;
  border-color: var(--accent);
}
.layers {
  list-style: none;
  margin: 0 0 12px;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.layer {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  border-radius: 8px;
  cursor: pointer;
  /* 让位与落位都走同一过渡：拖拽中其余项平移一行、松手后被拖项滑进新位置 */
  transition:
    background var(--dur-hover) var(--ease-soft),
    transform 160ms var(--ease-soft);
}
/* 拖拽中的被拖项 1:1 跟手，不参与过渡 */
.layer.dragging {
  position: relative;
  z-index: 1;
  transition: none;
  background: var(--raised);
  box-shadow: 0 3px 12px rgba(0, 0, 0, 0.28);
}
@media (prefers-reduced-motion: reduce) {
  .layer {
    transition: background var(--dur-hover) var(--ease-soft);
  }
}
.layer:hover {
  background: var(--hover);
}
.layer.active {
  background: var(--accent-soft);
}
/* 多选里的其余成员：比主选中项弱一档，仍能看出「一起被选中了」 */
.layer.in-group {
  background: var(--hover);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 35%, transparent);
}
/* 拖拽手柄：touch-action none 让触屏拖动不被滚动接管 */
.drag {
  flex: none;
  display: grid;
  place-items: center;
  width: 14px;
  align-self: stretch;
  margin-left: -2px;
  color: var(--text-3);
  cursor: grab;
  touch-action: none;
  opacity: 0.7;
  transition: color var(--dur-hover) var(--ease-soft), opacity var(--dur-hover) var(--ease-soft);
}
.drag:hover {
  color: var(--text);
  opacity: 1;
}
.drag:active {
  cursor: grabbing;
}
.layer .icon {
  color: var(--text-3);
  flex: none;
}
.layer .name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.name-edit {
  flex: 1;
  min-width: 0;
  height: 22px;
  padding: 0 6px;
  border-radius: 6px;
  border: 1px solid var(--accent);
  background: var(--bg);
  font-size: calc(12px * var(--ui-zoom, 1));
  outline: none;
}
.tool {
  width: 22px;
  height: 22px;
  display: grid;
  place-items: center;
  border-radius: 6px;
  color: var(--text-3);
  flex: none;
  transition: color var(--dur-hover) var(--ease-soft), background var(--dur-hover) var(--ease-soft);
}
.tool:hover:not(:disabled) {
  color: var(--text);
  background: var(--active);
}
.tool.danger:hover {
  color: var(--danger);
}
.tool:disabled {
  opacity: 0.3;
}
.empty {
  color: var(--text-3);
  padding: 8px 2px 12px;
}
section {
  border-top: 1px solid var(--line);
  padding: 10px 0 14px;
}
h3 {
  font-size: calc(12px * var(--ui-zoom, 1));
  font-weight: 600;
  color: var(--text-3);
  margin-bottom: 8px;
  letter-spacing: 0.02em;
}
.tokens {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-bottom: 10px;
}
.chip {
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--line);
  font-size: calc(11.5px * var(--ui-zoom, 1));
  color: var(--text-2);
  transition:
    color var(--dur-hover) var(--ease-soft),
    border-color var(--dur-hover) var(--ease-soft);
}
.chip:hover {
  color: var(--accent);
  border-color: var(--accent);
}
.field {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.field span,
.fl {
  font-size: calc(12px * var(--ui-zoom, 1));
  color: var(--text-2);
}
.select {
  height: var(--control-h);
  border-radius: 8px;
  border: 1px solid var(--line-strong);
  background: var(--bg);
  padding: 0 8px;
  font-size: calc(12.5px * var(--ui-zoom, 1));
}
.select.grow {
  flex: 1;
}
.row-inline {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 8px 0;
}
.color {
  width: 30px;
  height: 24px;
  padding: 0;
  border: 1px solid var(--line-strong);
  border-radius: 6px;
  background: none;
  cursor: pointer;
}
.group {
  margin-top: 8px;
  border: 1px solid var(--line);
  border-radius: var(--r-m);
  padding: 8px 10px;
}
.group summary {
  cursor: pointer;
  font-size: calc(12.5px * var(--ui-zoom, 1));
  color: var(--text-2);
  user-select: none;
}
.group summary:hover {
  color: var(--text);
}
.anchor-label {
  font-size: calc(11.5px * var(--ui-zoom, 1));
  color: var(--text-3);
  text-align: center;
  margin-bottom: 5px;
}
/* 锚点参照切换：三段等宽，标签短，不折行 */
.anchor-mode {
  margin-bottom: 10px;
}
.anchor-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
  width: 132px;
  margin: 0 auto 10px;
}
.anchor-grid button {
  aspect-ratio: 1;
  border-radius: 6px;
  border: 1px solid var(--line);
  display: grid;
  place-items: center;
  transition:
    color var(--dur-hover) var(--ease-soft),
    border-color var(--dur-hover) var(--ease-soft),
    background-color var(--dur-hover) var(--ease-soft);
}
.anchor-grid button span {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--text-3);
  transition: background var(--dur-hover) var(--ease-soft), transform var(--dur-hover) var(--ease-soft);
}
.anchor-grid button:hover {
  border-color: var(--accent);
}
.anchor-grid button.on {
  border-color: var(--accent);
  background: var(--accent-soft);
}
.anchor-grid button.on span {
  background: var(--accent);
  transform: scale(1.5);
}
.hint {
  font-size: calc(11px * var(--ui-zoom, 1));
  color: var(--text-3);
  margin: -4px 0 8px;
  line-height: 1.5;
}
.asset-name {
  font-size: calc(12.5px * var(--ui-zoom, 1));
  color: var(--text-2);
  margin-bottom: 8px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
