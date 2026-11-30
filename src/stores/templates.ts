import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { uid } from '@/core/id'
import { loadJson, saveJson } from '@/core/storage'
import { t } from '@/i18n'
import { makeBackgroundLayer, makeBorderLayer, makeTextLayer, useWatermarkStore } from './watermark'
import { toast } from './toast'
import { migrateOffsetsToPx, type WatermarkTemplate } from '@/types/watermark'

const PERSIST_KEY = 'albumark.templates.v3'
/** v2：模板数组（无文件夹）；读取后迁移到 v3 */
const PERSIST_KEY_V2 = 'albumark.templates.v2'
/** 旧版模板存储键：偏移按长边百分比存储，读取后一次性迁移为固定像素 */
const LEGACY_TEMPLATES_KEY = 'albumark.templates.v1'
/** 旧版「水印预设」存储键：并入模板库后移除 */
const LEGACY_PRESETS_KEY = 'albumark.presets.v1'
/** 单个模板的体积上限（assets 以 dataUrl 内嵌） */
const SIZE_LIMIT = 4_500_000

/** 模板文件夹：模板可以归到某个文件夹里分类，文件夹本身只有名字 */
export interface TemplateFolder {
  id: string
  name: string
}

interface SavedTemplate {
  id: string
  name: string
  createdAt: number
  updatedAt?: number
  /** 所属文件夹；缺省 = 根目录 */
  folderId?: string
  /** 署名 / 说明 / 自选封面：随模板保存，导出 zip 时一并带走 */
  author?: string
  description?: string
  thumbnail?: string
  layers: WatermarkTemplate['layers']
  assets: WatermarkTemplate['assets']
}

/** v3 存档结构：模板 + 文件夹 + 内置模板的归属（内置模板本身只读，只记它被放进了哪个文件夹） */
interface TemplateStoreFile {
  templates: SavedTemplate[]
  folders: TemplateFolder[]
  builtinFolder: Record<string, string>
}

/** 内置模板：每次应用生成全新 id，避免跨图状态串扰。 */
function builtinTemplates(): WatermarkTemplate[] {
  const signature = makeTextLayer({
    name: t('签名'),
    content: 'Albumark',
    anchor: 'bottom-right',
    offsetX: -40,
    offsetY: -40,
    scale: 3.6,
    shadow: { enabled: true, blur: 18, opacity: 55, x: 0, y: 8 },
  })
  const tile = makeTextLayer({
    name: t('平铺文字'),
    content: 'Albumark',
    anchor: 'middle-center',
    offsetX: 0,
    offsetY: 0,
    scale: 3,
    rotation: -30,
    opacity: 30,
    color: '#FFFFFF',
    shadow: { enabled: false, blur: 0, opacity: 0, x: 0, y: 0 },
    tile: { enabled: true, gapX: 140, gapY: 110 },
  })
  const exifBar = makeTextLayer({
    name: t('EXIF 参数条'),
    // 令牌键为英文（见 core/tokens.ts TOKENS），中文写法无法解析
    content: '{Model}　{Lens}\n{FocalLength}　{Aperture}　{Shutter}　{ISO}',
    anchor: 'bottom-left',
    offsetX: 40,
    offsetY: -40,
    scale: 2.2,
    lineHeight: 1.6,
    letterSpacing: 2,
    align: 'left',
    shadow: { enabled: false, blur: 0, opacity: 0, x: 0, y: 0 },
    background: { enabled: true, color: '#000000', opacity: 45, padding: 7, radius: 16 },
  })
  const thinFrame = makeBorderLayer({
    name: t('细白边框'),
    top: 28,
    right: 28,
    bottom: 28,
    left: 28,
  })
  const galleryFrame = [
    makeBorderLayer({
      name: t('画框 · 内衬'),
      top: 44,
      right: 44,
      bottom: 44,
      left: 44,
      colorTop: '#F5F1E8',
      colorRight: '#F5F1E8',
      colorBottom: '#F5F1E8',
      colorLeft: '#F5F1E8',
    }),
    makeBorderLayer({
      name: t('画框 · 外沿'),
      top: 14,
      right: 14,
      bottom: 14,
      left: 14,
      colorTop: '#211D19',
      colorRight: '#211D19',
      colorBottom: '#211D19',
      colorLeft: '#211D19',
    }),
  ]
  // 背景水印模板：BG 层默认 source 'self'（照片自身模糊填充），应用后
  // 到工作室可继续调外扩 / 画幅 / 模糊；背景层随模板 layers 一起迁移
  const blurCard = makeBackgroundLayer({
    name: t('虚化卡纸'),
    expand: 40,
    blur: 45,
    shadow: 30,
    radius: 10,
  })
  const ratioCard = makeBackgroundLayer({
    name: t('画幅卡纸'),
    ratio: '4:5',
    photoScale: 95,
    blur: 60,
    shadow: 20,
  })
  const cardSign = makeTextLayer({
    name: t('签名'),
    content: 'Albumark',
    anchor: 'bottom-center',
    offsetX: 0,
    offsetY: 34,
    scale: 2.6,
  })

  return [
    { id: 'builtin-signature', name: t('右下签名'), builtin: true, layers: [signature], assets: [] },
    { id: 'builtin-tile', name: t('全图平铺'), builtin: true, layers: [tile], assets: [] },
    { id: 'builtin-exif', name: t('EXIF 参数条'), builtin: true, layers: [exifBar], assets: [] },
    { id: 'builtin-frame-thin', name: t('细白边框'), builtin: true, layers: [thinFrame], assets: [] },
    {
      id: 'builtin-frame-gallery',
      name: t('画廊双框'),
      builtin: true,
      layers: galleryFrame,
      assets: [],
    },
    {
      id: 'builtin-bg-blur-card',
      name: t('虚化卡纸'),
      builtin: true,
      layers: [blurCard, cardSign],
      assets: [],
    },
    {
      id: 'builtin-bg-ratio-card',
      name: t('4:5 画幅卡纸'),
      builtin: true,
      layers: [ratioCard, cardSign],
      assets: [],
    },
  ]
}

/** 旧版「保存为水印」（工作室预设）一次性并入模板库 */
function migrateLegacyPresets(): SavedTemplate[] {
  try {
    const raw = window.localStorage.getItem(LEGACY_PRESETS_KEY)
    if (!raw) return []
    const list = JSON.parse(raw) as SavedTemplate[]
    window.localStorage.removeItem(LEGACY_PRESETS_KEY)
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

function migrateTemplateLayers(tpl: SavedTemplate): SavedTemplate {
  return { ...tpl, layers: tpl.layers.map(migrateOffsetsToPx) }
}

/** 读档后的容错：署名 / 说明 / 封面只接受字符串，其余当作没填 */
function normalizeTemplate(tpl: SavedTemplate): SavedTemplate {
  const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined)
  return {
    ...tpl,
    author: str(tpl.author),
    description: str(tpl.description),
    thumbnail: str(tpl.thumbnail),
  }
}

/** 读存档：v3 直接读；v2 数组迁移成「无文件夹」；更旧的两个键按原逻辑并入 */
function loadStore(): TemplateStoreFile {
  const empty: TemplateStoreFile = { templates: [], folders: [], builtinFolder: {} }
  const v3 = loadJson<TemplateStoreFile | null>(PERSIST_KEY, null)
  if (v3 && Array.isArray(v3.templates)) {
    return {
      templates: v3.templates.map(normalizeTemplate),
      folders: Array.isArray(v3.folders) ? v3.folders : [],
      builtinFolder: v3.builtinFolder && typeof v3.builtinFolder === 'object' ? v3.builtinFolder : {},
    }
  }
  const migrated = { ...empty, templates: loadSaved().map(normalizeTemplate) }
  return migrated
}

function loadSaved(): SavedTemplate[] {
  let saved = loadJson<SavedTemplate[]>(PERSIST_KEY_V2, [])
  if (!Array.isArray(saved)) saved = []
  if (!saved.length) {
    // 旧版模板键（偏移按长边百分比存储）：读出后迁移并移除
    try {
      const raw = window.localStorage.getItem(LEGACY_TEMPLATES_KEY)
      if (raw) {
        const list = JSON.parse(raw) as SavedTemplate[]
        if (Array.isArray(list) && list.length) {
          saved = list.map(migrateTemplateLayers)
          window.localStorage.removeItem(LEGACY_TEMPLATES_KEY)
        }
      }
    } catch {
      /* 忽略损坏数据 */
    }
  }
  const legacy = migrateLegacyPresets()
  if (legacy.length) saved = [...legacy.map(migrateTemplateLayers), ...saved]
  return saved
}

export const useTemplatesStore = defineStore('templates', () => {
  const wm = useWatermarkStore()
  const initial = loadStore()
  const saved = ref<SavedTemplate[]>(initial.templates)
  const folders = ref<TemplateFolder[]>(initial.folders)
  /** 内置模板的归属文件夹（内置模板只读，只记录被放进了哪个文件夹） */
  const builtinFolder = ref<Record<string, string>>(initial.builtinFolder)

  const all = computed<WatermarkTemplate[]>(() => [
    ...builtinTemplates(),
    ...saved.value.map((s) => ({
      id: s.id,
      name: s.name,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
      author: s.author,
      description: s.description,
      thumbnail: s.thumbnail,
      layers: s.layers,
      assets: s.assets,
    })),
  ])

  function persist(): void {
    const data: TemplateStoreFile = {
      templates: saved.value,
      folders: folders.value,
      builtinFolder: builtinFolder.value,
    }
    if (!saveJson(PERSIST_KEY, data)) {
      toast(t('模板过大，仅保存到本次会话'), 'error')
      return
    }
    // v3 写成功之后才清掉 v2：写入失败时旧存档仍是唯一副本，不能先删
    try {
      if (window.localStorage.getItem(PERSIST_KEY_V2)) window.localStorage.removeItem(PERSIST_KEY_V2)
    } catch {
      /* 清不掉也不影响正确性：读取永远以 v3 优先 */
    }
  }

  /* ---------- 文件夹 ---------- */

  /** 内置模板的 id 全部以 builtin- 开头：判断归属时不必重建整份内置清单 */
  function isBuiltinId(id: string): boolean {
    return id.startsWith('builtin-')
  }

  /** 模板的所属文件夹（内置模板查 builtinFolder，自建模板查自身字段） */
  function folderOf(id: string): string | null {
    if (isBuiltinId(id)) return builtinFolder.value[id] ?? null
    return saved.value.find((s) => s.id === id)?.folderId ?? null
  }

  /** 某个文件夹里的全部模板（内置在前，自建在后，与根目录一致） */
  function inFolder(folderId: string | null): WatermarkTemplate[] {
    return all.value.filter((tpl) => (folderOf(tpl.id) ?? null) === folderId)
  }

  function createFolder(rawName: string): string {
    const name = rawName.trim() || t('未命名文件夹')
    const f: TemplateFolder = { id: uid(), name }
    folders.value = [...folders.value, f]
    persist()
    return f.id
  }

  function renameFolder(id: string, rawName: string): void {
    const name = rawName.trim()
    if (!name) return
    folders.value = folders.value.map((f) => (f.id === id ? { ...f, name } : f))
    persist()
  }

  /** 删文件夹：里面的模板回到根目录，不连带删除模板本身 */
  function removeFolder(id: string): void {
    folders.value = folders.value.filter((f) => f.id !== id)
    saved.value = saved.value.map((s) =>
      s.folderId === id ? { ...s, folderId: undefined } : s,
    )
    const bf = { ...builtinFolder.value }
    for (const [tplId, fid] of Object.entries(bf)) if (fid === id) delete bf[tplId]
    builtinFolder.value = bf
    persist()
  }

  /** 批量归类：内置模板只记归属（不改只读数据），自建模板写自身字段 */
  function moveToFolder(ids: string[], folderId: string | null): void {
    const set = new Set(ids)
    const bf = { ...builtinFolder.value }
    for (const id of set) {
      if (!isBuiltinId(id)) continue
      if (folderId) bf[id] = folderId
      else delete bf[id]
    }
    builtinFolder.value = bf
    saved.value = saved.value.map((s) => {
      if (!set.has(s.id)) return s
      return folderId ? { ...s, folderId } : { ...s, folderId: undefined }
    })
    persist()
  }

  /** 序列化体积超限（含序列化抛错）时返回 true，调用方放弃保存 */
  function overLimit(data: unknown): boolean {
    try {
      return JSON.stringify(data).length > SIZE_LIMIT
    } catch {
      return true
    }
  }

  function get(id: string): WatermarkTemplate | undefined {
    return all.value.find((tpl) => tpl.id === id)
  }

  /** 当前编辑内容存为新模板，返回新模板 id（失败返回 null） */
  function save(name: string): string | null {
    const data = wm.serialize()
    const tpl: SavedTemplate = {
      id: uid(),
      name: name.trim() || t('未命名模板'),
      createdAt: Date.now(),
      layers: data.layers,
      assets: data.assets,
    }
    if (overLimit(tpl)) return null
    saved.value.unshift(tpl)
    persist()
    return tpl.id
  }

  /** 把编辑器当前内容写回自建模板；内置模板不可覆盖 */
  function update(id: string): boolean {
    const tpl = saved.value.find((x) => x.id === id)
    if (!tpl) return false
    const data = wm.serialize()
    if (overLimit(data)) return false
    tpl.layers = data.layers
    tpl.assets = data.assets
    tpl.updatedAt = Date.now()
    persist()
    return true
  }

  /** 编辑模板信息：名称 / 署名 / 说明 / 卡片封面一次写回（内置模板不可改）。
   *  封面为 null 即恢复为按图层自动生成；连同封面一起超限时返回 false */
  function setInfo(
    id: string,
    info: { name: string; author: string; description: string; thumbnail: string | null },
  ): boolean {
    const tpl = saved.value.find((x) => x.id === id)
    if (!tpl) return false
    // 没填的署名 / 说明不落盘（空串不如不存），封面为 null 即恢复自动生成
    const next: SavedTemplate = {
      ...tpl,
      name: info.name.trim() || tpl.name,
      author: info.author.trim() || undefined,
      description: info.description.trim() || undefined,
      thumbnail: info.thumbnail ?? undefined,
      updatedAt: Date.now(),
    }
    if (overLimit(next)) return false
    saved.value = saved.value.map((x) => (x.id === id ? next : x))
    persist()
    return true
  }

  /** 复制任意模板（含内置）为新的自建模板，返回新 id；署名 / 说明 / 封面一并带走 */
  function duplicate(id: string): string | null {
    const src = all.value.find((x) => x.id === id)
    if (!src) return null
    const tpl: SavedTemplate = {
      id: uid(),
      name: t('{0} 副本', src.name),
      createdAt: Date.now(),
      author: src.author,
      description: src.description,
      thumbnail: src.thumbnail,
      layers: structuredClone(src.layers),
      assets: structuredClone(src.assets),
    }
    if (overLimit(tpl)) return null
    saved.value.unshift(tpl)
    persist()
    return tpl.id
  }

  /** 名称去重：导入 / 复制时避免列表出现两条同名模板 */
  function uniqueName(raw: string): string {
    const base = raw.trim() || t('未命名模板')
    if (!all.value.some((tpl) => tpl.name === base)) return base
    let i = 2
    while (all.value.some((tpl) => tpl.name === `${base} ${i}`)) i++
    return `${base} ${i}`
  }

  /** 从水印模板 zip 导入的模板：写入自建模板库（重新生成 id，重名自动追加序号） */
  function importTemplate(tpl: WatermarkTemplate): string | null {
    // 素材 id 全局共用一张表：导入时重映射，避免两个模板 zip 携带同一 id
    // 但内容不同时互相顶掉图片
    const idMap = new Map<string, string>()
    for (const a of tpl.assets) idMap.set(a.id, uid())
    const layers = structuredClone(tpl.layers).map((l) => {
      if (l.type === 'image') return { ...l, assetId: idMap.get(l.assetId) ?? l.assetId }
      if (l.type === 'background' && l.source === 'custom' && l.assetId) {
        return { ...l, assetId: idMap.get(l.assetId) ?? l.assetId }
      }
      return l
    })
    const assets = structuredClone(tpl.assets).map((a) => ({
      ...a,
      id: idMap.get(a.id) ?? a.id,
    }))
    const data: SavedTemplate = {
      id: uid(),
      name: uniqueName(tpl.name),
      createdAt: Date.now(),
      author: tpl.author,
      description: tpl.description,
      thumbnail: tpl.thumbnail,
      layers,
      assets,
    }
    if (overLimit(data)) return null
    saved.value.unshift(data)
    persist()
    return data.id
  }

  function remove(id: string): void {
    saved.value = saved.value.filter((tpl) => tpl.id !== id)
    persist()
  }

  async function apply(id: string): Promise<void> {
    const tpl = all.value.find((x) => x.id === id)
    if (!tpl) return
    wm.applySerialized(tpl.layers, tpl.assets)
  }

  return {
    saved,
    folders,
    builtinFolder,
    all,
    get,
    save,
    update,
    setInfo,
    duplicate,
    importTemplate,
    remove,
    apply,
    folderOf,
    inFolder,
    createFolder,
    renameFolder,
    removeFolder,
    moveToFolder,
  }
})
