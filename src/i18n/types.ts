/** 支持的语言：新增语言时同步注册表与 `messages/<locale>/` 目录 */
export type Locale = 'zh-CN' | 'zh-TW' | 'en' | 'fr' | 'de' | 'es' | 'ja' | 'ko'

export const LANGUAGES: { value: Locale; label: string; hint: string }[] = [
  { value: 'zh-CN', label: '简体中文', hint: 'zh-CN' },
  { value: 'zh-TW', label: '繁體中文', hint: 'zh-TW' },
  { value: 'en', label: 'English', hint: 'en' },
  { value: 'fr', label: 'Français', hint: 'fr' },
  { value: 'de', label: 'Deutsch', hint: 'de' },
  { value: 'es', label: 'Español', hint: 'es' },
  { value: 'ja', label: '日本語', hint: 'ja' },
  { value: 'ko', label: '한국어', hint: 'ko' },
]

/** 语言偏好的白名单校验：设置读档时用它挡住旧版 / 手改坏的值 */
export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && LANGUAGES.some((l) => l.value === value)
}

/** 按系统语言挑一个受支持的语言；都不匹配时回落到简体中文 */
export function detectLocale(): Locale {
  if (typeof navigator === 'undefined') return 'zh-CN'
  const list = Array.isArray(navigator.languages) && navigator.languages.length
    ? navigator.languages
    : [navigator.language]
  for (const raw of list) {
    const tag = (raw || '').toLowerCase()
    // 繁体地区（中国台湾 / 中国香港 / 中国澳门）优先给繁體中文，其余中文给简体
    if (tag.startsWith('zh')) {
      return /^zh-(tw|hk|mo)/.test(tag) || tag.includes('hant') ? 'zh-TW' : 'zh-CN'
    }
    if (tag.startsWith('ja')) return 'ja'
    if (tag.startsWith('ko')) return 'ko'
    if (tag.startsWith('fr')) return 'fr'
    if (tag.startsWith('de')) return 'de'
    if (tag.startsWith('es')) return 'es'
    if (tag.startsWith('en')) return 'en'
  }
  return 'zh-CN'
}
