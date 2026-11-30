/**
 * 画幅比标注：把宽高比写成「3:2」这样的短标签（照片列表栏的缩略图角上用）。
 * 先匹配常见画幅（容差 1.5%），命中就用整数比；都不是时退回「1.5:1」的
 * 小数写法——直接约分常常得出 4000:2667 这种没法读的结果。
 * 横竖由传入的宽高决定：竖图把比翻转（3:2 → 2:3）。
 */

/** 常见画幅（都写成横图，比值 ≥ 1） */
const COMMON: { ratio: number; label: string }[] = [
  { ratio: 1, label: '1:1' },
  { ratio: 5 / 4, label: '5:4' },
  { ratio: 4 / 3, label: '4:3' },
  { ratio: 3 / 2, label: '3:2' },
  { ratio: 16 / 10, label: '16:10' },
  { ratio: 16 / 9, label: '16:9' },
  { ratio: 2, label: '2:1' },
  { ratio: 20 / 9, label: '20:9' },
  { ratio: 21 / 9, label: '21:9' },
]

/** 相对误差在此以内就算同一个画幅 */
const TOLERANCE = 0.015

export function aspectLabel(w: number, h: number): string {
  if (!(w > 0) || !(h > 0)) return ''
  const landscape = w >= h
  const r = landscape ? w / h : h / w
  let label = ''
  let best = TOLERANCE
  for (const c of COMMON) {
    const err = Math.abs(r - c.ratio) / c.ratio
    if (err < best) {
      best = err
      label = c.label
    }
  }
  if (!label) {
    const v = Math.round(r * 100) / 100
    return landscape ? `${v}:1` : `1:${v}`
  }
  return landscape ? label : label.split(':').reverse().join(':')
}
