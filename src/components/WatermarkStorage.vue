<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ChevronDown, LoaderCircle, RefreshCw } from 'lucide-vue-next'
import AppButton from '@/components/ui/AppButton.vue'
import {
  analyzeWatermarkStorage,
  collectProjectNames,
  readStoreEstimate,
  type WatermarkScopeUsage,
  type WatermarkUsage,
} from '@/core/watermarkStorage'
import { fmtSize } from '@/core/format'
import { useI18n } from '@/i18n'
import { useWorkspaceStore } from '@/stores/workspace'

const props = defineProps<{
  /** 水印分组可见时才统计：全屏页 v-show 会让组件常驻 */
  active: boolean
}>()

const { t } = useI18n()
const ws = useWorkspaceStore()

const report = ref<WatermarkUsage | null>(null)
const refreshing = ref(false)
const expanded = ref(false)
let seq = 0

async function refresh(): Promise<void> {
  const mine = ++seq
  refreshing.value = true
  // 先用内存里已有的项目名快速出一版，再去磁盘补全其他目录的项目名
  let names: Map<string, string> = new Map(ws.projects.map((p) => [p.id, p.name]))
  const quick = analyzeWatermarkStorage(names)
  report.value = quick
  void readStoreEstimate().then((s) => {
    if (mine === seq && s && report.value) report.value = { ...report.value, store: s }
  })
  try {
    names = await collectProjectNames(ws.dirs.map((d) => d.path))
  } catch {
    /* 目录失联：保留快速版，项目名显示为「其他项目」 */
  }
  if (mine !== seq) return
  report.value = { ...analyzeWatermarkStorage(names), store: report.value?.store ?? null }
  refreshing.value = false
}

watch(
  () => props.active,
  (on) => {
    if (on && !report.value && !refreshing.value) void refresh()
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  seq++
})

/** 占比构成（三段互斥）：项目水印配置 / 模板库配置 / 图片素材 */
const segments = computed(() => {
  const r = report.value
  if (!r || !r.totalBytes) return []
  return [
    { key: 'scope', bytes: r.scopeBytes - r.scopeAssetBytes },
    { key: 'tpl', bytes: r.templatesBytes - r.templateAssetBytes },
    { key: 'asset', bytes: r.assetBytes },
    { key: 'legacy', bytes: r.legacyBytes },
  ].filter((s) => s.bytes > 0)
})

function pct(bytes: number): string {
  const total = report.value?.totalBytes || 0
  return total ? `${(bytes / total) * 100}%` : '0%'
}

/** 明细行里最大的一档：子条按它归一，绝不画满整行 */
function widthOf(bytes: number): string {
  const max = report.value?.scopes[0]?.bytes || 0
  return max ? `${Math.max(2, (bytes / max) * 100)}%` : '0%'
}

/** 分片只按项目 id 存键：磁盘上对不上的显示为其他项目；没有路径的临时项目单独标出 */
function scopeLabel(s: WatermarkScopeUsage): string {
  if (s.name) return t(s.name)
  return s.scope.startsWith('p:') ? t('其他项目') : t('临时项目')
}
</script>

<template>
  <div class="wm-storage">
    <div class="st-head">
      <div class="text">
        <span class="label">{{ t('水印占用空间') }}</span>
        <p v-if="report" class="desc">
          {{ t('{0} 个项目 · {1} 个模板', report.scopes.length, report.templateCount) }}
        </p>
      </div>
      <AppButton size="sm" variant="ghost" :disabled="refreshing" @click="refresh">
        <RefreshCw :size="13" :class="{ spin: refreshing }" />{{ refreshing ? t('统计中…') : t('重新统计') }}
      </AppButton>
    </div>

    <div v-if="!report" class="st-empty">
      <LoaderCircle :size="15" class="spin" />
      <span>{{ t('正在统计数据目录…') }}</span>
    </div>

    <template v-else>
      <div class="total">
        <span class="total-num">{{ fmtSize(report.totalBytes) }}</span>
        <span class="total-cap">{{ t('全部占用') }}</span>
      </div>

      <!-- 一根分段条：项目水印 / 模板库 / 图片素材，沿用数据存储分析的配色 -->
      <div v-if="segments.length" class="bar" role="img" :aria-label="t('水印占用构成')">
        <span
          v-for="s in segments"
          :key="s.key"
          class="seg"
          :class="s.key"
          :style="{ width: pct(s.bytes) }"
        />
      </div>
      <div class="legend">
        <span class="lg"><i class="dot scope" />{{ t('项目水印') }} {{ fmtSize(report.scopeBytes) }}</span>
        <span class="lg"><i class="dot tpl" />{{ t('模板库') }} {{ fmtSize(report.templatesBytes) }}</span>
        <span class="lg"><i class="dot asset" />{{ t('图片素材') }} {{ fmtSize(report.assetBytes) }}</span>
      </div>

      <!-- 逐项目明细：每个项目一份水印配置，按占用从大到小 -->
      <button class="toggle" :aria-expanded="expanded" @click="expanded = !expanded">
        <ChevronDown :size="13" class="chev" :class="{ open: expanded }" />
        <span>{{ t('逐个项目') }}</span>
      </button>
      <div v-show="expanded" class="scopes">
        <div v-for="s in report.scopes" :key="s.key" class="scope">
          <span class="scope-name" :title="scopeLabel(s)">{{ scopeLabel(s) }}</span>
          <span class="scope-layers">{{ t('{0} 个图层', s.layers) }}</span>
          <span class="scope-bar"><i :style="{ width: widthOf(s.bytes) }" /></span>
          <span class="scope-size">{{ fmtSize(s.bytes) }}</span>
        </div>
        <p v-if="!report.scopes.length" class="desc">{{ t('还没有项目保存过水印配置。') }}</p>
      </div>

      <p v-if="report.legacyBytes" class="meta">{{ t('旧版遗留数据 {0}', fmtSize(report.legacyBytes)) }}</p>
      <p v-if="report.store" class="meta">
        {{ t('本地存储已用 {0} / 配额 {1}', fmtSize(report.store.usage), fmtSize(report.store.quota)) }}
      </p>
      <p class="meta">{{ t('水印配置与模板保存在软件本地存储中，图片素材以内嵌方式占用这部分空间。') }}</p>
    </template>
  </div>
</template>

<style scoped>
.wm-storage {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 12px;
  border-top: 1px solid var(--line);
}
.st-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.label {
  font-size: calc(13px * var(--ui-zoom, 1));
}
.desc {
  margin-top: 2px;
  font-size: calc(11.5px * var(--ui-zoom, 1));
  color: var(--text-3);
}
.st-empty {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 0;
  color: var(--text-3);
  font-size: calc(12px * var(--ui-zoom, 1));
}
.spin {
  animation: rotate 0.9s linear infinite;
}
@keyframes rotate {
  to {
    transform: rotate(360deg);
  }
}
.total {
  display: flex;
  align-items: baseline;
  gap: 8px;
}
/* 总占用是这组数据的主指标：字号抬一档，表格数字避免跳动 */
.total-num {
  font-size: calc(22px * var(--ui-zoom, 1));
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.02em;
}
.total-cap {
  font-size: calc(11.5px * var(--ui-zoom, 1));
  color: var(--text-3);
}
.bar {
  display: flex;
  width: 100%;
  height: 6px;
  border-radius: 999px;
  overflow: hidden;
  background: var(--hover);
}
.seg {
  height: 100%;
}
.seg.scope {
  background: var(--accent);
}
.seg.tpl {
  background: var(--text-2);
}
.seg.asset {
  background: var(--text-3);
}
.seg.legacy {
  background: var(--line-strong);
}
.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  font-size: calc(11px * var(--ui-zoom, 1));
  color: var(--text-2);
}
.lg {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.dot {
  width: 7px;
  height: 7px;
  border-radius: 2px;
}
.dot.scope {
  background: var(--accent);
}
.dot.tpl {
  background: var(--text-2);
}
.dot.asset {
  background: var(--text-3);
}
.toggle {
  display: flex;
  align-items: center;
  gap: 7px;
  align-self: flex-start;
  padding: 4px 6px 4px 4px;
  border-radius: var(--r-s);
  color: var(--text-2);
  font-size: calc(12px * var(--ui-zoom, 1));
  transition: background var(--dur-hover) var(--ease-soft);
}
.toggle:hover {
  background: var(--hover);
}
.chev {
  color: var(--text-3);
  transition: transform var(--dur) var(--ease-soft);
}
.chev.open {
  transform: rotate(-180deg);
}
.scopes {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding-left: 20px;
}
.scope {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 3px 4px;
  border-radius: var(--r-s);
}
.scope-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: calc(11.5px * var(--ui-zoom, 1));
  color: var(--text-2);
}
.scope-layers {
  flex: none;
  font-size: calc(10.5px * var(--ui-zoom, 1));
  color: var(--text-3);
}
.scope-bar {
  flex: none;
  width: 72px;
  height: 3px;
  border-radius: 999px;
  background: var(--hover);
  overflow: hidden;
}
.scope-bar i {
  display: block;
  height: 100%;
  background: var(--accent);
  opacity: 0.55;
}
.scope-size {
  flex: none;
  min-width: 56px;
  text-align: right;
  font-size: calc(10.5px * var(--ui-zoom, 1));
  font-variant-numeric: tabular-nums;
  color: var(--text-3);
}
.meta {
  font-size: calc(10.5px * var(--ui-zoom, 1));
  color: var(--text-3);
  line-height: 1.6;
}
@media (prefers-reduced-motion: reduce) {
  .spin {
    animation-duration: 1.6s;
  }
}
</style>
