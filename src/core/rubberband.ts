import { computed, ref, type ComputedRef, type Ref } from 'vue'

/**
 * 框选（rubber band）手势：在宿主上按住左键拖出一个矩形。只管手势识别、
 * 矩形状态与「成框后吞掉 click」；框到了什么由调用方在 onMove 里决定——
 * 工作区 / 模板库是与卡片相交，预览画布是与水印包围盒相交。
 *
 * 位移超过阈值才算成框：按下后没拖动（或只动了 1–2px）松手，是一次普通
 * 点击，原样放行给卡片 / 行的 click；一旦成框，随后的 click 在 capture
 * 阶段被拦下，否则框选结束的那一下松手会把起点处的卡片再点选一次。
 */

export interface RubberRect {
  left: number
  top: number
  width: number
  height: number
}

/** 开始绘制选框所需的最小位移（CSS px） */
const START_THRESHOLD = 4

/** 按在这些控件上不属于框选起点：它们自己有点击 / 输入语义。
 *  （下拉菜单、浮层、对话框都 Teleport 到 body，不会冒泡到宿主，无需列出） */
const INTERACTIVE = 'button, input, textarea, select, a, label, [contenteditable="true"]'

export function useRubberBand(opts: {
  /** 当前是否允许框选（多选模式、非触屏等由调用方判定） */
  enabled: () => boolean
  /** 框选宿主：矩形以它的左上角为原点，默认取事件所在的元素 */
  host?: (e: PointerEvent) => HTMLElement | null
  /** 按下（已通过 enabled 与控件判定） */
  onStart?: (e: PointerEvent) => void
  /** 成框过程中每次位移回调当前矩形；手势结束时回调 null（宿主可能已卸载） */
  onMove: (rect: RubberRect | null, host: HTMLElement | null) => void
}): {
  /** 当前选框（宿主坐标系）；未在绘制时为 null */
  rect: Ref<RubberRect | null>
  /** 直接绑定到覆盖层的定位样式 */
  style: ComputedRef<Record<string, string> | null>
  /** 绑定到宿主的 @pointerdown */
  onPointerDown: (e: PointerEvent) => void
  /** 中止当前手势（切页、退出多选时调用） */
  cancel: () => void
} {
  const rect = ref<RubberRect | null>(null)
  let start: { x: number; y: number } | null = null
  let hostEl: HTMLElement | null = null
  let hostRect: DOMRect | null = null
  let pointerId = -1

  const style = computed<Record<string, string> | null>(() => {
    const r = rect.value
    return r
      ? { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` }
      : null
  })

  function normalize(x2: number, y2: number): RubberRect {
    const { x, y } = start!
    return {
      left: Math.min(x, x2),
      top: Math.min(y, y2),
      width: Math.abs(x2 - x),
      height: Math.abs(y2 - y),
    }
  }

  function detach(): void {
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', onPointerUp)
    window.removeEventListener('pointercancel', onCancel)
    window.removeEventListener('scroll', onScroll, true)
  }

  function finish(swallowClick: boolean): void {
    const host = hostEl
    detach()
    start = null
    hostEl = null
    hostRect = null
    if (rect.value) rect.value = null
    opts.onMove(null, host)
    if (!swallowClick) return
    // 按下与松手不在同一元素上时浏览器不会派发 click：这个监听必须在下一拍撤掉，
    // 否则会把用户之后的第一次点击吞掉
    const swallow = (e: MouseEvent): void => {
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('click', swallow, { capture: true, once: true })
    window.setTimeout(() => window.removeEventListener('click', swallow, true), 0)
  }

  function onPointerMove(e: PointerEvent): void {
    if (!start || !hostRect) return
    if (e.pointerId !== pointerId) return
    const x = e.clientX - hostRect.left
    const y = e.clientY - hostRect.top
    // 首次越过阈值时才建立选框：此前无论怎么微动都还算是「点击」
    if (!rect.value && Math.hypot(x - start.x, y - start.y) < START_THRESHOLD) return
    const next = normalize(x, y)
    rect.value = next
    opts.onMove(next, hostEl!)
  }

  function onPointerUp(e: PointerEvent): void {
    if (e.pointerId !== pointerId) return
    finish(!!rect.value)
  }

  function onCancel(e: PointerEvent): void {
    if (e.pointerId !== pointerId) return
    finish(false)
  }

  /** 手势中途页面滚动：缓存的宿主矩形已失效，作废这次手势（已画的框一并收起） */
  function onScroll(): void {
    if (start) finish(false)
  }

  return {
    rect,
    style,
    onPointerDown(e: PointerEvent): void {
      if (!opts.enabled() || e.button !== 0 || e.pointerType === 'touch') return
      const t = e.target as HTMLElement | null
      if (t?.closest(INTERACTIVE)) return
      const host = (opts.host ?? ((ev) => (ev.currentTarget as HTMLElement | null)))(e)
      if (!host) return
      const r = host.getBoundingClientRect()
      if (!r.width || !r.height) return
      start = { x: e.clientX - r.left, y: e.clientY - r.top }
      hostEl = host
      hostRect = r
      pointerId = e.pointerId
      rect.value = null
      opts.onStart?.(e)
      window.addEventListener('pointermove', onPointerMove)
      window.addEventListener('pointerup', onPointerUp)
      window.addEventListener('pointercancel', onCancel)
      window.addEventListener('scroll', onScroll, true)
    },
    cancel(): void {
      if (start) finish(false)
    },
  }
}

/** 矩形相交判定（同一坐标系） */
export function rectsIntersect(
  a: { left: number; top: number; right: number; bottom: number },
  b: { left: number; top: number; right: number; bottom: number },
): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

/**
 * 宿主内与选框相交的候选元素上携带的 data 值。候选元素的矩形取自视口坐标，
 * 选框是宿主坐标系，这里统一换算到视口再比较。
 */
export function collectHits(
  host: HTMLElement,
  selector: string,
  dataKey: string,
  r: RubberRect,
): string[] {
  const h = host.getBoundingClientRect()
  const box = {
    left: h.left + r.left,
    top: h.top + r.top,
    right: h.left + r.left + r.width,
    bottom: h.top + r.top + r.height,
  }
  const out: string[] = []
  for (const el of host.querySelectorAll<HTMLElement>(selector)) {
    const b = el.getBoundingClientRect()
    if (!b.width && !b.height) continue
    if (rectsIntersect(box, { left: b.left, top: b.top, right: b.right, bottom: b.bottom })) {
      const v = el.dataset[dataKey]
      if (v) out.push(v)
    }
  }
  return out
}
