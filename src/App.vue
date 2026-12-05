<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Crop,
  Droplets,
  SlidersHorizontal,
  Upload,
} from 'lucide-vue-next'
import type { PluginListenerHandle } from '@capacitor/core'
import AppTitleBar from '@/components/AppTitleBar.vue'
import AdjustPanel from '@/components/AdjustPanel.vue'
import AppContextMenu, { type ContextMenuItem } from '@/components/AppContextMenu.vue'
import BootScreen from '@/components/BootScreen.vue'
import CropPanel from '@/components/CropPanel.vue'
import ExportPanel from '@/components/ExportPanel.vue'
import ImportOverlay from '@/components/ImportOverlay.vue'
import ImportPreviewDialog from '@/components/ImportPreviewDialog.vue'
import LibraryStrip from '@/components/LibraryStrip.vue'
import PreviewCanvas from '@/components/PreviewCanvas.vue'
import SettingsPage from '@/components/SettingsPage.vue'
import UpdateDialog from '@/components/UpdateDialog.vue'
import UrlImportDialog from '@/components/UrlImportDialog.vue'
import VersionListDialog from '@/components/VersionListDialog.vue'
import WatermarkPanel from '@/components/WatermarkPanel.vue'
import WatermarkStudio from '@/components/WatermarkStudio.vue'
import WorkspacePage from '@/components/WorkspacePage.vue'
import AppTabs from '@/components/ui/AppTabs.vue'
import ToastHost from '@/components/ui/ToastHost.vue'
import { isCapacitor, isTauri, pickImagePaths } from '@/core/platform'
import { bottomPanels, sideLibraryUsable } from '@/core/viewport'
import { isImportableImage } from '@/core/imageFormat'
import { useDockDrag, type DockSide } from '@/core/dockdrag'
import { baseName } from '@/core/fs'
import { useI18n } from '@/i18n'
import { toast } from '@/stores/toast'
import { closeCtxMenu, ctxMenu, openCtxMenu } from '@/stores/ctxMenu'
import { useAdjustStore } from '@/stores/adjust'
import { useAdjustPresetsStore } from '@/stores/adjustPresets'
import { useHistoryStore } from '@/stores/history'
import { useImagesStore } from '@/stores/images'
import { pickBootStyle, useSettingsStore } from '@/stores/settings'
import { useWatermarkStore } from '@/stores/watermark'
import { useWorkspaceStore } from '@/stores/workspace'

const images = useImagesStore()
const wm = useWatermarkStore()
const presets = useAdjustPresetsStore()
const history = useHistoryStore()
const ws = useWorkspaceStore()
const adjust = useAdjustStore()
const settings = useSettingsStore()
const { t } = useI18n()

// 水印作用域的绑定在水印 store 内部：由当前工作项目（ws.current）直接推导并
// 自动换装配置（见 stores/watermark.ts 的 derivedScope watch）。这里不再做任何
// 手动同步——曾经的组件级 watch 在 store 重建 / 装配顺序变化时会与项目脱钩，
// 水印凭空消失或串到别的项目上。

/** 启动画面在进入应用时定格：之后在设置里改款式 / 时长 / 开关只在下次启动生效 */
const bootVisible = ref(settings.bootEnabled)
const bootStyle = pickBootStyle(settings.bootStyle)
const bootDuration = settings.bootDuration

const view = ref<'main' | 'studio' | 'settings'>('main')
const urlOpen = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)
const dragDepth = ref(0)
/** 两块悬浮面板：进入项目自动展开，工作区页面自动收起 */
const panelOpen = ref(true)
const libraryOpen = ref(true)

const hasImages = computed(() => images.count > 0)
/** 工作区门控：未进入项目时显示工作区页面 */
const inProject = computed(() => ws.inProject)

watch(
  () => ws.inProject,
  (v) => {
    if (v) {
      panelOpen.value = true
      libraryOpen.value = true
    }
  },
)

/* ---------- 导入：先收集待导入清单，经导入预览窗确认后入库 ---------- */

interface PendingImport {
  name: string
  path?: string
  file?: File
}
const importPreviewOpen = ref(false)
const pendingImport = ref<PendingImport[]>([])
/** 桌面端拿得到源路径才提供链接模式 */
const canLinkImport = computed(() => isTauri && pendingImport.value.every((i) => !!i.path))

function queueImport(items: PendingImport[]): void {
  if (!inProject.value) return
  // 只把 JPG / PNG 送进预览窗：拖入整个文件夹时，夹带的杂项文件不应算进
  // 「已选择 N 张照片」，也不该在确认后才被告知跳过
  const picked = items.filter((i) => isImportableImage(i.name))
  const skipped = items.length - picked.length
  if (skipped > 0) toast(t('已跳过 {0} 个非 JPG/PNG 文件', skipped))
  if (!picked.length) return
  pendingImport.value = picked
  importPreviewOpen.value = true
}

function openPicker(): void {
  if (!inProject.value) return
  if (isTauri) {
    void pickImagePaths(t('选择照片')).then((paths) => {
      queueImport(paths.map((p) => ({ path: p, name: baseName(p) })))
    })
  } else {
    fileInput.value?.click()
  }
}

async function onPick(e: Event): Promise<void> {
  const input = e.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  input.value = ''
  queueImport(files.map((file) => ({ file, name: file.name })))
}

async function confirmImport(mode: 'copy' | 'link'): Promise<void> {
  ws.importMode = mode
  const items = pendingImport.value
  pendingImport.value = []
  importPreviewOpen.value = false
  const paths = items.map((i) => i.path).filter((p): p is string => !!p)
  const files = items.filter((i) => i.file).map((i) => ({ file: i.file! }))
  if (paths.length) void ws.addFromPaths(paths, mode)
  if (files.length) void ws.addFiles(files, mode)
}

// 拖拽导入（浏览器：递归遍历文件夹；桌面端另走原生拖入事件）
async function walkEntry(entry: FileSystemEntry, out: File[]): Promise<void> {
  if (entry.isFile) {
    await new Promise<void>((resolve) => {
      ;(entry as FileSystemFileEntry).file(
        (f) => {
          out.push(f)
          resolve()
        },
        () => resolve(),
      )
    })
    return
  }
  if (entry.isDirectory) {
    const reader = (entry as FileSystemDirectoryEntry).createReader()
    const children: FileSystemEntry[] = []
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve) => {
        reader.readEntries(
          (es) => resolve(es as FileSystemEntry[]),
          () => resolve([]),
        )
      })
      if (!batch.length) break
      children.push(...batch)
    }
    for (const c of children) await walkEntry(c, out)
  }
}

function onDragEnter(e: DragEvent): void {
  if (!inProject.value) return
  e.preventDefault()
  if (e.dataTransfer?.types.includes('Files')) dragDepth.value++
}

function onDragOver(e: DragEvent): void {
  if (!inProject.value) return
  e.preventDefault()
}

function onDragLeave(): void {
  dragDepth.value = Math.max(0, dragDepth.value - 1)
}

async function onDrop(e: DragEvent): Promise<void> {
  dragDepth.value = 0
  if (!inProject.value || isTauri) return
  const dt = e.dataTransfer
  if (!dt) return
  const files: File[] = []
  const entries = Array.from(dt.items ?? [])
    .map((i) => i.webkitGetAsEntry?.() ?? null)
    .filter((x): x is FileSystemEntry => !!x)
  if (entries.length) {
    for (const en of entries) await walkEntry(en, files)
  }
  if (!files.length) files.push(...Array.from(dt.files ?? []))
  queueImport(files.map((file) => ({ file, name: file.name })))
}

/** Tauri 桌面端：Webview 拦截文件拖入，改用原生事件拿绝对路径 */
let unlistenDrop: (() => void) | null = null
async function watchNativeDrop(): Promise<void> {
  try {
    const { getCurrentWebview } = await import('@tauri-apps/api/webview')
    unlistenDrop = await getCurrentWebview().onDragDropEvent((ev) => {
      if (ev.payload.type !== 'drop') return
      if (!ws.inProject) return
      queueImport(ev.payload.paths.map((p) => ({ path: p, name: baseName(p) })))
    })
  } catch {
    /* 非 Tauri 环境忽略 */
  }
}

/* ---------- 悬浮面板：操作面板与侧边照片栏，各贴一侧，可按住标题栏拖动换边 ---------- */

/** 底部形态（桌面窄窗口 / 移动端竖屏）：两块面板都不拖动、不吸附 */

const PANEL_W = 342
const PANEL_EDGE = 12
/** 侧边照片栏贴边时与吸附缘的留白 */
const LIBRARY_EDGE = 12
/** 侧边照片栏的宽度构成：内边距 ×2 + 各列缩略图 + 列间格距 + 滚动条槽位（与 LibraryStrip 的样式一致） */
const LIBRARY_PAD = 10
const LIBRARY_GAP = 8
const LIBRARY_GUTTER = 10

const wsEl = ref<HTMLElement | null>(null)
const wsWidth = ref(0)

/** 操作面板 / 侧边照片栏各自吸附在哪一侧（默认一右一左） */
const panelSide = ref<DockSide>('right')
const librarySide = ref<DockSide>('left')

const other = (s: DockSide): DockSide => (s === 'left' ? 'right' : 'left')

/** 侧边照片栏形态：设置选了侧边，且当前方向允许（移动端仅横屏，竖屏按底部渲染） */
const sideLibrary = computed(
  () => settings.libraryBar === 'side' && !bottomPanels.value && sideLibraryUsable.value,
)

const libraryWidth = computed(
  () =>
    LIBRARY_PAD * 2 +
    settings.libraryColumns * settings.libraryThumbSize +
    (settings.libraryColumns - 1) * LIBRARY_GAP +
    LIBRARY_GUTTER,
)

/* 两块面板永不同侧：谁被拖到对方那一侧，对方就平滑让到另一侧。
   拖动 / 投影 / 弹簧吸附的实现见 core/dockdrag.ts */
const panelDrag = useDockDrag({
  host: wsEl,
  hostWidth: wsWidth,
  width: () => PANEL_W,
  edge: PANEL_EDGE,
  side: panelSide,
  disabled: bottomPanels,
  onSettle: (side) => {
    if (sideLibrary.value && librarySide.value === side) libraryDrag.relocate(other(side))
  },
})
const libraryDrag = useDockDrag({
  host: wsEl,
  hostWidth: wsWidth,
  width: () => libraryWidth.value,
  edge: LIBRARY_EDGE,
  side: librarySide,
  disabled: computed(() => !sideLibrary.value),
  onSettle: (side) => {
    if (panelSide.value === side) panelDrag.relocate(other(side))
  },
})
const panelDragging = panelDrag.dragging
const libraryDragging = libraryDrag.dragging

let wsRo: ResizeObserver | null = null

/** .workspace 会随页面切换卸载重建：每次都重新观察新元素，并立即同步实测宽度 */
watch(wsEl, (el) => {
  wsRo?.disconnect()
  wsRo = null
  if (el && typeof ResizeObserver !== 'undefined') {
    wsRo = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect
      wsWidth.value = r ? r.width : 0
    })
    wsRo.observe(el)
  }
  wsWidth.value = el?.getBoundingClientRect().width ?? 0
})

/** 位置壳的样式：只承担水平位移（拖动与吸附都落在它身上）；窄屏下交给底部形态的 CSS */
const panelWrapStyle = computed(() =>
  bottomPanels.value ? undefined : { transform: `translateX(${panelDrag.x.value}px)` },
)
/** 侧边照片栏：绝对定位在工作区一侧，宽度随「列数 × 缩略图」设置变化，位移来自吸附手势 */
const libraryStyle = computed(() => ({
  width: `${libraryWidth.value}px`,
  transform: `translateX(${libraryDrag.x.value}px)`,
}))

/** 操作面板展开时让出的宽度（0 = 面板收起 / 未进项目 / 移动端底部形态） */
const panelInset = computed(() =>
  inProject.value && panelOpen.value && !bottomPanels.value ? PANEL_W + PANEL_EDGE * 2 : 0,
)

/** 侧边照片栏展开时让出的宽度 */
const libraryInset = computed(() =>
  inProject.value && libraryOpen.value && sideLibrary.value ? libraryWidth.value + LIBRARY_EDGE * 2 : 0,
)

/**
 * 预览左右两侧各让出多少：操作面板与侧边照片栏各占一侧（永不同侧，
 * 见上面两个 onSettle），照片始终以两侧之间的空白为可用区域。
 */
const insetLeft = computed(() => {
  if (panelSide.value === 'left') return panelInset.value
  if (librarySide.value === 'left') return libraryInset.value
  return 0
})
const insetRight = computed(() => {
  if (panelSide.value === 'right') return panelInset.value
  if (librarySide.value === 'right') return libraryInset.value
  return 0
})

/** 移动端底部抽屉弹起时让出的高度：预览中心上移到抽屉上方的剩余区域 */
const panelBottomInset = computed(() => {
  if (!inProject.value || !panelOpen.value || !bottomPanels.value) return 0
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800
  return Math.min(vh * 0.46, 430) + 30
})

/* ---------- 自定义右键菜单 ----------
   菜单状态在 stores/ctxMenu.ts 共享：右键（预览 / 缩略图）与移动端
   长按（工作区目录 / 项目）走同一个全局实例，安卓返回键与 Escape
   的关闭处理也只看它。 */

function openContextMenu(e: MouseEvent, items: ContextMenuItem[]): void {
  e.preventDefault()
  e.stopPropagation()
  openCtxMenu(e.clientX, e.clientY, items)
}

/** 全局兜底：除文本编辑场景外一律禁用原生右键菜单 */
function onGlobalContextMenu(e: MouseEvent): void {
  const t = e.target as HTMLElement | null
  if (t?.closest('input, textarea, [contenteditable="true"]')) return
  e.preventDefault()
}

/* ---------- 预览右键：选中水印时先给水印的快捷指令 ---------- */

const previewRef = ref<InstanceType<typeof PreviewCanvas> | null>(null)

/** 选中集合里可参与排版的图层（边框 / 背景层没有独立位置） */
const wmSelected = computed(() => {
  const sel = wm.selection
  return wm.editTarget().filter((l) => sel.has(l.id) && l.type !== 'border' && l.type !== 'background')
})

/** 水印快捷指令组：作用于整个选中集合；没有选中任何水印时返回空 */
function watermarkCtxItems(): ContextMenuItem[] {
  const list = wmSelected.value
  if (!list.length) return []
  const ids = list.map((l) => l.id)
  const many = list.length
  const tag = (label: string): string => (many > 1 ? t('{0}（{1} 个）', label, many) : label)
  const allVisible = list.every((l) => l.visible)
  return [
    { label: tag(t('原地复制')), action: () => wm.duplicateMany(ids) },
    {
      label: allVisible ? t('隐藏水印') : t('显示水印'),
      action: () => wm.updateMany(ids, { visible: !allVisible }),
    },
    { label: t('置顶'), action: () => wm.moveManyToEdge(ids, 'top') },
    { label: t('置底'), action: () => wm.moveManyToEdge(ids, 'bottom') },
    {
      label: t('水平居中'),
      action: () => previewRef.value?.centerSelected('x'),
    },
    {
      label: t('垂直居中'),
      action: () => previewRef.value?.centerSelected('y'),
    },
    {
      label: t('重置旋转'),
      disabled: list.every((l) => !('rotation' in l) || !l.rotation),
      action: () => wm.updateMany(ids, { rotation: 0 } as never),
    },
    { label: t('删除水印'), danger: true, action: () => wm.removeMany(ids) },
    ctxSep(),
  ]
}

/** 右键菜单里的分隔线项 */
const ctxSep = (): ContextMenuItem => ({ label: '', separator: true, action: () => undefined })

function onPreviewCtx(e: MouseEvent): void {
  openContextMenu(e, [
    ...watermarkCtxItems(),
    { label: t('适应窗口'), action: () => previewRef.value?.fitView() },
    { label: t('实际大小 100%'), action: () => previewRef.value?.setZoom(1) },
    { label: t(panelOpen.value ? '收起操作面板' : '展开操作面板'), action: () => (panelOpen.value = !panelOpen.value) },
    { label: t('导入照片…'), action: () => openPicker() },
  ])
}

function onPhotoCtx(e: MouseEvent, id: string): void {
  const item = images.items.find((i) => i.id === id)
  // 预设套用放在右键菜单里：先点照片再选预设，是最短的一条路径
  const presetItems: ContextMenuItem[] = presets.list.slice(0, 6).map((p) => ({
    label: t('套用预设「{0}」', p.name),
    action: () => {
      presets.apply(p, [id])
      toast(t('已将「{0}」套用到这张照片', p.name), 'success')
    },
  }))
  openContextMenu(e, [
    {
      label: t('设为当前照片'),
      disabled: id === images.activeId,
      action: () => images.select(id),
    },
    ...presetItems,
    item?.missing
      ? { label: t('重新定位源文件…'), action: () => relinkOne(id) }
      : { label: t('从项目中移除'), danger: true, action: () => void ws.removeImage(id) },
  ])
}

/** 单张重定位：选文件 → 识别码校对 → 重新链接（预览占位按钮与右键共用） */
function relinkOne(id: string): void {
  void pickImagePaths(t('定位原文件')).then(([p]) => {
    if (p) void ws.relink(id, p)
  })
}

/** 顶栏「工作区」：回到工作区页面并关闭当前项目 */
function openWorkspace(): void {
  view.value = 'main'
  if (ws.inProject) void ws.closeProject()
}

/**
 * 保存并关闭当前项目：面板随项目收起；裁剪草稿按「离开裁剪页」的同一语义
 * 先落给当前照片。安卓返回与「重新运行引导」共用这一条路径。
 */
async function closeProjectGracefully(): Promise<void> {
  if (!inProject.value) return
  panelOpen.value = false
  if (adjust.cropMode) {
    adjust.commitCropDraft(images.activeId)
    adjust.panel = 'adjust'
  }
  await ws.closeProject()
}

/**
 * 重新运行引导：先保存并关闭当前项目，再回到目录页并打开引导页。
 * 引导页挂在工作区页面上——项目还开着时它会被项目页盖住，
 * 这正是「点了重新运行引导却退不回去」的原因。
 */
async function runOobe(): Promise<void> {
  await closeProjectGracefully()
  ws.gotoSubPage('dirs')
  settings.oobeDone = false
  view.value = 'main'
}

onMounted(async () => {
  // 目录扫描与原生监听并行启动；快捷键 / 右键拦截先就位，不等待磁盘
  const workspaceReady = isTauri || isCapacitor ? ws.init() : Promise.resolve()
  window.addEventListener('keydown', onKeydown)
  document.addEventListener('contextmenu', onGlobalContextMenu)
  window.addEventListener('pagehide', flushWorkspace)
  document.addEventListener('visibilitychange', onVisChange)
  if (isTauri) void watchNativeDrop()
  if (isCapacitor) {
    try {
      const { App } = await import('@capacitor/app')
      capBack = await App.addListener('backButton', () => void onAndroidBack())
    } catch {
      /* 插件不可用时退回系统默认行为 */
    }
  }
  // 水印配置由 store 内部绑定自动按当前工作项目载入（含旧目录分片 / 全局键的
  // 一次性迁移）。启动不会自动打开项目，因此这里通常仍是空作用域；
  // 等目录扫描完成后重立撤销基线，是无害的幂等操作。
  await workspaceReady
  history.reset()
})

let capBack: PluginListenerHandle | null = null

/** 主界面首次返回的提示时限：在此之内再按一次才真正退出 */
const BACK_EXIT_WINDOW = 2600
let lastBackAt = 0

/** 安卓原生返回：浮层逐级收起；工作项目内返回 = 保存并回到主菜单；工作区
 *  分页逐级回退（项目页 → 目录页），目录页为最后一级——需两次返回才退出，
 *  退出前 flush 数据 */
async function onAndroidBack(): Promise<void> {
  if (ctxMenu.value) {
    closeCtxMenu()
    return
  }
  if (importPreviewOpen.value) {
    importPreviewOpen.value = false
    return
  }
  if (urlOpen.value) {
    urlOpen.value = false
    return
  }
  if (view.value !== 'main') {
    view.value = 'main'
    return
  }
  // 工作项目内返回：自动保存项目并退回工作区主菜单（与顶栏「工作区」同一动作）
  if (inProject.value) {
    await closeProjectGracefully()
    return
  }
  // 工作区分页返回：项目页 → 目录页（倒数第二级）；目录页是最后一级，
  // 落入下面的两次返回退出流程（与页面提示一致：侧滑两次退出）
  if (ws.subPage === 'projects') {
    ws.gotoSubPage('dirs')
    return
  }
  const now = Date.now()
  if (now - lastBackAt < BACK_EXIT_WINDOW) {
    // 退出应用前把四处防抖窗口一并写出（与切后台同一条路径）
    flushWorkspace()
    await ws.flushSave()
    const { App } = await import('@capacitor/app')
    await App.exitApp()
    return
  }
  lastBackAt = now
  toast(t('再侧滑一次退出应用'))
}

/** 防抖保存的兜底：切后台/页面隐藏时立即写出，防止 400ms 窗口内被系统杀掉丢数据 */
function flushWorkspace(): void {
  // 四处防抖窗口各不相同：水印 500ms、调节 400ms、设置 300ms、清单由 saveJson 防抖。
  // 切后台 / 关窗 / 退出前统一在这里兜底，避免最后一个窗口内的改动丢掉
  wm.flushPersist()
  adjust.flushPersist()
  settings.flushPersist()
  void ws.flushSave().catch(() => undefined)
}

function onVisChange(): void {
  if (document.visibilityState === 'hidden') flushWorkspace()
}

function onKeydown(e: KeyboardEvent): void {
  const t = e.target as HTMLElement | null
  const typing =
    !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)
  if (e.key === 'Escape') {
    if (ctxMenu.value) {
      closeCtxMenu()
      return
    }
    if (view.value === 'studio' || view.value === 'settings') {
      view.value = 'main'
      return
    }
    urlOpen.value = false
    importPreviewOpen.value = false
    if (images.multiSelect) {
      images.toggleMultiSelect(false)
      return
    }
  }
  // 多选模式：Cmd/Ctrl+A 全选（输入框内不拦截）
  if (!typing && images.multiSelect && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
    e.preventDefault()
    images.selectAll()
    return
  }
  // 撤销 / 重做：输入框内保留系统文本撤销，其余场景走编辑历史
  if (!typing && (e.metaKey || e.ctrlKey) && !e.altKey) {
    const k = e.key.toLowerCase()
    if (k === 'z') {
      e.preventDefault()
      if (e.shiftKey) history.redo()
      else history.undo()
      return
    }
    if (k === 'y') {
      e.preventDefault()
      history.redo()
      return
    }
  }
  // 左右方向键：顺序切换当前照片
  if (!typing && view.value === 'main' && inProject.value && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    if (images.step(e.key === 'ArrowRight' ? 1 : -1)) e.preventDefault()
  }
}

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  document.removeEventListener('contextmenu', onGlobalContextMenu)
  window.removeEventListener('pagehide', flushWorkspace)
  document.removeEventListener('visibilitychange', onVisChange)
  void capBack?.remove()
  capBack = null
  wsRo?.disconnect()
  unlistenDrop?.()
  panelDrag.stop()
  libraryDrag.stop()
})
</script>

<template>
  <div
    class="app"
    :class="{ 'panels-bottom': bottomPanels }"
    @dragenter="onDragEnter"
    @dragover="onDragOver"
    @dragleave="onDragLeave"
    @drop.prevent="onDrop"
  >
    <AppTitleBar
      @open-workspace="openWorkspace"
      @import="openPicker"
      @studio="view = 'studio'"
      @settings="view = 'settings'"
    />

    <!-- 顶层页：v-if + 纯 CSS 入场动画（挂载即播放、渲染管线推进，
         不依赖 rAF 回调——JS 驱动的过渡在 WebView 渲染停滞时会永久冻结） -->
    <WatermarkStudio v-if="view === 'studio'" class="view-page" @back="view = 'main'" />
    <SettingsPage v-else-if="view === 'settings'" class="view-page" @back="view = 'main'" @oobe="runOobe" />
    <div v-else class="view-main">
      <div ref="wsEl" class="workspace">
        <main class="stage">
          <!-- 工作区 ⇄ 项目：两页常驻 v-show，切换零延迟且不会残留旧页 DOM -->
          <WorkspacePage v-show="!inProject" class="page-page" />
          <div v-show="inProject" class="stage-fill page-page">
            <!-- 预览与导入引导常驻 v-show：JS 过渡冻结会让新页永不挂载 -->
            <PreviewCanvas
              v-show="hasImages"
              key="preview"
              ref="previewRef"
              class="page-page"
              :inset-left="insetLeft"
              :inset-right="insetRight"
              :panel-bottom-inset="panelBottomInset"
              @ctx="onPreviewCtx"
              @relink="relinkOne"
            />
            <ImportOverlay
              v-show="!hasImages"
              key="import"
              class="page-page"
              :panel-inset="panelInset"
              :panel-side="panelSide"
              :panel-bottom-inset="panelBottomInset"
              @pick="openPicker"
              @open-url="urlOpen = true"
            />
          </div>
        </main>

          <!-- 悬浮操作面板：吸附左/右缘，顶栏可按住拖动；工作区页面自动收起 -->
          <aside v-if="inProject" class="inspector-wrap" :class="`side-${panelSide}`" :style="panelWrapStyle">
            <!-- 收起/展开用纯 CSS 过渡：由渲染管线推进，WebView 渲染停滞时也不会卡住状态 -->
            <section class="inspector" :class="{ dragging: panelDragging, closed: !panelOpen }">
                <div
                  class="inspector-head"
                  @pointerdown="panelDrag.onDown"
                  @pointermove="panelDrag.onMove"
                  @pointerup="panelDrag.onUp"
                  @pointercancel="panelDrag.onUp"
                >
                  <AppTabs
                    v-model="adjust.panel"
                    :options="[
                      { value: 'watermark', label: t('水印'), icon: Droplets },
                      { value: 'adjust', label: t('调节'), icon: SlidersHorizontal },
                      { value: 'crop', label: t('裁剪'), icon: Crop },
                      { value: 'export', label: t('导出'), icon: Upload },
                    ]"
                  />
                  <button class="collapse" :title="t('收起面板')" @click="panelOpen = false">
                    <!-- 底部形态的面板向下沉入底栏后面，箭头跟随实际去向 -->
                    <ChevronDown v-if="bottomPanels" :size="14" />
                    <ChevronRight v-else-if="panelSide === 'right'" :size="14" />
                    <ChevronLeft v-else :size="14" />
                  </button>
                </div>
                <div class="inspector-body">
                  <!-- 四页常驻 v-show 切换：零延迟、不依赖 rAF（过渡动画在
                       rAF 停滞的 WebView 里会冻结并残留旧面板 DOM，造成选中状态错乱） -->
                  <WatermarkPanel v-show="adjust.panel === 'watermark'" class="pane-page" />
                  <AdjustPanel v-show="adjust.panel === 'adjust'" class="pane-page" />
                  <CropPanel v-show="adjust.panel === 'crop'" class="pane-page" />
                  <ExportPanel v-show="adjust.panel === 'export'" class="pane-page" />
                </div>
              </section>
          </aside>
          <button
            v-show="inProject && !panelOpen"
            class="panel-tab"
            :class="[`side-${panelSide}`, { fab: bottomPanels }]"
            :title="t('展开面板')"
            :aria-label="t('展开面板')"
            @click="panelOpen = true"
          >
            <ChevronUp v-if="bottomPanels" :size="18" />
            <ChevronLeft v-else-if="panelSide === 'right'" :size="15" />
            <ChevronRight v-else :size="15" />
          </button>

          <!-- 侧边照片列表栏的展开把手（卡片收起时贴边显示） -->
          <button
            v-show="inProject && hasImages && sideLibrary && !libraryOpen"
            class="panel-tab"
            :class="`side-${librarySide}`"
            :title="t('展开照片列表')"
            @click="libraryOpen = true"
          >
            <ChevronLeft v-if="librarySide === 'right'" :size="15" />
            <ChevronRight v-else :size="15" />
          </button>
        </div>

        <!-- 照片列表栏：底部形态在列流里占一条高度；侧边形态绝对定位成悬浮卡片。
             两种形态是同一个组件实例，切换时缩略图与选择状态都不重建 -->
        <LibraryStrip
          v-if="inProject && hasImages"
          :style="sideLibrary ? libraryStyle : undefined"
          :layout="sideLibrary ? 'side' : 'bottom'"
          :side="librarySide"
          :open="libraryOpen"
          :dragging="libraryDragging"
          :columns="settings.libraryColumns"
          :thumb-size="settings.libraryThumbSize"
          :native-ratio="settings.libraryNativeRatio"
          :ratio-label="settings.libraryRatioLabel"
          :badge-size="settings.libraryBadgeSize"
          @photo-ctx="onPhotoCtx"
          @update:open="libraryOpen = $event"
          @head-down="libraryDrag.onDown"
          @head-move="libraryDrag.onMove"
          @head-up="libraryDrag.onUp"
        />
    </div>

    <UrlImportDialog :open="urlOpen" @close="urlOpen = false" />
    <ImportPreviewDialog
      :open="importPreviewOpen"
      :items="pendingImport"
      :can-link="canLinkImport"
      @close="importPreviewOpen = false"
      @confirm="confirmImport"
    />
    <AppContextMenu :state="ctxMenu" @close="closeCtxMenu" />
    <ToastHost />
    <!-- 更新弹窗：全局常驻，下载中切走设置页仍可查看日志与进度 -->
    <UpdateDialog />
    <!-- 版本列表：全部版本可就地更新 / 降级，选中后交给更新弹窗走同一套安装流程 -->
    <VersionListDialog />

    <input
      ref="fileInput"
      type="file"
      accept="image/jpeg,image/png,.jpg,.jpeg,.png"
      multiple
      hidden
      @change="onPick"
    />

    <div v-if="dragDepth > 0" class="drop-ring" aria-hidden="true" />

    <!-- 启动画面：纯 CSS 收尾（定时收起若遇上 rAF 停滞会让过渡永远卡住、盖住整个应用）。
         款式与时长在进入应用时定格，设置页里的改动只影响下次启动；
         关闭时直接渲染主界面 -->
    <BootScreen v-if="bootVisible" :style-id="bootStyle" :duration="bootDuration" />
  </div>
</template>

<style scoped>
.app {
  display: flex;
  flex-direction: column;
  height: 100vh;
  height: 100dvh;
  position: relative;
}
.workspace {
  flex: 1;
  position: relative;
  min-height: 0;
}
/* 主视图容器：页面切换过渡期间承载 workspace 与照片条的整体淡入缩放 */
.view-main {
  flex: 1;
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.stage {
  position: absolute;
  inset: 0;
  min-width: 0;
  min-height: 0;
  background: var(--canvas);
  overflow: hidden;
}
.stage-fill {
  position: absolute;
  inset: 0;
}
/* 面板位置壳：只承担水平位移（拖动与吸附都落在它身上）。
   壳层不拦截指针——收起后它仍占据原区域，拦截会让展开把手点不到 */
.inspector-wrap {
  position: absolute;
  top: 12px;
  bottom: 12px;
  left: 12px;
  width: 342px;
  z-index: 20;
  will-change: transform;
  pointer-events: none;
}
/* 侧边照片列表栏：绝对定位成悬浮卡片（与操作面板同构），位移与宽度由内联样式给出 */
.strip.side {
  position: absolute;
  top: 12px;
  bottom: 12px;
  left: 12px;
  z-index: 20;
  will-change: transform;
}
.inspector {
  pointer-events: auto;
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
  border: 1px solid var(--line);
  border-radius: var(--r-l);
  /* 完全不透明的实底 + 明显更淡的阴影 */
  background: var(--panel);
  box-shadow: var(--shadow-panel);
  overflow: hidden;
}
.inspector-head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 10px 10px 10px 10px;
  border-bottom: 1px solid var(--line);
  flex: none;
  cursor: grab;
  touch-action: none;
}
.inspector-head:active,
.inspector.dragging .inspector-head {
  cursor: grabbing;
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
.inspector-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  /* 面板换页（水印 / 调节 / 裁剪 / 导出）内容高度不同：
     滚动条槽位常驻，避免每换一页内容被挤动一下 */
  scrollbar-gutter: stable;
}
.inspector-body :deep(.panel-scroll) {
  padding: 14px;
}
/* 收起后的把手：贴吸附边竖条 */
.panel-tab {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  z-index: 19;
  width: 22px;
  height: 64px;
  display: grid;
  place-items: center;
  border: 1px solid var(--line);
  background: var(--surface);
  backdrop-filter: var(--blur-material);
  -webkit-backdrop-filter: var(--blur-material);
  color: var(--text-3);
  /* 悬停只做位移与颜色：宽度过渡会触发布局，还要让 backdrop-filter 每帧
     重新采样，是把手拖慢的直接原因 */
  transition:
    color var(--dur-hover) var(--ease-soft),
    transform 160ms var(--ease-soft);
}
.panel-tab.side-right {
  right: 0;
  border-right: none;
  border-radius: 10px 0 0 10px;
}
.panel-tab.side-left {
  left: 0;
  border-left: none;
  border-radius: 0 10px 10px 0;
}
.panel-tab:hover {
  color: var(--text);
}
.panel-tab.side-right:hover {
  transform: translateY(-50%) translateX(-4px);
}
.panel-tab.side-left:hover {
  transform: translateY(-50%) translateX(4px);
}
.drop-ring {
  position: fixed;
  inset: 8px;
  z-index: 90;
  border: 2px solid var(--accent);
  border-radius: 16px;
  background: color-mix(in srgb, var(--accent) 6%, transparent);
  pointer-events: none;
}

/* 页面与顶层视图切换：纯 CSS 一次性入场（重新显示时由浏览器重放），
   动画冻结只影响首帧视觉，不影响切换正确性 */
.page-page {
  animation: page-in 320ms var(--ease-soft);
}
@keyframes page-in {
  from {
    opacity: 0;
    transform: scale(0.988) translateY(8px);
  }
}
.view-page {
  animation: view-in 300ms var(--ease-soft);
}
@keyframes view-in {
  from {
    opacity: 0;
    transform: scale(0.99) translateY(10px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .page-page,
  .view-page {
    animation: none;
  }
}
/* 悬浮面板：从吸附缘滑入滑出（纯 CSS 过渡，同一路径可逆） */
.inspector {
  transition: transform 360ms var(--ease-soft), opacity 360ms var(--ease-soft);
}
.inspector.closed {
  transform: translateX(calc(100% + 16px));
  opacity: 0.35;
  visibility: hidden;
  pointer-events: none;
  transition:
    transform 260ms var(--ease),
    opacity 260ms var(--ease),
    visibility 0s 260ms;
}
.inspector-wrap.side-left .inspector.closed {
  transform: translateX(calc(-100% - 16px));
}
/* 面板内功能切换：v-show 重新显示时重放一次入场动画；
   动画冻结只影响视觉首帧，不影响切换正确性 */
.pane-page {
  animation: pane-in 200ms var(--ease-soft);
}
@keyframes pane-in {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
}
/* 展开把手：重新显示时淡入 */
.panel-tab {
  animation: tab-in var(--dur) var(--ease-soft);
}
@keyframes tab-in {
  from {
    opacity: 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .pane-page,
  .panel-tab,
  .page-page,
  .view-page {
    animation: none;
  }
  .inspector,
  .inspector.closed {
    transition: none;
  }
}

/* 底部形态：由 core/viewport.ts 的 bottomPanels 驱动根节点类——
   桌面窄窗口与移动端竖屏共用这一套；旋转后 JS / CSS 不会各判一套。
   移动端横屏保持侧边悬浮面板，把有限的纵向空间留给预览。 */

/* 层级固定为「照片 < 操作面板 < 照片列表底栏」：.workspace 自成一层，
   面板再高的 z-index 也只在这一层里排。折叠动画因此是「沉到底栏后面」，
   而不是从底栏上面盖过去 */
.app.panels-bottom .workspace {
  z-index: 0;
}
.app.panels-bottom .inspector-wrap {
  top: auto;
  left: 8px;
  right: 8px;
  bottom: calc(8px + var(--safe-bottom));
  width: auto;
  height: min(46vh, 430px);
  transform: none !important;
}
.app.panels-bottom .inspector.closed,
.app.panels-bottom .inspector-wrap.side-left .inspector.closed {
  transform: translateY(calc(100% + 12px));
}

/* 面板收起后的展开把手：圆形浮钮，停在底栏上方的右下角（面板从底部弹起，
   箭头朝上）。等面板滑走后再进场，两段动画不叠在一起 */
.panel-tab.fab {
  top: auto;
  bottom: calc(12px + var(--safe-bottom));
  right: calc(12px + var(--safe-right));
  left: auto;
  transform: none;
  width: 44px;
  height: 44px;
  border: 1px solid var(--line);
  color: var(--text-2);
  box-shadow: var(--shadow-2);
  /* deslop-ignore-next-line 19 */
  border-radius: 50%;
  animation:
    tab-in var(--dur) var(--ease-soft) 160ms backwards,
    tab-pop 320ms var(--ease-soft) 160ms backwards;
}
.panel-tab.fab:hover {
  color: var(--text);
  transform: none;
}
/* 按下即回弹，松手还原 */
.panel-tab.fab:active {
  transform: scale(0.94);
  transition: transform 100ms var(--ease);
}
@keyframes tab-pop {
  from {
    transform: scale(0.72);
  }
}
@media (prefers-reduced-motion: reduce) {
  .app.panels-bottom .panel-tab.fab {
    animation: none;
    transition: none;
  }
}

/* 横屏手机：上下留白收紧，把高度让给面板内容与照片 */
@media (orientation: landscape) and (max-height: 520px) {
  /* 只收上下留白：左右留白与 core/dockdrag 的吸附边缘是同一个数值
     （LIBRARY_EDGE / PANEL_EDGE = 12），改了一侧会让面板吸附错位 */
  .inspector-wrap,
  .strip.side {
    top: 6px;
    bottom: 6px;
  }
}
</style>
