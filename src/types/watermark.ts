export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'soft-light'
  | 'difference'
  | 'luminosity'

export interface TileOptions {
  enabled: boolean
  /** 水平间距，占图层宽度的百分比 */
  gapX: number
  /** 垂直间距，占图层高度的百分比 */
  gapY: number
}

export interface BaseLayer {
  id: string
  name: string
  visible: boolean
  /**
   * 定位锚点（九宫格）。图层定位点 = 锚点 + 偏移。
   */
  anchor: AnchorPreset
  /**
   * 自定义锚点的参照物：
   * - image（缺省，兼容旧数据）：图片本身的九宫格；
   * - layer：绑定另一个水印图层，定位点跟随父图层包围盒上的参考点
   *   （父级移动 / 旋转，子级一起走）；
   * - custom：图片内的任意坐标（anchorX / anchorY 百分比）。
   */
  anchorMode?: 'image' | 'layer' | 'custom'
  /** anchorMode = layer：父图层 id（只能是文本 / 图片图层） */
  anchorParentId?: string
  /** anchorMode = layer：父图层包围盒上的九宫格参考点 */
  anchorParent?: AnchorPreset
  /** anchorMode = custom：定位点占图片宽 / 高的百分比（0–100） */
  anchorX?: number
  anchorY?: number
  /**
   * 相对锚点的水平偏移（可为负）。单位是「长边 1000px 参考画布上的像素」，
   * 渲染时按照片长边等比换算（见 core/wmUnits.ts）——同一套水印在任意
   * 分辨率的照片上保持相同的边距比例，界面上的数字不随照片变化。
   */
  offsetX: number
  /** 相对锚点的垂直偏移（同上，1000px 长边基准的设计像素） */
  offsetY: number
  /** 基准尺寸占图片长边的百分比 */
  scale: number
  /** 旋转角度（度） */
  rotation: number
  /** 不透明度 0-100 */
  opacity: number
  blend: BlendMode
  tile: TileOptions
}

export interface TextShadow {
  enabled: boolean
  blur: number
  opacity: number
  x: number
  y: number
}

export interface TextStroke {
  enabled: boolean
  width: number
  color: string
}

export interface TextBackground {
  enabled: boolean
  color: string
  opacity: number
  padding: number
  radius: number
}

export interface TextLayer extends BaseLayer {
  type: 'text'
  content: string
  fontFamily: string
  fontWeight: number
  italic: boolean
  color: string
  /** 字距（字号百分比） */
  letterSpacing: number
  lineHeight: number
  align: 'left' | 'center' | 'right'
  /**
   * 文字框锚点（九宫格）：文字框（含背景条）的哪个位置对准定位点。
   * 缺省按「居中」处理（定位点落在框中心），兼容旧数据。
   */
  boxAnchor?: AnchorPreset
  shadow: TextShadow
  stroke: TextStroke
  background: TextBackground
}

export interface ImageLayer extends BaseLayer {
  type: 'image'
  assetId: string
  /** 宽高比（宽/高） */
  aspect: number
}

/**
 * 边框水印：在图片四周向外扩展画布，逐边独立控制宽度与颜色。
 * 宽度为设计像素（长边 1000px 基准），可叠加多层（图层列表靠前者更贴近照片）。
 * linked 为「四边同步」模式（缺省开启）：调整任一边同步四边；
 * 一旦各边数值不一致则自动断开，重新调至一致后可再次开启。
 */
export interface BorderLayer {
  id: string
  type: 'border'
  name: string
  visible: boolean
  linked?: boolean
  top: number
  right: number
  bottom: number
  left: number
  colorTop: string
  colorRight: string
  colorBottom: string
  colorLeft: string
}

/**
 * 背景水印：在图片外部扩展画布并铺一张背景图（装饰性水印），照片浮于
 * 背景之上。背景图默认取当前照片自身（模糊填充效果），也可指定素材图；
 * 「仅当前照片使用」的自定义背景由水印 store 的 bgOverrides 按照片 id
 * 记录，不进图层 JSON。渲染叠放自下而上：背景图 → 照片（可缩放 / 偏移 /
 * 圆角 / 阴影）→ 边框环带（有背景时边框只画在照片外围，不再扩展画布）
 * → 文字 / 图片水印。
 * 列表语义与其他图层一致：靠前者更贴近照片（画在更上层）。
 */
export interface BackgroundLayer {
  id: string
  type: 'background'
  name: string
  visible: boolean
  /** 背景图来源：self = 当前照片自身；custom = 指定素材图 */
  source: 'self' | 'custom'
  /** source 为 custom 时的素材 id 与宽高比（宽/高） */
  assetId?: string
  aspect?: number
  /** 画布外扩模式：background = 按背景图宽高比适配（缺省）；custom = 手动控制横 / 纵外扩 */
  fit: 'background' | 'custom'
  /**
   * 画幅比例预设（fit=background 时生效）：free = 按背景图比例（缺省，兼容
   * 旧数据）；其余见 BG_RATIO_PRESETS（1:1 / 4:5 / 3:2 / 16:9，画布方向
   * 跟随照片方向）。
   */
  ratio?: string
  /** fit=background：外扩程度 0-100 —— 照片在画布中的面积占比余量 */
  expand: number
  /** fit=custom：水平 / 垂直外扩，占照片对应边长的百分比（两侧对称） */
  expandX: number
  expandY: number
  /** 高斯模糊强度 0-100，按画布长边百分比折算模糊半径 */
  blur: number
  /**
   * 颜色遮罩：铺在背景图之上、照片之下的纯色叠层。
   * overlayOpacity 0 = 关闭（缺省，兼容旧数据）；颜色为任意 CSS hex。
   */
  overlayColor?: string
  overlayOpacity?: number
  /** 照片缩放百分比 30-150（100 = 原尺寸），超出画布部分被裁掉 */
  photoScale: number
  /** 照片相对画布中心的偏移（设计像素，长边 1000px 基准） */
  offsetX: number
  offsetY: number
  /** 照片圆角（设计像素，长边 1000px 基准），作用于照片 + 边框环带的组合外轮廓 */
  radius: number
  /** 照片在背景上的投影强度 0-100 */
  shadow: number
}

export type WatermarkLayer = TextLayer | ImageLayer | BorderLayer | BackgroundLayer

export interface SerializedAsset {
  id: string
  name: string
  dataUrl: string
  aspect: number
}

export interface WatermarkTemplate {
  id: string
  name: string
  builtin?: boolean
  createdAt?: number
  updatedAt?: number
  /** 署名（作者 / 工作室），随模板保存与导出 */
  author?: string
  /** 说明：这个模板的用途与用法 */
  description?: string
  /** 自选的卡片封面（JPEG data URL）；缺省 = 按图层自动渲染缩略图 */
  thumbnail?: string
  layers: WatermarkLayer[]
  assets: SerializedAsset[]
}

export type AnchorPreset =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'middle-left'
  | 'middle-center'
  | 'middle-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right'

/** 旧版内置模板误用中文令牌（{机型} 等）；令牌键实为英文，读入时一次性改写 */
const CN_TOKEN_KEYS: Record<string, string> = {
  机型: 'Model',
  镜头: 'Lens',
  光圈: 'Aperture',
  快门: 'Shutter',
  感光度: 'ISO',
  焦距: 'FocalLength',
  拍摄日期: 'DateTime',
  作者: 'Artist',
  文件名: 'FileName',
}

function migrateTokens(text: string): string {
  return text.replace(
    /\{(机型|镜头|光圈|快门|感光度|焦距|拍摄日期|作者|文件名)\}/g,
    (_, cn: string) => `{${CN_TOKEN_KEYS[cn]}}`,
  )
}

/** 旧版百分比坐标 → 锚点 + 偏移 的迁移；文字框锚点缺省跟随定位锚点。 */
export function migrateLayer<T extends WatermarkLayer>(l: T): T {
  // 边框 / 背景层没有锚点 / 偏移几何，原样保留
  if (l.type === 'border' || l.type === 'background') return l
  let out = l
  if (!('anchor' in l) || typeof l.anchor !== 'string') {
    const legacy = l as unknown as { x?: number; y?: number }
    const x = typeof legacy.x === 'number' ? legacy.x : 50
    const y = typeof legacy.y === 'number' ? legacy.y : 50
    const col = x < 25 ? 0 : x < 75 ? 1 : 2
    const row = y < 25 ? 0 : y < 75 ? 1 : 2
    const anchor = (['top', 'middle', 'bottom'][row] +
      '-' +
      (['left', 'center', 'right'][col] as string)) as AnchorPreset
    const rest = { ...l } as Record<string, unknown>
    delete rest.x
    delete rest.y
    out = { ...rest, anchor, offsetX: x - col * 50, offsetY: y - row * 50 } as T
  }
  if (out.type === 'text') {
    const patch: Partial<TextLayer> = {}
    // 文字框缺省对齐定位锚点：贴边文字向图内展开，默认框中心会压在角落定位点上越界
    if (!out.boxAnchor) patch.boxAnchor = out.anchor
    // 中文令牌改写为英文键，存量图层与旧模板一并修复
    const content = migrateTokens(out.content)
    if (content !== out.content) patch.content = content
    if (patch.boxAnchor || patch.content !== undefined) return { ...out, ...patch } as T
  }
  return out
}

/**
 * 偏移单位迁移：更早的数据按「图片长边百分比」存储，后来改成 px。
 * 那个 px 是原图尺度；现在统一为「长边 1000px 参考画布」的设计像素，
 * 数值本身不变，这里只是把百分比按 1000px 基准折算（百分比数值 ×10）。
 */
export function migrateOffsetsToPx<T extends WatermarkLayer>(l: T): T {
  // 边框 / 背景层没有偏移字段
  if (l.type === 'border' || l.type === 'background') return l
  return {
    ...l,
    offsetX: Math.round(l.offsetX * 10),
    offsetY: Math.round(l.offsetY * 10),
  }
}

export type TextLayerPatch = Partial<Omit<TextLayer, 'type'>>
export type ImageLayerPatch = Partial<Omit<ImageLayer, 'type'>>
export type BorderLayerPatch = Partial<Omit<BorderLayer, 'type'>>
export type BackgroundLayerPatch = Partial<Omit<BackgroundLayer, 'type'>>
export type LayerPatch = TextLayerPatch | ImageLayerPatch | BorderLayerPatch | BackgroundLayerPatch
