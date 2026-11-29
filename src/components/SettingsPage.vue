<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, type Component } from 'vue'
import { ArrowLeft, Check, ChevronDown, Download, Droplets, ExternalLink, Eye, Globe2, HardDrive, History, Info, LoaderCircle, Palette, Play, RefreshCw, Shuffle, Type } from 'lucide-vue-next'
import AppButton from '@/components/ui/AppButton.vue'
import SettingInfo from '@/components/ui/SettingInfo.vue'
import AppDropdown from '@/components/ui/AppDropdown.vue'
import type { DropdownItem } from '@/components/ui/AppDropdown.vue'
import AppDialog from '@/components/ui/AppDialog.vue'
import AppSegment from '@/components/ui/AppSegment.vue'
import AppSlider from '@/components/ui/AppSlider.vue'
import AppSwitch from '@/components/ui/AppSwitch.vue'
import AppWindowControls from '@/components/ui/AppWindowControls.vue'
import BootScreen from '@/components/BootScreen.vue'
import FontPickerDialog from '@/components/FontPickerDialog.vue'
import StorageReport from '@/components/StorageReport.vue'
import WatermarkStorage from '@/components/WatermarkStorage.vue'
import LogoMark from '@/components/brand/LogoMark.vue'
import LogoText from '@/components/brand/LogoText.vue'
import { LANGUAGES, useI18n } from '@/i18n'

import { pickDirectory, executableDir, appDataDir, isTauri } from '@/core/platform'
import {
  openReleasePage,
  probeSource,
  type SpeedTestResult,
  type UpdateChannel,
  type UpdateSource,
} from '@/core/updater'
import { APP_VERSION } from '@/core/version'
import { FONT_CATEGORY_LABELS, useFontsStore, type FontCategory } from '@/stores/fonts'
import {
  BOOT_DURATION_DEFAULT,
  BOOT_DURATION_MAX,
  BOOT_DURATION_MIN,
  BOOT_STYLE_CHOICES,
  PREVIEW_CUSTOM_MAX,
  PREVIEW_CUSTOM_MIN,
  PREVIEW_QUALITIES,
  PROJECT_CARD_COLUMNS_MAX,
  PROJECT_CARD_COLUMNS_MIN,
  PROJECT_CARD_HEIGHT_MAX,
  PROJECT_CARD_HEIGHT_MIN,
  PROJECT_CARD_RADIUS_MAX,
  PROJECT_CARD_RADIUS_MIN,
  PROJECT_CARD_STYLES,
  THEMES,
  UPDATE_CHANNELS,
  UPDATE_SOURCES,
  pickBootStyle,
  useSettingsStore,
  type BootStyle,
  type BootStyleChoice,
  type PreviewQuality,
  type ProjectCardStyle,
  type ThemeDef,
  type ThemeMode,
} from '@/stores/settings'
import { useWorkspaceStore } from '@/stores/workspace'
import { useUpdaterStore } from '@/stores/updater'

const emit = defineEmits<{ back: []; oobe: [] }>()

const settings = useSettingsStore()
const ws = useWorkspaceStore()
const fonts = useFontsStore()
const updater = useUpdaterStore()
const { t } = useI18n()

/* ---------- 侧边页面列表：点击左侧分组，右侧只显示该组内容 ---------- */

type SettingsSection = 'language' | 'appearance' | 'preview' | 'import' | 'data' | 'about'
const activeSection = ref<SettingsSection>('appearance')
const bodyEl = ref<HTMLElement | null>(null)
/** 切换过分组后内容才播放入场：首次打开设置页已有页面级入场，不叠加 */
const switched = ref(false)
/** 入场方向跟随导航顺序：往下的分组从下方浮入，往上的从上方 */
const secUp = ref(false)

function selectSection(id: SettingsSection, e: MouseEvent): void {
  if (activeSection.value !== id) {
    const order = navSections.value.findIndex((s) => s.id === id)
    const cur = navSections.value.findIndex((s) => s.id === activeSection.value)
    secUp.value = order < cur
    activeSection.value = id
    switched.value = true
    // 内容已换：滚动位置回到顶部，不停在上一个分组的滚动深度
    bodyEl.value?.scrollTo({ top: 0 })
  }
  // 窄屏的顶部横滑页签：把选中的页签带进可视区
  ;(e.currentTarget as HTMLElement | null)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

/** 各分组内容容器的入场动画类（样式见 .group.sec-in） */
const groupCls = computed(() => ({ 'sec-in': switched.value, up: switched.value && secUp.value }))

/** 分组沿用既有内容划分；「数据」组仅桌面有；语言固定第一位 */
const navSections = computed<{ id: SettingsSection; label: string; icon: Component }[]>(() => {
  const list: { id: SettingsSection; label: string; icon: Component }[] = [
    { id: 'language', label: t('语言'), icon: Globe2 },
    { id: 'appearance', label: t('外观'), icon: Palette },
    { id: 'preview', label: t('预览'), icon: Eye },
    { id: 'import', label: t('水印'), icon: Droplets },
  ]
  if (isTauri) list.push({ id: 'data', label: t('数据'), icon: HardDrive })
  list.push({ id: 'about', label: t('关于'), icon: Info })
  return list
})

const themeModel = computed({
  get: () => settings.theme,
  set: (v: unknown) => (settings.theme = v as ThemeMode),
})

/** 跟随系统的色卡对半分亮暗，其余直接用主题自己的配色（含文字色） */
function swatchStyle(t: ThemeDef): Record<string, string> {
  if (t.id === 'auto') {
    return {
      '--sw-bg': 'linear-gradient(115deg, #ffffff 0 50%, #101010 50% 100%)',
      '--sw-canvas': 'linear-gradient(115deg, #ececea 0 50%, #24211d 50% 100%)',
      '--sw-accent': t.swatch.accent,
      '--sw-text': t.swatch.text,
      '--sw-text2': t.swatch.text2,
    }
  }
  return {
    '--sw-bg': t.swatch.bg,
    '--sw-canvas': t.swatch.canvas,
    '--sw-accent': t.swatch.accent,
    '--sw-text': t.swatch.text,
    '--sw-text2': t.swatch.text2,
  }
}

const zoomModel = computed({
  get: () => String(settings.uiZoom),
  set: (v: unknown) => (settings.uiZoom = Number(v)),
})

const bootStyleModel = computed({
  get: () => settings.bootStyle,
  set: (v: unknown) => (settings.bootStyle = v as BootStyleChoice),
})

/** 时长以毫秒存储，滑杆按 100ms 取整并直接显示秒数 */
const bootDurationModel = computed({
  get: () => settings.bootDuration,
  set: (v: number) => (settings.bootDuration = Math.round(v / 100) * 100),
})

/* ---------- 启动动画试播 ----------
   按当前款式与时长在设置页上方播一次，不改动任何配置；
   选「随机」时每次试播都会重新抽一款，效果与下次启动一致 */
const previewing = ref(false)
const previewStyle = ref<BootStyle>('default')
const previewSeq = ref(0)
let previewTimer = 0

function previewBoot(): void {
  previewStyle.value = pickBootStyle(settings.bootStyle)
  previewSeq.value++
  previewing.value = true
  window.clearTimeout(previewTimer)
  // 与 App 启动时一致：动画总长 + 一点收尾余量后卸载，避免遮罩留下
  previewTimer = window.setTimeout(() => {
    previewing.value = false
  }, settings.bootDuration + 260)
}

onBeforeUnmount(() => window.clearTimeout(previewTimer))

const qualityModel = computed({
  get: () => settings.previewQuality,
  set: (v: unknown) => (settings.previewQuality = v as PreviewQuality),
})

const qualityValueModel = computed({
  get: () => settings.previewQualityValue,
  set: (v: number) => (settings.previewQualityValue = v),
})

const minZoomModel = computed({
  get: () => Math.round(settings.minZoom * 100),
  set: (v: number) => (settings.minZoom = Math.round(v) / 100),
})

/** 默认缩放：滑杆值即百分比，100 = 适应窗口（与预览缩放档位同一语义） */
const defaultZoomModel = computed({
  get: () => Math.round(settings.defaultZoom),
  set: (v: number) => (settings.defaultZoom = Math.round(v)),
})

/** 放大平移安全区：像素，0 = 最多贴边；数值越大，放大后可平移范围越大 */
const panMarginModel = computed({
  get: () => Math.round(settings.panMargin),
  set: (v: number) => (settings.panMargin = Math.round(v)),
})

/* ---------- 工作项目卡片：样式 / 列数 / 高度 / 圆角 ---------- */
const cardStyleModel = computed({
  get: () => settings.projectCardStyle,
  set: (v: unknown) => (settings.projectCardStyle = v as ProjectCardStyle),
})
const cardColumnsModel = computed({
  get: () => settings.projectCardColumns,
  set: (v: number) => (settings.projectCardColumns = Math.round(v)),
})
const cardHeightModel = computed({
  get: () => settings.projectCardHeight,
  set: (v: number) => (settings.projectCardHeight = Math.round(v)),
})
const cardRadiusModel = computed({
  get: () => settings.projectCardRadius,
  set: (v: number) => (settings.projectCardRadius = Math.round(v)),
})

const hasCustomFont = computed(() => !!settings.fontFamily)
const fontPickerOpen = ref(false)

function onFontFocus(): void {
  void fonts.ensureFonts()
}

/** 已选字体是否在当前清单里（不在时下拉补一个当前项，避免显示空白） */
function fontKnown(family: string): boolean {
  return fonts.fonts.some((f) => f.family === family)
}

function onFontPicked(family: string): void {
  settings.fontFamily = family
}

/* ---------- 检查更新与自动更新 ----------
   状态机在 stores/updater.ts 全局常驻：设置页是 v-if 覆盖页，切走即卸载，
   局部状态会让下载与读秒安装静默丢失。本页只负责检查入口、状态摘要与
   「查看更新…」入口，下载 / 暂停 / 安装动作收敛在 UpdateDialog 弹窗内 */
const updateState = computed(() => updater.updateState)
const updateInfo = computed(() => updater.updateInfo)

/* 更新渠道：切换后旧渠道的检查结果不再适用，复位等待重新检查 */
const channelModel = computed({
  get: () => settings.updateChannel,
  set: (v: unknown) => {
    settings.updateChannel = v as UpdateChannel
    updater.resetCheck()
  },
})

const channelDesc = computed(() =>
  settings.updateChannel === 'beta'
    ? t('同时检查 Pre-Release 测试版，可能不稳定')
    : t('仅检查正式发布的版本'),
)

/* ---------- 下载线路与测速 ---------- */

/** 测速状态：idle 未测 / testing 测速中 / ok 可用 / fail 不可用 */
type SpeedState = 'idle' | 'testing' | 'ok' | 'fail'
const speedState = ref<SpeedState>('idle')
const speedResult = ref<SpeedTestResult | null>(null)

const currentSource = computed(
  () => UPDATE_SOURCES.find((s) => s.value === settings.updateSource) ?? UPDATE_SOURCES[0],
)

/** 线路描述：有测速结论时汇报结论，否则说明当前线路在做什么 */
const sourceDesc = computed(() => {
  const r = speedResult.value
  if (speedState.value === 'testing') return t('正在测速…')
  if (!r) return t(currentSource.value.hint)
  if (!r.ok) return r.error ? t('不可用：{0}', r.error) : t('不可用')
  return t('可用 · 延迟 {0} ms · 约 {1} KB/s', r.latencyMs, r.kbps)
})

const sourceItems = computed<DropdownItem[]>(() =>
  UPDATE_SOURCES.map((s) => ({
    label: t(s.label),
    action: () => {
      if (settings.updateSource === s.value) return
      settings.updateSource = s.value as UpdateSource
      // 线路变了：旧的检查结果与测速结论都基于旧线路，一并复位
      updater.resetCheck()
      speedState.value = 'idle'
      speedResult.value = null
    },
  })),
)

let speedSeq = 0
/** 测速当前线路：探测有效性并估算速度（换线路途中发起的结果直接丢弃） */
async function runSpeedTest(): Promise<void> {
  if (speedState.value === 'testing') return
  const seq = ++speedSeq
  speedState.value = 'testing'
  speedResult.value = null
  const source = settings.updateSource
  const r = await probeSource(source)
  if (seq !== speedSeq) return
  speedResult.value = r
  speedState.value = r.ok ? 'ok' : 'fail'
}

/** 开发者 MogroWang Studio 官方网站，与项目主页同一外部打开通道 */
function openStudioSite(): void {
  void openReleasePage('https://www.mogrowangstudio.top')
}

/* ---------- 数据位置（仅桌面） ---------- */

const dataDirShown = ref('')
onMounted(async () => {
  // 先把常用字体清单同步铺上：下拉框首次打开就有内容，不必等用户聚焦才扫描
  fonts.ensureFallback()
  if (isTauri) {
    try {
      const { join } = await import('@tauri-apps/api/path')
      const base = settings.dataDir || (await executableDir()) || (await appDataDir())
      dataDirShown.value = await join(base, 'AlbumarkData')
    } catch {
      dataDirShown.value = settings.dataDir
    }
  }
})

async function changeDataDir(): Promise<void> {
  const dir = await pickDirectory(t('选择软件数据位置'))
  if (dir) {
    settings.dataDir = dir
    dataDirShown.value = dir
    void ws.init()
  }
}

/* 重新运行引导：会关闭当前项目，先经确认对话框再交给 App 执行
   （关闭项目、回到目录页、打开引导页都在那里收口） */
const oobeConfirm = ref(false)
</script>

<template>
  <div class="page">
    <header class="head material" data-tauri-drag-region>
      <AppButton variant="ghost" size="sm" @click="emit('back')"><ArrowLeft :size="14" />{{ t('返回') }}</AppButton>
      <h1>{{ t('设置') }}</h1>
      <span class="flex" />
      <!-- 全屏覆盖页自带窗控：本页盖住主顶栏，窗口操作入口由这里承接 -->
      <AppWindowControls />
    </header>

    <div class="shell">
      <!-- 侧边页面列表：与 macOS 系统设置同构的分页导航；选中语言同 AppTabs -->
      <aside class="nav" role="tablist" :aria-label="t('设置分组')">
        <button
          v-for="s in navSections"
          :key="s.id"
          class="nav-item"
          :class="{ on: activeSection === s.id }"
          role="tab"
          :aria-selected="activeSection === s.id"
          @click="selectSection(s.id, $event)"
        >
          <component :is="s.icon" :size="15" />
          <span>{{ s.label }}</span>
        </button>
      </aside>

      <div ref="bodyEl" class="body">
      <!-- 语言：固定第一位；四张语言行，选中即生效并持久化 -->
      <section v-show="activeSection === 'language'" :class="['group', groupCls]">
        <h2>{{ t('语言') }}</h2>
        <div class="lang-list" role="radiogroup" :aria-label="t('界面语言')">
          <button
            v-for="l in LANGUAGES"
            :key="l.value"
            class="lang-row"
            role="radio"
            :aria-checked="settings.locale === l.value"
            :class="{ on: settings.locale === l.value }"
            @click="settings.locale = l.value"
          >
            <span class="lang-native">{{ l.label }}</span>
            <span class="lang-hint">{{ t(l.hint) }}</span>            <Check v-if="settings.locale === l.value" :size="14" class="lang-check" />
          </button>
        </div>
        <p class="note">{{ t('切换后界面文案立即更新，重启后保持。') }}</p>
      </section>

      <section v-show="activeSection === 'appearance'" :class="['group', groupCls]">
        <h2>{{ t('外观') }}</h2>
        <div class="row col">
          <div class="text">
            <span class="label">{{ t('主题') }}</span>
          </div>
          <div class="themes" role="radiogroup" :aria-label="t('主题')">
            <button
              v-for="th in THEMES"
              :key="th.id"
              class="theme"
              :class="{ on: settings.theme === th.id }"
              role="radio"
              :aria-checked="settings.theme === th.id"
              :title="t(th.hint)"
              @click="themeModel = th.id"
            >
              <span class="swatch" :class="{ auto: th.id === 'auto' }" :style="swatchStyle(th)">
                <span class="ln" />
                <span class="ln2" />
                <span class="ph"><span class="dot" /></span>
              </span>
              <span class="t-label">{{ t(th.label) }}</span>
            </button>
          </div>
        </div>
        <div class="row col">
          <div class="text">
            <span class="label">{{ t('界面字号') }}</span>
          </div>
          <AppSegment
            v-model="zoomModel"
            :options="[
              { value: '0.9', label: t('小') },
              { value: '1', label: t('标准') },
              { value: '1.1', label: t('大') },
              { value: '1.25', label: t('特大') },
            ]"
          />
        </div>
        <div class="row col">
          <div class="text">
            <span class="label">{{ t('显示字体') }}</span>
          </div>
          <div class="font-row">
            <select
              class="select"
              :value="settings.fontFamily"
              @focus="onFontFocus"
              @pointerdown="onFontFocus"
              @change="settings.fontFamily = ($event.target as HTMLSelectElement).value"
            >
              <option value="">{{ t('系统默认') }}</option>
              <!-- 已选字体暂时不在清单里（系统扫描尚未完成 / 手输字体）：补一个当前项，
                   否则 select 匹配不到值会显示空白 -->
              <option
                v-if="settings.fontFamily && !fontKnown(settings.fontFamily)"
                :value="settings.fontFamily"
              >
                {{ t('当前字体：{0}', settings.fontFamily) }}
              </option>
              <optgroup
                v-for="g in fonts.grouped()"
                :key="g.category"
                :label="t(FONT_CATEGORY_LABELS[g.category as FontCategory])"
              >
                <option v-for="f in g.items" :key="f.family" :value="f.family">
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
          <p v-if="fonts.loading" class="note">{{ t('正在读取系统字体…') }}</p>
          <p v-else-if="fonts.denied && hasCustomFont" class="note">
            {{ t('浏览器未授权读取系统字体，列表为常用字体清单。') }}
          </p>
        </div>
        <div class="row col">
          <div class="text">
            <span class="label">{{ t('工作项目卡片') }}<SettingInfo :tip="t('缩略图卡片用项目第一张照片做背景，自左上到右下渐显；纯净卡片为旧版样式')" /></span>
          </div>
          <AppSegment
            v-model="cardStyleModel"
            :options="PROJECT_CARD_STYLES.map((s) => ({ value: s.value, label: t(s.label) }))"
          />
        </div>
        <div class="row col">
          <div class="text">
            <span class="label">{{ t('卡片列数') }}<SettingInfo :tip="t('工作项目卡片一行显示几个；列数越多，卡片越窄')" /></span>
          </div>
          <AppSlider
            v-model="cardColumnsModel"
            :min="PROJECT_CARD_COLUMNS_MIN"
            :max="PROJECT_CARD_COLUMNS_MAX"
            :step="1"
            :label="t('列数')"
            :format="(v) => t('{0} 列', v)"
            :default="4"
            @reset="settings.projectCardColumns = 4"
          />
        </div>
        <div class="row col">
          <div class="text">
            <span class="label">{{ t('卡片高度') }}</span>
          </div>
          <AppSlider
            v-model="cardHeightModel"
            :min="PROJECT_CARD_HEIGHT_MIN"
            :max="PROJECT_CARD_HEIGHT_MAX"
            :step="2"
            :label="t('高度')"
            :format="(v) => `${v} px`"
            :default="118"
            @reset="settings.projectCardHeight = 118"
          />
        </div>
        <div class="row col">
          <div class="text">
            <span class="label">{{ t('卡片圆角') }}</span>
          </div>
          <AppSlider
            v-model="cardRadiusModel"
            :min="PROJECT_CARD_RADIUS_MIN"
            :max="PROJECT_CARD_RADIUS_MAX"
            :step="1"
            :label="t('圆角')"
            :format="(v) => `${v} px`"
            :default="10"
            @reset="settings.projectCardRadius = 10"
          />
        </div>
        <div class="row">
          <div class="text">
            <span class="label">{{ t('显示文件大小') }}<SettingInfo :tip="t('在工作目录与工作项目卡片上显示占用体积；关闭后不再扫描磁盘')" /></span>
          </div>
          <AppSwitch v-model="settings.showFileSizes" />
        </div>
        <div class="row">
          <div class="text">
            <span class="label">{{ t('启动动画') }}<SettingInfo :tip="t('启动时的品牌动画，关闭后直接进入界面')" /></span>
          </div>
          <AppSwitch v-model="settings.bootEnabled" />
        </div>
        <template v-if="settings.bootEnabled">
          <div class="row col">
            <div class="text">
              <span class="label">{{ t('动画款式') }}<SettingInfo :tip="t('八款编排各不相同；「随机」会在每次启动时抽一款')" /></span>
            </div>
            <div class="styles" role="radiogroup" :aria-label="t('启动动画款式')">
              <button
                v-for="s in BOOT_STYLE_CHOICES"
                :key="s.value"
                class="style-card"
                :class="[`st-${s.value}`, { on: settings.bootStyle === s.value }]"
                role="radio"
                :aria-checked="settings.bootStyle === s.value"
                :title="t(s.hint)"
                @click="bootStyleModel = s.value"
              >
                <span class="st-thumb">
                  <Shuffle v-if="s.value === 'random'" :size="16" class="st-rand" />
                  <LogoMark v-else class="st-logo" />
                </span>
                <span class="st-text">
                  <span class="st-name">{{ t(s.label) }}</span>
                  <span class="st-hint">{{ t(s.hint) }}</span>
                </span>
              </button>
            </div>
          </div>
          <div class="row col">
            <div class="text">
              <span class="label">{{ t('动画时长') }}<SettingInfo :tip="t('整段动画的总长，随机款式同样按这个时长播放')" /></span>
            </div>
            <AppSlider
              v-model="bootDurationModel"
              :min="BOOT_DURATION_MIN"
              :max="BOOT_DURATION_MAX"
              :step="100"
              :label="t('时长')"
              :format="(v) => `${(v / 1000).toFixed(1)} ${t('秒')}`"
              :default="BOOT_DURATION_DEFAULT"
              @reset="settings.bootDuration = BOOT_DURATION_DEFAULT"
            />
          </div>
          <div class="row preview-row">
            <div class="text">
              <span class="label">{{ t('预览效果') }}<SettingInfo :tip="t('按当前款式与时长播放一次，不会改动任何设置')" /></span>
            </div>
            <AppButton size="sm" @click="previewBoot">
              <Play :size="13" />{{ previewing ? t('重新预览') : t('预览动画') }}
            </AppButton>
          </div>
        </template>
      </section>

      <section v-show="activeSection === 'preview'" :class="['group', groupCls]">
        <h2>{{ t('预览') }}</h2>
        <div class="row col">
          <div class="text">
            <span class="label">{{ t('默认缩放') }}<SettingInfo :tip="t('首次进入项目或首次渲染时的缩放大小；100% 为适应窗口，之后浏览切图保持当前缩放')" /></span>
          </div>
          <AppSlider
            v-model="defaultZoomModel"
            :min="30"
            :max="300"
            :step="5"
            :label="t('默认缩放')"
            :format="(v) => `${v}%`"
            :default="100"
            @reset="settings.defaultZoom = 100"
          />
        </div>
        <div class="row col">
          <div class="text">
            <span class="label">{{ t('最小缩放') }}<SettingInfo :tip="t('用滚轮或双指可以缩到的最小比例；双击复位回到适应窗口')" /></span>
          </div>
          <AppSlider
            v-model="minZoomModel"
            :min="30"
            :max="100"
            :step="5"
            :label="t('最小缩放')"
            :format="(v) => `${v}%`"
            :default="100"
            :title="t('双击复位')"
            @reset="settings.minZoom = 1"
          />
        </div>
        <div class="row col">
          <div class="text">
            <span class="label">{{ t('放大平移安全区') }}<SettingInfo :tip="t('放大后可平移查看的额外边距；数值越大，照片可被推得越远，0 为最多贴边')" /></span>
          </div>
          <AppSlider
            v-model="panMarginModel"
            :min="0"
            :max="200"
            :step="4"
            :label="t('安全区')"
            :format="(v) => `${v} px`"
            :default="12"
            @reset="settings.panMargin = 12"
          />
        </div>
        <div class="row col">
          <div class="text">
            <span class="label">{{ t('渲染质量') }}</span>
          </div>
          <AppSegment
            v-model="qualityModel"
            :options="PREVIEW_QUALITIES.map((q) => ({ value: q.value, label: t(q.label) }))"
            wrap
          />
          <AppSlider
            v-if="settings.previewQuality === 'custom'"
            v-model="qualityValueModel"
            :min="PREVIEW_CUSTOM_MIN"
            :max="PREVIEW_CUSTOM_MAX"
            :step="50"
            :label="t('预览精度')"
            :format="(v) => `${v} px`"
            :default="1200"
            @reset="settings.previewQualityValue = 1200"
          />
          <p class="note">
            {{ t('「自适应」按当前缩放实时决定预览分辨率：放大补细节，缩小降耗电；其余档位是固定的渲染长边（像素），越高越清晰、也越费电。导出始终使用原图全分辨率，不受此设置影响。') }}
          </p>
        </div>
      </section>

      <section v-show="activeSection === 'import'" :class="['group', groupCls]">
        <h2>{{ t('水印') }}</h2>
        <div class="row">
          <div class="text">
            <span class="label">{{ t('水印吸附') }}</span>
          </div>
          <AppSwitch v-model="settings.wmSnap" />
        </div>
        <div class="row">
          <div class="text">
            <span class="label">{{ t('EXIF 缺失提醒') }}</span>
          </div>
          <AppSwitch v-model="settings.exifNotice" />
        </div>
        <!-- 水印占用：各项目水印配置 + 模板库（含内嵌素材），进入分组才统计 -->
        <WatermarkStorage :active="activeSection === 'import'" />
      </section>

      <section v-if="isTauri" v-show="activeSection === 'data'" :class="['group', groupCls]">
        <h2>{{ t('数据') }}</h2>
        <div class="row col">
          <div class="text">
            <span class="label">{{ t('软件数据位置') }}</span>
            <p class="desc mono">{{ dataDirShown || '…' }}</p>
          </div>
          <div class="btns">
            <AppButton size="sm" @click="changeDataDir"><HardDrive :size="13" />{{ t('更改…') }}</AppButton>
            <AppButton size="sm" variant="ghost" @click="oobeConfirm = true">{{ t('重新运行引导') }}</AppButton>
          </div>
        </div>
        <!-- 存储分析：软件数据根 + 已记录工作目录里的项目，进入该分组才扫描 -->
        <StorageReport :root="dataDirShown" :active="activeSection === 'data'" />
      </section>

      <section v-show="activeSection === 'about'" :class="['group', groupCls]">
        <h2>{{ t('关于') }}</h2>
        <!-- 软件文字标识：与顶栏左上角同一品牌资产，居中展示 -->
        <div class="brand-lockup" aria-hidden="true">
          <LogoText class="brand-logo" />
        </div>
        <div class="row wrap">
          <div class="text">
            <span class="label">{{ t('版本') }}</span>
            <p class="desc">v{{ APP_VERSION }}</p>
          </div>
          <div class="btns">
            <!-- 状态摘要就地走字；下载/暂停/安装动作在更新弹窗内，这里留入口 -->
            <template v-if="updateState === 'ready' || updateState === 'installing'">
              <span class="update-hint">{{ updater.readyText }}</span>
            </template>
            <template v-else-if="updateState === 'available' && updateInfo">
              <span class="update-hint"><Check :size="13" />{{ t('新版本 v{0}', updateInfo.version) }}</span>
            </template>
            <template v-else-if="updateState === 'paused' && updateInfo">
              <span class="update-hint">{{ updater.pausedText }}</span>
            </template>
            <template v-else-if="updateState === 'downloading'">
              <span class="update-hint">{{ updater.progressText }}</span>
            </template>
            <span v-else-if="updateState === 'latest'" class="update-hint">
              <Check :size="13" />{{ t('已是最新版本') }}
            </span>
            <span v-else-if="updateState === 'error'" class="update-hint err">{{ t('检查失败，稍后再试') }}</span>
            <AppButton size="sm" :disabled="updateState === 'checking'" @click="updater.checkUpdate">
              <LoaderCircle v-if="updateState === 'checking'" :size="13" class="spin" />
              <Download v-else :size="13" />{{ t('检查更新') }}
            </AppButton>
            <!-- 全部版本：可就地更新或降级（降级在弹窗内有二次确认） -->
            <AppButton size="sm" variant="ghost" @click="updater.openVersionList">
              <History :size="13" />{{ t('版本列表…') }}
            </AppButton>
            <!-- 检查到新版本后弹窗已自动弹出；此按钮是切走页面后的重开入口 -->
            <AppButton
              v-if="updateInfo"
              size="sm"
              variant="ghost"
              @click="updater.openDialog"
            >
              {{ t('查看更新…') }}
            </AppButton>
          </div>
        </div>
        <div class="row">
          <div class="text">
            <span class="label">{{ t('更新通道') }}<SettingInfo :tip="channelDesc" /></span>
          </div>
          <AppSegment v-model="channelModel" :options="UPDATE_CHANNELS.map((c) => ({ value: c.value, label: t(c.label) }))" small />
        </div>
        <div class="row">
          <div class="text">
            <span class="label">{{ t('下载线路') }}</span>
            <p class="desc" :class="{ 'desc-ok': speedState === 'ok', 'desc-err': speedState === 'fail' }">
              {{ sourceDesc }}
            </p>
          </div>
          <div class="btns">
            <AppDropdown :items="sourceItems" align="right">
              <template #trigger>
                <span class="source-trigger">
                  {{ t(currentSource.label) }}<ChevronDown :size="12" />
                </span>
              </template>
            </AppDropdown>
            <AppButton size="sm" :disabled="speedState === 'testing'" @click="runSpeedTest">
              <LoaderCircle v-if="speedState === 'testing'" :size="13" class="spin" />
              <RefreshCw v-else :size="13" />{{ t('测速') }}
            </AppButton>
          </div>
        </div>
        <div class="row">
          <div class="text">
            <span class="label">{{ t('项目主页') }}</span>
            <p class="desc">github.com/MogroWangStudio/Albumark</p>
          </div>
          <AppButton size="sm" variant="ghost" @click="openReleasePage('https://github.com/MogroWangStudio/Albumark')">
            <ExternalLink :size="13" />{{ t('打开') }}
          </AppButton>
        </div>
        <!-- 开发者：工作室字标可点击前往官网——仿 Plainstruct 关于页：
             悬停/聚焦时字标模糊淡出，引导文字覆盖浮现 -->
        <div class="dev">
          <span class="dev-label">{{ t('开发者') }}</span>
          <a
            class="studio-link"
            href="https://www.mogrowangstudio.top"
            @click.prevent="openStudioSite"
          >
            <!-- 官方工作室字标（彩色稿），来自 MogroWang Studio 品牌资产 -->
            <img src="/brand/studio-logo.svg" alt="MogroWang Studio" class="studio-logo" />
            <span class="studio-hint">{{ t('点击前往 MogroWang Studio 官方网站') }}</span>
          </a>
        </div>
      </section>
      </div>
    </div>

    <!-- 试播层：与启动时同一个组件，按当前选择播放一次后自动卸载 -->
    <BootScreen
      v-if="previewing"
      :key="previewSeq"
      :style-id="previewStyle"
      :duration="settings.bootDuration"
      preview
    />
    <FontPickerDialog
      :open="fontPickerOpen"
      :current="settings.fontFamily"
      @close="fontPickerOpen = false"
      @select="onFontPicked"
    />
    <!-- 重新运行引导的二次确认：会关闭当前项目，进行中的修改可能丢失 -->
    <AppDialog :open="oobeConfirm" :title="t('重新运行引导？')" :width="400" @close="oobeConfirm = false">
      <p class="confirm-text">
        {{ t('将保存并关闭当前项目，回到选择软件数据位置的引导页。进行中的未保存修改可能丢失。') }}
      </p>
      <div class="confirm-btns">
        <AppButton variant="ghost" @click="oobeConfirm = false">{{ t('取消') }}</AppButton>
        <AppButton variant="danger" @click="emit('oobe')">{{ t('继续') }}</AppButton>
      </div>
    </AppDialog>
  </div>
</template>

<style scoped>
.page {
  position: absolute;
  inset: 0;
  z-index: 30;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--canvas);
}
.head {
  display: flex;
  align-items: center;
  gap: 10px;
  /* 顶部避开状态栏（安卓全面屏下页面从屏幕最顶端开始）；
     左侧让出 macOS 原生红绿灯 */
  padding: calc(10px + var(--safe-top)) calc(12px + var(--safe-right)) 10px
    calc(12px + var(--traffic-light-inset) + var(--safe-left));
  border-bottom: 1px solid var(--line);
  flex: none;
  user-select: none;
}
.head h1 {
  font-size: calc(15px * var(--ui-zoom, 1));
  font-weight: 600;
  letter-spacing: -0.01em;
}
.flex {
  flex: 1;
}
/* 左右分栏：侧边页面列表 + 当前组内容（macOS 系统设置同构） */
.shell {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: stretch;
}
.nav {
  width: 200px;
  flex: none;
  border-right: 1px solid var(--line);
  padding: 14px 10px calc(14px + var(--safe-bottom));
  display: flex;
  flex-direction: column;
  gap: 4px;
  overflow-y: auto;
  user-select: none;
}
.nav-item {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 7px 12px;
  border-radius: var(--r-m);
  border: none;
  background: none;
  text-align: left;
  font-size: calc(13px * var(--ui-zoom, 1));
  color: var(--text-2);
  cursor: pointer;
  transition:
    background var(--dur-hover) var(--ease-soft),
    color var(--dur-hover) var(--ease-soft);
}
.nav-item:hover:not(.on) {
  background: var(--hover);
  color: var(--text);
}
/* 选中语言与 AppTabs 一致：柔色底 + 主题色文字，不加新色相 */
.nav-item.on {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
}
.body {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  /* 切页时滚动条常驻，居中内容不会横向抖一下 */
  scrollbar-gutter: stable both-edges;
  padding: 20px 16px calc(28px + var(--safe-bottom));
  display: flex;
  flex-direction: column;
  gap: 14px;
  align-items: center;
}
/* 窄屏（安卓竖屏）：侧边列表折叠为顶部横滑页签 */
@media (max-width: 640px) {
  .shell {
    flex-direction: column;
  }
  .nav {
    width: 100%;
    flex-direction: row;
    align-items: center;
    gap: 6px;
    padding: 10px 12px;
    border-right: none;
    border-bottom: 1px solid var(--line);
    overflow-x: auto;
    overflow-y: hidden;
  }
  .nav-item {
    flex: none;
    padding: 6px 14px;
    border-radius: 999px;
  }
}
.group {
  width: min(640px, 100%);
  padding: 16px 18px;
  border-radius: var(--r-l);
  border: 1px solid var(--line);
  /* 实色表面：设置页是全屏页，卡片底下只有纯色背景，毛玻璃没有
     内容可“透”，blur(20px)×5 卡片却要全量采样合成——WebView2 上
     叠加入场动画就是打开设置瞬间的掉帧来源 */
  background: var(--surface-solid);
}
/* 分组切换：内容沿导航方向轻微浮入淡出（v-show 重新显示时由浏览器重放，
   不依赖 JS 过渡钩子）。页面级入场（view-page）已经播过一次，
   所以只在切换过分组后才启用 */
.group.sec-in {
  animation: sec-in 280ms var(--ease-soft);
}
@keyframes sec-in {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
}
.group.sec-in.up {
  animation-name: sec-in-up;
}
@keyframes sec-in-up {
  from {
    opacity: 0;
    transform: translateY(-8px);
  }
}
.group h2 {
  font-size: calc(12px * var(--ui-zoom, 1));
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--text-3);
  margin-bottom: 4px;
}
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 10px 0;
}
.row + .row {
  border-top: 1px solid var(--line);
}
.row.col {
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
}
/* 版本行操作多（检查 / 版本列表 / 查看更新 + 状态摘要）：窄窗允许整体换行，
   按钮组贴右，不在手机上挤出横向溢出 */
.row.wrap {
  flex-wrap: wrap;
}
.row.wrap .btns {
  flex-wrap: wrap;
  justify-content: flex-end;
}
.text {
  min-width: 0;
}
.label {
  font-size: calc(13px * var(--ui-zoom, 1));
  /* ⓘ 说明图标与标题文字居中对齐（不是按行盒基线对齐） */
  display: inline-flex;
  align-items: center;
}
/* 语言列表：整行单选，选中沿用 accent-soft + accent（与导航 / AppTabs 同一语言） */
.lang-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-top: 4px;
}
.lang-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 9px 10px;
  border-radius: var(--r-m);
  text-align: left;
  transition: background var(--dur-hover) var(--ease-soft);
}
.lang-row:hover:not(.on) {
  background: var(--hover);
}
.lang-row.on {
  background: var(--accent-soft);
}
.lang-native {
  flex: none;
  min-width: 108px;
  font-size: calc(13px * var(--ui-zoom, 1));
  color: var(--text);
}
.lang-row.on .lang-native {
  color: var(--accent);
  font-weight: 600;
}
.lang-hint {
  flex: 1;
  min-width: 0;
  font-size: calc(11.5px * var(--ui-zoom, 1));
  color: var(--text-3);
}
.lang-check {
  flex: none;
  color: var(--accent);
}
.desc {
  margin-top: 2px;
  font-size: calc(11.5px * var(--ui-zoom, 1));
  color: var(--text-3);
}
.desc.mono {
  font-family: var(--font-mono);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* 测速结论：只借语义色区分可用 / 不可用，其余保持既有 desc 层级 */
.desc.desc-ok {
  color: var(--ok);
}
.desc.desc-err {
  color: var(--danger);
}
/* 线路下拉触发器：与项目里其它下拉同构的轻量按钮外观 */
.source-trigger {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 9px;
  border-radius: var(--r-s);
  font-size: calc(12px * var(--ui-zoom, 1));
  color: var(--text-2);
  white-space: nowrap;
  transition: background var(--dur-hover) var(--ease-soft), color var(--dur-hover) var(--ease-soft);
}
.source-trigger:hover {
  background: var(--hover);
  color: var(--text);
}
.btns {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}
.font-row {
  display: flex;
  gap: 6px;
}
.font-row .select {
  flex: 1;
  min-width: 0;
  width: auto;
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
.select {
  width: 100%;
  height: var(--control-h);
  padding: 0 8px;
  border-radius: 8px;
  border: 1px solid var(--line-strong);
  background: var(--bg);
  font-size: calc(12.5px * var(--ui-zoom, 1));
  color: var(--text);
}
.select:focus-visible {
  outline: none;
  border-color: var(--accent);
}
.note {
  font-size: calc(11.5px * var(--ui-zoom, 1));
  color: var(--text-3);
}
/* 确认对话框：与工作区各确认框同一套正文与按钮排布 */
.confirm-text {
  font-size: calc(13px * var(--ui-zoom, 1));
  color: var(--text-2);
  line-height: 1.6;
}
.confirm-btns {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 16px;
}
/* ---------- 启动动画款式：缩略示意 + 名称与一句描述 ---------- */
.styles {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(176px, 1fr));
  gap: 8px;
}
.style-card {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 9px;
  min-width: 0;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: var(--bg);
  text-align: left;
  transition:
    border-color var(--dur-hover) var(--ease-soft),
    background var(--dur-hover) var(--ease-soft);
}
.style-card:hover {
  border-color: color-mix(in srgb, var(--accent) 45%, transparent);
  background: var(--surface-solid);
}
.style-card:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}
.style-card.on {
  border-color: var(--accent);
  box-shadow: inset 0 0 0 1px var(--accent);
}
.st-thumb {
  position: relative;
  flex: none;
  width: 42px;
  height: 42px;
  display: grid;
  place-items: center;
  border-radius: 7px;
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--canvas) 90%, var(--text) 10%);
  overflow: hidden;
}
.st-logo {
  width: 24px;
  height: auto;
}
.st-rand {
  color: var(--accent);
}
.st-text {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
.st-name {
  font-size: calc(12.5px * var(--ui-zoom, 1));
  line-height: 1.3;
}
.st-hint {
  font-size: calc(10.5px * var(--ui-zoom, 1));
  color: var(--text-3);
  line-height: 1.35;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.style-card.on .st-name {
  color: var(--accent);
  font-weight: 600;
}
/* 每款的缩略示意：一眼能认出的静止标记，不在这里跑动画。
   下面三处 radial-gradient 是「快门环 / 显影光晕 / 闪光斑」的图形本体，
   各自只为一个功能形状存在，不是给卡片铺氛围的渐变 */
.st-default .st-thumb::after {
  content: '';
  position: absolute;
  inset: 5px;
  border: 1px dashed color-mix(in srgb, var(--accent) 65%, transparent);
  border-radius: 50%;
}
.st-shutter .st-thumb::after {
  content: '';
  position: absolute;
  inset: 0;
  background: radial-gradient(
    circle at 50% 50%,
    transparent 0 9px,
    color-mix(in srgb, var(--bg) 76%, var(--text)) 10px
  );
}
.st-develop .st-logo {
  opacity: 0.75;
  filter: blur(1.3px);
}
.st-develop .st-thumb::after {
  content: '';
  position: absolute;
  inset: 0;
  background: radial-gradient(
    circle at 50% 55%,
    color-mix(in srgb, var(--accent) 20%, transparent),
    transparent 70%
  );
}
.st-flash .st-thumb::after {
  content: '';
  position: absolute;
  inset: 0;
  background: radial-gradient(circle at 50% 45%, rgba(255, 255, 255, 0.85), rgba(255, 255, 255, 0) 62%);
}
.st-bars .st-thumb::before,
.st-bars .st-thumb::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  height: 26%;
  background: rgba(10, 9, 8, 0.72);
}
.st-bars .st-thumb::before {
  top: 0;
}
.st-bars .st-thumb::after {
  bottom: 0;
}
.st-focus .st-thumb::after {
  content: '';
  position: absolute;
  inset: 6px;
  border: 1px solid color-mix(in srgb, var(--accent) 70%, transparent);
  border-radius: 2px;
}
.st-slide .st-logo {
  width: 20px;
  transform: translateY(-3px);
}
.st-slide .st-thumb::after {
  content: '';
  position: absolute;
  left: 50%;
  bottom: 4px;
  width: 20px;
  height: 8px;
  transform: translateX(-50%);
  background:
    linear-gradient(var(--accent), var(--accent)) 50% 100% / 12px 1.5px no-repeat,
    linear-gradient(color-mix(in srgb, var(--accent) 65%, transparent), color-mix(in srgb, var(--accent) 65%, transparent)) 50% 40% / 18px 1px no-repeat,
    linear-gradient(color-mix(in srgb, var(--accent) 35%, transparent), color-mix(in srgb, var(--accent) 35%, transparent)) 50% 0 / 14px 1px no-repeat;
}
.st-double .st-logo {
  filter: drop-shadow(4px 0 0 color-mix(in srgb, var(--accent) 45%, transparent));
}
/* ---------- 主题色卡：一小块「相纸台」示意，无渐变堆砌 ---------- */
.themes {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(92px, 1fr));
  gap: 12px;
}
.theme {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 0;
  border: none;
  background: none;
  cursor: pointer;
}
/* 主题色卡：微缩「照片条目卡」示意——文字行 + 相纸 + 强调点。
   文字行用主题自己的文字色，深色主题靠亮色线条即可辨识 */
.swatch {
  position: relative;
  display: block;
  aspect-ratio: 16 / 10;
  border-radius: 9px;
  border: 1px solid var(--line-strong);
  background: var(--sw-bg);
  overflow: hidden;
  transition: border-color var(--dur-hover) var(--ease-soft), transform var(--dur-hover) var(--ease-soft);
}
.theme:hover .swatch {
  border-color: var(--accent);
}
.swatch .ln,
.swatch .ln2 {
  position: absolute;
  left: 8%;
  height: 6%;
  border-radius: 999px;
  background: var(--sw-text);
}
.swatch .ln {
  top: 12%;
  width: 34%;
}
.swatch .ln2 {
  top: 24%;
  width: 20%;
  background: var(--sw-text2);
}
.swatch .ph {
  position: absolute;
  inset: 38% 18% 18%;
  border-radius: 3px;
  background: var(--sw-canvas);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3);
}
.swatch .dot {
  position: absolute;
  right: 7%;
  bottom: 26%;
  width: 9%;
  aspect-ratio: 1;
  border-radius: 50%;
  background: var(--sw-accent);
}
/* 跟随系统：相纸对半分亮暗 */
.swatch.auto .ph {
  background: linear-gradient(115deg, #ececea 0 50%, #24211d 50% 100%);
}
.theme.on .swatch {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-soft);
}
.t-label {
  font-size: calc(12px * var(--ui-zoom, 1));
  color: var(--text-2);
  text-align: center;
  transition: color var(--dur-hover) var(--ease-soft);
}
.theme.on .t-label {
  color: var(--accent);
  font-weight: 600;
}
.update-hint {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: calc(12px * var(--ui-zoom, 1));
  color: var(--ok);
}
.update-hint.err {
  color: var(--danger);
}
/* 软件文字标识：与顶栏同一品牌资产，居中作为关于板块的开篇 */
.brand-lockup {
  display: flex;
  justify-content: center;
  margin: 2px 0 14px;
}
.brand-logo {
  height: 22px;
  width: auto;
  display: block;
}
/* 开发者：Plainstruct 工作室标识，居中收尾，点击打开工作室网站 */
.dev {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  margin-top: 14px;
}
.dev-label {
  font-size: calc(11px * var(--ui-zoom, 1));
  color: var(--text-3);
  letter-spacing: 0.04em;
}
/* 仿 Plainstruct 关于页的工作室跳转：字标悬停/聚焦时模糊淡出，引导文字覆盖浮现 */
.studio-link {
  position: relative;
  display: inline-flex;
  align-items: center;
  padding: 6px 10px;
  border-radius: 8px;
  cursor: pointer;
}
.studio-link:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 3px;
}
.studio-logo {
  height: 14px;
  width: auto;
  max-width: min(180px, 60vw);
  object-fit: contain;
  display: block;
  transition: filter var(--dur-hover) var(--ease-soft), opacity var(--dur-hover) var(--ease-soft);
}
.studio-link:hover .studio-logo,
.studio-link:focus-visible .studio-logo {
  opacity: 0.7;
  filter: blur(3px);
}
.studio-hint {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  white-space: nowrap;
  font-size: calc(11px * var(--ui-zoom, 1));
  color: var(--text);
  opacity: 0;
  transition: opacity var(--dur-hover) var(--ease-soft);
  pointer-events: none;
}
.studio-link:hover .studio-hint,
.studio-link:focus-visible .studio-hint {
  opacity: 1;
}
.spin {
  animation: rotate 0.9s linear infinite;
}
@keyframes rotate {
  to {
    transform: rotate(360deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .spin {
    animation-duration: 1.6s;
  }
}
</style>
