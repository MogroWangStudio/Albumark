import * as fs from './fs'
import {
  TEMPLATE_PERSIST_KEYS,
  WATERMARK_LEGACY_PREFIXES,
  WATERMARK_MIGRATED_KEY,
  WATERMARK_PERSIST_PREFIX,
} from './watermarkKeys'

export interface WatermarkScopeUsage {
  /** 存储键 */
  key: string
  /** 作用域标识：`p:<项目 id>` 或临时项目标记 */
  scope: string
  /** 项目显示名（从工作目录记录里对上 id 时有值） */
  name: string | null
  /** 存储字节（键 + 值） */
  bytes: number
  layers: number
  /** 内嵌图片素材的存储字节 */
  assetBytes: number
}

export interface WatermarkUsage {
  scopes: WatermarkScopeUsage[]
  /** 项目水印配置合计（含内嵌素材） */
  scopeBytes: number
  /** 模板库合计（含内嵌素材） */
  templatesBytes: number
  templateCount: number
  /** 图片素材（data URL）合计：项目水印 + 模板库 */
  assetBytes: number
  /** 其中来自项目水印配置的素材 */
  scopeAssetBytes: number
  /** 其中来自模板库的素材 */
  templateAssetBytes: number
  /** 配置本身（图层 JSON，不含素材） */
  configBytes: number
  totalBytes: number
  /** 残留的旧版键（迁移标记 / 未迁移的分片） */
  legacyBytes: number
  /** 浏览器给出的本站存储用量与配额（不支持时为 null） */
  store: { usage: number; quota: number } | null
}

/** localStorage 以 UTF-16 存放：一个码元占 2 字节，键与值都计入配额 */
function utf16Bytes(s: string): number {
  return s.length * 2
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

function assetsBytes(list: unknown): number {
  if (!Array.isArray(list)) return 0
  let sum = 0
  for (const a of list as { dataUrl?: unknown }[]) {
    if (typeof a?.dataUrl === 'string') sum += utf16Bytes(a.dataUrl)
  }
  return sum
}

/** 单个项目水印分片：图层数与内嵌素材字节 */
function parseScope(raw: string): { layers: number; assetBytes: number } {
  try {
    const d = JSON.parse(raw) as { layers?: unknown; assets?: unknown }
    return {
      layers: Array.isArray(d.layers) ? d.layers.length : 0,
      assetBytes: assetsBytes(d.assets),
    }
  } catch {
    return { layers: 0, assetBytes: 0 }
  }
}

/** 模板库：当前版是 { templates } 对象，旧版是数组；只数模板与素材 */
function parseTemplates(raw: string): { count: number; assetBytes: number } {
  try {
    const d = JSON.parse(raw) as { templates?: unknown } | unknown[]
    const list = Array.isArray(d) ? d : Array.isArray((d as { templates?: unknown })?.templates) ? (d as { templates: unknown[] }).templates : []
    let assetBytes = 0
    for (const t of list as { assets?: unknown }[]) assetBytes += assetsBytes(t?.assets)
    return { count: list.length, assetBytes }
  } catch {
    return { count: 0, assetBytes: 0 }
  }
}

function scopeName(scope: string, names: ReadonlyMap<string, string>): string | null {
  return scope.startsWith('p:') ? (names.get(scope.slice(2)) ?? null) : null
}

export async function readStoreEstimate(): Promise<{ usage: number; quota: number } | null> {
  try {
    const est = await navigator.storage?.estimate?.()
    return est && typeof est.usage === 'number' ? { usage: est.usage, quota: est.quota ?? 0 } : null
  } catch {
    return null
  }
}

/**
 * 遍历全部工作目录，读每个项目文件夹的清单，建立「项目 id → 显示名」。
 * 水印分片只按项目 id 存键，要显示项目名只能回到磁盘上对一次。
 */
export async function collectProjectNames(dirPaths: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>()
  const queue = [...dirPaths]
  const worker = async (): Promise<void> => {
    while (queue.length) {
      const dir = queue.shift()!
      let entries: fs.DirEntry[]
      try {
        entries = await fs.readDir(dir)
      } catch {
        continue
      }
      for (const e of entries) {
        if (!e.isDir || !e.name || e.name.startsWith('.')) continue
        const m = (await fs.readJsonFile(await fs.joinPath(dir, e.name, 'albumark.json'))) as {
          id?: unknown
          name?: unknown
        } | null
        if (m && typeof m.id === 'string') {
          names.set(m.id, typeof m.name === 'string' && m.name ? m.name : e.name)
        }
      }
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()])
  return names
}

/**
 * 统计水印占用的本地存储：各项目的水印配置分片 + 模板库（两者都以内嵌
 * data URL 携带图片素材），外加残留的旧版键。只读 localStorage，不碰磁盘。
 */
export function analyzeWatermarkStorage(names: ReadonlyMap<string, string>): WatermarkUsage {
  const out: WatermarkUsage = {
    scopes: [],
    scopeBytes: 0,
    templatesBytes: 0,
    templateCount: 0,
    assetBytes: 0,
    scopeAssetBytes: 0,
    templateAssetBytes: 0,
    configBytes: 0,
    totalBytes: 0,
    legacyBytes: 0,
    store: null,
  }
  const n = window.localStorage.length
  for (let i = 0; i < n; i++) {
    const key = window.localStorage.key(i)
    if (!key) continue
    const raw = window.localStorage.getItem(key) ?? ''
    const bytes = utf16Bytes(key) + utf16Bytes(raw)
    if (key.startsWith(WATERMARK_PERSIST_PREFIX)) {
      const scope = safeDecode(key.slice(WATERMARK_PERSIST_PREFIX.length))
      const parsed = parseScope(raw)
      out.scopes.push({ key, scope, name: scopeName(scope, names), bytes, ...parsed })
      out.scopeBytes += bytes
      out.assetBytes += parsed.assetBytes
      out.scopeAssetBytes += parsed.assetBytes
      out.configBytes += bytes - parsed.assetBytes
    } else if ((TEMPLATE_PERSIST_KEYS as readonly string[]).includes(key)) {
      const parsed = parseTemplates(raw)
      out.templatesBytes += bytes
      out.templateCount += parsed.count
      out.assetBytes += parsed.assetBytes
      out.templateAssetBytes += parsed.assetBytes
      out.configBytes += bytes - parsed.assetBytes
    } else if (key === WATERMARK_MIGRATED_KEY || WATERMARK_LEGACY_PREFIXES.some((p) => key.startsWith(p))) {
      out.legacyBytes += bytes
    }
  }
  out.scopes.sort((a, b) => b.bytes - a.bytes)
  out.totalBytes = out.scopeBytes + out.templatesBytes + out.legacyBytes
  return out
}
