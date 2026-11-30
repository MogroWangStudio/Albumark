/**
 * 照片墙：工作项目里的照片排成几条斜行缓慢流动。
 *
 * 条带预合成：每行一次性把整行照片画进离屏画布，之后每帧只做平铺
 * drawImage——逐帧去 cover 裁切几十张图是做不动的。主题色遮罩的渐变
 * 对象按「尺寸 + 配色」缓存，不再每帧新建。
 *
 * 增量重建 + 交叉淡入：照片整批换新（或窗口尺寸变化）时只标记过期，下一帧
 * 在后台解码；新条带就绪后不是原地替换，而是旧条带淡出、新条带淡入
 * （滚动位置衔接，画面不跳）。首次从空到有同样是淡入。调用方只在整批照片
 * 都备好后才 setPhotos——逐张到位会让条带反复重建，正是闪烁跳动的来源。
 */

import { withAlpha } from './color'
import type { FxFrame, WorkspaceFx } from './types'

interface Band {
  strip: CanvasImageSource
  stripW: number
  cellH: number
  y: number
  speed: number
  offset: number
  angle: number
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const im = new Image()
    im.onload = () => resolve(im)
    im.onerror = () => resolve(null)
    im.src = url
  })
}

function makeCanvas(w: number, h: number): OffscreenCanvas | HTMLCanvasElement {
  return typeof OffscreenCanvas !== 'undefined'
    ? new OffscreenCanvas(w, h)
    : Object.assign(document.createElement('canvas'), { width: w, height: h })
}

/** 带种子的洗牌：每次重建成一样的顺序，增量到位时墙不会来回跳 */
function seededShuffle<T>(list: T[], seed: number): T[] {
  let s = seed >>> 0
  const rand = (): number => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[list[i], list[j]] = [list[j]!, list[i]!]
  }
  return list
}

/** 一行最多铺多少张不同的照片（再多只是重复，条带却按张数变长、吃显存） */
const MAX_PER_ROW = 16

/** 新旧条带交叉淡入的时长（秒） */
const FADE_S = 0.6

/** 平滑步进：两头慢、中间快，淡入淡出不显得机械 */
function smooth(t: number): number {
  return t * t * (3 - 2 * t)
}

function buildBand(
  imgs: HTMLImageElement[],
  row: number,
  cellH: number,
  w: number,
  surface: string,
  offset: number | undefined,
): Band {
  const cellW = Math.round((cellH * 4) / 3)
  const count = Math.max(3, Math.ceil((w + cellH * 3) / cellW) + 2, Math.min(imgs.length, MAX_PER_ROW))
  const stripW = cellW * count
  const strip = makeCanvas(stripW, cellH)
  const sc = strip.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
  if (sc) {
    const order = seededShuffle([...imgs], row + 1)
    // 格间留缝：不留缝的话整面墙会连成一片色块，读不出「一张张照片」
    const gap = Math.max(4, Math.round(cellH * 0.05))
    const iw = cellW - gap * 2
    const ih = cellH - gap * 2
    for (let i = 0; i < count; i++) {
      const img = order[i % order.length]
      const x = i * cellW + gap
      sc.save()
      sc.beginPath()
      if (typeof sc.roundRect === 'function') sc.roundRect(x, gap, iw, ih, 6)
      else sc.rect(x, gap, iw, ih)
      sc.clip()
      if (img) {
        // cover 裁切进格子
        const s = Math.max(iw / img.naturalWidth, ih / img.naturalHeight)
        const dw = img.naturalWidth * s
        const dh = img.naturalHeight * s
        sc.drawImage(img, x + (iw - dw) / 2, gap + (ih - dh) / 2, dw, dh)
      } else {
        sc.fillStyle = surface
        sc.fillRect(x, gap, iw, ih)
      }
      sc.restore()
    }
  }
  const dir = row % 2 === 0 ? 1 : -1
  return {
    strip,
    stripW,
    cellH,
    y: -cellH * 0.3 + row * cellH * 0.9,
    speed: dir * (9 + row * 3),
    offset: offset ?? Math.random() * stripW,
    angle: dir * 2.6,
  }
}

export interface PhotosFx extends WorkspaceFx {
  /** 换一批照片（对象 URL 列表）；新条带解码完成前旧的继续显示 */
  setPhotos(urls: string[]): void
}

export function createPhotosFx(): PhotosFx {
  let urls: string[] = []
  /** 条带与「当前照片 + 画布尺寸」不一致：下一帧在后台重建 */
  let stale = true
  let building = false
  let bands: Band[] = []
  /** 正在淡出的上一批条带；null = 没有在过渡 */
  let fading: Band[] | null = null
  /** 当前淡入进度 0 → 1；1 = 画面稳定 */
  let fade = 1
  let mask: CanvasGradient | null = null
  let maskKey = ''

  /** 照片键：内容相同就不重建条带，避免重复发布引发的无谓淡入 */
  let key = ''

  function setPhotos(next: string[]): void {
    const nextKey = next.join('\n')
    if (nextKey === key) return
    key = nextKey
    urls = next
    stale = true
  }

  function reset(): void {
    stale = true
    mask = null
    maskKey = ''
  }

  async function rebuild(f: FxFrame): Promise<void> {
    building = true
    // 先把「过期」清掉：等待解码期间若又来了新照片 / 尺寸变化，
    // 会重新标记，结束时不能把它盖回去（否则那一次变化就丢了——
    // 首次启动时第一张封面到位后墙永远只显示一张，就是这么来的）
    stale = false
    try {
      const imgs = (await Promise.all(urls.map(loadImage))).filter((x): x is HTMLImageElement => !!x)
      const next = imgs.length ? buildAll(imgs, f.w, f.h, f.palette.surface, bands) : []
      if (fade < 1) {
        // 上一次淡入还没走完：直接换成更新的条带，沿当前进度继续
        bands = next
      } else {
        fading = bands.length ? bands : null
        bands = next
        fade = 0
      }
    } catch {
      bands = []
    } finally {
      building = false
    }
  }

  function buildAll(imgs: HTMLImageElement[], w: number, h: number, surface: string, old: Band[]): Band[] {
    const rows = h > 800 ? 5 : 4
    const cellH = Math.max(64, Math.round((h * 1.1) / rows))
    return Array.from({ length: rows }, (_, i) =>
      buildBand(imgs, i, cellH, w, surface, old[i]?.offset),
    )
  }

  /** 画一批条带并推进各自的滚动位置；alpha ≤ 0 时整批跳过 */
  function paintBands(ctx: FxFrame['ctx'], list: Band[], w: number, dt: number, alpha: number): void {
    if (alpha <= 0) return
    ctx.globalAlpha = alpha
    for (const band of list) {
      band.offset = (((band.offset + band.speed * dt) % band.stripW) + band.stripW) % band.stripW
      ctx.save()
      // 每行绕自身中心轻微倾斜，行与行交错成「墙」
      const cy = band.y + band.cellH / 2
      ctx.translate(w / 2, cy)
      ctx.rotate((band.angle * Math.PI) / 180)
      ctx.translate(-w / 2, -cy)
      for (let x = -band.offset; x < w; x += band.stripW) {
        ctx.drawImage(band.strip, x, band.y)
      }
      ctx.restore()
    }
    ctx.globalAlpha = 1
  }

  function draw(f: FxFrame): boolean {
    const { ctx, w, h, dt } = f
    if (stale && !building) void rebuild(f)
    ctx.fillStyle = f.palette.canvas
    ctx.fillRect(0, 0, w, h)
    // 交叉淡入：旧条带按 (1 − t) 淡出、新条带按 t 淡入；走完即丢掉旧的。
    // 没有旧条带（首次从空到有）时新条带同样从 0 淡入，不从黑底硬切
    if (fade < 1) fade = Math.min(1, fade + dt / FADE_S)
    const t = smooth(fade)
    if (fade < 1) {
      if (fading) paintBands(ctx, fading, w, dt, 1 - t)
      paintBands(ctx, bands, w, dt, t)
    } else {
      fading = null
      paintBands(ctx, bands, w, dt, 1)
    }
    // 主题色遮罩：把照片压回背景，卡片与文字才是主角
    const key = `${w}x${h}|${f.palette.canvas}`
    if (key !== maskKey) {
      maskKey = key
      const c = f.palette.canvas
      const g = ctx.createLinearGradient(0, 0, 0, h)
      g.addColorStop(0, withAlpha(c, 0.55))
      g.addColorStop(0.5, withAlpha(c, 0.32))
      g.addColorStop(1, withAlpha(c, 0.62))
      mask = g
    }
    if (mask) {
      ctx.fillStyle = mask
      ctx.fillRect(0, 0, w, h)
    }
    return true
  }

  return { setPhotos, reset, draw }
}
