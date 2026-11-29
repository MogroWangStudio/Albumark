<script setup lang="ts">
/** 轻量 emoji 选择器：给工作目录 / 工作项目挑一个显示图标。
 *  固定的常用清单（按近似主题分组），不做搜索——图标是装饰性标识，
 *  扫一眼点一下的成本远低于输入。清单里没有的，在下方「自定义」里键入。 */
import { computed, ref, watch } from 'vue'
import AppButton from './AppButton.vue'
import { useI18n } from '@/i18n'

const props = defineProps<{ modelValue?: string }>()
const emit = defineEmits<{ pick: [emoji: string]; clear: [] }>()
const { t } = useI18n()

const GROUPS: { label: string; items: string[] }[] = [
  {
    label: '摄影与影像',
    // deslop-ignore-next-line 15 —— 本文件是 emoji 选择器，清单是功能数据
    items: ['📷', '📸', '🎞️', '📽️', '🎬', '🖼️', '🏞️', '🌇', '🌆', '🌅', '🌄', '🌃', '🌙', '⭐', '☀️', '🌈'],
  },
  {
    label: '工作与整理',
    // deslop-ignore-next-line 15
    items: ['📁', '📂', '🗂️', '📅', '🗒️', '📎', '📌', '🏷️', '🔖', '📝', '✏️', '💼', '📊', '📈', '🗃️', '📋'],
  },
  {
    label: '人物与生活',
    // deslop-ignore-next-line 15
    items: ['😀', '😎', '🤳', '👋', '🎉', '🎁', '☕', '🍵', '🍰', '🍜', '🚗', '✈️', '🏠', '🍀', '🌸', '🌊'],
  },
  {
    label: '色彩与标记',
    // deslop-ignore-next-line 15
    items: ['❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🔥', '💧', '⚡', '✨', '💫', '🔴', '🟠', '🟢', '🔵'],
  },
]

function onKey(e: KeyboardEvent): void {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    const el = e.target as HTMLElement
    if (el.dataset.emoji) emit('pick', el.dataset.emoji)
  }
}

/* ---------- 自定义：清单里没有的可以直接键入 ---------- */

const MAX_CHARS = 50
const draft = ref('')

// deslop-ignore-next-line 15 —— 本文件是 emoji 选择器，注释里的 emoji 是字形簇的功能示例
/** 按字形簇（用户感知的「一个字符」）切分：👨‍👩‍👧、🇨🇳、1️⃣ 各算一个。
 *  没有 Intl.Segmenter 的环境退回按码点切 */
const segmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter('zh', { granularity: 'grapheme' })
    : null
function graphemes(s: string): string[] {
  if (segmenter) return [...segmenter.segment(s)].map((x) => x.segment)
  return Array.from(s)
}

const chars = computed(() => graphemes(draft.value.trim()))
/** 只接受恰好一个字符：多于一个时提示删掉多余的，不替用户截断 */
const extra = computed(() => Math.max(0, chars.value.length - 1))
const canUse = computed(() => chars.value.length === 1)

/** 输入时按字形簇截到上限——maxlength 按 UTF-16 码元计，一个 emoji 可能占十几个码元 */
function onInput(e: Event): void {
  const el = e.target as HTMLInputElement
  const kept = graphemes(el.value).slice(0, MAX_CHARS).join('')
  if (kept !== el.value) el.value = kept
  draft.value = kept
}

function useDraft(): void {
  if (!canUse.value) return
  emit('pick', chars.value[0]!)
}

function inList(e: string): boolean {
  return GROUPS.some((g) => g.items.includes(e))
}

// 已选的图标不在清单里时预填进输入框，方便直接删掉或替换
watch(
  () => props.modelValue,
  (v) => {
    draft.value = v && !inList(v) ? v : ''
  },
  { immediate: true },
)
</script>

<template>
  <div class="picker">
    <div v-for="g in GROUPS" :key="g.label" class="group">
      <span class="g-label">{{ t(g.label) }}</span>
      <div class="grid">
        <button
          v-for="e in g.items"
          :key="e"
          class="cell"
          :class="{ on: modelValue === e }"
          :data-emoji="e"
          type="button"
          :title="e"
          @click="emit('pick', e)"
          @keydown="onKey"
        >
          {{ e }}
        </button>
      </div>
    </div>

    <!-- 自定义：键入一个 emoji 作为图标 -->
    <div class="custom">
      <span class="g-label">{{ t('自定义') }}</span>
      <div class="custom-row">
        <input
          class="custom-input"
          :value="draft"
          :placeholder="t('输入一个 emoji')"
          :aria-label="t('自定义图标')"
          :aria-invalid="extra > 0"
          spellcheck="false"
          autocomplete="off"
          @input="onInput"
          @keyup.enter="useDraft"
        />
        <AppButton size="sm" variant="primary" :disabled="!canUse" @click="useDraft">{{ t('使用') }}</AppButton>
      </div>
      <p v-if="extra > 0" class="custom-warn" role="alert">
        {{ t('只能使用 1 个 emoji，请删除多余的 {0} 个', extra) }}
      </p>
    </div>

    <div class="foot">
      <AppButton size="sm" variant="ghost" :disabled="!props.modelValue" @click="emit('clear')">
        {{ t('清除图标') }}
      </AppButton>
    </div>
  </div>
</template>

<style scoped>
.picker {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.g-label {
  font-size: calc(11px * var(--ui-zoom, 1));
  color: var(--text-3);
  letter-spacing: 0.04em;
}
.grid {
  display: grid;
  grid-template-columns: repeat(8, 1fr);
  gap: 4px;
}
.cell {
  aspect-ratio: 1;
  display: grid;
  place-items: center;
  font-size: calc(18px * var(--ui-zoom, 1));
  border-radius: var(--r-s);
  transition: background var(--dur-hover) var(--ease-soft);
}
.cell:hover {
  background: var(--hover);
}
.cell.on {
  background: var(--hover);
  box-shadow: inset 0 0 0 1px var(--accent);
}
.custom {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 10px;
  border-top: 1px solid var(--line);
}
.custom-row {
  display: flex;
  gap: 6px;
}
.custom-input {
  flex: 1;
  min-width: 0;
  /* 与旁边的小号按钮同高 */
  height: calc(26px * var(--ui-zoom, 1));
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--line-strong);
  background: var(--bg);
  font-size: calc(15px * var(--ui-zoom, 1));
}
.custom-input:focus-visible {
  outline: none;
  border-color: var(--accent);
}
.custom-warn {
  font-size: calc(11.5px * var(--ui-zoom, 1));
  color: var(--danger);
}
.foot {
  display: flex;
  justify-content: flex-end;
}
</style>
