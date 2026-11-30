/**
 * 标志：品牌图形在画面里此起彼伏地「勾勒 → 填充 → 停留 → 淡出」。
 *
 * 每个标志是一次独立的出场：在随机位置出现，先用线条沿轮廓画出形状
 * （与启动画面的「勾勒」同一种笔法：两翼 → 光带 → 双三角依次落笔），
 * 颜色随之漫入、勾勒线融进形状，停留片刻后淡出；之后再换个位置重新开始。
 * 场上同时最多 3 个，各走各的时间轴。
 *
 * 勾勒用 setLineDash 实现：虚线长度取路径周长，dashOffset 从「全长」走到 0。
 * 画面按标志所在的包围盒局部重绘，不整屏清屏。
 */

import { MARK_COLORS, MARK_VIEWBOX, buildMarkPaths, markPathLengths, type MarkPaths } from '@/core/brandMark'
import { clipTo, hits, merge, type Bounds } from './dirty'
import type { FxFrame, WorkspaceFx } from './types'

const ON_STAGE = 3
/** 一次出场的总时长（ms）；下面四个阶段是其中依次占据的比例 */
const PERIOD = 5200
const DRAW = 0.3
const FILL = 0.18
const HOLD = 0.3
const OUT = 0.22
/** 勾勒段内五个形状依次起笔：每个形状的起笔错开量与画完所需的时长 */
const SHAPE_STAGGER = 0.15
const SHAPE_DRAW = 0.4
/** 描边线宽（屏幕 px）：与 LogoMark 的 non-scaling-stroke 同粗 */
const STROKE_PX = 1.6
/** 离场后到下一次出场的间隔（ms） */
const GAP_MIN = 500
const GAP_MAX = 2000
/** 淡出时整体放大的幅度 */
const EXIT_GROW = 0.06

interface Sprite {
  x: number
  y: number
  size: number
  /** 本次的出场时刻 */
  born: number
  onStage: boolean
  /** 不在场上时的下一次出场时刻 */
  nextAt: number
  /** 上一帧的包围盒：这一帧先清掉 */
  prev: Bounds | null
}

/** cubic-bezier(0.6, 0, 0.3, 1) 的近似：勾勒落笔的节奏，慢起慢收 */
function easeDraw(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

const easeOut = (t: number): number => 1 - Math.pow(1 - t, 3)
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v))

export function createMarkFx(): WorkspaceFx {
  const paths: MarkPaths = buildMarkPaths()
  const lens = markPathLengths()
  const shapes: [Path2D, number, string][] = [
    [paths.wingLeft, lens[0]!, MARK_COLORS.main],
    [paths.wingRight, lens[1]!, MARK_COLORS.main],
    [paths.bar, lens[2]!, MARK_COLORS.bar],
    [paths.triLeft, lens[3]!, MARK_COLORS.main],
    [paths.triRight, lens[4]!, MARK_COLORS.main],
  ]
  let sprites: Sprite[] = []
  let w = 0
  let h = 0

  /** 包围盒按淡出时的最大倍率外扩：最后一帧也能清干净 */
  function boundsOf(s: Sprite): Bounds {
    const half = (s.size / 2) * (1 + EXIT_GROW) + STROKE_PX + 2
    const cx = s.x + s.size / 2
    const cy = s.y + s.size / 2
    return { x0: cx - half, y0: cy - half, x1: cx + half, y1: cy + half }
  }

  /** 随机落位：避开边缘，尽量不与场上其他标志叠在一起 */
  function place(s: Sprite): void {
    const size = Math.min(w, h) * (0.08 + Math.random() * 0.08)
    const margin = size * 0.5 + 48
    let x = 0
    let y = 0
    for (let tries = 0; tries < 8; tries++) {
      x = margin + Math.random() * Math.max(1, w - margin * 2 - size)
      y = margin + Math.random() * Math.max(1, h - margin * 2 - size)
      const cx = x + size / 2
      const cy = y + size / 2
      const crowded = sprites.some(
        (o) =>
          o !== s &&
          o.onStage &&
          Math.hypot(o.x + o.size / 2 - cx, o.y + o.size / 2 - cy) < (o.size + size) * 0.55,
      )
      if (!crowded) break
    }
    s.x = x
    s.y = y
    s.size = size
  }

  function reset(): void {
    const now = performance.now()
    sprites = Array.from({ length: ON_STAGE }, (_, i) => {
      const s: Sprite = { x: 0, y: 0, size: 0, born: now, onStage: true, nextAt: 0, prev: null }
      // 三个标志错开三分之一周期出场：一进来就有处在不同阶段的标志
      s.born = now - PERIOD * (i / ON_STAGE)
      place(s)
      return s
    })
  }

  function paint(ctx: CanvasRenderingContext2D, s: Sprite, k: number): void {
    const exit = k > DRAW + FILL + HOLD ? clamp01((k - DRAW - FILL - HOLD) / OUT) : 0
    const alpha = 1 - easeOut(exit)
    if (alpha <= 0.001) return
    const scale = (s.size / MARK_VIEWBOX.w) * (1 + exit * EXIT_GROW)
    ctx.save()
    ctx.translate(s.x + s.size / 2, s.y + s.size / 2)
    ctx.scale(scale, scale)
    ctx.translate(-MARK_VIEWBOX.w / 2, -MARK_VIEWBOX.h / 2)
    ctx.globalAlpha = alpha
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.lineWidth = STROKE_PX / scale
    for (let j = 0; j < shapes.length; j++) {
      const [path, len, color] = shapes[j]!
      // 落笔：各形状依次起笔，各自画完自己的轮廓
      const drawP = easeDraw(clamp01((k - j * SHAPE_STAGGER * DRAW) / (SHAPE_DRAW * DRAW)))
      // 填充：勾勒段过后颜色开始漫入，勾勒线同时融进形状
      const fillP = easeOut(clamp01((k - DRAW - j * 0.02) / FILL))
      // 起笔时的淡入：最先落笔的形状先浮现
      const strokeA = drawP > 0 ? (1 - fillP) * clamp01(k / 0.04) : 0
      if (fillP > 0) {
        ctx.globalAlpha = alpha * fillP
        ctx.fillStyle = color
        ctx.fill(path)
      }
      if (strokeA > 0.01) {
        ctx.globalAlpha = alpha * strokeA
        ctx.strokeStyle = color
        ctx.setLineDash([len, len])
        ctx.lineDashOffset = len * (1 - drawP)
        ctx.stroke(path)
      }
    }
    ctx.restore()
  }

  function draw(f: FxFrame): boolean {
    const { ctx, now } = f
    if (w !== f.w || h !== f.h) {
      w = f.w
      h = f.h
      reset()
    }
    const dirty: Bounds[] = []
    for (const s of sprites) {
      if (s.prev) dirty.push(s.prev)
      s.prev = null
      if (!s.onStage) {
        // 等待中：到点就换个位置重新出场
        if (now < s.nextAt) continue
        s.born = now
        place(s)
        s.onStage = true
      }
      const k = (now - s.born) / PERIOD
      if (k >= 1) {
        // 离场：上一帧的包围盒已在上面登记清除
        s.onStage = false
        s.nextAt = now + GAP_MIN + Math.random() * (GAP_MAX - GAP_MIN)
        continue
      }
      s.prev = boundsOf(s)
      dirty.push(s.prev)
    }
    const rects = merge(dirty, 8)
    if (rects.length) {
      ctx.save()
      clipTo(ctx, rects)
      for (const r of rects) ctx.clearRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0)
      for (const s of sprites) {
        if (!s.onStage || !s.prev) continue
        // 被清除区域里露出来的其他标志也要补画：裁剪是并集，同一个只画一次
        if (!rects.some((q) => hits(q, s.prev!))) continue
        paint(ctx, s, (now - s.born) / PERIOD)
      }
      ctx.restore()
    }
    return true
  }

  return { reset, draw }
}
