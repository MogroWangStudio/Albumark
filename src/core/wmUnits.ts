/**
 * 水印几何数值的单位基准。
 *
 * 水印面板里以 px 呈现的数值（图层偏移、边框宽度、背景照片偏移 / 圆角、
 * 文字大小）都不是「原图固定像素」，而是**长边 1000px 的参考画布上的像素**。
 * 渲染时统一乘以「当前照片长边 ÷ 1000」，所以同一套水印在 1000px 的样张与
 * 6000px 的原图上保持完全相同的视觉比例；数值本身在任何照片上都显示同一个数。
 *
 * 唯一入口：所有换算都走 wmUnit()，不要在组件里各写一份 `/ 1000`。
 */
export const WM_REF_LONG = 1000

/** 设计像素 → 当前坐标系像素的系数（w / h 为水印坐标系里的照片矩形尺寸） */
export function wmUnit(w: number, h: number): number {
  return Math.max(1, Math.max(w, h)) / WM_REF_LONG
}

/** 当前坐标系像素 → 设计像素（拖动写回、滑杆换算用） */
export function wmDesignPx(px: number, w: number, h: number): number {
  return px / wmUnit(w, h)
}
