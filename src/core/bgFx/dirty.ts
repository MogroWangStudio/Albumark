/**
 * 局部重绘的包围盒工具。整屏 clearRect 在大窗口（1.5× dpr 的 4K 画布）
 * 上每帧都要重走一遍填充与合成，是背景动效最贵的单项；只在「上一帧与
 * 这一帧的内容并集」范围内清除、重画，其余像素原样保留。
 */

export interface Bounds {
  x0: number
  y0: number
  x1: number
  y1: number
}

export function union(a: Bounds | null, b: Bounds | null): Bounds | null {
  if (!a) return b
  if (!b) return a
  return {
    x0: Math.min(a.x0, b.x0),
    y0: Math.min(a.y0, b.y0),
    x1: Math.max(a.x1, b.x1),
    y1: Math.max(a.y1, b.y1),
  }
}

export function hits(a: Bounds, b: Bounds): boolean {
  return a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0
}

/** 向外扩 pad（线宽与抗锯齿边缘要算进去，否则局部清除后会留一圈残影） */
export function pad(b: Bounds, px: number): Bounds {
  return { x0: b.x0 - px, y0: b.y0 - px, x1: b.x1 + px, y1: b.y1 + px }
}

/** 两个包围盒合并后的面积增量小于阈值时视为相邻，合并成一个（减少 clip 与重绘次数） */
function near(a: Bounds, b: Bounds, gap: number): boolean {
  return a.x0 - gap < b.x1 && a.x1 + gap > b.x0 && a.y0 - gap < b.y1 && a.y1 + gap > b.y0
}

/** 合并后单块面积的上限（占屏比例）：超过就保持独立，避免一次 clip 覆盖大半屏 */
const MAX_MERGE_AREA = 0.12

/**
 * 把相互重叠 / 相邻的包围盒合并，返回互不相交的一组。
 * 合并是一轮贪心：足够把一次指针划动留下的十几个环收敛成两三块；
 * 两个相距很远的小块即便「包围盒相邻」也不硬合（并集面积暴涨等于整屏重绘）。
 */
export function merge(rects: Bounds[], gap = 0): Bounds[] {
  const out: Bounds[] = []
  for (const r of rects) {
    let cur = r
    for (let i = out.length - 1; i >= 0; i--) {
      const o = out[i]!
      if (!near(o, cur, gap)) continue
      const u = union(o, cur)!
      const area = (u.x1 - u.x0) * (u.y1 - u.y0)
      const own = (cur.x1 - cur.x0) * (cur.y1 - cur.y0) + (o.x1 - o.x0) * (o.y1 - o.y0)
      // 并集比两块自身面积之和大出太多：留着分开画更省
      if (area > own * (1 + MAX_MERGE_AREA) + 4096) continue
      cur = u
      out.splice(i, 1)
    }
    out.push(cur)
  }
  return out
}

/** 把裁剪区设为这组矩形的并集；调用方负责 save / restore */
export function clipTo(ctx: CanvasRenderingContext2D, rects: Bounds[]): void {
  ctx.beginPath()
  for (const r of rects) ctx.rect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0)
  ctx.clip()
}

/** 逐个清除这组矩形（调用方已 clip 时只会清到裁剪区内的部分） */
export function clearRects(ctx: CanvasRenderingContext2D, rects: Bounds[]): void {
  for (const r of rects) ctx.clearRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0)
}
