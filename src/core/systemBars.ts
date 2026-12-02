/**
 * 安卓系统栏：Capacitor 8 内置的 SystemBars 插件（只有安卓有原生实现，
 * 浏览器里注册到的 web 实现是空操作）。
 *
 * - 图标明暗跟随界面主题；
 * - 状态栏在横屏时默认折叠：顶栏贴到屏幕最上沿，预览吃掉状态栏让出的
 *   那一行（从屏幕顶边下滑可临时唤出，是系统对隐藏状态栏的默认行为）；
 *   竖屏恢复显示。窗口在主题里声明了 shortEdges，折叠后仍铺进刘海区域，
 *   由前端的 --safe-area-inset-* 决定哪些内容让位。
 */

import { registerPlugin } from '@capacitor/core'
import { isCapacitor } from './platform'
import { isLandscape } from './viewport'

export type SystemBarsStyle = 'DEFAULT' | 'DARK' | 'LIGHT'

interface SystemBarsPlugin {
  setStyle(opts: { style: string; bar?: string }): Promise<void>
  show(opts?: { bar?: string }): Promise<void>
  hide(opts?: { bar?: string }): Promise<void>
}

const SystemBars = registerPlugin<SystemBarsPlugin>('SystemBars')

let lastStyle: SystemBarsStyle = 'DEFAULT'
/** 最近一次下发的主题与状态栏可见性：都没变就不再过桥（设置项的 watchEffect 很频繁） */
let appliedStyle: SystemBarsStyle | null = null
let appliedHidden: boolean | null = null

async function apply(style: SystemBarsStyle, force = false): Promise<void> {
  if (!isCapacitor) return
  const hidden = isLandscape.value
  const styleStale = force || appliedStyle !== style
  const visStale = force || appliedHidden !== hidden
  if (!styleStale && !visStale) return
  appliedStyle = style
  appliedHidden = hidden
  // 两件事互不依赖：图标样式没设成也不该拖住状态栏的折叠 / 恢复
  await Promise.all([
    styleStale ? SystemBars.setStyle({ style }).catch(() => undefined) : undefined,
    visStale
      ? (hidden ? SystemBars.hide({ bar: 'StatusBar' }) : SystemBars.show({ bar: 'StatusBar' })).catch(
          () => undefined,
        )
      : undefined,
  ])
}

/** 按界面主题与当前方向同步系统栏（旋转后需再调一次；没变化时不会重复过桥） */
export function applySystemBars(style: SystemBarsStyle): Promise<void> {
  lastStyle = style
  return apply(style)
}

// 从后台回到前台时强制重发：部分系统会在后台期间把状态栏重新放出来
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void apply(lastStyle, true)
  })
}
