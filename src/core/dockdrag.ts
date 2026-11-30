/**
 * 悬浮面板的「按住标题栏拖动 + 松手吸附左右缘」手势。
 *
 * 工作区里的操作面板（水印 / 调节 / 裁剪 / 导出）与侧边照片列表栏共用这一份：
 * - 拖动 1:1 跟手，按住点相对面板的偏移全程保留；
 * - 松手按最近约 90ms 的位移估计释放速度，用 Apple 的动量投影预测自然停靠点，
 *   再吸附到离投影更近的那一侧——甩过去就吸附到对侧；
 * - 吸附用弹簧，并以释放速度起步：拖动与动画之间没有速度断层；
 * - 动画可被下一次按下随时接管（先停掉进行中的弹簧再从当前位置起步）。
 */

import { ref, watch, type Ref } from 'vue'
import { projectMomentum, springTo, type SpringHandle } from '@/core/spring'

export type DockSide = 'left' | 'right'

export interface DockDragOptions {
  /** 宿主元素（工作区）与它的实测宽度：拖动夹紧与吸附位都以此为基准 */
  host: Ref<HTMLElement | null>
  hostWidth: Ref<number>
  /** 面板自身宽度（CSS px）：侧边照片栏的宽度随设置变化，所以是函数 */
  width: () => number
  /** 面板贴边时与吸附缘的留白 */
  edge: number
  /** 当前吸附侧：拖动松手会改写它，外部也可以直接改 */
  side: Ref<DockSide>
  /** 为 true 时不拖动、不吸附（面板走底部形态） */
  disabled: Ref<boolean>
  /** 松手吸附到某一侧之后：另一块面板若占着同一侧，在这里让开 */
  onSettle?: (side: DockSide) => void
}

interface Gesture {
  grabDx: number
  hostLeft: number
  /** 按下时实测的宿主宽度：拖动夹紧以此为基准，不受切页后的缓存过期影响 */
  hostW: number
  hist: { x: number; t: number }[]
}

export interface DockDrag {
  /** 面板壳的水平位移（相对停靠左缘的位置） */
  x: Ref<number>
  dragging: Ref<boolean>
  /** 绑在标题栏上的四个指针事件 */
  onDown: (e: PointerEvent) => void
  onMove: (e: PointerEvent) => void
  onUp: (e: PointerEvent) => void
  /** 平滑地挪到某一侧（另一块面板松手挤过来时用）；immediate 时直接就位 */
  relocate: (side: DockSide, immediate?: boolean) => void
  stop: () => void
}

export function useDockDrag(o: DockDragOptions): DockDrag {
  const x = ref(0)
  const dragging = ref(false)
  let snapAnim: SpringHandle | null = null
  let gesture: Gesture | null = null

  function snapXFor(side: DockSide): number {
    if (side === 'left') return 0
    return Math.max(0, o.hostWidth.value - o.width() - o.edge * 2)
  }

  function stopSnap(): void {
    snapAnim?.stop()
    snapAnim = null
  }

  function relocate(side: DockSide, immediate = false): void {
    stopSnap()
    o.side.value = side
    if (immediate || o.disabled.value) {
      x.value = snapXFor(side)
      return
    }
    snapAnim = springTo(x.value, snapXFor(side), {
      response: 0.4,
      onUpdate: (v) => (x.value = v),
      onSettle: () => (snapAnim = null),
    })
  }

  // 宿主变宽变窄、吸附侧被外部改写、或启停拖动：
  // - 拖动中一律不动（手指说了算）；
  // - 侧别刚被改且已有动画在跑：那是松手 / relocate 自己起的带速度的弹簧，别打断；
  // - 侧别被外部直接改写：平滑挪过去；
  // - 只是宿主宽度变了：重算目标，动画中不打断，静止时直接就位；
  // - 从禁用（窄屏）恢复：直接就位，窄屏下根本不在同一套坐标里。
  watch([o.hostWidth, o.side, o.disabled], ([, side, disabled], [, prevSide, prevDisabled]) => {
    if (dragging.value) return
    if (disabled) {
      stopSnap()
      return
    }
    if (prevDisabled) {
      x.value = snapXFor(side)
      return
    }
    const sideChanged = side !== prevSide
    if (sideChanged) {
      if (!snapAnim) relocate(side)
      return
    }
    if (snapAnim) relocate(side)
    else x.value = snapXFor(side)
  })

  function onDown(e: PointerEvent): void {
    if (o.disabled.value) return
    const t = e.target as HTMLElement
    if (t.closest('button, input, .tabs')) return
    const hostRect = o.host.value?.getBoundingClientRect()
    if (!hostRect || !hostRect.width) return
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    stopSnap()
    gesture = {
      grabDx: e.clientX - (hostRect.left + o.edge + x.value),
      hostLeft: hostRect.left,
      hostW: hostRect.width,
      hist: [{ x: e.clientX, t: performance.now() }],
    }
    dragging.value = true
  }

  function onMove(e: PointerEvent): void {
    const g = gesture
    if (!g) return
    const min = -o.edge
    const max = Math.max(min, g.hostW - o.width() - o.edge * 2 + o.edge)
    x.value = Math.min(max, Math.max(min, e.clientX - g.grabDx - g.hostLeft - o.edge))
    const now = performance.now()
    g.hist.push({ x: e.clientX, t: now })
    while (g.hist.length > 2 && now - g.hist[0]!.t > 90) g.hist.shift()
  }

  function onUp(e: PointerEvent): void {
    const g = gesture
    gesture = null
    dragging.value = false
    if (!g) return
    ;(e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId)
    // 松手时先同步一次实测宽度，避免吸附目标算在过期值上
    const rectNow = o.host.value?.getBoundingClientRect()
    if (rectNow?.width) o.hostWidth.value = rectNow.width
    // 由最近 ~90ms 的位移估计释放速度，投影出自然停靠点再吸附
    const first = g.hist[0]!
    const last = g.hist[g.hist.length - 1]!
    const dt = Math.max(1, last.t - first.t) / 1000
    const vx = (last.x - first.x) / dt
    const projected = x.value + projectMomentum(vx)
    const leftCenter = snapXFor('left') + o.width() / 2
    const rightCenter = snapXFor('right') + o.width() / 2
    const side: DockSide = Math.abs(projected - leftCenter) < Math.abs(projected - rightCenter) ? 'left' : 'right'
    stopSnap()
    o.side.value = side
    // 手势本身带了动量才给一点回弹；轻轻放下就是干脆的临界阻尼
    snapAnim = springTo(x.value, snapXFor(side), {
      velocity: vx,
      bounce: Math.abs(vx) > 250 ? 0.2 : 0,
      response: 0.4,
      onUpdate: (v) => (x.value = v),
      onSettle: () => (snapAnim = null),
    })
    o.onSettle?.(side)
  }

  return { x, dragging, onDown, onMove, onUp, relocate, stop: stopSnap }
}
