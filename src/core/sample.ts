import { drawLayers, type AssetMap } from './draw'
import {
  backgroundAspect,
  blurRadiusPx,
  layoutBackgroundFrame,
  paintBorderBand,
  paintOverlay,
  paintPhotoOnBackground,
  renderBlurredCover,
} from './bg'
import { resolveTokens, SAMPLE_EXIF } from './tokens'
import { wmUnit } from './wmUnits'
import type { BackgroundLayer, SerializedAsset, WatermarkLayer } from '@/types/watermark'
import landscapeUrl from '@/assets/samples/studio-landscape.jpg'
import portraitUrl from '@/assets/samples/studio-portrait.jpg'

/**
 * 工作室样张：横 / 竖两张品牌底图（1920×1080 / 1080×1920）。
 * 尺寸与素材文件保持一致——画布、命中测试、边框扩展都以这里的宽高为基准。
 */
export const SAMPLE_VARIANTS = {
  landscape: { url: landscapeUrl, w: 1920, h: 1080 },
  portrait: { url: portraitUrl, w: 1080, h: 1920 },
} as const

export type SampleOrientation = keyof typeof SAMPLE_VARIANTS

/** 生成一张干净的样张（黄昏海面），画到任意 2D 上下文上 */
export function drawSample(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  w: number,
  h: number,
): void {
  // 天空：黄昏的暖橙过渡到暮蓝
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.62)
  sky.addColorStop(0, '#31456b')
  sky.addColorStop(0.45, '#7a6a8e')
  sky.addColorStop(0.8, '#d98e6a')
  sky.addColorStop(1, '#f2b57c')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, w, h * 0.62)
  // 太阳与柔光晕
  const sunX = w * 0.66
  const sunY = h * 0.5
  const halo = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, h * 0.3)
  halo.addColorStop(0, 'rgba(255, 226, 178, 0.85)')
  halo.addColorStop(1, 'rgba(255, 226, 178, 0)')
  ctx.fillStyle = halo
  ctx.fillRect(0, 0, w, h * 0.62)
  ctx.fillStyle = '#ffe4b8'
  ctx.beginPath()
  ctx.arc(sunX, sunY, h * 0.085, 0, Math.PI * 2)
  ctx.fill()
  // 远山剪影
  ctx.fillStyle = 'rgba(52, 44, 62, 0.9)'
  ctx.beginPath()
  ctx.moveTo(0, h * 0.62)
  ctx.lineTo(w * 0.16, h * 0.48)
  ctx.lineTo(w * 0.34, h * 0.62)
  ctx.closePath()
  ctx.fill()
  ctx.beginPath()
  ctx.moveTo(w * 0.72, h * 0.62)
  ctx.lineTo(w * 0.9, h * 0.51)
  ctx.lineTo(w, h * 0.62)
  ctx.closePath()
  ctx.fill()
  // 海面：暮色反光
  const sea = ctx.createLinearGradient(0, h * 0.62, 0, h)
  sea.addColorStop(0, '#8a6a74')
  sea.addColorStop(0.4, '#4c4258')
  sea.addColorStop(1, '#2b2733')
  ctx.fillStyle = sea
  ctx.fillRect(0, h * 0.62, w, h * 0.38)
  // 太阳在海面的碎光
  ctx.save()
  ctx.globalAlpha = 0.5
  ctx.fillStyle = '#ffd9a0'
  const glareW = w * 0.16
  for (let i = 0; i < 7; i++) {
    const gy = h * (0.63 + i * 0.05)
    const gw = glareW * (1 - i * 0.09) * (0.7 + ((i * 37) % 10) / 18)
    ctx.fillRect(sunX - gw / 2, gy, gw, h * 0.012)
  }
  ctx.restore()
  // 近景暗浪
  ctx.fillStyle = 'rgba(30, 26, 38, 0.65)'
  ctx.fillRect(0, h * 0.9, w, h * 0.1)
}

export interface PaintComposedResult {
  /** 照片区域在最终画布上的偏移（边框扩展量 / 背景布局） */
  photoX: number
  photoY: number
  /** 照片区域尺寸（背景模式下可能被 photoScale 缩放） */
  photoW: number
  photoH: number
  /** 最终画布尺寸（照片 + 边框扩展 / 背景外扩） */
  frameW: number
  frameH: number
}

/**
 * 把照片与一组水印图层合成绘制到 ctx 上：先按图层列表从外到内画出边框层
 * （列表越靠前越贴近照片），再画照片与文字 / 图片水印。
 * 与渲染 Worker 的画布扩展顺序完全一致。返回照片偏移与最终画布尺寸。
 * 有背景水印时：背景铺满最终画布，照片浮于其上；文字 / 图片水印始终
 * 以「照片区域」为坐标系（背景属于水印装饰，不参与锚点计算），
 * 因此背景外扩只改变照片在画布中的占比，不会把水印往画布边缘拽。
 */
export function paintComposed(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  sampleBmp: ImageBitmap,
  baseW: number,
  baseH: number,
  layers: WatermarkLayer[],
  assets: AssetMap,
): PaintComposedResult {
  const bgLayers = layers.filter(
    (l): l is BackgroundLayer => l.type === 'background' && l.visible,
  )
  const borders = layers.filter(
    (l): l is Extract<WatermarkLayer, { type: 'border' }> => l.type === 'border' && l.visible,
  )
  const others = layers.filter((l) => l.type !== 'border' && l.type !== 'background')

  if (bgLayers.length > 0) {
    // 背景水印：布局与绘制走 core/bg.ts 共享实现（Worker / 预览 / 样张同源）
    const bg = bgLayers[0]
    const layout = layoutBackgroundFrame(bg, baseW, baseH, backgroundAspect(bg, baseW, baseH))
    const band = paintBorderBand(sampleBmp, borders)
    // 列表靠前者更贴近照片（更上层）：从列表末尾往前铺
    for (let i = bgLayers.length - 1; i >= 0; i--) {
      const b = bgLayers[i]
      const src: ImageBitmap | OffscreenCanvas | null =
        b.source === 'custom' ? (assets.get(b.assetId ?? '') ?? null) : sampleBmp
      if (!src) continue
      ctx.drawImage(
        renderBlurredCover(src, layout.frameW, layout.frameH, blurRadiusPx(b, layout.frameW, layout.frameH)),
        0,
        0,
      )
      paintOverlay(ctx, b, layout.frameW, layout.frameH)
    }
    paintPhotoOnBackground(ctx, band, baseW, baseH, layout, bg, borders)
    // 水印坐标系是照片区域（不是整幅画布）：背景外扩只改变照片占比
    ctx.save()
    ctx.translate(layout.photoX, layout.photoY)
    drawLayers(ctx, layout.photoW, layout.photoH, others, assets)
    ctx.restore()
    return {
      photoX: layout.photoX,
      photoY: layout.photoY,
      photoW: layout.photoW,
      photoH: layout.photoH,
      frameW: layout.frameW,
      frameH: layout.frameH,
    }
  }

  let extL = 0
  let extT = 0
  let extR = 0
  let extB = 0
  // 边框宽度是长边 1000px 基准的设计像素，先按样张长边折算
  const unit = wmUnit(baseW, baseH)
  for (const b of borders) {
    extL += b.left * unit
    extT += b.top * unit
    extR += b.right * unit
    extB += b.bottom * unit
  }
  const frameW = baseW + extL + extR
  const frameH = baseH + extT + extB
  // 从最外层往里逐层画边框色，最后画照片与水印
  let rx = 0
  let ry = 0
  let rw = frameW
  let rh = frameH
  for (let i = borders.length - 1; i >= 0; i--) {
    const b = borders[i]
    const bt = b.top * unit
    const br = b.right * unit
    const bb = b.bottom * unit
    const bl = b.left * unit
    ctx.fillStyle = b.colorTop
    ctx.fillRect(rx, ry, rw, bt)
    ctx.fillStyle = b.colorBottom
    ctx.fillRect(rx, ry + rh - bb, rw, bb)
    ctx.fillStyle = b.colorLeft
    ctx.fillRect(rx, ry + bt, bl, rh - bt - bb)
    ctx.fillStyle = b.colorRight
    ctx.fillRect(rx + rw - br, ry + bt, br, rh - bt - bb)
    rx += bl
    ry += bt
    rw -= bl + br
    rh -= bt + bb
  }
  ctx.drawImage(sampleBmp, rx, ry)
  ctx.save()
  ctx.translate(rx, ry)
  drawLayers(ctx, baseW, baseH, others, assets)
  ctx.restore()
  return { photoX: rx, photoY: ry, photoW: baseW, photoH: baseH, frameW, frameH }
}

/**
 * 位图版样张：读取 @/assets 里的品牌底图（Vite 会把它们打进构建产物）。
 * 素材缺失或被拦截时回退到手绘样张，画布不会空着——工作室仍然可用。
 */
export async function loadSampleBitmap(
  variant: { url: string; w: number; h: number } = SAMPLE_VARIANTS.landscape,
): Promise<ImageBitmap> {
  try {
    const img = new Image()
    // 先挂事件再设 src：缓存命中也一定会走 onload，不会漏掉回调
    const ready = new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error('样张素材加载失败'))
    })
    img.src = variant.url
    await ready
    return await createImageBitmap(img)
  } catch {
    // 素材缺失时回退到手绘样张：工作室仍然可用，只是看不到品牌底图
    const oc = new OffscreenCanvas(variant.w, variant.h)
    const ctx = oc.getContext('2d') as OffscreenCanvasRenderingContext2D
    drawSample(ctx, variant.w, variant.h)
    return await createImageBitmap(oc)
  }
}

/** 素材 dataUrl → 位图（模板缩略图渲染用） */
async function assetBitmaps(list: SerializedAsset[]): Promise<AssetMap> {
  const m: AssetMap = new Map()
  for (const a of list) {
    try {
      const blob = await (await fetch(a.dataUrl)).blob()
      m.set(a.id, await createImageBitmap(blob))
    } catch {
      /* 跳过无效素材 */
    }
  }
  return m
}

/** 模板缩略图的样张位图：模块内惰性生成一份供各处复用 */
let thumbSampleBmp: ImageBitmap | null = null
/** 首次解码进行中的 Promise：并发调用共用同一次解码，不各自产出一份位图 */
let thumbSampleLoading: Promise<ImageBitmap> | null = null
async function ensureThumbSample(): Promise<ImageBitmap> {
  if (thumbSampleBmp) return thumbSampleBmp
  if (!thumbSampleLoading) {
    thumbSampleLoading = loadSampleBitmap(SAMPLE_VARIANTS.landscape).then(
      (bmp) => {
        thumbSampleBmp = bmp
        thumbSampleLoading = null
        return bmp
      },
      (err: unknown) => {
        thumbSampleLoading = null
        throw err
      },
    )
  }
  return thumbSampleLoading
}

/** 模板缩略图：在画布上按样张构图渲染一组水印图层（令牌替换为样例值，含边框层） */
export async function renderTemplateThumb(
  canvas: HTMLCanvasElement,
  layers: WatermarkLayer[],
  assets: SerializedAsset[],
): Promise<void> {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  // 异步资源全部备齐之后才开始碰 ctx：量尺寸 → 设变换 → 绘制必须一气呵成。
  // 中间只要有一次 await，同一个画布上的并发调用就会在彼此的 translate/scale
  // 之上再叠一层（进文件夹后第一张模板缩略图被画小一圈的根因）
  const sample = await ensureThumbSample()
  const bmps = await assetBitmaps(assets)
  try {
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const rect = canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const cw = Math.max(1, Math.round(rect.width * dpr))
    const ch = Math.max(1, Math.round(rect.height * dpr))
    if (canvas.width !== cw) canvas.width = cw
    if (canvas.height !== ch) canvas.height = ch
    const resolved = layers.map((l) =>
      l.type === 'text' ? { ...l, content: resolveTokens(l.content, SAMPLE_EXIF, '样张') } : l,
    )
    // 先算含边框 / 背景外扩的最终画布尺寸，再按容器适应。
    // 基准尺寸以样张位图自身为准：素材换了尺寸也不会错位
    const baseW = sample.width
    const baseH = sample.height
    let extL = 0
    let extT = 0
    let extR = 0
    let extB = 0
    for (const l of resolved) {
      if (l.type === 'border' && l.visible) {
        const unit = wmUnit(baseW, baseH)
        extL += l.left * unit
        extT += l.top * unit
        extR += l.right * unit
        extB += l.bottom * unit
      }
    }
    let frameW = baseW + extL + extR
    let frameH = baseH + extT + extB
    // 背景水印决定画布尺寸（照片浮于背景之上，与导出同一布局）
    const bg = resolved.find((l): l is BackgroundLayer => l.type === 'background' && l.visible)
    if (bg) {
      const layout = layoutBackgroundFrame(bg, baseW, baseH, backgroundAspect(bg, baseW, baseH))
      frameW = layout.frameW
      frameH = layout.frameH
    }
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, cw, ch)
    const fit = Math.min(cw / frameW, ch / frameH)
    ctx.translate((cw - frameW * fit) / 2, (ch - frameH * fit) / 2)
    ctx.scale(fit, fit)
    paintComposed(ctx, sample, baseW, baseH, resolved, bmps)
    ctx.restore()
  } finally {
    for (const b of bmps.values()) b.close()
  }
}
