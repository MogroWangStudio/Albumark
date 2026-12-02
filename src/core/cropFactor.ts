/**
 * 等效焦距换算：物理焦距 × 机身裁切系数 = 35mm 等效焦距。
 *
 * 系数按可靠程度依次取自三处，取到即止——
 * 1. 相机自己写的 FocalLengthIn35mmFormat：同一机身换镜头、开数码变焦时
 *    系数各不相同，只有相机给的值是准的（手机、无人机、运动相机基本都写）；
 * 2. 机身画幅表：厂商标称的换算倍率（APS-C 约 1.5 / 1.6、4/3 画幅 2、
 *    全画幅 1），输出与相机宣传口径一致，也不受照片被缩放过的干扰；
 * 3. 焦平面分辨率 + EXIF 像素尺寸 → 传感器物理尺寸：画幅表没收录的机身
 *    （徕卡 M、电影机等）用这个；照片被第三方工具缩放且没同步改焦平面
 *    分辨率时会偏，所以只在有机型可查时不采信。
 */

import type { ExifSummary } from '@/types/image'

/** 35mm 全画幅对角线（mm）：√(36² + 24²) */
const FULL_FRAME_DIAG = Math.hypot(36, 24)

/** exifr 解析出的画幅相关原始字段（枚举值默认已翻译成字符串） */
export interface FocalPlaneTags {
  Make?: unknown
  Model?: unknown
  FocalLengthIn35mmFormat?: unknown
  FocalPlaneXResolution?: unknown
  FocalPlaneYResolution?: unknown
  FocalPlaneResolutionUnit?: unknown
  ExifImageWidth?: unknown
  ExifImageHeight?: unknown
  ImageWidth?: unknown
  ImageHeight?: unknown
}

function positive(n: unknown): number | undefined {
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : undefined
}

/** 焦距文本：取整到 1mm；不足 0.5mm 的极端值保留一位小数，不输出 0mm */
export function focalText(mm: number): string {
  const r = Math.round(mm)
  return r > 0 ? `${r}mm` : `${Math.round(mm * 10) / 10}mm`
}

/** FocalPlaneResolutionUnit → 每单位多少毫米；缺省按 EXIF 规范视为英寸 */
function unitMm(unit: unknown): number | undefined {
  if (unit === undefined) return 25.4
  if (unit === 2 || unit === 'Inch') return 25.4
  if (unit === 3 || unit === 'Centimeter') return 10
  if (unit === 4 || unit === 'Millimeter') return 1
  if (unit === 5 || unit === 'Micrometer') return 0.001
  // 1「无绝对单位」或未知取值：分辨率数字没有意义
  return undefined
}

/**
 * 焦平面分辨率 → 传感器物理尺寸 → 裁切系数。
 * 算出离谱的画幅（比 44×33 中画幅还大、比手机长焦还小）视为数据不自洽。
 */
export function cropFromFocalPlane(t: FocalPlaneTags): number | undefined {
  const xRes = positive(t.FocalPlaneXResolution)
  const yRes = positive(t.FocalPlaneYResolution)
  const unit = unitMm(t.FocalPlaneResolutionUnit)
  const w = positive(t.ExifImageWidth) ?? positive(t.ImageWidth)
  const h = positive(t.ExifImageHeight) ?? positive(t.ImageHeight)
  if (!xRes || !yRes || unit === undefined || !w || !h) return undefined
  const crop = FULL_FRAME_DIAG / Math.hypot((w / xRes) * unit, (h / yRes) * unit)
  return crop >= 0.5 && crop <= 20 ? crop : undefined
}

interface BodyRule {
  make: RegExp
  model: RegExp
  crop: number
}

const FF = 1
const CROP_15 = 1.5
const CROP_16 = 1.6
const MFT = 2
const ONE_INCH = 2.7
/** 44×33 中画幅 */
const MF_4433 = 0.79
/** 53×40 中画幅 */
const MF_5340 = 0.65

/**
 * 常见机身的标称裁切系数，自上而下首条命中即止。
 * 只收录画幅明确、型号规律清楚的机身；小巧的 DC 与手机不收
 * （同一机身多颗镜头、系数各不相同，只能靠相机给的 35mm 等效值）。
 * 新增机型时保持「全画幅 / 特例在前，宽泛规则在后」的顺序。
 */
const BODY_RULES: BodyRule[] = [
  // 富士：GFX 为中画幅；X 卡口与 X100 系列为 APS-C
  { make: /FUJIFILM/i, model: /^GFX/, crop: MF_4433 },
  { make: /FUJIFILM/i, model: /^(FINEPIX )?X(-(T|H|E|PRO|M|A)\d|100|70|-S\d{2})/i, crop: CROP_15 },
  // 奥之心 / 奥林巴斯：OM、E-M、E-P、PEN 与早期 4/3 单反同为 4/3 画幅
  { make: /OLYMPUS|OM SYSTEM|OM DIGITAL/i, model: /^(OM-|E-(?!10$|20)|PEN|EM\b)/i, crop: MFT },
  // 佳能 EOS（型号带 Canon 前缀）：全画幅
  {
    make: /CANON/i,
    model: /^(CANON )?EOS[- ](1D|3D|5D|6D|R1\b|R3\b|R5\b|R6\b|R8\b|RP\b|R\b)/i,
    crop: FF,
  },
  // 佳能 EOS：APS-C（RF-S 机型、M 系列、单反与 Rebel / Kiss）
  {
    make: /CANON/i,
    model: /^(CANON )?EOS[- ](R7\b|R10\b|R50(V)?\b|R100\b|M(\d|Mark\b|\b)|REBEL|KISS|DIGITAL|\d+D[A-Z]?\b|D(30|60)\b)/i,
    crop: CROP_16,
  },
  // 尼康 Z（型号带 NIKON 前缀）：DX 机型在前，其余（Z5 / Z6 / Z7 / Z8 / Z9 / Zf）为全画幅
  { make: /NIKON/i, model: /^NIKON\s?Z\s?(30|40|50|FC)(II)?$/i, crop: CROP_15 },
  { make: /NIKON/i, model: /^NIKON\s?Z/i, crop: FF },
  // 尼康 1：1 英寸
  { make: /NIKON/i, model: /^(NIKON\s?1\s?)?[JSV]\s?\d$|^(NIKON\s?1\s?)?AW1$/i, crop: ONE_INCH },
  // 尼康单反：1/2/3/4/5/6 系与 Df / D6xx / D7xx / D8xx 为全画幅，其余 DX
  {
    make: /NIKON/i,
    model: /^(NIKON )?D(1|2|3|4|5|6)(H|X|S)?S?$|^(NIKON )?D(F|700|750|780|800E?|810A?|850|600|610)$/i,
    crop: FF,
  },
  { make: /NIKON/i, model: /^(NIKON )?D\d{2,4}[A-Z]{0,2}$/i, crop: CROP_15 },
  // 索尼 E 卡口：型号首位 1 / 7 / 9 为全画幅，3–6 为 APS-C
  { make: /SONY/i, model: /^ILCE-(1|7|9)/i, crop: FF },
  { make: /SONY/i, model: /^ILCE-[3456Q]/i, crop: CROP_15 },
  { make: /SONY/i, model: /^ILME-(FX3|FX2|FR7|FR8)\b/i, crop: FF },
  { make: /SONY/i, model: /^ILME-FX30|^NEX-|^ILCA-/i, crop: CROP_15 },
  { make: /SONY/i, model: /^ZV-E1\b|^DSC-RX1(R(M2| II)?)?\b/i, crop: FF },
  { make: /SONY/i, model: /^ZV-E10/i, crop: CROP_15 },
  { make: /SONY/i, model: /^ZV-1|^DSC-RX(0|10|100)/i, crop: ONE_INCH },
  // 索尼 A 卡口：A900 / A850 / A99 为全画幅，其余 APS-C
  { make: /SONY/i, model: /^(SLT-|DSLR-)?A(99|850|900)(II|V)?\b/i, crop: FF },
  { make: /SONY/i, model: /^(SLT-|DSLR-)?A\d{2,3}(II|V)?$/i, crop: CROP_15 },
  // 松下：G 系列为 4/3 画幅，S 系列为全画幅
  { make: /PANASONIC/i, model: /^(DC|DMC)-G/i, crop: MFT },
  { make: /PANASONIC/i, model: /^(DC|DMC)-S/i, crop: FF },
  // 宾得（理光映像时代的 Make 是 RICOH，型号仍以 PENTAX 开头）
  { make: /PENTAX|RICOH/i, model: /^PENTAX\s?645/i, crop: MF_4433 },
  { make: /PENTAX|RICOH/i, model: /^PENTAX\s?K-?1\b/i, crop: FF },
  { make: /PENTAX|RICOH/i, model: /^PENTAX\s?K(-|\d|[A-Z]{1,2}\b)/i, crop: CROP_15 },
  // 理光 GR（APS-C）；更早的 GR DIGITAL 是小底，不在此列
  { make: /RICOH/i, model: /RICOH GR( III| IIIx| II)?$/i, crop: CROP_15 },
  // 三星 NX
  { make: /SAMSUNG/i, model: /^NX(?! ?MINI)/i, crop: CROP_15 },
  // 适马 fp
  { make: /SIGMA/i, model: /^FP( L)?$/i, crop: FF },
  // 哈苏
  { make: /HASSELBLAD/i, model: /^(X1D|X2D|907X|CFV II|H6D-50C|H5D-50C)/i, crop: MF_4433 },
  { make: /HASSELBLAD/i, model: /^(H6D-100C|H6D-400C|H5D-60|H4D-60)/i, crop: MF_5340 },
  // 徕卡：M8 是 APS-H 特例，其余数码 M 与 Q / SL 为全画幅
  { make: /LEICA/i, model: /^M8/i, crop: 1.33 },
  { make: /LEICA/i, model: /^M|^Q|^SL/i, crop: FF },
  { make: /LEICA/i, model: /^S[23]\b/i, crop: 0.8 },
  { make: /LEICA/i, model: /^(CL|TL|T\b|D-LUX 7)/i, crop: CROP_15 },
]

/** 机身画幅表：返回标称裁切系数，没收录返回 undefined。 */
export function bodyCropFactor(make?: unknown, model?: unknown): number | undefined {
  if (typeof make !== 'string' || typeof model !== 'string') return undefined
  const m = make.trim()
  const p = model.trim()
  if (!m || !p) return undefined
  for (const rule of BODY_RULES) {
    if (rule.make.test(m) && rule.model.test(p)) return rule.crop
  }
  return undefined
}

/**
 * 解析 35mm 等效焦距（mm）。三级来源见文件头；三处都取不到返回 undefined。
 */
export function equivalentFocalLength(
  raw: FocalPlaneTags,
  focalLength?: number,
): number | undefined {
  const declared = positive(raw.FocalLengthIn35mmFormat)
  if (declared) return declared
  if (!focalLength) return undefined
  const nominal = bodyCropFactor(raw.Make, raw.Model)
  if (nominal) return focalLength * nominal
  const measured = cropFromFocalPlane(raw)
  if (measured) return focalLength * measured
  return undefined
}

/** 等效焦距与物理焦距输出一致（全画幅机身，或相机把两者写成同一个值）。 */
export function eqFocalSame(exif?: ExifSummary): boolean {
  return (
    !!exif?.focalLength &&
    !!exif.focalLength35 &&
    Math.round(exif.focalLength) === Math.round(exif.focalLength35)
  )
}
