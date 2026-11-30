/**
 * 动效层的主题色读取与透明度改写。
 * getComputedStyle 与「借 canvas 归一化颜色」都有成本：前者只在主题变化时
 * 读一次（refreshPalette），后者按颜色字符串缓存解析结果——此前每帧都要
 * 为一次 withAlpha 新建一个 canvas，照片墙的遮罩每帧就创建三回。
 */

import type { FxPalette } from './types'

type RGB = [number, number, number]

const parsed = new Map<string, RGB>()

/** 任意 CSS 颜色 → RGB。解析不出来时按黑色处理 */
function parse(color: string): RGB {
  const hit = parsed.get(color)
  if (hit) return hit
  let out: RGB = [0, 0, 0]
  const probe = document.createElement('canvas').getContext('2d')
  if (probe) {
    probe.fillStyle = '#000'
    probe.fillStyle = color
    const v = probe.fillStyle
    const hex = v.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)
    if (hex) {
      const h = hex[1]!.length === 3 ? [...hex[1]!].map((c) => c + c).join('') : hex[1]!
      const n = parseInt(h, 16)
      out = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
    } else {
      const fn = v.match(/rgba?\(([^)]+)\)/)
      if (fn) {
        const [r, g, b] = fn[1]!.split(',').map((s) => parseFloat(s))
        out = [r || 0, g || 0, b || 0]
      }
    }
  }
  parsed.set(color, out)
  return out
}

/** 同色系压暗 / 提亮遮罩用：颜色不变，只换透明度 */
export function withAlpha(color: string, alpha: number): string {
  const [r, g, b] = parse(color)
  return `rgba(${r},${g},${b},${alpha})`
}

function cssVar(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return v || fallback
}

/** 从 <html> 上读一次当前主题的三个颜色；只在尺寸 / 主题变化时调用 */
export function readPalette(): FxPalette {
  return {
    canvas: cssVar('--canvas', '#000000'),
    accent: cssVar('--accent', '#ffa72f'),
    surface: cssVar('--surface-solid', '#1a1a1a'),
  }
}
