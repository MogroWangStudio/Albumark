import { computed, ref } from 'vue'
import { isCapacitor } from './platform'

/**
 * 视口与移动端布局状态。
 *
 * 桌面端：只看窗口宽度——≤900px 时两块面板走底部形态。
 * 移动端（Capacitor 原生壳）：看**方向**——竖屏走底部形态（没有侧边空间），
 * 横屏走侧边形态（高度紧、横向有余量）。照片列表栏的「侧边」形态只在横屏
 * 可用，竖屏选中时由布局面板提示，渲染仍回到底部。
 *
 * 这里的判断是 JS 与 CSS 的唯一来源：App.vue 给根节点挂 `.panels-bottom`，
 * 样式按类切换，不再用媒体查询——否则旋转后 JS 与 CSS 可能各判一套。
 */
export const isMobileShell = isCapacitor

const landscapeMq =
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(orientation: landscape)')
    : null
const narrowMq =
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(max-width: 900px)')
    : null

export const isLandscape = ref(landscapeMq ? landscapeMq.matches : true)
export const isNarrow = ref(narrowMq ? narrowMq.matches : false)

function sync(): void {
  if (landscapeMq) isLandscape.value = landscapeMq.matches
  if (narrowMq) isNarrow.value = narrowMq.matches
}

// 媒体查询是主信号；resize / orientationchange 兜住部分 WebView 不派发
// media query change 的情况（安卓旋转后 JS 仍停在旧方向）。
if (typeof window !== 'undefined') {
  landscapeMq?.addEventListener('change', sync)
  narrowMq?.addEventListener('change', sync)
  window.addEventListener('resize', sync, { passive: true })
  window.addEventListener('orientationchange', sync, { passive: true })
}

/** 面板走底部形态：桌面窄窗口，或移动端竖屏 */
export const bottomPanels = computed(() =>
  isMobileShell ? !isLandscape.value : isNarrow.value,
)

/** 侧边照片列表栏当前是否可用：移动端只在横屏可用 */
export const sideLibraryUsable = computed(() => !isMobileShell || isLandscape.value)

/**
 * 移动端横屏：状态栏折叠、顶栏贴顶、预览铺满左右两侧的布局形态。
 * 横屏时刘海 / 挖孔在屏幕左缘或右缘的中段，顶栏角落与照片两侧都不必为它让位，
 * 留出的那一条会读作空白——这个形态下相关元素不再叠加侧向安全区
 */
export const mobileLandscape = computed(() => isMobileShell && isLandscape.value)
