<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Download,
  FolderInput,
  FolderPlus,
  Folder as FolderIcon,
  ImagePlus,
  MoreHorizontal,
  SquareDashed,
  Trash2,
  Upload,
} from 'lucide-vue-next'
import AppButton from '@/components/ui/AppButton.vue'
import AppDialog from '@/components/ui/AppDialog.vue'
import AppDropdown from '@/components/ui/AppDropdown.vue'
import type { DropdownItem } from '@/components/ui/AppDropdown.vue'
import { collectHits, useRubberBand } from '@/core/rubberband'
import { renderTemplateThumb } from '@/core/sample'
import { fmtSize } from '@/core/format'
import { isTauri, pickBinaryFile, saveBinaryFile } from '@/core/platform'
import { coverDataUrl } from '@/core/thumbImage'
import {
  TEMPLATE_EXT,
  TEMPLATE_MIME,
  packWatermarkTemplate,
  unpackWatermarkTemplate,
  watermarkFileName,
  watermarkTemplateBytes,
} from '@/core/watermarkFile'
import { useI18n } from '@/i18n'
import { toast } from '@/stores/toast'
import { useTemplatesStore, type TemplateFolder } from '@/stores/templates'
import type { WatermarkTemplate } from '@/types/watermark'

const emit = defineEmits<{ edit: [id: string]; create: [] }>()

const templates = useTemplatesStore()
const { t } = useI18n()

/** 组件根节点：框选的坐标系与选框覆盖层的定位基准（整片模板库，含工具条） */
const rootEl = ref<HTMLElement | null>(null)

/* ---------- 文件夹导航：根目录 ⇄ 某个文件夹 ----------
   这里只改状态，不直接触发缩略图重绘：目录变化统一由下方的 watch 驱动 renderAll */

/** 当前所在文件夹；null = 根目录 */
const folderId = ref<string | null>(null)
const currentFolder = computed(() => templates.folders.find((f) => f.id === folderId.value) ?? null)
/** 当前目录下可见的模板 */
const visible = computed(() => templates.inFolder(folderId.value))
/** 根目录还列出文件夹卡片（进入后只看模板） */
const showFolders = computed(() => folderId.value === null)

function openFolder(f: TemplateFolder): void {
  folderId.value = f.id
  exitSelect()
}

function backToRoot(): void {
  folderId.value = null
  exitSelect()
}

/* ---------- 多选：点选 + 框选（整片模板库都能起框，含工具条旁的留白） ---------- */

const selecting = ref(false)
const selected = ref<Set<string>>(new Set())
const selectedCount = computed(() => selected.value.size)

function enterSelect(): void {
  selecting.value = true
  selected.value = new Set()
}
function exitSelect(): void {
  selecting.value = false
  selected.value = new Set()
  cancelRubber()
}
function toggleSel(id: string): void {
  const next = new Set(selected.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  selected.value = next
}
function selectAllVisible(): void {
  selected.value = new Set(visible.value.map((tpl) => tpl.id))
}

/** 内置模板不可删：批量删除只处理自建模板 */
const deletableSelected = computed(() =>
  [...selected.value].filter((id) => !templates.get(id)?.builtin),
)

const {
  style: rubberStyle,
  onPointerDown: onRubberDown,
  cancel: cancelRubber,
} = useRubberBand({
  // 触屏上拖动是滚动，不框选
  enabled: () => selecting.value && !window.matchMedia('(pointer: coarse)').matches,
  host: () => rootEl.value,
  onStart: () => {
    rubberBase = new Set(selected.value)
  },
  onMove: (r, host) => {
    if (!r || !host || !rubberBase) return
    const hits = collectHits(host, '[data-tpl-id]', 'tplId', r)
    selected.value = new Set([...rubberBase, ...hits])
  },
})
let rubberBase: Set<string> | null = null

/** 卡片点击：多选模式切换选中，否则进入编辑 */
function onCardClick(tpl: WatermarkTemplate): void {
  if (selecting.value) {
    toggleSel(tpl.id)
    return
  }
  emit('edit', tpl.id)
}

/* ---------- 缩略图：canvas 按模板 id 登记，列表变化后逐个重绘 ---------- */

const thumbEls = new Map<string, HTMLCanvasElement>()
let renderSeq = 0

function setThumbRef(id: string): (el: unknown) => void {
  return (el) => {
    if (el) thumbEls.set(id, el as HTMLCanvasElement)
    else thumbEls.delete(id)
  }
}

async function renderAll(): Promise<void> {
  const seq = ++renderSeq
  // 等 DOM 更新完成即可：getBoundingClientRect 会强制同步布局，不依赖 rAF
  // （后台窗口/无焦点标签页的 rAF 会被浏览器暂停，await 它可能永远挂起）
  await nextTick()
  // 唯一的触发源是下方 watch：进入文件夹、返回根目录、新建 / 删除文件夹都
  // 只改 folderId 或列表，由 watch 走这里一次。此前各处还显式调了一遍，
  // 两条调用链并发画同一张画布——排第一的模板被画小一圈
  for (const tpl of visible.value) {
    // 每张之前先确认没被更新的调用取代（等待 DOM 期间可能已经换了目录）
    if (seq !== renderSeq) return
    const canvas = thumbEls.get(tpl.id)
    if (!canvas) continue
    await renderTemplateThumb(canvas, tpl.layers, tpl.assets)
  }
  if (seq !== renderSeq) return
  computeSizes()
}

/** 模板 .zip 的真实打包体积：卡片上直接显示，用户导出前就知道文件多大 */
const sizes = ref<Record<string, number>>({})
function computeSizes(): void {
  const next: Record<string, number> = {}
  for (const tpl of visible.value) next[tpl.id] = watermarkTemplateBytes(tpl)
  sizes.value = next
}

onMounted(renderAll)
watch(
  () => [
    folderId.value,
    templates.folders.map((f) => f.id).join(','),
    visible.value.map((tpl) => `${tpl.id}:${tpl.name}:${tpl.layers.length}:${tpl.updatedAt ?? tpl.createdAt}`).join('|'),
  ].join('§'),
  renderAll,
)

/* ---------- 模板 zip 导入 / 导出：单文件模板，内含图片素材 ---------- */

const fileInput = ref<HTMLInputElement | null>(null)

function importClick(): void {
  if (isTauri) {
    void importFromTauri()
    return
  }
  fileInput.value?.click()
}

async function importFromTauri(): Promise<void> {
  const picked = await pickBinaryFile(t('导入水印模板'), ['zip'], t('水印模板 (.zip)'))
  if (!picked) return
  await importBytes(picked.bytes)
}

async function onImportFile(e: Event): Promise<void> {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  await importBytes(new Uint8Array(await file.arrayBuffer()))
}

async function importBytes(bytes: Uint8Array): Promise<void> {
  try {
    const tpl = unpackWatermarkTemplate(bytes)
    const id = templates.importTemplate(tpl)
    if (!id) {
      toast(t('模板过大，仅保存到本次会话'), 'error')
      return
    }
    // 导入到当前所在文件夹：用户正站在某个文件夹里导入，理应收在这里
    if (folderId.value) templates.moveToFolder([id], folderId.value)
    toast(t('已导入模板「{0}」', tpl.name), 'success')
  } catch (err) {
    toast(err instanceof Error ? err.message : t('不是有效的 Albumark 水印模板文件'), 'error')
  }
}

async function exportTemplate(tpl: WatermarkTemplate): Promise<void> {
  try {
    const bytes = packWatermarkTemplate(tpl)
    const saved = await saveBinaryFile(watermarkFileName(tpl.name), bytes, {
      label: t('水印模板 (.zip)'),
      extensions: ['zip'],
      mime: TEMPLATE_MIME,
      sub: 'watermarks',
    })
    if (saved) toast(t('已导出模板「{0}」', tpl.name), 'success')
  } catch (err) {
    toast(err instanceof Error ? err.message : t('导出模板失败'), 'error')
  }
}

/* ---------- 文件夹操作 ---------- */

const folderDialog = ref<'create' | 'rename' | null>(null)
const folderName = ref('')
const folderRenameTarget = ref<TemplateFolder | null>(null)
const folderRemoveTarget = ref<TemplateFolder | null>(null)

function startCreateFolder(): void {
  folderName.value = ''
  folderDialog.value = 'create'
}

function startRenameFolder(f: TemplateFolder): void {
  folderRenameTarget.value = f
  folderName.value = f.name
  folderDialog.value = 'rename'
}

function confirmFolderDialog(): void {
  const name = folderName.value.trim()
  if (!name) return
  if (folderDialog.value === 'create') {
    // 新建后直接进入，接着把模板拖/移进去是最常见的下一步
    const id = templates.createFolder(name)
    folderDialog.value = null
    folderId.value = id
    return
  }
  const target = folderRenameTarget.value
  if (target) templates.renameFolder(target.id, name)
  folderDialog.value = null
  folderRenameTarget.value = null
}

function confirmRemoveFolder(): void {
  const f = folderRemoveTarget.value
  folderRemoveTarget.value = null
  if (!f) return
  if (folderId.value === f.id) folderId.value = null
  templates.removeFolder(f.id)
  toast(t('已删除文件夹「{0}」，其中的模板回到根目录', f.name), 'success')
}

/** 批量归类到某个文件夹（或移回根目录） */
function moveSelectedTo(target: string | null): void {
  moveMenuOpen.value = false
  const ids = [...selected.value]
  if (!ids.length) return
  templates.moveToFolder(ids, target)
  const name = target ? (templates.folders.find((f) => f.id === target)?.name ?? '') : t('根目录')
  toast(t('已将 {0} 个模板移到「{1}」', ids.length, name), 'success')
  exitSelect()
}

const moveMenuOpen = ref(false)

/* ---------- 卡片操作：编辑 / 复制 / 编辑信息 / 删除（内置模板保护） ---------- */

const removeTarget = ref<WatermarkTemplate | null>(null)

/** 单个模板可移入的文件夹：排除它当前所在的那个，并补一条「移回根目录」 */
function moveTargets(id: string): DropdownItem[] {
  const cur = templates.folderOf(id)
  const items: DropdownItem[] = templates.folders
    .filter((f) => f.id !== cur)
    .map((f) => ({ label: t('移到「{0}」', f.name), action: () => templates.moveToFolder([id], f.id) }))
  if (cur) items.push({ label: t('移回根目录'), action: () => templates.moveToFolder([id], null) })
  return items
}

function cardItems(tpl: WatermarkTemplate): DropdownItem[] {
  const base: DropdownItem[] = [
    { label: t('编辑'), action: () => emit('edit', tpl.id) },
    { label: t('导出模板'), action: () => void exportTemplate(tpl) },
    { label: t('复制为新模板'), action: () => void templates.duplicate(tpl.id) },
  ]
  // 有文件夹才提供归类入口：没有文件夹时这一项无处可去
  if (templates.folders.length) base.push(...moveTargets(tpl.id))
  if (!tpl.builtin) {
    // 改名也在「编辑信息」里：名称 / 署名 / 说明 / 封面一次编辑，不另开重命名对话框
    base.push({ label: t('编辑信息…'), action: () => openInfo(tpl) })
    base.push({ label: t('删除'), danger: true, action: () => (removeTarget.value = tpl) })
  }
  return base
}

function confirmRemove(): void {
  const tpl = removeTarget.value
  removeTarget.value = null
  if (tpl) templates.remove(tpl.id)
}

/* ---------- 编辑信息：名称 / 署名 / 说明 / 卡片封面一次编辑 ---------- */

const infoTarget = ref<WatermarkTemplate | null>(null)
const infoName = ref('')
const infoAuthor = ref('')
const infoDesc = ref('')
/** 自选封面（data URL）；空串 = 按图层自动生成 */
const infoThumb = ref('')
const infoThumbEl = ref<HTMLCanvasElement | null>(null)
const thumbInput = ref<HTMLInputElement | null>(null)
let infoThumbSeq = 0

function openInfo(tpl: WatermarkTemplate): void {
  infoTarget.value = tpl
  infoName.value = tpl.name
  infoAuthor.value = tpl.author ?? ''
  infoDesc.value = tpl.description ?? ''
  infoThumb.value = tpl.thumbnail ?? ''
  void renderInfoThumb()
}

/** 对话框里的封面预览：没有自选封面时按图层现画一张（与卡片同一渲染函数） */
async function renderInfoThumb(): Promise<void> {
  const tpl = infoTarget.value
  // 对话框刚打开时画布还不存在；等 DOM 更新后再画。期间换了模板或关了对话框就作废
  if (!tpl || infoThumb.value) return
  const seq = ++infoThumbSeq
  await nextTick()
  const canvas = infoThumbEl.value
  if (seq !== infoThumbSeq || !canvas || infoTarget.value !== tpl || infoThumb.value) return
  await renderTemplateThumb(canvas, tpl.layers, tpl.assets)
}

// 「恢复自动生成」后预览画布重新出现，补画一张
watch(infoThumb, (v) => {
  if (!v) void renderInfoThumb()
})

/** 按文件名推断图片 MIME（原生选择器只给得出扩展名） */
function mimeOf(name: string): string {
  const ext = name.toLowerCase().split('.').pop()
  return ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg'
}

function chooseThumb(): void {
  if (isTauri) {
    void pickThumb()
    return
  }
  thumbInput.value?.click()
}

async function pickThumb(): Promise<void> {
  const picked = await pickBinaryFile(t('选择封面图片'), ['jpg', 'jpeg', 'png', 'webp'], t('图片文件（JPG/PNG/WEBP）'))
  if (!picked) return
  await applyThumb(new Blob([picked.bytes.slice().buffer as ArrayBuffer], { type: mimeOf(picked.name) }))
}

async function onThumbFile(e: Event): Promise<void> {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) await applyThumb(file)
}

async function applyThumb(blob: Blob): Promise<void> {
  try {
    infoThumb.value = await coverDataUrl(blob)
  } catch {
    toast(t('图片无法解析'), 'error')
  }
}

function confirmInfo(): void {
  const tpl = infoTarget.value
  if (!tpl) return
  const ok = templates.setInfo(tpl.id, {
    name: infoName.value,
    author: infoAuthor.value,
    description: infoDesc.value,
    thumbnail: infoThumb.value || null,
  })
  if (!ok) {
    toast(t('模板过大，保存失败'), 'error')
    return
  }
  infoTarget.value = null
}

/* ---------- 批量删除确认 ---------- */

const batchRemoveOpen = ref(false)

function runBatchRemove(): void {
  batchRemoveOpen.value = false
  const ids = deletableSelected.value
  if (!ids.length) return
  for (const id of ids) templates.remove(id)
  toast(t('已删除 {0} 个模板', ids.length), 'success')
  exitSelect()
}

function fmtDate(ts?: number): string {
  if (!ts) return ''
  const d = new Date(ts)
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`
}
</script>

<template>
  <div ref="rootEl" class="tmanage" @pointerdown="onRubberDown">
    <!-- 工具条：根目录可建文件夹；进入文件夹后显示面包屑 -->
    <div class="tbar">
      <template v-if="folderId">
        <button class="crumb-back" :title="t('全部模板')" @click="backToRoot">
          <ArrowLeft :size="13" />
        </button>
        <button class="crumb" @click="backToRoot">{{ t('全部模板') }}</button>
        <ChevronRight :size="12" class="crumb-sep" />
        <span class="crumb-cur">{{ currentFolder?.name }}</span>
      </template>

      <div class="tbar-actions">
        <template v-if="selecting">
          <span class="sel-count">{{ t('已选 {0}', selectedCount) }}</span>
          <AppButton size="sm" variant="ghost" :disabled="!selectedCount" @click="moveMenuOpen = true">
            <FolderInput :size="13" />{{ t('移到文件夹…') }}
          </AppButton>
          <AppButton
            size="sm"
            variant="ghost"
            :disabled="!deletableSelected.length"
            @click="batchRemoveOpen = true"
          >
            <Trash2 :size="13" />{{ t('删除') }}
          </AppButton>
          <AppButton size="sm" variant="ghost" @click="selectAllVisible">{{ t('全选') }}</AppButton>
          <AppButton size="sm" variant="primary" @click="exitSelect">{{ t('完成') }}</AppButton>
        </template>
        <template v-else>
          <AppButton size="sm" variant="ghost" @click="enterSelect">
            <SquareDashed :size="13" />{{ t('多选') }}
          </AppButton>
          <AppButton v-if="!folderId" size="sm" variant="ghost" @click="startCreateFolder">
            <FolderPlus :size="13" />{{ t('新建文件夹') }}
          </AppButton>
          <AppButton size="sm" @click="importClick"><Upload :size="13" />{{ t('导入模板…') }}</AppButton>
        </template>
      </div>
    </div>

    <input ref="fileInput" type="file" :accept="TEMPLATE_EXT" hidden @change="onImportFile" />

    <!-- 选封面用的文件选择（浏览器 / 安卓）：桌面走系统选择器 -->
    <input
      ref="thumbInput"
      type="file"
      accept="image/jpeg,image/png,image/webp"
      hidden
      @change="onThumbFile"
    />

    <div class="board">
      <!-- 文件夹（仅根目录）：卡片列出，点击进入 -->
      <div v-if="showFolders && templates.folders.length" class="folders">
        <div
          v-for="f in templates.folders"
          :key="f.id"
          class="fcard"
          role="button"
          tabindex="0"
          @click="openFolder(f)"
          @keyup.enter="openFolder(f)"
        >
          <FolderIcon :size="16" class="f-icon" />
          <span class="f-name" :title="f.name">{{ f.name }}</span>
          <span class="f-count">{{ t('{0} 个模板', templates.inFolder(f.id).length) }}</span>
          <AppDropdown :items="[
            { label: t('打开'), action: () => openFolder(f) },
            { label: t('重命名'), action: () => startRenameFolder(f) },
            { label: t('删除文件夹'), danger: true, action: () => (folderRemoveTarget = f) },
          ]" align="right">
            <template #trigger>
              <span class="f-tool" role="button" :aria-label="t('文件夹操作')">
                <MoreHorizontal :size="14" />
              </span>
            </template>
          </AppDropdown>
        </div>
      </div>

      <div class="grid">
        <div
          v-for="tpl in visible"
          :key="tpl.id"
          class="tcard"
          :class="{ selecting: selecting && selected.has(tpl.id) }"
          :data-tpl-id="tpl.id"
          role="button"
          tabindex="0"
          @click="onCardClick(tpl)"
          @keyup.enter="onCardClick(tpl)"
        >
          <!-- 自选封面优先；没有就按图层渲染缩略图 -->
          <div class="thumb-box">
            <img v-if="tpl.thumbnail" class="thumb" :src="tpl.thumbnail" alt="" decoding="async" />
            <canvas v-else :ref="setThumbRef(tpl.id)" class="thumb" />
          </div>
          <div class="tmeta">
            <span class="tname" :title="t(tpl.name)">{{ t(tpl.name) }}</span>
            <!-- 署名与说明各占一行，超长省略，完整内容放悬浮提示 -->
            <span v-if="tpl.author" class="tauthor" :title="tpl.author">{{ tpl.author }}</span>
            <span v-if="tpl.description" class="tdesc" :title="tpl.description">{{ tpl.description }}</span>
            <span class="tinfo">{{ t('{0} 个图层', tpl.layers.length) }}<template v-if="sizes[tpl.id]"> · {{ fmtSize(sizes[tpl.id]) }}</template><template v-if="tpl.updatedAt ?? tpl.createdAt"> · {{ fmtDate(tpl.updatedAt ?? tpl.createdAt) }}</template></span>
          </div>
          <span v-if="selecting" class="sel-dot" :class="{ on: selected.has(tpl.id) }" role="checkbox" :aria-checked="selected.has(tpl.id)">
            <Check v-if="selected.has(tpl.id)" :size="11" />
          </span>
          <span v-if="tpl.builtin" class="badge">{{ t('内置') }}</span>
          <!-- 导出：常驻在卡片右下角，与名称 / 元信息同一视觉层，不再压在封面上 -->
          <button
            class="texport"
            :title="t('导出模板')"
            :aria-label="t('导出模板')"
            @click.stop="exportTemplate(tpl)"
          >
            <Download :size="14" />
          </button>
          <AppDropdown v-if="!selecting" :items="cardItems(tpl)" align="right">
            <template #trigger>
              <!-- 点击由 .dd-trigger 处理并阻止冒泡，无需在此 stop（会拦断 toggle） -->
              <button class="tmore" :title="t('更多操作')"><MoreHorizontal :size="15" /></button>
            </template>
          </AppDropdown>
        </div>
      </div>

      <p v-if="!visible.length && !showFolders" class="empty">{{ t('这个文件夹里还没有模板') }}</p>
      <p v-else-if="!visible.length && !templates.folders.length" class="empty">
        {{ t('还没有模板。先把当前配置存为模板。') }}
      </p>
    </div>

    <!-- 框选覆盖层：坐标以整个模板库为基准（工具条旁的留白也能起框） -->
    <div v-if="rubberStyle" class="rubber" :style="rubberStyle" aria-hidden="true" />

    <!-- 批量移到文件夹 -->
    <AppDialog :open="moveMenuOpen" :title="t('移到文件夹')" :width="380" @close="moveMenuOpen = false">
      <ul class="move-list">
        <li v-if="folderId">
          <button class="move-item" @click="moveSelectedTo(null)">
            <FolderIcon :size="14" />
            <span class="move-name">{{ t('根目录') }}</span>
          </button>
        </li>
        <li v-for="f in templates.folders" :key="f.id">
          <button
            class="move-item"
            :disabled="f.id === folderId"
            @click="moveSelectedTo(f.id)"
          >
            <FolderIcon :size="14" />
            <span class="move-name">{{ f.id === folderId ? t('{0}（当前）', f.name) : f.name }}</span>
            <span class="move-count">{{ t('{0} 个模板', templates.inFolder(f.id).length) }}</span>
          </button>
        </li>
      </ul>
    </AppDialog>

    <!-- 新建 / 重命名文件夹 -->
    <AppDialog
      :open="folderDialog !== null"
      :title="folderDialog === 'create' ? t('新建文件夹') : t('重命名文件夹')"
      :width="360"
      @close="folderDialog = null"
    >
      <input
        v-model="folderName"
        class="text-input"
        :placeholder="t('文件夹名称')"
        @keyup.enter="confirmFolderDialog"
      />
      <div class="confirm-btns">
        <AppButton variant="ghost" @click="folderDialog = null">{{ t('取消') }}</AppButton>
        <AppButton variant="primary" :disabled="!folderName.trim()" @click="confirmFolderDialog">
          {{ folderDialog === 'create' ? t('新建') : t('重命名') }}
        </AppButton>
      </div>
    </AppDialog>

    <!-- 删除文件夹 -->
    <AppDialog
      :open="!!folderRemoveTarget"
      :title="t('删除文件夹')"
      :width="400"
      @close="folderRemoveTarget = null"
    >
      <p class="confirm-text">
        {{ t('将删除文件夹「{0}」，其中的模板会回到根目录，不会被删除。', folderRemoveTarget?.name ?? '') }}
      </p>
      <div class="confirm-btns">
        <AppButton variant="ghost" @click="folderRemoveTarget = null">{{ t('取消') }}</AppButton>
        <AppButton variant="danger" @click="confirmRemoveFolder">
          <Trash2 :size="13" />{{ t('删除文件夹') }}
        </AppButton>
      </div>
    </AppDialog>

    <!-- 批量删除模板 -->
    <AppDialog :open="batchRemoveOpen" :title="t('删除模板')" :width="400" @close="batchRemoveOpen = false">
      <p class="confirm-text">
        {{ t('将删除 {0} 个自建模板，此操作不可撤销。确定删除吗？', deletableSelected.length) }}
      </p>
      <div class="confirm-btns">
        <AppButton variant="ghost" @click="batchRemoveOpen = false">{{ t('取消') }}</AppButton>
        <AppButton variant="danger" @click="runBatchRemove"><Trash2 :size="13" />{{ t('删除') }}</AppButton>
      </div>
    </AppDialog>

    <!-- 编辑信息：名称 / 署名 / 说明 / 卡片封面一次编辑（自建模板） -->
    <AppDialog
      :open="!!infoTarget"
      :title="t('编辑模板信息')"
      :width="460"
      @close="infoTarget = null"
    >
      <div class="edit-info">
        <label class="field">
          <span class="field-label">{{ t('名称') }}</span>
          <input
            v-model="infoName"
            class="text-input"
            :placeholder="t('模板名称')"
            @keyup.enter="confirmInfo"
          />
        </label>
        <label class="field">
          <span class="field-label">{{ t('署名（可选）') }}</span>
          <input
            v-model="infoAuthor"
            class="text-input"
            :placeholder="t('作者或工作室')"
            @keyup.enter="confirmInfo"
          />
        </label>
        <label class="field">
          <span class="field-label">{{ t('说明（可选）') }}</span>
          <textarea
            v-model="infoDesc"
            class="text-input area"
            rows="3"
            :placeholder="t('这个模板适合什么场景、怎么用')"
          ></textarea>
        </label>
        <div class="field">
          <span class="field-label">{{ t('卡片封面') }}</span>
          <div class="cover-row">
            <!-- 预览与卡片同一画幅：自选封面直接显示，否则按照片样张现画一张 -->
            <div class="cover-preview">
              <img v-if="infoThumb" :src="infoThumb" alt="" />
              <canvas v-else ref="infoThumbEl" />
            </div>
            <div class="cover-side">
              <p class="cover-hint">
                {{ infoThumb ? t('已使用自选封面') : t('自动按照片样张生成') }}
              </p>
              <div class="cover-btns">
                <AppButton size="sm" @click="chooseThumb"><ImagePlus :size="13" />{{ t('选择图片…') }}</AppButton>
                <AppButton v-if="infoThumb" size="sm" variant="ghost" @click="infoThumb = ''">
                  {{ t('恢复自动生成') }}
                </AppButton>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div class="confirm-btns">
        <AppButton variant="ghost" @click="infoTarget = null">{{ t('取消') }}</AppButton>
        <AppButton variant="primary" :disabled="!infoName.trim()" @click="confirmInfo">
          <Check :size="13" />{{ t('保存') }}
        </AppButton>
      </div>
    </AppDialog>

    <!-- 删除确认 -->
    <AppDialog
      :open="!!removeTarget"
      :title="t('删除模板')"
      :width="380"
      @close="removeTarget = null"
    >
      <p class="confirm-text">{{ t('将删除模板「{0}」，此操作不可撤销。确定删除吗？', removeTarget?.name ?? '') }}</p>
      <div class="confirm-btns">
        <AppButton variant="ghost" @click="removeTarget = null">{{ t('取消') }}</AppButton>
        <AppButton variant="danger" @click="confirmRemove"><Trash2 :size="13" />{{ t('删除') }}</AppButton>
      </div>
    </AppDialog>
  </div>
</template>

<style scoped>
/* 根节点相对定位：框选覆盖层挂在它上面，整片模板库（含工具条）都能起框 */
.tmanage {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  scrollbar-gutter: stable;
  padding: 20px calc(16px + var(--safe-right)) calc(16px + var(--safe-bottom)) calc(16px + var(--safe-left));
}
/* 工具条：左侧面包屑、右侧动作组 */
.tbar {
  max-width: 1060px;
  margin: 0 auto 12px;
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 26px;
}
.tbar-actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.sel-count {
  font-size: calc(11.5px * var(--ui-zoom, 1));
  color: var(--accent);
  font-variant-numeric: tabular-nums;
}
.crumb-back {
  width: 24px;
  height: 24px;
  display: grid;
  place-items: center;
  border-radius: 6px;
  color: var(--text-2);
  transition: background var(--dur-hover) var(--ease-soft), color var(--dur-hover) var(--ease-soft);
}
.crumb-back:hover {
  background: var(--hover);
  color: var(--text);
}
.crumb {
  font-size: calc(12.5px * var(--ui-zoom, 1));
  color: var(--text-2);
  padding: 2px 4px;
  border-radius: 5px;
  transition: color var(--dur-hover) var(--ease-soft);
}
.crumb:hover {
  color: var(--accent);
}
.crumb-sep {
  color: var(--text-3);
}
.crumb-cur {
  font-size: calc(12.5px * var(--ui-zoom, 1));
  font-weight: 600;
  color: var(--text);
  max-width: 280px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* 内容区：最小高度铺满可视区，没有模板时提示也居中在可视范围内 */
.board {
  max-width: 1060px;
  margin: 0 auto;
  min-height: 40vh;
}
.folders {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 10px;
  margin-bottom: 14px;
}
.fcard {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 11px 12px;
  border: 1px solid var(--line);
  border-radius: var(--r-m);
  background: var(--surface-solid);
  cursor: pointer;
  transition: border-color var(--dur-hover) var(--ease-soft), background var(--dur-hover) var(--ease-soft);
}
.fcard:hover {
  border-color: color-mix(in srgb, var(--accent) 40%, transparent);
  background: var(--raised);
}
.f-icon {
  flex: none;
  color: var(--accent);
}
.f-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: calc(12.5px * var(--ui-zoom, 1));
}
.f-count {
  flex: none;
  font-size: calc(10.5px * var(--ui-zoom, 1));
  color: var(--text-3);
}
.f-tool {
  flex: none;
  width: 22px;
  height: 22px;
  display: grid;
  place-items: center;
  border-radius: 6px;
  color: var(--text-3);
  transition: background var(--dur-hover) var(--ease-soft), color var(--dur-hover) var(--ease-soft);
}
.f-tool:hover {
  background: var(--hover);
  color: var(--text);
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
  gap: 14px;
}
.tcard {
  position: relative;
  display: flex;
  flex-direction: column;
  border: 1px solid var(--line);
  border-radius: var(--r-m);
  background: var(--surface);
  overflow: hidden;
  cursor: pointer;
  transition: border-color var(--dur-hover) var(--ease-soft), background var(--dur-hover) var(--ease-soft),
    transform var(--dur-hover) var(--ease-soft);
}
.tcard:hover {
  border-color: color-mix(in srgb, var(--accent) 40%, transparent);
  background: var(--surface-solid);
  transform: translateY(-2px);
}
/* 卡片选中态画在最上层：缩略图与文字都是铺在卡片上的内容，
   画在背景之上的 inset 阴影会被缩略图盖住（选中后只剩下半截细线） */
.tcard::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 4;
  border: 1.5px solid var(--accent);
  border-radius: inherit;
  opacity: 0;
  pointer-events: none;
  transition: opacity var(--dur-fast) var(--ease-soft);
}
.tcard.selecting::after {
  opacity: 1;
}
.thumb-box {
  aspect-ratio: 16 / 10;
  /* 与编辑器的样张工作台同色：缩略图不再垫一层纯白底 */
  background: color-mix(in srgb, var(--canvas) 88%, var(--text) 12%);
  border-bottom: 1px solid var(--line);
}
.thumb {
  display: block;
  width: 100%;
  height: 100%;
}
/* 自选封面铺满缩略图区（与卡片同一画幅，cover 裁切） */
.thumb-box img.thumb {
  object-fit: cover;
  object-position: center;
}
/* 元信息占满卡片剩余高度：署名 / 说明紧跟名称，图层 / 体积 / 日期贴底，
   同行卡片等高时信息行始终对齐。右侧给右下角的导出按钮留出位置 */
.tmeta {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 12px 11px;
  min-width: 0;
  padding-right: 42px;
}
.tname {
  font-size: calc(13px * var(--ui-zoom, 1));
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* 署名与说明：名称下方各一行，弱一级的文字色 */
.tauthor,
.tdesc {
  font-size: calc(11px * var(--ui-zoom, 1));
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tinfo {
  margin-top: auto;
  font-size: calc(11px * var(--ui-zoom, 1));
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}
.badge {
  position: absolute;
  top: 8px;
  left: 8px;
  height: 18px;
  padding: 0 7px;
  display: inline-flex;
  align-items: center;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.45);
  color: #f0ede8;
  font-size: calc(10.5px * var(--ui-zoom, 1));
}
/* 多选勾选点：与工作区多选同一视觉语言 */
.sel-dot {
  position: absolute;
  top: 8px;
  right: 8px;
  width: 18px;
  height: 18px;
  display: grid;
  place-items: center;
  /* deslop-ignore-next-line 19 —— 圆形选择圈，与基线内圆形控件同一有意设计 */
  border-radius: 50%;
  border: 1.5px solid rgba(255, 255, 255, 0.6);
  background: rgba(0, 0, 0, 0.3);
  color: transparent;
  transition: background var(--dur-hover) var(--ease-soft), border-color var(--dur-hover) var(--ease-soft);
}
.sel-dot.on {
  background: var(--accent);
  border-color: var(--accent);
  color: #fff;
}
.tmore {
  position: absolute;
  top: 8px;
  right: 8px;
  width: 24px;
  height: 24px;
  display: grid;
  place-items: center;
  border-radius: 7px;
  color: #f0ede8;
  background: rgba(0, 0, 0, 0.35);
  opacity: 0;
  transition: opacity var(--dur-hover) var(--ease-soft), background var(--dur-hover) var(--ease-soft);
}
/* 导出：常驻但低调，放在卡片右下角；悬停才升到文字色 */
.texport {
  position: absolute;
  right: 8px;
  bottom: 8px;
  width: 24px;
  height: 24px;
  display: grid;
  place-items: center;
  border-radius: 7px;
  color: var(--text-3);
  transition: color var(--dur-hover) var(--ease-soft), background var(--dur-hover) var(--ease-soft);
}
.tcard:hover .tmore,
.tmore:focus-visible {
  opacity: 1;
}
.tmore:hover {
  background: rgba(0, 0, 0, 0.55);
}
.texport:hover {
  color: var(--accent);
  background: var(--hover);
}
/* 框选矩形：挂在根节点上，坐标以整个模板库为基准 */
.rubber {
  position: absolute;
  z-index: 5;
  border: 1px solid var(--accent);
  background: color-mix(in srgb, var(--accent) 12%, transparent);
  border-radius: 3px;
  pointer-events: none;
}
.empty {
  padding: 20px 2px;
  text-align: center;
  color: var(--text-3);
  font-size: calc(12.5px * var(--ui-zoom, 1));
}
.confirm-text {
  font-size: calc(12.5px * var(--ui-zoom, 1));
  color: var(--text-2);
  line-height: 1.6;
  margin-bottom: 14px;
}
.text-input {
  width: 100%;
  height: var(--control-h);
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--line-strong);
  background: var(--bg);
  font-size: calc(12.5px * var(--ui-zoom, 1));
  margin-bottom: 14px;
}
.text-input:focus-visible {
  outline: none;
  border-color: var(--accent);
}
/* 编辑信息对话框：纵向表单，间距由 .field 的 gap 给 */
.edit-info {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.edit-info .field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.edit-info .field-label {
  font-size: calc(11px * var(--ui-zoom, 1));
  color: var(--text-3);
}
.edit-info .text-input {
  margin-bottom: 0;
}
.text-input.area {
  height: auto;
  min-height: 68px;
  padding: 8px 10px;
  resize: vertical;
  font-family: inherit;
  line-height: 1.5;
}
/* 封面：预览在左（与卡片同一 16:10 画幅），说明与操作在右 */
.cover-row {
  display: flex;
  align-items: center;
  gap: 12px;
}
.cover-preview {
  flex: none;
  width: 160px;
  aspect-ratio: 16 / 10;
  overflow: hidden;
  border-radius: var(--r-s);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--canvas) 88%, var(--text) 12%);
}
.cover-preview img,
.cover-preview canvas {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center;
}
.cover-side {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cover-hint {
  font-size: calc(11.5px * var(--ui-zoom, 1));
  color: var(--text-3);
}
.cover-btns {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.confirm-btns {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.move-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 320px;
  overflow-y: auto;
}
.move-item {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 11px;
  border-radius: var(--r-m);
  color: var(--text-2);
  text-align: left;
  transition: background var(--dur-hover) var(--ease-soft);
}
.move-item:hover:not(:disabled) {
  background: var(--hover);
}
.move-item:disabled {
  color: var(--text-3);
  cursor: not-allowed;
}
.move-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: calc(12.5px * var(--ui-zoom, 1));
}
.move-count {
  flex: none;
  font-size: calc(11px * var(--ui-zoom, 1));
  color: var(--text-3);
}
</style>
