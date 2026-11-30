import { computed, ref, watchEffect } from 'vue'
import { defineStore } from 'pinia'
import { registerPlugin } from '@capacitor/core'
import { isCapacitor, isTauri, syncWindowBackground } from '@/core/platform'
import { createDebouncedSaver, loadJson, saveJson } from '@/core/storage'
import type { UpdateChannel, UpdateSource } from '@/core/updater'
import { detectLocale, type Locale } from '@/i18n/types'
import { currentLocale } from '@/i18n/locale'

export type ThemeMode =
  | 'auto'
  | 'dark'
  | 'light'
  | 'darkroom'
  | 'cyanotype'
  | 'infrared'
  | 'silver'
  | 'paper'
  | 'gallery'
  | 'daguerre'
  | 'chlorophyll'
/**
 * 预览渲染质量：自适应 / 五档预设 / custom（自定义档位）。
 * 自适应按当前缩放实时决定渲染分辨率：放大补精度，缩小降分辨率；
 * 自定义时 previewQualityValue 为精修长边像素，即时档与叠加层密度随之派生。
 */
export type PreviewQuality = 'adaptive' | 'ultra' | 'high' | 'balanced' | 'eco' | 'minimal' | 'custom'

/** 工作项目卡片样式：缩略图卡片（首图渐隐铺底）/ 纯净卡片（旧版） */
export type ProjectCardStyle = 'thumbnail' | 'plain'

/** 工作项目卡片可选样式（设置页分段控件与存档校验共用） */
export const PROJECT_CARD_STYLES: { value: ProjectCardStyle; label: string }[] = [
  { value: 'thumbnail', label: '缩略图卡片' },
  { value: 'plain', label: '纯净卡片' },
]

/** 卡片布局可调范围的唯一来源（设置页滑杆与存档校验共用） */
export const PROJECT_CARD_COLUMNS_MIN = 2
export const PROJECT_CARD_COLUMNS_MAX = 8
export const PROJECT_CARD_HEIGHT_MIN = 90
export const PROJECT_CARD_HEIGHT_MAX = 220
export const PROJECT_CARD_RADIUS_MIN = 0
export const PROJECT_CARD_RADIUS_MAX = 28
/** 自适应布局：每张卡片的最小宽度，窗口放得下就多排一列 */
export const PROJECT_CARD_MIN_WIDTH_MIN = 140
export const PROJECT_CARD_MIN_WIDTH_MAX = 320
export const PROJECT_CARD_MIN_WIDTH_DEFAULT = 180

/** 卡片布局方式：fixed 固定列数（列数滑杆）/ auto 自适应（按窗口宽度自动排满） */
export type ProjectCardFlow = 'fixed' | 'auto'

export const PROJECT_CARD_FLOWS: { value: ProjectCardFlow; label: string }[] = [
  { value: 'fixed', label: '固定列数' },
  { value: 'auto', label: '自适应' },
]

/* ---------- 工作区背景预设 ---------- */

/** 工作目录 / 工作项目页的背景：跟随主题 / 纯色 / 渐变 / canvas 动效 */
export type WorkspaceBgPreset = 'theme' | 'solid' | 'gradient' | 'canvas'

export const WORKSPACE_BG_PRESETS: { value: WorkspaceBgPreset; label: string; hint: string }[] = [
  { value: 'theme', label: '跟随主题', hint: '使用主题自己的页面底色' },
  { value: 'solid', label: '纯色', hint: '一种颜色铺满页面' },
  { value: 'gradient', label: '渐变', hint: '两种颜色按角度过渡' },
  { value: 'canvas', label: '动效', hint: 'canvas 绘制的动态背景' },
]

/** canvas 动效：鼠标反馈波纹 / 项目封面流动墙 / 品牌图形循环动画 */
export type WorkspaceBgEffect = 'ripple' | 'photos' | 'mark'

export const WORKSPACE_BG_EFFECTS: { value: WorkspaceBgEffect; label: string; hint: string }[] = [
  { value: 'ripple', label: '波纹', hint: '指针划过泛起涟漪，静置时自己泛起' },
  { value: 'photos', label: '照片墙', hint: '工作项目里的照片排成斜行缓慢流动' },
  { value: 'mark', label: '标志', hint: '品牌图形在随机位置勾勒浮现再淡出' },
]

/** canvas 动效帧率上限（fps）：三种动效共用，越高越顺滑也越费电 */
export const BG_FPS_MIN = 10
export const BG_FPS_MAX = 60
export const BG_FPS_DEFAULT = 30

/* ---------- 照片列表栏 ---------- */

/** 照片列表栏形态：bottom 底部横条 / side 侧边悬浮卡片（二者只能选其一） */
export type LibraryBarLayout = 'bottom' | 'side'

export const LIBRARY_BAR_LAYOUTS: { value: LibraryBarLayout; label: string; hint: string }[] = [
  { value: 'bottom', label: '底部', hint: '横排在预览下方，单行横向滚动' },
  { value: 'side', label: '侧边', hint: '悬浮卡片贴在工作区一侧，网格纵向滚动' },
]

/** 缩略图边长（px）：底部与侧边两种形态共用 */
export const LIBRARY_THUMB_MIN = 44
export const LIBRARY_THUMB_MAX = 140
export const LIBRARY_THUMB_DEFAULT = 60

/** 侧边形态的列数：决定悬浮卡片的宽度 */
export const LIBRARY_COLUMNS_MIN = 1
export const LIBRARY_COLUMNS_MAX = 6
export const LIBRARY_COLUMNS_DEFAULT = 2

/** 缩略图角标（勾选 / 入库方式 / 单独处理 / 序号 / 移除）的边长（px） */
export const LIBRARY_BADGE_MIN = 12
export const LIBRARY_BADGE_MAX = 22
export const LIBRARY_BADGE_DEFAULT = 15

/** 背景色板：取自各主题的页面底色与中性色，与主题切换不冲突 */
export const BG_COLOR_PRESETS: string[] = [
  '#000000',
  '#17120e',
  '#0d1b28',
  '#0f1012',
  '#1f2530',
  '#ebe5d7',
  '#efedea',
  '#ffffff',
]

/** 渲染质量选项：设置页与存档校验共用同一份清单 */
export const PREVIEW_QUALITIES: { value: PreviewQuality; label: string }[] = [
  { value: 'adaptive', label: '自适应' },
  { value: 'ultra', label: '极致' },
  { value: 'high', label: '高质量' },
  { value: 'balanced', label: '均衡' },
  { value: 'eco', label: '省电' },
  { value: 'minimal', label: '极省' },
  { value: 'custom', label: '自定义' },
]

/** 自定义预览精度的取值范围（精修长边像素） */
export const PREVIEW_CUSTOM_MIN = 600
export const PREVIEW_CUSTOM_MAX = 2400

/** 更新渠道选项：设置页分段控件与存档校验共用同一份清单 */
export const UPDATE_CHANNELS: { value: UpdateChannel; label: string }[] = [
  { value: 'stable', label: '稳定通道' },
  { value: 'beta', label: '测试通道' },
]

/** 更新下载线路：直连 GitHub，或经 gh-proxy 加速代理（设置页下拉菜单与存档校验共用） */
export const UPDATE_SOURCES: { value: UpdateSource; label: string; hint: string }[] = [
  { value: 'github', label: 'GitHub 直连', hint: '直接连接 github.com' },
  { value: 'proxy', label: 'GitHub 代理', hint: '经 gh-proxy.org 加速' },
]

export interface ThemeDef {
  id: ThemeMode
  label: string
  /** 一句话来历，悬停展示 */
  hint: string
  /** 解析后的明暗：画布投影、安卓状态栏等 JS 判断用 */
  mode: 'light' | 'dark'
  /** 设置页色卡：界面底 / 照片区 / 强调色 / 文字色（微缩界面示意用） */
  swatch: { bg: string; canvas: string; accent: string; text: string; text2: string }
}

/** 全部主题：auto/dark/light 之外，八款取自摄影与印相工艺 */
export const THEMES: ThemeDef[] = [
  {
    id: 'auto',
    label: '跟随系统',
    hint: '浅色 / 深色随系统切换',
    mode: 'dark',
    swatch: {
      bg: '#ffffff',
      canvas: '#141210',
      accent: '#ffa72f',
      text: 'linear-gradient(115deg, #26221e 0 50%, #f0ede8 50% 100%)',
      text2: 'linear-gradient(115deg, #9c948a 0 50%, #7a746c 50% 100%)',
    },
  },
  {
    id: 'light',
    label: '浅色',
    hint: '纯白底，照片是唯一焦点',
    mode: 'light',
    swatch: { bg: '#ffffff', canvas: '#efedea', accent: '#ffa72f', text: '#26221e', text2: '#9c948a' },
  },
  {
    id: 'dark',
    label: '深色',
    hint: '纯黑底，照片更突出',
    mode: 'dark',
    swatch: { bg: '#000000', canvas: '#161310', accent: '#ffa72f', text: '#f0ede8', text2: '#7a746c' },
  },
  {
    id: 'darkroom',
    label: '暗房',
    hint: '放大机旁的相纸台：暖黑墙面、安全灯余烬',
    mode: 'dark',
    swatch: { bg: '#17120e', canvas: '#0d0a07', accent: '#e06b3a', text: '#f1e7da', text2: '#837463' },
  },
  {
    id: 'cyanotype',
    label: '蓝晒',
    hint: '普鲁士蓝上晒出的白影',
    mode: 'dark',
    swatch: { bg: '#0d1b28', canvas: '#081420', accent: '#5fa8cc', text: '#dde9f3', text2: '#5e7c93' },
  },
  {
    id: 'infrared',
    label: '红外',
    hint: '红外胶片的品红幻影',
    mode: 'dark',
    swatch: { bg: '#180d12', canvas: '#120a0e', accent: '#d0608a', text: '#f2e6ec', text2: '#826876' },
  },
  {
    id: 'silver',
    label: '银盐',
    hint: '硒调银盐相纸的冷黑与灰紫',
    mode: 'dark',
    swatch: { bg: '#0f1012', canvas: '#0a0b0d', accent: '#a583a0', text: '#eceaf0', text2: '#767482' },
  },
  {
    id: 'paper',
    label: '纸墨',
    hint: '宣纸、墨字、一枚朱砂印',
    mode: 'light',
    swatch: { bg: '#f5f0e6', canvas: '#ebe5d7', accent: '#c2412a', text: '#2e281f', text2: '#a3977f' },
  },
  {
    id: 'gallery',
    label: '画廊',
    hint: '展墙、卡纸与黄铜牌',
    mode: 'light',
    swatch: { bg: '#efebe3', canvas: '#e5e0d5', accent: '#86641f', text: '#221d15', text2: '#9a9080' },
  },
  {
    id: 'daguerre',
    label: '银版',
    hint: '达盖尔银版：冷银灰上一点钴蓝',
    mode: 'light',
    swatch: { bg: '#f1f2f4', canvas: '#e7e9ec', accent: '#4a6fa5', text: '#1f2530', text2: '#8f9aab' },
  },
  {
    id: 'chlorophyll',
    label: '叶绿素',
    hint: '叶片上晒出的绿影',
    mode: 'light',
    swatch: { bg: '#f0f1e6', canvas: '#e5e8d6', accent: '#5d7a3a', text: '#27301c', text2: '#96a07e' },
  },
]

/** 启动动画款式：勾勒（默认三段式）/ 快门 / 显影 / 闪光 / 遮幅 / 对焦 / 推移 / 叠影 */
export type BootStyle =
  | 'default'
  | 'shutter'
  | 'develop'
  | 'flash'
  | 'bars'
  | 'focus'
  | 'slide'
  | 'double'

/** 启动动画选择：具体款式，或每次启动随机抽一款 */
export type BootStyleChoice = BootStyle | 'random'

const BOOT_STYLES: { value: BootStyle; label: string; hint: string }[] = [
  { value: 'default', label: '勾勒', hint: '线条勾勒，颜色填入' },
  { value: 'shutter', label: '快门', hint: '黑幕收开，露出界面' },
  { value: 'develop', label: '显影', hint: '影像在药水中浮现' },
  { value: 'flash', label: '闪光', hint: '快门灯一闪而过' },
  { value: 'bars', label: '遮幅', hint: '上下黑边退开' },
  { value: 'focus', label: '对焦', hint: '取景框收拢合焦' },
  { value: 'slide', label: '推移', hint: '整幅画面上移' },
  { value: 'double', label: '叠影', hint: '两重影像叠合' },
]

/** 款式选项（含随机）：设置页的卡片列表与随机抽样共用同一份清单 */
export const BOOT_STYLE_CHOICES: { value: BootStyleChoice; label: string; hint: string }[] = [
  ...BOOT_STYLES,
  { value: 'random', label: '随机', hint: '每次启动随机一款' },
]

/** 启动动画时长（毫秒）：所有款式的时间轴按这个总长等比缩放 */
export const BOOT_DURATION_MIN = 800
export const BOOT_DURATION_MAX = 3000
export const BOOT_DURATION_DEFAULT = 1500

/** 把设置里的选择解析成实际款式：随机时在这里抽一次 */
export function pickBootStyle(choice: BootStyleChoice): BootStyle {
  if (choice !== 'random') return choice
  const pool = BOOT_STYLES
  return pool[Math.floor(Math.random() * pool.length)].value
}

interface AppSettings {
  /** 界面语言：首次按系统语言选择，可在设置里随时切换 */
  locale: Locale
  /** 外观主题：auto 跟随系统 */
  theme: ThemeMode
  /** 界面显示字体：字体族名；空 = 系统默认栈 */
  fontFamily: string
  /** 界面字号缩放：0.9 小 / 1 标准 / 1.1 大 / 1.25 特大 */
  uiZoom: number
  /** 启动动画：关闭后直接进入主界面 */
  bootEnabled: boolean
  /** 启动动画款式（random = 每次启动随机） */
  bootStyle: BootStyleChoice
  /** 启动动画总时长（毫秒） */
  bootDuration: number
  /** 导入时提醒缺少 EXIF 元数据 */
  exifNotice: boolean
  /** 最小缩放：滚轮 / 双指能缩到的最小比例（1 = 适应窗口，可小于 1 缩得更小） */
  minZoom: number
  /**
   * 默认缩放：首次进入项目或首次渲染时的缩放大小，100 = 适应窗口（与缩放
   * 档位同一语义），30–300。只决定打开项目时停在哪一档，浏览切图保持当前
   * 缩放；不参与最小缩放的计算，也不被最小缩放钳制（之后一旦缩放才受下限约束）。
   */
  defaultZoom: number
  /**
   * 平移安全区（像素）：任何缩放下都可平移的额外边距。
   * 0 = 最多平移到贴边；数值越大，照片可以被推得越远（可越过视口边缘）。
   */
  panMargin: number
  /**
   * 照片列表栏形态：bottom 底部横条 / side 侧边悬浮卡片。
   * 窄屏（≤900px）没有侧边空间，一律按底部渲染。
   */
  libraryBar: LibraryBarLayout
  /** 照片列表栏缩略图边长（px），底部与侧边共用 */
  libraryThumbSize: number
  /** 侧边照片列表栏的列数（仅 libraryBar = side 时生效） */
  libraryColumns: number
  /** 缩略图按照片原始画幅完整显示（格子不变，不裁成方形） */
  libraryNativeRatio: boolean
  /** 在缩略图角上标注画幅比（如 3:2） */
  libraryRatioLabel: boolean
  /** 缩略图角标（状态图标）的边长（px） */
  libraryBadgeSize: number
  /** 工作目录 / 工作项目是否显示占用体积（关闭后不扫描磁盘） */
  showFileSizes: boolean
  /** 工作项目卡片样式：thumbnail 缩略图卡片 / plain 纯净卡片（旧版） */
  projectCardStyle: ProjectCardStyle
  /** 工作项目卡片列数 2–8（直接决定卡片宽度） */
  projectCardColumns: number
  /** 工作项目卡片高度（px） */
  projectCardHeight: number
  /** 工作项目卡片圆角（px） */
  projectCardRadius: number
  /** 工作项目卡片布局：fixed 固定列数 / auto 自适应（按窗口宽度自动排满） */
  projectCardFlow: ProjectCardFlow
  /** 自适应布局下每张卡片的最小宽度（px），决定一行能放几张 */
  projectCardMinWidth: number
  /** 工作目录 / 工作项目页的背景预设 */
  bgPreset: WorkspaceBgPreset
  /** 纯色背景的颜色（bgPreset = solid） */
  bgSolidColor: string
  /** 渐变背景的起止色与角度（bgPreset = gradient） */
  bgGradientFrom: string
  bgGradientTo: string
  bgGradientAngle: number
  /** canvas 动效款式与不透明度（bgPreset = canvas） */
  bgCanvasEffect: WorkspaceBgEffect
  bgCanvasOpacity: number
  /** canvas 动效帧率上限（fps）：三种动效共用 */
  bgCanvasFps: number
  /** 预览渲染质量：预设档位或 custom（配合 previewQualityValue 无极调整） */
  previewQuality: PreviewQuality
  /** 自定义预览精度：精修长边像素（仅 previewQuality = 'custom' 时生效） */
  previewQualityValue: number
  /** 水印拖动吸附与参考线 */
  wmSnap: boolean
  /** 更新渠道：stable 只看正式 Release，beta 连 Pre-Release 一起看 */
  updateChannel: UpdateChannel
  /** 更新下载线路：github 直连 / proxy 经 gh-proxy 加速 */
  updateSource: UpdateSource
  /** 软件数据目录（桌面端 OOBE 设置；空 = 便携版 exe 根目录） */
  dataDir: string
  /** 首次启动引导已完成 */
  oobeDone: boolean
}

const PERSIST_KEY = 'albumark.settings.v1'
const DEFAULTS: AppSettings = {
  locale: detectLocale(),
  theme: 'auto',
  fontFamily: '',
  uiZoom: 1,
  bootEnabled: true,
  bootStyle: 'default',
  bootDuration: BOOT_DURATION_DEFAULT,
  exifNotice: true,
  minZoom: 1,
  defaultZoom: 100,
  panMargin: 12,
  showFileSizes: true,
  projectCardStyle: 'thumbnail',
  projectCardColumns: 4,
  projectCardHeight: 118,
  projectCardRadius: 10,
  projectCardFlow: 'fixed',
  projectCardMinWidth: PROJECT_CARD_MIN_WIDTH_DEFAULT,
  bgPreset: 'theme',
  bgSolidColor: '#17120e',
  bgGradientFrom: '#0b0b0c',
  bgGradientTo: '#241a12',
  bgGradientAngle: 135,
  bgCanvasEffect: 'ripple',
  bgCanvasOpacity: 45,
  bgCanvasFps: BG_FPS_DEFAULT,
  libraryBar: 'bottom',
  libraryThumbSize: LIBRARY_THUMB_DEFAULT,
  libraryColumns: LIBRARY_COLUMNS_DEFAULT,
  libraryNativeRatio: false,
  libraryRatioLabel: false,
  libraryBadgeSize: LIBRARY_BADGE_DEFAULT,
  previewQuality: 'high',
  previewQualityValue: 1200,
  wmSnap: true,
  updateChannel: 'stable',
  updateSource: 'github',
  dataDir: '',
  // 非桌面端没有本地数据目录概念，直接跳过引导
  oobeDone: !isTauri,
}

function load(): AppSettings {
  const parsed = loadJson<Partial<AppSettings>>(PERSIST_KEY, {})
  const data = { ...DEFAULTS, ...parsed }
  // 语言：未知值（旧存档 / 手改）回落到系统语言
  if (!['zh-CN', 'en', 'ja', 'ko'].includes(data.locale)) data.locale = DEFAULTS.locale
  // 默认缩放夹回档位
  const dz = Number(data.defaultZoom)
  data.defaultZoom = Number.isFinite(dz) ? Math.min(300, Math.max(30, Math.round(dz / 5) * 5)) : 100
  // 最小缩放夹回 30%–100%，按 5% 取整；非法值回到适应窗口
  const mz = Number(data.minZoom)
  data.minZoom = Number.isFinite(mz) ? Math.min(1, Math.max(0.3, Math.round(mz * 20) / 20)) : 1
  const pm = Number(data.panMargin)
  data.panMargin = Number.isFinite(pm) ? Math.min(200, Math.max(0, Math.round(pm))) : 12
  // 数值设置夹回范围并取整：非法值回落到默认
  const intIn = (v: unknown, min: number, max: number, fallback: number): number => {
    const n = Number(v)
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback
  }
  // 照片列表栏：未知形态回落到底部，缩略图与列数夹回范围并取整
  if (!LIBRARY_BAR_LAYOUTS.some((l) => l.value === data.libraryBar)) {
    data.libraryBar = DEFAULTS.libraryBar
  }
  data.libraryThumbSize = Math.min(
    LIBRARY_THUMB_MAX,
    Math.max(LIBRARY_THUMB_MIN, Math.round(Number(data.libraryThumbSize) || LIBRARY_THUMB_DEFAULT)),
  )
  data.libraryColumns = Math.min(
    LIBRARY_COLUMNS_MAX,
    Math.max(LIBRARY_COLUMNS_MIN, Math.round(Number(data.libraryColumns) || LIBRARY_COLUMNS_DEFAULT)),
  )
  data.libraryNativeRatio = data.libraryNativeRatio === true
  data.libraryRatioLabel = data.libraryRatioLabel === true
  data.libraryBadgeSize = intIn(
    data.libraryBadgeSize,
    LIBRARY_BADGE_MIN,
    LIBRARY_BADGE_MAX,
    DEFAULTS.libraryBadgeSize,
  )
  // 工作项目卡片：未知样式回落到缩略图卡片，数值夹回范围并取整
  if (!PROJECT_CARD_STYLES.some((s) => s.value === data.projectCardStyle)) {
    data.projectCardStyle = DEFAULTS.projectCardStyle
  }
  data.projectCardColumns = intIn(
    data.projectCardColumns,
    PROJECT_CARD_COLUMNS_MIN,
    PROJECT_CARD_COLUMNS_MAX,
    DEFAULTS.projectCardColumns,
  )
  data.projectCardHeight = intIn(
    data.projectCardHeight,
    PROJECT_CARD_HEIGHT_MIN,
    PROJECT_CARD_HEIGHT_MAX,
    DEFAULTS.projectCardHeight,
  )
  data.projectCardRadius = intIn(
    data.projectCardRadius,
    PROJECT_CARD_RADIUS_MIN,
    PROJECT_CARD_RADIUS_MAX,
    DEFAULTS.projectCardRadius,
  )
  data.projectCardMinWidth = intIn(
    data.projectCardMinWidth,
    PROJECT_CARD_MIN_WIDTH_MIN,
    PROJECT_CARD_MIN_WIDTH_MAX,
    DEFAULTS.projectCardMinWidth,
  )
  if (!PROJECT_CARD_FLOWS.some((f) => f.value === data.projectCardFlow)) {
    data.projectCardFlow = DEFAULTS.projectCardFlow
  }
  // 工作区背景：未知预设 / 动效回落到默认；颜色只接受 #rrggbb，角度夹到 0–359
  if (!WORKSPACE_BG_PRESETS.some((p) => p.value === data.bgPreset)) data.bgPreset = DEFAULTS.bgPreset
  if (!WORKSPACE_BG_EFFECTS.some((e) => e.value === data.bgCanvasEffect)) {
    data.bgCanvasEffect = DEFAULTS.bgCanvasEffect
  }
  const hex = (v: unknown, fallback: string): string =>
    typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : fallback
  data.bgSolidColor = hex(data.bgSolidColor, DEFAULTS.bgSolidColor)
  data.bgGradientFrom = hex(data.bgGradientFrom, DEFAULTS.bgGradientFrom)
  data.bgGradientTo = hex(data.bgGradientTo, DEFAULTS.bgGradientTo)
  data.bgGradientAngle = ((intIn(data.bgGradientAngle, 0, 359, DEFAULTS.bgGradientAngle)) % 360 + 360) % 360
  data.bgCanvasOpacity = intIn(data.bgCanvasOpacity, 0, 100, DEFAULTS.bgCanvasOpacity)
  data.bgCanvasFps = intIn(data.bgCanvasFps, BG_FPS_MIN, BG_FPS_MAX, DEFAULTS.bgCanvasFps)
  data.showFileSizes = data.showFileSizes !== false
  // 旧版本 / 手改存档的容错：款式必须存在，时长夹回档位并取整到 100ms
  if (!BOOT_STYLE_CHOICES.some((s) => s.value === data.bootStyle)) data.bootStyle = DEFAULTS.bootStyle
  const dur = Number(data.bootDuration)
  data.bootDuration = Number.isFinite(dur)
    ? Math.min(BOOT_DURATION_MAX, Math.max(BOOT_DURATION_MIN, Math.round(dur / 100) * 100))
    : BOOT_DURATION_DEFAULT
  // 渲染质量同理：未知档位回落到默认，自定义精度夹回范围并取整到 50px
  if (!PREVIEW_QUALITIES.some((q) => q.value === data.previewQuality)) {
    data.previewQuality = DEFAULTS.previewQuality
  }
  const pq = Number(data.previewQualityValue)
  data.previewQualityValue = Number.isFinite(pq)
    ? Math.min(PREVIEW_CUSTOM_MAX, Math.max(PREVIEW_CUSTOM_MIN, Math.round(pq / 50) * 50))
    : DEFAULTS.previewQualityValue
  // 更新渠道：未知值回落稳定通道
  if (!UPDATE_CHANNELS.some((c) => c.value === data.updateChannel)) {
    data.updateChannel = DEFAULTS.updateChannel
  }
  // 下载线路：未知值回落直连
  if (!UPDATE_SOURCES.some((s) => s.value === data.updateSource)) {
    data.updateSource = DEFAULTS.updateSource
  }
  return data
}

/** Capacitor 8 内置 SystemBars 插件（仅安卓），用于让状态栏图标随主题切换。 */
interface SystemBarsPlugin {
  setStyle(opts: { style: string; bar?: string }): Promise<void>
}
const SystemBars = registerPlugin<SystemBarsPlugin>('SystemBars')

export const useSettingsStore = defineStore('settings', () => {
  const initial = load()
  // 界面语言放在 i18n 的共享 ref：core 层（原生对话框标题等）也能读，
  // 不经过 Pinia，避免 settings、platform、i18n 三者的循环依赖
  const locale = currentLocale
  locale.value = initial.locale
  const theme = ref<ThemeMode>(initial.theme)
  const fontFamily = ref(initial.fontFamily)
  const uiZoom = ref(initial.uiZoom)
  const bootEnabled = ref(initial.bootEnabled)
  const bootStyle = ref<BootStyleChoice>(initial.bootStyle)
  const bootDuration = ref(initial.bootDuration)
  const exifNotice = ref(initial.exifNotice)
  const minZoom = ref(initial.minZoom)
  const defaultZoom = ref(initial.defaultZoom)
  const panMargin = ref(initial.panMargin)
  const showFileSizes = ref(initial.showFileSizes)
  const projectCardStyle = ref<ProjectCardStyle>(initial.projectCardStyle)
  const projectCardColumns = ref(initial.projectCardColumns)
  const projectCardHeight = ref(initial.projectCardHeight)
  const projectCardRadius = ref(initial.projectCardRadius)
  const projectCardFlow = ref<ProjectCardFlow>(initial.projectCardFlow)
  const projectCardMinWidth = ref(initial.projectCardMinWidth)
  const bgPreset = ref<WorkspaceBgPreset>(initial.bgPreset)
  const bgSolidColor = ref(initial.bgSolidColor)
  const bgGradientFrom = ref(initial.bgGradientFrom)
  const bgGradientTo = ref(initial.bgGradientTo)
  const bgGradientAngle = ref(initial.bgGradientAngle)
  const bgCanvasEffect = ref<WorkspaceBgEffect>(initial.bgCanvasEffect)
  const bgCanvasOpacity = ref(initial.bgCanvasOpacity)
  const bgCanvasFps = ref(initial.bgCanvasFps)
  const libraryBar = ref<LibraryBarLayout>(initial.libraryBar)
  const libraryThumbSize = ref(initial.libraryThumbSize)
  const libraryColumns = ref(initial.libraryColumns)
  const libraryNativeRatio = ref(initial.libraryNativeRatio)
  const libraryRatioLabel = ref(initial.libraryRatioLabel)
  const libraryBadgeSize = ref(initial.libraryBadgeSize)
  const previewQuality = ref<PreviewQuality>(initial.previewQuality)
  const previewQualityValue = ref(initial.previewQualityValue)
  const wmSnap = ref(initial.wmSnap)
  const updateChannel = ref<UpdateChannel>(initial.updateChannel)
  const updateSource = ref<UpdateSource>(initial.updateSource)
  const dataDir = ref(initial.dataDir)
  const oobeDone = ref(initial.oobeDone)

  const systemDark = window.matchMedia('(prefers-color-scheme: dark)')

  /**
   * 要落盘的全部设置。persist 在防抖定时器里执行，那时早已脱离 effect 的
   * 追踪上下文——它读到的字段不会成为任何依赖。下面的 watchEffect 必须同步
   * 读一次这个 computed：否则只有 locale / theme / fontFamily / uiZoom
   * （被 applyXxx 同步读取的那四个）变化才会触发保存，其余设置改了不落盘。
   */
  const persisted = computed(() => ({
    locale: locale.value,
    theme: theme.value,
    fontFamily: fontFamily.value,
    uiZoom: uiZoom.value,
    bootEnabled: bootEnabled.value,
    bootStyle: bootStyle.value,
    bootDuration: bootDuration.value,
    exifNotice: exifNotice.value,
    minZoom: minZoom.value,
    defaultZoom: defaultZoom.value,
    panMargin: panMargin.value,
    showFileSizes: showFileSizes.value,
    projectCardStyle: projectCardStyle.value,
    projectCardColumns: projectCardColumns.value,
    projectCardHeight: projectCardHeight.value,
    projectCardRadius: projectCardRadius.value,
    projectCardFlow: projectCardFlow.value,
    projectCardMinWidth: projectCardMinWidth.value,
    bgPreset: bgPreset.value,
    bgSolidColor: bgSolidColor.value,
    bgGradientFrom: bgGradientFrom.value,
    bgGradientTo: bgGradientTo.value,
    bgGradientAngle: bgGradientAngle.value,
    bgCanvasEffect: bgCanvasEffect.value,
    bgCanvasOpacity: bgCanvasOpacity.value,
    bgCanvasFps: bgCanvasFps.value,
    libraryBar: libraryBar.value,
    libraryThumbSize: libraryThumbSize.value,
    libraryColumns: libraryColumns.value,
    libraryNativeRatio: libraryNativeRatio.value,
    libraryRatioLabel: libraryRatioLabel.value,
    libraryBadgeSize: libraryBadgeSize.value,
    previewQuality: previewQuality.value,
    previewQualityValue: previewQualityValue.value,
    wmSnap: wmSnap.value,
    updateChannel: updateChannel.value,
    updateSource: updateSource.value,
    dataDir: dataDir.value,
    oobeDone: oobeDone.value,
  }))

  function persist(): void {
    saveJson(PERSIST_KEY, persisted.value)
  }

  /** auto 跟随系统解析出的明暗；个性主题取注册表里的固定 mode */
  function resolveMode(): 'light' | 'dark' {
    if (theme.value === 'auto') return systemDark.matches ? 'dark' : 'light'
    return THEMES.find((t) => t.id === theme.value)?.mode ?? 'dark'
  }

  function applyTheme(): void {
    const eff = theme.value === 'auto' ? (systemDark.matches ? 'dark' : 'light') : theme.value
    document.documentElement.dataset.theme = eff
    document.documentElement.dataset.mode = resolveMode()
    // 原生窗口/WebView 背景跟随主题：缩放窗口、切主题时边缘不再露出白底
    syncWindowBackground(getComputedStyle(document.documentElement).getPropertyValue('--bg').trim())
  }

  /** 界面语言：同步 <html lang>（排版断行 / 字体回退 / 无障碍朗读都依赖它） */
  function applyLocale(): void {
    document.documentElement.lang = locale.value
  }

  /** 自定义显示字体：写覆盖 --font，引用默认栈作后备；空值恢复默认 */
  function applyFont(): void {
    const family = fontFamily.value.trim()
    const rootStyle = document.documentElement.style
    if (family) rootStyle.setProperty('--font', `"${family}", var(--font-fallback)`)
    else rootStyle.removeProperty('--font')
  }

  /** 界面字号缩放：全局 font-size 与控件高度都乘这个系数（见 --ui-zoom） */
  function applyZoom(): void {
    document.documentElement.style.setProperty('--ui-zoom', String(uiZoom.value))
  }

  async function syncSystemBars(): Promise<void> {
    if (!isCapacitor) return
    // auto 交给系统原生跟随；手动主题按解析出的明暗设图标色
    const style = theme.value === 'auto' ? 'DEFAULT' : resolveMode() === 'dark' ? 'DARK' : 'LIGHT'
    try {
      await SystemBars.setStyle({ style })
    } catch {
      /* 非安卓环境无此插件实现 */
    }
  }

  /* persist 走防抖：拖滑杆（时长 / 质量值 / 字号）等连续变更曾每帧同步
     JSON.stringify + 写 localStorage（主线程阻塞 I/O），合并为静默 300ms
     一次；beforeunload flush 保证退出前落盘 */
  const persistSaver = createDebouncedSaver(persist, 300)
  window.addEventListener('beforeunload', () => {
    persistSaver.flush()
  })

  watchEffect(() => {
    applyLocale()
    applyTheme()
    applyFont()
    applyZoom()
    // 建立对全部待落盘字段的依赖（见 persisted 的说明）
    void persisted.value
    persistSaver.schedule()
    void syncSystemBars()
  })

  systemDark.addEventListener('change', () => {
    if (theme.value === 'auto') applyTheme()
  })

  return {
    locale,
    theme,
    fontFamily,
    uiZoom,
    bootEnabled,
    bootStyle,
    bootDuration,
    exifNotice,
    minZoom,
    defaultZoom,
    panMargin,
    showFileSizes,
    projectCardStyle,
    projectCardColumns,
    projectCardHeight,
    projectCardRadius,
    projectCardFlow,
    projectCardMinWidth,
    bgPreset,
    bgSolidColor,
    bgGradientFrom,
    bgGradientTo,
    bgGradientAngle,
    bgCanvasEffect,
    bgCanvasOpacity,
    bgCanvasFps,
    libraryBar,
    libraryThumbSize,
    libraryColumns,
    libraryNativeRatio,
    libraryRatioLabel,
    libraryBadgeSize,
    previewQuality,
    previewQualityValue,
    wmSnap,
    updateChannel,
    updateSource,
    dataDir,
    oobeDone,
  }
})
