/** 水印相关的 localStorage 键（持久化与占用统计共用同一份，避免各写各的） */

/** 项目水印配置的分片键前缀，后接 encodeURIComponent(作用域) */
export const WATERMARK_PERSIST_PREFIX = 'albumark.watermark.v4:'
/** 旧版迁移标记（占用统计里归入「遗留数据」） */
export const WATERMARK_MIGRATED_KEY = 'albumark.watermark.v4:migrated'
/** 仍可能残留的旧版分片 / 全局键前缀 */
export const WATERMARK_LEGACY_PREFIXES = ['albumark.watermark.v3:', 'albumark.watermark.v2', 'albumark.watermark.v1']
/** 模板库存储键：当前版本在前，旧版仅用于迁移与占用统计 */
export const TEMPLATE_PERSIST_KEYS = ['albumark.templates.v3', 'albumark.templates.v2'] as const
