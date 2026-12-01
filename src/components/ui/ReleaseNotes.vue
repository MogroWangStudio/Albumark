<script setup lang="ts">
/**
 * 更新日志渲染：把 Release 说明（就是 CHANGELOG 里的版本段）从纯文本排成
 * 可读的条目——`### 新增 / 改进 / 修复` 变成小节标题，`- ` 变成条目，
 * `**重点**` 变成加粗。外部内容一律先转义再拼标记，不注入原始 HTML。
 *
 * 不引入 Markdown 依赖：Release 说明只需要这四种语法（标题 / 列表 /
 * 加粗 / 行内代码），多一种都是负担。
 */
import { computed } from 'vue'

const props = withDefaults(
  defineProps<{
    text: string
    /** 版本列表里的行内展示：更紧凑、行距更小 */
    compact?: boolean
  }>(),
  { compact: false },
)

interface Block {
  kind: 'heading' | 'list' | 'para'
  /** heading / para 的富文本内容（已转义） */
  html?: string
  /** list 的条目（已转义） */
  items?: string[]
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** 行内标记：先整体转义，再把 **加粗** / `代码` 换成标签，顺序不可颠倒 */
function inline(raw: string): string {
  return escapeHtml(raw)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
}

const blocks = computed<Block[]>(() => {
  const out: Block[] = []
  let list: string[] | null = null
  let para: string | null = null

  const flushList = (): void => {
    if (list) {
      out.push({ kind: 'list', items: list })
      list = null
    }
  }
  const flushPara = (): void => {
    if (para) {
      out.push({ kind: 'para', html: inline(para) })
      para = null
    }
  }
  const flush = (): void => {
    flushList()
    flushPara()
  }

  for (const rawLine of props.text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = rawLine.replace(/\s+$/, '')
    const trimmed = line.trim()
    if (!trimmed) {
      flush()
      continue
    }
    // 标题：### / ####（## 是版本行，发布说明里已被裁掉，出现也按标题处理）
    const heading = trimmed.match(/^#{2,4}\s+(.+)$/)
    if (heading) {
      flush()
      out.push({ kind: 'heading', html: inline(heading[1]) })
      continue
    }
    // 列表项：- / * / +；缩进的续行并进上一条，避免把一句话拆成两条
    const item = trimmed.match(/^[-*+]\s+(.+)$/)
    if (item) {
      flushPara()
      if (!list) list = []
      list.push(inline(item[1]))
      continue
    }
    if (list && /^\s{2,}/.test(line)) {
      const last = list[list.length - 1]
      list[list.length - 1] = `${last} ${inline(trimmed)}`
      continue
    }
    flushList()
    para = para ? `${para} ${trimmed}` : trimmed
  }
  flush()
  return out
})
</script>

<template>
  <div class="notes" :class="{ compact }">
    <template v-for="(b, i) in blocks" :key="i">
      <p v-if="b.kind === 'heading'" class="h" v-html="b.html" />
      <ul v-else-if="b.kind === 'list'" class="ul">
        <li v-for="(item, j) in b.items" :key="j" v-html="item" />
      </ul>
      <p v-else class="p" v-html="b.html" />
    </template>
  </div>
</template>

<style scoped>
.notes {
  font-size: calc(13px * var(--ui-zoom, 1));
  line-height: 1.72;
  color: var(--text-2);
  word-break: break-word;
}
.notes :deep(strong) {
  color: var(--text);
  font-weight: 600;
}
.notes :deep(code) {
  /* 行内代码是代码片段，不是界面文案：等宽是语义需要 */
  /* deslop-ignore-next-line 34 */
  font-family: var(--font-mono);
  font-size: 0.88em;
  padding: 1px 4px;
  border-radius: 4px;
  background: var(--hover);
  color: var(--text);
}
/* 小节标题：小一号、拉开字距，前面一枚强调色圆点——只做层级，不加底色 */
.h {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 14px 0 5px;
  font-size: calc(11.5px * var(--ui-zoom, 1));
  font-weight: 600;
  letter-spacing: 0.06em;
  color: var(--text-3);
}
.h:first-child {
  margin-top: 0;
}
.h::before {
  content: '';
  flex: none;
  width: 4px;
  height: 4px;
  /* 4px 的列表标记点，不是按钮 / 胶囊 */
  /* deslop-ignore-next-line 19 */
  border-radius: 50%;
  background: var(--accent);
}
.ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
.ul li {
  position: relative;
  padding-left: 12px;
  margin: 0 0 4px;
}
.ul li:last-child {
  margin-bottom: 0;
}
.ul li::before {
  content: '';
  position: absolute;
  left: 2px;
  top: 0.78em;
  width: 3px;
  height: 3px;
  /* 3px 的条目圆点，同上 */
  /* deslop-ignore-next-line 19 */
  border-radius: 50%;
  background: var(--line-strong);
}
.p {
  margin: 0 0 6px;
}
.p:last-child {
  margin-bottom: 0;
}
/* 版本列表行内：比更新弹窗更紧凑 */
.compact {
  font-size: calc(12px * var(--ui-zoom, 1));
  line-height: 1.65;
}
.compact .h {
  margin: 10px 0 4px;
  font-size: calc(11px * var(--ui-zoom, 1));
}
.compact .ul li {
  margin-bottom: 3px;
}
</style>
