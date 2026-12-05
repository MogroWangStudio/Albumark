import type { ExifSummary } from '@/types/image'
import { formatShutter } from './exif'
import { eqFocalSame, focalText } from './cropFactor'

export interface TokenDef {
  key: string
  label: string
  sample: string
}

/** 可插入水印文本的 EXIF 令牌，导出时按每张照片的实际信息替换。 */
export const TOKENS: TokenDef[] = [
  { key: 'Model', label: '机型', sample: 'iPhone 17 Pro' },
  { key: 'Lens', label: '镜头', sample: '6.765mm f/1.6' },
  { key: 'Aperture', label: '光圈', sample: 'f/1.6' },
  { key: 'Shutter', label: '快门', sample: '1/120s' },
  { key: 'ISO', label: '感光度', sample: 'ISO 100' },
  { key: 'FocalLength', label: '焦距', sample: '7mm' },
  { key: 'FocalLength35', label: '等效焦距', sample: '24mm' },
  { key: 'DateTime', label: '拍摄日期', sample: '2026-09-18 10:24' },
  { key: 'Artist', label: '作者', sample: 'MogroWang' },
  { key: 'FileName', label: '文件名', sample: 'DSC01234' },
]

function resolveToken(key: string, exif?: ExifSummary, fileName?: string): string | undefined {
  switch (key) {
    case 'Model':
      return exif?.model
    case 'Make':
      return exif?.make
    case 'Lens':
      return exif?.lens
    case 'Aperture':
      return exif?.fNumber ? `f/${round1(exif.fNumber)}` : undefined
    case 'Shutter':
      return exif?.exposureTime ? formatShutter(exif.exposureTime) : undefined
    case 'ISO':
      return exif?.iso ? `ISO ${exif.iso}` : undefined
    case 'FocalLength':
      return exif?.focalLength ? focalText(exif.focalLength) : undefined
    case 'FocalLength35':
      return exif?.focalLength35 ? focalText(exif.focalLength35) : undefined
    case 'DateTime':
      return exif?.dateTime
    case 'Artist':
      return exif?.artist
    case 'FileName':
      return fileName
    default:
      return undefined
  }
}

function round1(n: number): string {
  return String(Math.round(n * 10) / 10)
}

/**
 * 能解析的令牌名（含没列进 TOKENS 的 `Make`）。缺数据时这类令牌整段留空——
 * 界面早就这么承诺了（「对应令牌会留空」「画幅判断不出时留空」），而实现
 * 一直把原文保留下来，于是缺 EXIF 的照片上会直接印出 `{ISO}` 这样的字面量。
 */
const KNOWN_TOKENS = new Set([...TOKENS.map((t) => t.key), 'Make'])

/** 已知令牌缺失信息时替换为空串，未知令牌保留原文以便发现拼写问题。 */
export function resolveTokens(text: string, exif?: ExifSummary, fileName?: string): string {
  return text.replace(/\{(\w+)\}/g, (raw, key: string) => {
    if (!KNOWN_TOKENS.has(key)) return raw
    return resolveToken(key, exif, fileName) ?? ''
  })
}

/**
 * 工作室样张的示例 EXIF：样张没有真实元数据，令牌按示例值解析，
 * 让模板预览呈现接近成品的观感（各值与 TOKENS 的 sample 一致）。
 * 焦距按 iPhone 的真实写法：物理 6.765mm，35mm 等效 24mm——
 * 「焦距」与「等效焦距」两个令牌在样张上就能看出区别。
 */
export const SAMPLE_EXIF: ExifSummary = {
  make: 'Apple',
  model: 'iPhone 17 Pro',
  lens: '6.765mm f/1.6',
  fNumber: 1.6,
  exposureTime: 1 / 120,
  iso: 100,
  focalLength: 6.765,
  focalLength35: 24,
  dateTime: '2026-09-18 10:24',
  artist: 'MogroWang',
}

/** 内容用到等效焦距令牌时的说明：与物理焦距相同、或画幅无法判断；不需要说明返回空串。 */
export function eqFocalNote(text: string, exif?: ExifSummary): string {
  if (!text.includes('{FocalLength35}')) return ''
  if (eqFocalSame(exif)) return 'same'
  if (exif?.focalLength && exif.focalLength35 === undefined) return 'unknown'
  return ''
}

/** 找出内容中用到、但当前照片解析不出值的令牌（用于常驻缺失警告）。 */
export function missingTokens(
  text: string,
  exif?: ExifSummary,
  fileName?: string,
): TokenDef[] {
  const keys = new Set<string>()
  for (const m of text.matchAll(/\{(\w+)\}/g)) keys.add(m[1])
  const out: TokenDef[] = []
  for (const t of TOKENS) {
    if (!keys.has(t.key)) continue
    if (resolveToken(t.key, exif, fileName) === undefined) out.push(t)
  }
  return out
}
