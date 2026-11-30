/**
 * 波纹：指针划过（或静置时自己）泛起的一圈圈涟漪。
 *
 * 性能上做了三件事，都是针对大窗口的全屏画布：
 * 1. 局部重绘——每帧只清除「上一帧的环 ∪ 这一帧的环」所在的小块区域，
 *    其余像素原样保留，不再整屏 clearRect；
 * 2. 合并描边——透明度相同的环拼进同一条 Path2D，一次 stroke 画完
 *    （上限 24 个环 × 2 层时，从 48 次降到十几次以内）；
 * 3. 空闲停帧——场上没有环时 draw 返回 false，由组件停掉 rAF。
 */

import { clipTo, hits, merge, pad, type Bounds } from './dirty'
import type { FxFrame, WorkspaceFx } from './types'

/** 一圈涟漪从出现到消失 */
const LIFE = 2600
const MAX_RIPPLES = 24
/** 透明度量化成这么多档：同档的环共用一次 stroke */
const ALPHA_STEPS = 16
const LINE = 1.2
const REACH = 150
const TAU = Math.PI * 2

interface Ripple {
  x: number
  y: number
  born: number
  strength: number
  /** 上一帧的外环包围盒：这一帧先把它清掉 */
  prev: Bounds | null
}

/** 半径按 ease-out 扩散：起初快、末端慢 */
function radiusAt(k: number, strength: number): number {
  return 8 + (1 - Math.pow(1 - k, 3)) * REACH * strength
}

function boundsOf(x: number, y: number, radius: number): Bounds {
  return pad({ x0: x - radius, y0: y - radius, x1: x + radius, y1: y + radius }, LINE + 1)
}

export interface RippleFx extends WorkspaceFx {
  /** 在画布坐标 (x, y) 起一圈；strength 放大半径与不透明度（1 = 指针，0.8 = 静置） */
  add(x: number, y: number, strength: number, now: number): void
  /** 最后一次起环的时刻：静置自动涟漪据此决定何时再泛一圈 */
  readonly lastAddAt: number
}

export function createRippleFx(): RippleFx {
  let ripples: Ripple[] = []
  let lastAddAt = 0
  const paths = new Map<number, Path2D>()

  function add(x: number, y: number, strength: number, now: number): void {
    ripples.push({ x, y, born: now, strength, prev: null })
    // 上限保护：极端快速划动时不堆积
    if (ripples.length > MAX_RIPPLES) ripples.splice(0, ripples.length - MAX_RIPPLES)
    lastAddAt = now
  }

  function reset(): void {
    ripples = []
  }

  function draw(f: FxFrame): boolean {
    const { ctx, now } = f
    const dirty: Bounds[] = []
    const alive: Ripple[] = []
    for (const r of ripples) {
      if (r.prev) dirty.push(r.prev)
      const k = (now - r.born) / LIFE
      // 结束的环只清除、不再重画
      if (k >= 1) continue
      r.prev = boundsOf(r.x, r.y, radiusAt(k, r.strength))
      dirty.push(r.prev)
      alive.push(r)
    }
    ripples = alive
    if (!dirty.length) return false
    const rects = merge(dirty, 6)
    ctx.save()
    clipTo(ctx, rects)
    for (const r of rects) ctx.clearRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0)

    ctx.strokeStyle = f.palette.accent
    ctx.lineWidth = LINE
    paths.clear()
    // 被清除区域里露出来的其他存活环也要补画：裁剪是并集，同一个环只画一次
    for (const r of ripples) {
      const b = r.prev!
      if (!rects.some((q) => hits(q, b))) continue
      const k = (now - r.born) / LIFE
      const fade = 1 - k
      const rad = radiusAt(k, r.strength)
      ring(r.x, r.y, rad, fade * 0.5 * r.strength)
      // 内圈稍晚出现：两层环叠出水面的层次
      if (k > 0.12) ring(r.x, r.y, rad * 0.55, fade * 0.22 * r.strength)
    }
    for (const [idx, p] of paths) {
      ctx.globalAlpha = (idx + 0.5) / ALPHA_STEPS
      ctx.stroke(p)
    }
    ctx.restore()
    return ripples.length > 0
  }

  function ring(x: number, y: number, radius: number, alpha: number): void {
    const idx = Math.min(ALPHA_STEPS, Math.max(1, Math.round(alpha * ALPHA_STEPS)))
    let p = paths.get(idx)
    if (!p) {
      p = new Path2D()
      paths.set(idx, p)
    }
    // 先 moveTo 到弧起点：否则 arc 会从上一个环的终点连一条直线过来
    p.moveTo(x + radius, y)
    p.arc(x, y, radius, 0, TAU)
  }

  return {
    add,
    reset,
    draw,
    get lastAddAt() {
      return lastAddAt
    },
  }
}
