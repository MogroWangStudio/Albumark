/**
 * 品牌图形（展平的纯路径），供 canvas 动效直接构建 Path2D。
 * 数据取自 public/brand/appicon-foreground.svg（scripts/flatten-logo.mjs 的产物）：
 * 同一个 512×512 画布里，两翼与双三角为品牌橙，中间光带为浅橙。
 * 这里内联而不是运行时解析 SVG：图形是静态品牌资产，省掉一次 fetch 与解析。
 *
 * 按语义拆成四组：两翼（主体）、左内三角、右内三角、光带。
 * 「双三角甩出」只位移两个内三角，其余保持不动——与 LogoMark.vue 的
 * tri-a / tri-b 编排一致，但坐标已在同一空间，无需再叠矩阵。
 */

export const MARK_VIEWBOX = { w: 512, h: 512 } as const

export const MARK_COLORS = { main: '#FFA72F', bar: '#FFC473' } as const

/** 两翼：左右各一大块 */
const WING_LEFT =
  'M96.22,314.55C92.26,319.61 92.00,326.65 95.57,331.99C99.14,337.33 105.74,339.78 111.93,338.06C159.66,324.78 229.49,305.36 229.49,305.36L229.49,144.22C229.49,144.22 142.34,255.60 96.22,314.55Z'
const WING_RIGHT =
  'M415.55,199.37C419.72,194.03 420.00,186.62 416.24,180.99C412.47,175.36 405.52,172.78 398.99,174.60C351.36,187.84 283.79,206.64 283.79,206.64L283.79,367.78C283.79,367.78 369.07,258.78 415.55,199.37Z'

/** 双三角：左小三角朝右下、右小三角朝左上，动效里分别甩出 */
const TRI_LEFT =
  'M174.20,178.15C174.20,178.15 128.02,191.00 105.19,197.35C97.80,199.40 92.70,206.13 92.70,213.79C92.70,236.78 92.70,282.33 92.70,282.33L174.20,178.15Z'
const TRI_RIGHT =
  'M337.50,334.41C337.50,334.41 380.04,322.58 403.65,316.01C412.72,313.49 419.00,305.22 419.00,295.81C419.00,272.08 419.00,230.24 419.00,230.24L337.50,334.41Z'

/** 光带 */
const BAR = 'M229.48,144.22L229.48,305.01L283.79,367.78L283.79,206.99Z'

export interface MarkPaths {
  wingLeft: Path2D
  wingRight: Path2D
  triLeft: Path2D
  triRight: Path2D
  bar: Path2D
}

/** 构建一次即可复用；Path2D 在浏览器与 WebView 里都可用 */
export function buildMarkPaths(): MarkPaths {
  return {
    wingLeft: new Path2D(WING_LEFT),
    wingRight: new Path2D(WING_RIGHT),
    triLeft: new Path2D(TRI_LEFT),
    triRight: new Path2D(TRI_RIGHT),
    bar: new Path2D(BAR),
  }
}

/**
 * 各形状的周长（viewbox 单位），顺序与勾勒次序一致：两翼 → 光带 → 双三角。
 * 勾勒动画靠 setLineDash 逐段「画出」轮廓，虚线长度必须不短于真实周长；
 * Path2D 没有长度接口，这里按路径数据采样求和一次。
 */
export function markPathLengths(): number[] {
  return [WING_LEFT, WING_RIGHT, BAR, TRI_LEFT, TRI_RIGHT].map(pathLength)
}

/** 路径数据只用了 M / L / C / Z（绝对坐标）：直线取两点距离，贝塞尔按 24 段折线近似 */
function pathLength(d: string): number {
  const tokens = d.match(/[MLCZ]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []
  let i = 0
  let cx = 0
  let cy = 0
  let sx = 0
  let sy = 0
  let len = 0
  const num = (): number => Number(tokens[i++])
  while (i < tokens.length) {
    const cmd = (tokens[i++] as string).toUpperCase()
    if (cmd === 'M') {
      cx = sx = num()
      cy = sy = num()
    } else if (cmd === 'L') {
      const x = num()
      const y = num()
      len += Math.hypot(x - cx, y - cy)
      cx = x
      cy = y
    } else if (cmd === 'C') {
      const x1 = num()
      const y1 = num()
      const x2 = num()
      const y2 = num()
      const x = num()
      const y = num()
      let px = cx
      let py = cy
      for (let s = 1; s <= 24; s++) {
        const t = s / 24
        const u = 1 - t
        const bx = u * u * u * cx + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x
        const by = u * u * u * cy + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y
        len += Math.hypot(bx - px, by - py)
        px = bx
        py = by
      }
      cx = x
      cy = y
    } else if (cmd === 'Z') {
      len += Math.hypot(sx - cx, sy - cy)
      cx = sx
      cy = sy
    }
  }
  return len
}
