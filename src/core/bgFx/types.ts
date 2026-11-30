/**
 * 工作区 canvas 动效的共享约定：组件（WorkspaceBackground.vue）只管帧循环、
 * 帧率节流、画布尺寸与生命周期，每种动效是一个独立的 WorkspaceFx，
 * 只负责「这一帧画什么」。三种动效都遵守同一套约束：
 * - 只画合成友好的内容，不在每帧里调 getComputedStyle；
 * - 能局部重绘的（波纹、标志）只清除并重画发生变化的那块区域；
 * - 返回 false 表示此刻没有内容在动，组件可以停帧，等事件再来唤醒。
 */

/** 当前主题里动效会用到的三个颜色 */
export interface FxPalette {
  canvas: string
  accent: string
  surface: string
}

/** 画一帧时组件提供的环境 */
export interface FxFrame {
  ctx: CanvasRenderingContext2D
  /** 画布尺寸（CSS px；ctx 已按 dpr 设好变换，按 CSS px 画即可） */
  w: number
  h: number
  /** performance.now() */
  now: number
  /** 距上一帧的秒数（首帧为 0，上限 64ms） */
  dt: number
  palette: FxPalette
}

export interface WorkspaceFx {
  /** 画布尺寸或主题色变化后调用：丢弃与旧尺寸 / 旧配色绑定的内部状态 */
  reset(): void
  /**
   * 画一帧。返回 true 表示仍有内容在动，需要继续跑帧；
   * 返回 false 表示可以停帧，之后由外部事件（指针、新照片、定时器）再唤醒。
   */
  draw(f: FxFrame): boolean
}
