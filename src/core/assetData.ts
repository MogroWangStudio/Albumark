import { blobToDataUrl } from './svg'

/**
 * 水印素材的「可持久化形态」。
 *
 * 素材在内存里有两份：全分辨率的 `blob`（渲染用）与 `dataUrl`（写
 * localStorage / 存模板用）。localStorage 按 UTF-16 计，整站配额约 5MB
 * 字节（≈ 260 万字符），而一张 12MP 背景图的 dataUrl 就有 6–8MB——直接把
 * 原图塞进去必然 QuotaExceeded，写盘又是静默失败，重启后水印就没了。
 *
 * 所以这里只压**入库形态**：原 dataUrl 超过预算就等比缩小再编码，渲染
 * 仍用原图。背景水印最终要经过大半径模糊，图片水印在成片里也只占很小
 * 一块，1600px 以内的入库图在观感上没有区别。
 */

/** 入库 dataUrl 的字符预算：单张素材约 350KB 二进制，给图层与模板留足余量 */
const STORE_MAX_CHARS = 480_000

/** 逐级降采样：先小改，不够再明显缩；命中预算即停 */
const STEPS: { edge: number; quality: number }[] = [
  { edge: 1600, quality: 0.86 },
  { edge: 1100, quality: 0.82 },
  { edge: 720, quality: 0.78 },
]

function needsAlpha(blob: Blob): boolean {
  return blob.type === 'image/png' || blob.type === 'image/svg+xml' || blob.type === 'image/webp'
}

/** 等比缩到长边 ≤ edge 并重新编码；失败返回 null */
async function encodeAt(blob: Blob, edge: number, quality: number): Promise<Blob | null> {
  try {
    const bmp = await createImageBitmap(blob)
    try {
      const long = Math.max(bmp.width, bmp.height)
      const k = Math.min(1, edge / Math.max(1, long))
      const w = Math.max(1, Math.round(bmp.width * k))
      const h = Math.max(1, Math.round(bmp.height * k))
      const canvas = new OffscreenCanvas(w, h)
      const ctx = canvas.getContext('2d')
      if (!ctx) return null
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(bmp, 0, 0, w, h)
      // 透明素材（PNG / SVG 栅格化）必须留在 PNG：JPEG 会把 alpha 拍成黑块
      return await canvas.convertToBlob(
        needsAlpha(blob) ? { type: 'image/png' } : { type: 'image/jpeg', quality },
      )
    } finally {
      bmp.close()
    }
  } catch {
    return null
  }
}

/**
 * 素材 → 可入库的 dataUrl：够小就原样返回（不重新编码，不损失画质）；
 * 超预算则按 STEPS 逐级缩小，返回第一份落进预算的结果。全部失败时返回
 * 已生成的最小一份——宁可多占一点空间，也不让素材直接丢掉。
 */
export async function blobToStorableDataUrl(blob: Blob): Promise<string> {
  const direct = await blobToDataUrl(blob)
  if (direct.length <= STORE_MAX_CHARS) return direct

  let smallest = direct
  for (const step of STEPS) {
    const out = await encodeAt(blob, step.edge, step.quality)
    if (!out) continue
    const url = await blobToDataUrl(out)
    if (url.length <= STORE_MAX_CHARS) return url
    if (url.length < smallest.length) smallest = url
  }
  return smallest
}
