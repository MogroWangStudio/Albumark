/**
 * 安卓系统栏：Capacitor 8 内置的 SystemBars 插件（只有安卓有原生实现，
 * 浏览器里注册到的 web 实现是空操作）。
 *
 * 这里只管**图标明暗**跟随界面主题。状态栏的显隐由原生层接管
 * （MainActivity.applyImmersiveBars）：横屏收起成游戏式全屏、下滑唤出的是
 * 临时浮层（不挤压页面）、竖屏恢复常驻。
 *
 * 过去显隐由这里按 isLandscape 下发，问题出在时序：旋转时 Activity 不重建，
 * 原生窗口已经按新方向布局，而 show/hide 要过一趟 WebView 桥才到——那一拍
 * 里页面先按「状态栏还在」排版，随后才被收起；从顶边下滑唤出时又走的是
 * 插件默认行为（常驻展开 + 重新布局），页面尺寸因此跳一下。显隐与方向
 * 同属窗口层，交给原生在 onConfigurationChanged 里同帧处理最稳。
 */

import { registerPlugin } from '@capacitor/core'
import { isCapacitor } from './platform'

export type SystemBarsStyle = 'DEFAULT' | 'DARK' | 'LIGHT'

interface SystemBarsPlugin {
  setStyle(opts: { style: string; bar?: string }): Promise<void>
}

const SystemBars = registerPlugin<SystemBarsPlugin>('SystemBars')

let lastStyle: SystemBarsStyle = 'DEFAULT'
/** 最近一次下发的主题：没变就不再过桥（设置项的 watchEffect 很频繁） */
let appliedStyle: SystemBarsStyle | null = null

async function apply(style: SystemBarsStyle, force = false): Promise<void> {
  if (!isCapacitor) return
  if (!force && appliedStyle === style) return
  appliedStyle = style
  await SystemBars.setStyle({ style }).catch(() => undefined)
}

/** 按界面主题同步系统栏图标明暗（没变化时不会重复过桥） */
export function applySystemBars(style: SystemBarsStyle): Promise<void> {
  lastStyle = style
  return apply(style)
}

// 从后台回到前台时强制重发一次图标样式：个别系统会在后台期间把图标
// 重置成默认明暗（显隐由 MainActivity.onResume 自行对齐）
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void apply(lastStyle, true)
  })
}
