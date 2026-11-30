/**
 * 把用户选的一张图片压成模板卡片封面：长边不超过 maxEdge 的 JPEG data URL。
 * 封面要存进 localStorage 的模板档里，体积必须小——480px 长边只有几十 KB。
 */
export const COVER_EDGE = 480

export async function coverDataUrl(blob: Blob, maxEdge = COVER_EDGE): Promise<string> {
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' })
  try {
    const k = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height))
    const w = Math.max(1, Math.round(bmp.width * k))
    const h = Math.max(1, Math.round(bmp.height * k))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('canvas unavailable')
    // JPEG 没有透明通道：透明像素先铺一层白，否则会压成黑块
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(bmp, 0, 0, w, h)
    return canvas.toDataURL('image/jpeg', 0.82)
  } finally {
    bmp.close()
  }
}
