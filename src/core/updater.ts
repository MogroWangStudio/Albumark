import { registerPlugin } from '@capacitor/core'
import { isCapacitor, isTauri } from './platform'
import { APP_VERSION } from './version'
import { t } from '@/i18n'

/**
 * GitHub Release 检查与自动更新：
 * - 检查：走 github.com 主站的 releases.atom 摘要源，不走 api.github.com——
 *   匿名 REST API 按 IP 限流，共享出口网络下极易 403，部分网络对 api 子域
 *   本身也不稳定；预发布按 tag 是否带「-」后缀判定，与 CI 发布规则同源；
 *   渠道分稳定（仅正式 Release）与测试（含 Pre-Release）
 * - 下载：流式拉取当前平台的 Release 产物（统一 zip，名不带版本号，带进度、
 *   可取消），解出安装包写入暂存目录，下载前清掉旧包
 * - 安装：桌面端只暂存不替换，由设置页读秒后调 installStagedUpdate 派发系统
 *   脚本，等本进程退出后替换并重启（见 src-tauri/src/relaunch.rs 与 update.rs）；
 *   安卓交给系统安装器
 */

export interface UpdateInfo {
  version: string
  url: string
  notes: string
  /** 本平台对应的 Release 产物名（null = 没有对应包体，只能去发布页手动下载） */
  asset: string | null
  /** 该产物的真实下载地址：优先用 Release 里查到的实际链接，缺失时才按模板拼 */
  assetUrl: string | null
}

const REPO = 'MogroWangStudio/Albumark'
/** 摘要源：github.com 主站提供，无 api 子域的限流问题 */
const ATOM_URL = `https://github.com/${REPO}/releases.atom`
/** Atom link href 里 tag 的路径前缀，其后即 tag 本身 */
const TAG_PATH = '/releases/tag/'
/** 产物下载前缀（tag 带 v，产物名不带） */
const DOWNLOAD_BASE = `https://github.com/${REPO}/releases/download`
const RELEASES_PAGE = `https://github.com/${REPO}/releases`
/** Release 资产清单（GitHub Releases 页面用的 HTML 片段，含每个资产的下载链接） */
const EXPANDED_ASSETS = `https://github.com/${REPO}/releases/expanded_assets`
/** 版本列表：REST 接口一次取全（含预发布与全部资产），失败再退回 atom 摘要源 */
const API_RELEASES = `https://api.github.com/repos/${REPO}/releases?per_page=100`

/**
 * gh-proxy 加速前缀：按官方用法把原始 GitHub URL 整段拼在其后
 * （https://gh-proxy.org/https://github.com/...），支持 Range 与断点续传。
 */
const PROXY_PREFIX = 'https://gh-proxy.org/'

/** 更新渠道：stable 只看正式 Release，beta 连 Pre-Release 测试版一起看 */
export type UpdateChannel = 'stable' | 'beta'

/** 更新下载线路：github 直连 / proxy 经 gh-proxy 加速 */
export type UpdateSource = 'github' | 'proxy'

/** 按线路改写 URL：代理线路在原始地址前拼代理前缀，直连原样返回 */
export function viaSource(url: string, source: UpdateSource = 'github'): string {
  return source === 'proxy' ? `${PROXY_PREFIX}${url}` : url
}

/** 解析版本号：主版本段 + 预发布标签（2.1.0-beta.1 → [2,1,0] + 'beta.1'） */
function parseVersion(v: string): { core: number[]; pre: string } {
  const clean = v.replace(/^v/, '')
  const dash = clean.indexOf('-')
  if (dash === -1) return { core: clean.split('.').map(Number), pre: '' }
  return { core: clean.slice(0, dash).split('.').map(Number), pre: clean.slice(dash + 1) }
}

/** 比较 semver：a 是否比 b 新（支持 2.1.0-beta.1 这类预发布号，规则同 semver） */
function isNewer(a: string, b: string): boolean {
  return compareVersions(a, b) > 0
}

/**
 * 版本号比较：a 比 b 新返回正数，旧返回负数，相同返回 0。
 * 主版本段按数值比；正式版比预发布新；预发布段按下方自然序规则比。
 * 导出给设置页的版本列表排序与「当前 / 更新 / 降级」判定共用。
 */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a)
  const pb = parseVersion(b)
  const len = Math.max(pa.core.length, pb.core.length)
  for (let i = 0; i < len; i++) {
    const x = pa.core[i] ?? 0
    const y = pb.core[i] ?? 0
    if (x !== y) return x > y ? 1 : -1
  }
  // 主版本段相同：正式版比预发布新
  if (!pa.pre && !pb.pre) return 0
  if (!pa.pre) return 1
  if (!pb.pre) return -1
  return comparePrerelease(pa.pre, pb.pre)
}

/** 预发布标签逐段比较（beta.10 > beta.9；缺段的一方更旧） */
function comparePrerelease(a: string, b: string): number {
  const sa = a.split('.')
  const sb = b.split('.')
  for (let i = 0; i < Math.max(sa.length, sb.length); i++) {
    const x = sa[i]
    const y = sb[i]
    if (x === undefined) return -1
    if (y === undefined) return 1
    if (x === y) continue
    const c = compareIdentifier(x, y)
    if (c !== 0) return c
  }
  return 0
}

/**
 * 单段标识符比较：段内再按「字母段 / 数字段」自然切分——本项目版本号写作
 * beta1…beta10，整段按字典序比会把 beta10 判成比 beta9 旧（'1' < '9'），
 * 于是 beta10 用户被提示「有新版本 beta9」。数字段按数值比，字母段按字典序；
 * 数字段比字母段新（semver）。
 */
function compareIdentifier(a: string, b: string): number {
  const ra = a.match(/\d+|\D+/g) ?? []
  const rb = b.match(/\d+|\D+/g) ?? []
  for (let i = 0; i < Math.max(ra.length, rb.length); i++) {
    const x = ra[i]
    const y = rb[i]
    if (x === undefined) return -1
    if (y === undefined) return 1
    if (x === y) continue
    const xNum = /^\d+$/.test(x)
    const yNum = /^\d+$/.test(y)
    if (xNum && yNum) {
      const c = compareNumeric(x, y)
      if (c !== 0) return c
      continue
    }
    if (xNum !== yNum) return xNum ? 1 : -1
    return x < y ? -1 : 1
  }
  return 0
}

/** 纯数字串比较：去前导零后先比长度再比字典序（避免 Number 精度与大数溢出） */
function compareNumeric(a: string, b: string): number {
  const x = a.replace(/^0+(?=\d)/, '')
  const y = b.replace(/^0+(?=\d)/, '')
  if (x.length !== y.length) return x.length > y.length ? 1 : -1
  if (x === y) return 0
  return x > y ? 1 : -1
}

async function fetchText(url: string): Promise<string> {
  if (isTauri) {
    const { fetch: tauriFetch } = await import('@tauri-apps/plugin-http')
    const res = await tauriFetch(url)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.text()
  }
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return await res.text()
}

interface FeedEntry {
  tag: string
  url: string
  notes: string
  publishedAt: string
}

/**
 * 解析 releases.atom：tag 从 link href 的 /releases/tag/ 后缀取（id 末段会丢
 * 特殊字符），发布说明取 content（GitHub 渲染后的 HTML）的纯文本。
 */
function parseAtom(xml: string): FeedEntry[] {
  const doc = new DOMParser().parseFromString(xml, 'text/xml')
  const out: FeedEntry[] = []
  for (const entry of Array.from(doc.getElementsByTagName('entry'))) {
    const link = Array.from(entry.getElementsByTagName('link')).find((l) =>
      (l.getAttribute('href') ?? '').includes(TAG_PATH),
    )
    const href = link?.getAttribute('href')
    if (!href) continue
    const tag = decodeURIComponent(href.slice(href.indexOf(TAG_PATH) + TAG_PATH.length))
    if (!tag) continue
    const html = entry.getElementsByTagName('content')[0]?.textContent ?? ''
    const publishedAt = entry.getElementsByTagName('updated')[0]?.textContent ?? ''
    out.push({ tag, url: href, notes: htmlToText(html), publishedAt })
  }
  return out
}

/** HTML → 纯文本：parse 成独立文档取 textContent（外部内容绝不注入页面 DOM）。
 *  块级元素后补换行——textContent 直接拼接会把列表/段落粘成一坨。
 *  标题与列表项额外补 `### ` / `- ` 标记：更新弹窗靠这两个标记分小节与条目，
 *  只补换行会让说明退化成一串没有层级的段落（摘要源兜底时走这条路径）。 */
function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  for (const li of Array.from(doc.body.querySelectorAll('li'))) {
    li.insertBefore(doc.createTextNode('- '), li.firstChild)
  }
  for (const h of Array.from(doc.body.querySelectorAll('h1,h2,h3,h4,h5,h6'))) {
    h.insertBefore(doc.createTextNode('### '), h.firstChild)
  }
  for (const el of doc.body.querySelectorAll('p,li,div,h1,h2,h3,h4,h5,h6,tr,blockquote,pre')) {
    el.after(doc.createTextNode('\n'))
  }
  return (doc.body.textContent ?? '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 3000)
}

/**
 * 按渠道查询最新版本；有新版本时返回更新信息，已是最新返回 null，异常时抛错。
 * Atom 源按发布时间倒序列出最近若干条（正式与 Pre-Release 混排，draft 不在其中）；
 * 稳定通道过滤掉带「-」后缀的预发布 tag 后取语义化最新的一个。
 */
export async function checkForUpdate(
  channel: UpdateChannel = 'stable',
  source: UpdateSource = 'github',
): Promise<UpdateInfo | null> {
  const xml = await fetchText(viaSource(ATOM_URL, source))
  const acceptPre = channel === 'beta'
  let best: { version: string; entry: FeedEntry } | null = null
  for (const entry of parseAtom(xml)) {
    const ver = entry.tag.replace(/^v/, '')
    // 预发布判定与 CI 发布规则同源：去 v 前缀后含「-」即 Pre-Release
    if (!acceptPre && ver.includes('-')) continue
    if (!isNewer(ver, APP_VERSION)) continue
    if (!best || isNewer(ver, best.version)) best = { version: ver, entry }
  }
  if (!best) return null

  // 产物以 Release 里的实际文件名与链接为准：命名规则换过几轮（旧版 exe/dmg/apk、
  // beta3 无版本号 zip、新格式带版本号 zip），硬拼文件名会在跨命名版本时 404
  const picked = await resolveAsset(best.entry.tag, best.version, source)
  return {
    version: best.version,
    url: best.entry.url || RELEASES_PAGE,
    notes: best.entry.notes,
    asset: picked?.name ?? templateAssetName(best.version),
    assetUrl: picked?.url ?? null,
  }
}

/** 当前平台标识，用于在 Release 产物名里认领对应包体 */
function platformKey(): 'windows-x64' | 'macos-arm64' | 'android' | null {
  if (isCapacitor) return 'android'
  const ua = navigator.userAgent
  if (/Windows/i.test(ua)) return 'windows-x64'
  if (/Mac/i.test(ua)) return 'macos-arm64'
  return null
}

/** 从产物名里取版本号（Albumark_2.0.0-beta4_windows-x64.zip → 2.0.0-beta4） */
function versionInName(name: string): string | null {
  const m = name.match(/\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?/)
  return m ? m[0] : null
}

/** 产物名与当前平台是否匹配（只按名字里的系统与架构关键词判断） */
function matchPlatform(name: string, key: ReturnType<typeof platformKey>): boolean {
  const n = name.toLowerCase()
  if (key === 'android') return n.includes('android') || n.endsWith('.apk')
  if (key === 'windows-x64') {
    return n.includes('windows') && (n.includes('x64') || n.includes('amd64') || n.includes('portable'))
  }
  if (key === 'macos-arm64') {
    return (n.includes('macos') || n.includes('mac-arm') || n.includes('darwin')) &&
      !n.includes('x64') // 本项目只出 arm64 macOS 包，x64 字样视为不符
  }
  return false
}

/**
 * 拉取该 tag 的资产清单并认领本平台包体：命中平台后再按「版本号一致 > zip 优先」
 * 排序。资产名里的版本号与 zip 内平台关键词是唯一判据，不依赖固定模板。
 */
async function resolveAsset(
  tag: string,
  version: string,
  source: UpdateSource,
): Promise<{ name: string; url: string } | null> {
  let list: { name: string; url: string }[]
  try {
    const html = await fetchText(viaSource(`${EXPANDED_ASSETS}/${tag}`, source))
    list = parseAssetLinks(html)
  } catch {
    return null // 清单拉取失败：交给模板兜底
  }
  return pickAsset(list, version)
}

/**
 * 在一组资产里认领本平台包体：先按平台关键词筛，再按「版本号一致 > zip 优先」
 * 排序。版本列表接口已带回资产，不必再抓 expanded_assets。
 */
function pickAsset(
  list: { name: string; url: string }[],
  version: string,
): { name: string; url: string } | null {
  const key = platformKey()
  if (!key) return null
  const hits = list.filter((a) => matchPlatform(a.name, key))
  if (!hits.length) return null
  const score = (a: { name: string }): number => {
    const n = a.name.toLowerCase()
    let s = 0
    if (versionInName(a.name) === version) s += 10 // 名字里的版本与 tag 一致最可信
    if (n.endsWith('.zip')) s += 5 // 新格式压缩包优先（内含安装包）
    else if (n.endsWith('.dmg') || n.endsWith('.apk')) s += 2 // 旧版裸装包次之
    else if (n.endsWith('.exe')) s += 1
    return s
  }
  return hits.sort((a, b) => score(b) - score(a))[0]
}

/** 资产下载只认 GitHub 的发布域：清单 HTML 若被注入第三方绝对链接
 *  （gh-proxy 代理链路会转发任意目标），更新链路不能沦为任意内容
 *  下载通道——非受信域的条目直接跳过 */
const TRUSTED_ASSET_HOSTS = new Set(['github.com', 'objects.githubusercontent.com'])

/** 从资产清单 HTML 片段里取所有资产链接（相对路径补成绝对地址） */
function parseAssetLinks(html: string): { name: string; url: string }[] {
  const out: { name: string; url: string }[] = []
  const re = /href="([^"]*\/releases\/download\/[^"]*)"/g
  let m: RegExpExecArray | null
  while ((m = re.exec(html))) {
    let href = m[1]
    try {
      href = decodeURIComponent(href)
    } catch {
      /* 非法编码原样使用 */
    }
    let parsed: URL
    try {
      parsed = new URL(href.startsWith('http') ? href : `https://github.com${href}`)
    } catch {
      continue
    }
    if (!TRUSTED_ASSET_HOSTS.has(parsed.hostname)) continue
    const name = parsed.pathname.split('/').pop() ?? ''
    if (name) out.push({ name, url: parsed.toString() })
  }
  return out
}

/** 清单不可达时的兜底命名（与 release.yml 的整理产物一致）：只用于拼 URL 提示，不做版本判断 */
function templateAssetName(version: string): string | null {
  const key = platformKey()
  if (!key) return null
  return `Albumark_${version}_${key}.zip`
}

/* ---------- 版本列表：全部 Release（含预发布），供关于页升降级 ---------- */

/** 版本列表中的一项：一个已发布版本及其元信息 */
export interface ReleaseEntry {
  version: string
  tag: string
  /** 发布页地址 */
  url: string
  notes: string
  /** 发布时间（ISO 字符串，可能为空） */
  publishedAt: string | null
  prerelease: boolean
  /** Release 上的资产（已过滤非受信域）；atom 兜底时为空，安装前再按 tag 查 */
  assets: { name: string; url: string }[]
}

interface ApiRelease {
  tag_name?: unknown
  html_url?: unknown
  body?: unknown
  published_at?: unknown
  prerelease?: unknown
  draft?: unknown
  assets?: { name?: unknown; browser_download_url?: unknown }[]
}

/** 资产条目只接受 GitHub 发布域：与下载链路共用同一份白名单 */
function trustedAsset(name: unknown, url: unknown): { name: string; url: string } | null {
  if (typeof name !== 'string' || !name || typeof url !== 'string' || !url) return null
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (!TRUSTED_ASSET_HOSTS.has(parsed.hostname)) return null
  return { name, url: parsed.toString() }
}

/** 常见 HTML 实体（Release 正文里偶有内联标签） */
const HTML_ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&nbsp;': ' ',
}

/**
 * Release 正文是 Markdown，而更新弹窗 / 版本列表按「小节标题 + 编号条目」
 * 排版（见 components/ui/ReleaseNotes.vue，外部内容绝不注入 DOM）。
 *
 * 所以这里做的是**清洗**而不是「去标记」：HTML 与图片链接去掉，但
 * `### 标题`、`- 条目`、`**加粗**`、`` `代码` `` 这些结构标记原样保留——
 * 过去把它们一并抹平，前端拿到的是一段没有结构的纯文本，更新日志于是
 * 挤成一大块、小节与条目全都看不出来。
 */
function sanitizeReleaseNotes(md: string): string {
  let s = md.replace(/\r\n?/g, '\n')
  // HTML 标签整段去掉（Release 正文里偶有 <br> / <img> / <details>）
  s = s.replace(/<[^>]+>/g, '')
  for (const [k, v] of Object.entries(HTML_ENTITIES)) s = s.split(k).join(v)
  // 图片只留替代文字；链接只留文字——弹窗里不可点，URL 只是噪音
  s = s.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
  s = s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  // GitHub 自动生成的「Full Changelog」行不是版本内容
  s = s.replace(/^\s*\*\*Full Changelog\*\*.*$/gim, '')
  // 版本行（`## [2.0.0] - 日期`）在弹窗里已有版本去向，不重复成标题
  s = s.replace(/^#{1,3}\s*\[?\d+\.\d+\.\d+[^\n]*$/gm, '')
  // 标题统一成三级：渲染层只认「这是小节」，不区分原始层级
  s = s.replace(/^#{1,6}\s*(.+)$/gm, '### $1')
  // 引用去掉标记，内容保留
  s = s.replace(/^>\s?/gm, '')
  // 列表标记归一成 `- `（`*` / `+` / `•` 与手写的 `1. ` 都算；缩进保留，
  // 续行靠缩进识别）。编号由渲染层按小节重新生成，不沿用原文的序号
  s = s.replace(/^(\s*)[-*+•]\s+/gm, '$1- ')
  s = s.replace(/^(\s*)\d{1,2}[.)]\s+/gm, '$1- ')
  // 分隔线
  s = s.replace(/^\s*(?:[-*_]\s*){3,}$/gm, '')
  s = s.replace(/\n{3,}/g, '\n\n').trim()
  // 超长说明截断在行边界上，不把一条说明切成半句
  if (s.length > 4000) {
    const cut = s.lastIndexOf('\n', 4000)
    s = `${s.slice(0, cut > 0 ? cut : 4000).trimEnd()}…`
  }
  return s
}

/** 解析 REST 版本列表：跳过草稿，只保留可识别的 tag */
function parseApiReleases(json: string): ReleaseEntry[] {
  const raw: unknown = JSON.parse(json)
  if (!Array.isArray(raw)) throw new Error('版本列表格式异常')
  const out: ReleaseEntry[] = []
  for (const item of raw as ApiRelease[]) {
    if (!item || item.draft === true) continue
    const tag = typeof item.tag_name === 'string' ? item.tag_name : ''
    const version = tag.replace(/^v/, '').trim()
    if (!version) continue
    const assets = Array.isArray(item.assets)
      ? item.assets
          .map((a) => trustedAsset(a?.name, a?.browser_download_url))
          .filter((a): a is { name: string; url: string } => !!a)
      : []
    out.push({
      version,
      tag,
      url: typeof item.html_url === 'string' ? item.html_url : `${RELEASES_PAGE}/tag/${tag}`,
      notes: typeof item.body === 'string' ? sanitizeReleaseNotes(item.body) : '',
      publishedAt: typeof item.published_at === 'string' ? item.published_at : null,
      prerelease: item.prerelease === true || version.includes('-'),
      assets,
    })
  }
  return out
}

/** 版本列表缓存：同一次会话里反复开弹窗不重复打接口（匿名 API 有速率限制） */
let releaseCache: { at: number; source: UpdateSource; list: ReleaseEntry[] } | null = null
const RELEASE_CACHE_MS = 5 * 60_000

/**
 * 列出全部发布版本（含预发布），按版本号从新到旧排序。
 * 优先走 REST（一次拿到说明、日期与资产，覆盖全部历史版本）；接口被限流 /
 * 不可达时退回 releases.atom 摘要源——它只含最近若干条，属于降级可用状态。
 */
export async function listReleases(
  source: UpdateSource = 'github',
  force = false,
): Promise<ReleaseEntry[]> {
  const now = Date.now()
  if (!force && releaseCache && releaseCache.source === source && now - releaseCache.at < RELEASE_CACHE_MS) {
    return releaseCache.list
  }
  let list: ReleaseEntry[] | null = null
  try {
    list = parseApiReleases(await fetchText(viaSource(API_RELEASES, source)))
  } catch {
    list = null
  }
  if (!list || !list.length) {
    try {
      list = parseAtom(await fetchText(viaSource(ATOM_URL, source))).map((e) => {
        const version = e.tag.replace(/^v/, '')
        return {
          version,
          tag: e.tag,
          url: e.url || RELEASES_PAGE,
          notes: e.notes,
          publishedAt: e.publishedAt || null,
          prerelease: version.includes('-'),
          assets: [],
        }
      })
    } catch {
      list = null
    }
  }
  if (!list || !list.length) throw new Error('版本列表获取失败')
  list.sort(
    (a, b) =>
      compareVersions(b.version, a.version) ||
      (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''),
  )
  releaseCache = { at: now, source, list }
  return list
}

/**
 * 把版本列表项转成下载流程需要的 UpdateInfo：资产以 Release 实际清单为准，
 * 列表接口没带资产（atom 兜底）时再按 tag 抓一次 expanded_assets。
 */
export async function releaseToUpdateInfo(
  entry: ReleaseEntry,
  source: UpdateSource = 'github',
): Promise<UpdateInfo> {
  const picked =
    pickAsset(entry.assets, entry.version) ??
    (entry.assets.length ? null : await resolveAsset(entry.tag, entry.version, source))
  return {
    version: entry.version,
    url: entry.url || RELEASES_PAGE,
    notes: entry.notes,
    asset: picked?.name ?? templateAssetName(entry.version),
    assetUrl: picked?.url ?? null,
  }
}

export async function openReleasePage(url: string): Promise<void> {
  if (isTauri) {
    const { openUrl } = await import('@tauri-apps/plugin-opener')
    await openUrl(url)
    return
  }
  window.open(url, '_blank', 'noopener')
}

/* ---------- 测速：线路有效性与速度 ---------- */

/** 测速采样目标：仓库源码归档（按 Range 只取前 1MB）；经代理与直连同一路径 */
const SPEED_TEST_URL = 'https://github.com/MogroWangStudio/Albumark/archive/refs/heads/main.tar.gz'
/** 采样上限：取这么多字节就够算速度，不必整包下完 */
const SPEED_TEST_BYTES = 1024 * 1024
/** 硬超时：超过这么长时间仍未完成按已有数据结算 */
const SPEED_TEST_TIMEOUT = 15_000

export interface SpeedTestResult {
  ok: boolean
  /** 首字节耗时（ms） */
  latencyMs: number
  /** 平均下载速度（KB/s） */
  kbps: number
  /** 本次实际采样字节数 */
  bytes: number
  error?: string
}

/**
 * 检测某条下载线路是否可用并估算速度：请求仓库归档的前 1MB，
 * 汇报首字节延迟与平均速度。失败（网络不可达 / 非 2xx）返回 ok=false，
 * 不抛错——测速是诊断手段，界面上只需要一个结论。
 */
export async function probeSource(source: UpdateSource): Promise<SpeedTestResult> {
  const url = viaSource(SPEED_TEST_URL, source)
  const ctl = new AbortController()
  const started = performance.now()
  let firstByteAt = 0
  let bytes = 0
  const timer = window.setTimeout(() => ctl.abort(), SPEED_TEST_TIMEOUT)
  try {
    const res = isTauri
      ? await import('@tauri-apps/plugin-http').then(({ fetch: tauriFetch }) =>
          tauriFetch(url, { headers: { Range: 'bytes=0-1048575' }, signal: ctl.signal }),
        )
      : await fetch(url, { headers: { Range: 'bytes=0-1048575' }, signal: ctl.signal })
    if (!res.ok) {
      return { ok: false, latencyMs: 0, kbps: 0, bytes: 0, error: `HTTP ${res.status}` }
    }
    firstByteAt = performance.now()
    const reader = res.body?.getReader()
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (!value) continue
        bytes += value.length
        // 服务端可能忽略 Range（常见）：拿够采样量就主动断开，不把整包拖下来
        if (bytes >= SPEED_TEST_BYTES) {
          ctl.abort()
          break
        }
      }
    } else {
      bytes = (await res.arrayBuffer()).byteLength
    }
    const elapsed = Math.max(1, performance.now() - (firstByteAt || started))
    return {
      ok: bytes > 0,
      latencyMs: Math.round((firstByteAt || performance.now()) - started),
      kbps: Math.round(bytes / 1024 / (elapsed / 1000)),
      bytes,
      error: bytes > 0 ? undefined : '响应为空',
    }
  } catch (err) {
    // 采样到上限后主动断开属正常路径：已拿到的字节照常结算
    if (bytes > 0) {
      const elapsed = Math.max(1, performance.now() - (firstByteAt || started))
      return {
        ok: true,
        latencyMs: Math.round((firstByteAt || performance.now()) - started),
        kbps: Math.round(bytes / 1024 / (elapsed / 1000)),
        bytes,
      }
    }
    return {
      ok: false,
      latencyMs: 0,
      kbps: 0,
      bytes: 0,
      error: err instanceof Error ? err.message : '网络不可达',
    }
  } finally {
    window.clearTimeout(timer)
  }
}

/* ---------- 自动更新：下载与安装 ---------- */

/**
 * 断点续传的下载缓冲：暂停时由调用方保留引用，恢复时原样传入
 * downloadUpdate 的 resume 参数，从已下载偏移继续（Range 请求）。
 */
export interface DownloadBuffer {
  chunks: Uint8Array[]
  loaded: number
  /** 本次包体总字节数（首个响应给出，续传时沿用） */
  total: number
}

/**
 * 流式下载到内存：
 * - content-length 可知时回报百分比，否则 null（不定进度）
 * - signal 可中途取消（AbortError）
 * - 传入 buf 时从 buf.loaded 偏移发 Range 请求续传，数据累积进 buf；
 *   服务端忽略 Range（返回 200）时清空 buf 从头下载
 * - onProgress 携带采样速度（KB/s，≥400ms 才更新一次，避免逐块抖动）
 */
async function fetchBytes(
  url: string,
  onProgress: (pct: number | null, speedKBps: number | null) => void,
  signal?: AbortSignal,
  buf?: DownloadBuffer,
): Promise<Uint8Array> {
  const headers: Record<string, string> = { Accept: 'application/octet-stream' }
  const base = buf?.loaded ?? 0
  if (base > 0) headers.Range = `bytes=${base}-`
  // 暂停恰逢下载收尾（loaded 已达 total）：无需再请求，缓冲即完整数据
  if (buf && buf.total > 0 && buf.loaded >= buf.total) {
    onProgress(100, null)
    return new Uint8Array(0)
  }
  const res = isTauri
    ? await import('@tauri-apps/plugin-http').then(({ fetch: tauriFetch }) =>
        tauriFetch(url, { headers, signal }),
      )
    : await fetch(url, { headers, signal })
  if (res.status === 404) {
    throw new Error(t('该版本暂无适配当前平台的安装包，请前往发布页手动下载'))
  }
  // Range 超出文件末尾（total 与服务端不一致等）：缓冲视为已完整
  if (res.status === 416 && buf && buf.loaded > 0) {
    onProgress(100, null)
    return new Uint8Array(0)
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  // 服务端不支持 Range（整包 200）：续传缓冲作废，从头下载
  let dropped = 0
  if (base > 0 && res.status !== 206 && buf) {
    dropped = base
    buf.chunks = []
    buf.loaded = 0
  }
  const partTotal = Number(res.headers.get('content-length') ?? 0)
  const total = base > 0 && res.status === 206 && buf ? base + partTotal : partTotal
  if (buf && total) buf.total = total
  const reader = res.body?.getReader()
  if (!reader) {
    const ab = new Uint8Array(await res.arrayBuffer())
    if (buf) {
      buf.chunks.push(ab)
      buf.loaded += ab.length
    }
    onProgress(100, null)
    return ab
  }
  const local: Uint8Array[] = []
  let loaded = 0
  let lastT = performance.now()
  let lastBytes = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (!value) continue
    local.push(value)
    if (buf) {
      buf.chunks.push(value)
      buf.loaded += value.length
    }
    loaded += value.length
    const now = performance.now()
    const dt = now - lastT
    // 进度按总字节算（含续传基量）；速度按 ≥400ms 的采样间隔算，稳定不抖
    const absLoaded = (buf ? buf.loaded : loaded) - dropped
    const pct = total ? Math.min(100, Math.round((absLoaded / total) * 100)) : null
    if (dt >= 400) {
      const speed = ((absLoaded - lastBytes) / 1024 / (dt / 1000)) | 0
      lastT = now
      lastBytes = absLoaded
      onProgress(pct, speed > 0 ? speed : null)
    } else {
      onProgress(pct, null)
    }
  }
  const doneBytes = buf ? buf.loaded : loaded
  onProgress(total ? Math.min(100, Math.round((doneBytes / total) * 100)) : 100, null)
  // 无 buf 时返回本轮合并；有 buf 时调用方改用 mergeBuffer(buf) 取全量
  const out = new Uint8Array(loaded)
  let off = 0
  for (const c of local) {
    out.set(c, off)
    off += c.length
  }
  return out
}

/** 合并续传缓冲里的全量字节（含暂停前已下载的部分） */
function mergeBuffer(buf: DownloadBuffer): Uint8Array {
  const out = new Uint8Array(buf.loaded)
  let off = 0
  for (const c of buf.chunks) {
    out.set(c, off)
    off += c.length
  }
  return out
}

function toBase64(bytes: Uint8Array): string {
  let bin = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(bin)
}

export interface DownloadResult {
  /** staged = 桌面端已暂存待装（读秒后调 installStagedUpdate）；auto = 已交给系统安装器（安卓） */
  kind: 'staged' | 'auto'
  stagedPath: string
  message: string
}

/** 清空暂存目录里的旧安装包，只留本次下载；目录尚不存在等异常忽略。 */
async function clearStale(dir: string): Promise<void> {
  const { join } = await import('@tauri-apps/api/path')
  const fs = await import('@tauri-apps/plugin-fs')
  try {
    for (const entry of await fs.readDir(dir)) {
      await fs.remove(await join(dir, entry.name)).catch(() => undefined)
    }
  } catch {
    /* 尚无目录：无需清理 */
  }
}

/**
 * 下载当前平台的更新包并暂存：
 * - Release 资产多数为 zip（Albumark_{版本}_{平台}.zip），下载完解出里面的
 *   安装包；beta2 及更早是裸 dmg / exe / apk，按 zip 魔数分流直接暂存
 * - 桌面端：写入暂存目录（Windows 为程序目录 updates/，macOS 为应用数据目录
 *   updates/），返回 stagedPath，安装动作由设置页读秒后触发
 * - 安卓：APK 写入公共 Documents/Albumark/updates/，直接交给系统安装器
 * - signal 可中途取消 / 暂停（AbortError）；传 resume 缓冲时从断点续传，
 *   完整数据 = resume 缓冲 + 本轮字节
 */
export async function downloadUpdate(
  info: UpdateInfo,
  onProgress: (pct: number | null, speedKBps: number | null) => void,
  signal?: AbortSignal,
  source: UpdateSource = 'github',
  resume?: DownloadBuffer,
): Promise<DownloadResult> {
  const asset = info.asset
  if (!asset) {
    throw new Error(t('没有适配当前平台的更新包，请前往下载页手动获取'))
  }
  // 优先用清单里查到的真实链接（命名规则换代的版本也能对上），缺失才按模板拼
  const rawUrl = info.assetUrl ?? `${DOWNLOAD_BASE}/v${info.version}/${asset}`
  const url = viaSource(rawUrl, source)
  const bytes = await fetchBytes(url, onProgress, signal, resume)
  onProgress(100, null)
  if (signal?.aborted) {
    throw new DOMException('下载已取消', 'AbortError')
  }
  // 续传时全量数据在缓冲里（暂停前的部分 + 本轮），合并后再解包
  const full = resume ? mergeBuffer(resume) : bytes

  // 安装包落盘名：产物名 / zip 内条目名只取最后一段，防止路径穿越
  const payloadName = (name: string): string => name.split(/[\\/]/).pop() || 'Albumark.bin'
  let payload: Uint8Array
  let pkgName: string
  // 产物格式有两代：新格式是 zip（内含安装包）；beta2 及更早是裸 dmg / exe / apk。
  // 按 zip 魔数分流，旧版本也能走应用内降级，而不是在解压时报错
  const isZip = full.length > 4 && full[0] === 0x50 && full[1] === 0x4b
  if (isZip) {
    let entry: [string, Uint8Array] | undefined
    try {
      const { unzipSync } = await import('fflate')
      entry = Object.entries(unzipSync(full)).find(([, data]) => data.length > 0)
    } catch {
      throw new Error(t('更新包解析失败，请重新下载或前往下载页手动获取'))
    }
    if (!entry) {
      throw new Error(t('更新包内容为空，请重新下载或前往下载页手动获取'))
    }
    payload = entry[1]
    pkgName = payloadName(entry[0])
  } else {
    payload = full
    pkgName = payloadName(asset)
    if (!/\.(exe|dmg|apk)$/i.test(pkgName)) {
      throw new Error(t('更新包格式无法识别，请前往下载页手动获取'))
    }
  }

  if (isCapacitor) {
    const { Directory, Filesystem } = await import('@capacitor/filesystem')
    const rel = `Albumark/updates/${pkgName}`
    await Filesystem.writeFile({
      path: rel,
      directory: Directory.Documents,
      data: toBase64(payload),
      recursive: true,
    })
    const updater = registerPlugin<{ openApk(o: { path: string }): Promise<void> }>('Updater')
    await updater.openApk({ path: rel })
    return { kind: 'auto', stagedPath: rel, message: t('已交给系统安装，按提示完成更新') }
  }

  const { join } = await import('@tauri-apps/api/path')
  const { writeFile, mkdir } = await import('@tauri-apps/plugin-fs')
  const { executableDir, appDataDir } = await import('./platform')

  // Windows 便携版暂存在程序目录旁；macOS 暂存在应用数据目录
  const onWindows = /Windows/i.test(navigator.userAgent)
  const base = onWindows ? await executableDir() : await appDataDir()
  if (!base) {
    throw new Error(onWindows ? t('无法定位程序目录') : t('无法定位数据目录'))
  }
  const dir = await join(base, 'updates')
  await mkdir(dir, { recursive: true }).catch(() => undefined)
  await clearStale(dir)
  const stagedPath = await join(dir, pkgName)
  await writeFile(stagedPath, payload)
  return { kind: 'staged', stagedPath, message: t('更新包已就绪') }
}

/**
 * 桌面端安装已暂存的更新：派发替换脚本（Windows 原地覆盖 exe、macOS 整体替换
 * .app）后本进程立即退出，由脚本完成替换并重启；失败抛错由调用方展示。
 */
export async function installStagedUpdate(stagedPath: string): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core')
  await invoke('prepare_and_install', { stagedPath })
}
