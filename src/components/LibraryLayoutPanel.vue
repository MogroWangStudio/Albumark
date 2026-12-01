<script setup lang="ts">
/**
 * 照片列表栏布局：形态 / 缩略图大小 / 列数 / 按原画幅显示 / 标注画幅比 / 角标大小。
 * 设置页「预览」与列表栏自己的布局浮层共用这一份，两处调节的是同一组设置。
 */
import { computed } from 'vue'
import AppSegment from '@/components/ui/AppSegment.vue'
import AppSlider from '@/components/ui/AppSlider.vue'
import AppSwitch from '@/components/ui/AppSwitch.vue'
import { sideLibraryUsable } from '@/core/viewport'
import { useI18n } from '@/i18n'
import { toast } from '@/stores/toast'
import {
  LIBRARY_BADGE_DEFAULT,
  LIBRARY_BADGE_MAX,
  LIBRARY_BADGE_MIN,
  LIBRARY_BAR_LAYOUTS,
  LIBRARY_COLUMNS_DEFAULT,
  LIBRARY_COLUMNS_MAX,
  LIBRARY_COLUMNS_MIN,
  LIBRARY_THUMB_DEFAULT,
  LIBRARY_THUMB_MAX,
  LIBRARY_THUMB_MIN,
  useSettingsStore,
  type LibraryBarLayout,
} from '@/stores/settings'

const settings = useSettingsStore()
const { t } = useI18n()

const barModel = computed({
  get: () => settings.libraryBar,
  // 竖屏（移动端）选侧边：明确告知只在横屏可用，渲染仍回到底部形态
  set: (v: string) => {
    settings.libraryBar = v as LibraryBarLayout
    if (v === 'side' && !sideLibraryUsable.value) {
      toast(t('侧边形态仅在横屏可用，竖屏会先按底部显示。'))
    }
  },
})
/** 竖屏选了侧边形态：面板里常驻一条说明，不用等下次点选才知道 */
const sideBlocked = computed(() => settings.libraryBar === 'side' && !sideLibraryUsable.value)
const thumbModel = computed({
  get: () => settings.libraryThumbSize,
  set: (v: number) => (settings.libraryThumbSize = Math.round(v)),
})
const columnsModel = computed({
  get: () => settings.libraryColumns,
  set: (v: number) => (settings.libraryColumns = Math.round(v)),
})
const nativeModel = computed({
  get: () => settings.libraryNativeRatio,
  set: (v: boolean) => (settings.libraryNativeRatio = v),
})
const ratioModel = computed({
  get: () => settings.libraryRatioLabel,
  set: (v: boolean) => (settings.libraryRatioLabel = v),
})
const badgeModel = computed({
  get: () => settings.libraryBadgeSize,
  set: (v: number) => (settings.libraryBadgeSize = Math.round(v)),
})
</script>

<template>
  <div class="bar-panel">
    <div class="row">
      <span class="label">{{ t('形态') }}</span>
      <AppSegment
        v-model="barModel"
        small
        :options="LIBRARY_BAR_LAYOUTS.map((l) => ({ value: l.value, label: t(l.label) }))"
      />
    </div>
    <p v-if="sideBlocked" class="hint">
      {{ t('侧边形态仅在横屏可用，竖屏会先按底部显示。') }}
    </p>
    <AppSlider
      v-model="thumbModel"
      :min="LIBRARY_THUMB_MIN"
      :max="LIBRARY_THUMB_MAX"
      :step="2"
      :label="t('缩略图大小')"
      :format="(v) => `${v} px`"
      :default="LIBRARY_THUMB_DEFAULT"
      @reset="settings.libraryThumbSize = LIBRARY_THUMB_DEFAULT"
    />
    <!-- 列数只对侧边形态有意义：底部始终是单行 -->
    <AppSlider
      v-if="settings.libraryBar === 'side'"
      v-model="columnsModel"
      :min="LIBRARY_COLUMNS_MIN"
      :max="LIBRARY_COLUMNS_MAX"
      :step="1"
      :label="t('列数')"
      :format="(v) => t('{0} 列', v)"
      :default="LIBRARY_COLUMNS_DEFAULT"
      @reset="settings.libraryColumns = LIBRARY_COLUMNS_DEFAULT"
    />
    <div class="switch-row">
      <span class="label">{{ t('按原画幅显示') }}</span>
      <AppSwitch v-model="nativeModel" />
    </div>
    <div class="switch-row">
      <span class="label">{{ t('标注画幅比') }}</span>
      <AppSwitch v-model="ratioModel" />
    </div>
    <AppSlider
      v-model="badgeModel"
      :min="LIBRARY_BADGE_MIN"
      :max="LIBRARY_BADGE_MAX"
      :step="1"
      :label="t('状态图标大小')"
      :format="(v) => `${v} px`"
      :default="LIBRARY_BADGE_DEFAULT"
      @reset="settings.libraryBadgeSize = LIBRARY_BADGE_DEFAULT"
    />
  </div>
</template>

<style scoped>
.bar-panel {
  display: flex;
  flex-direction: column;
}
.row {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
/* 开关行：说明在左、开关在右 */
.switch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 26px;
}
/* 行与行之间一条细线；首行由外层标题领着，不再画线。
   .field 是 AppSlider 的根节点，子组件根节点带父级 scope，可直接选中 */
.row + .row,
.row + .switch-row,
.row + .field,
.switch-row + .switch-row,
.switch-row + .field,
.field + .row,
.field + .switch-row,
.field + .field {
  border-top: 1px solid var(--line);
  margin-top: 10px;
  padding-top: 10px;
}
.label {
  font-size: calc(13px * var(--ui-zoom, 1));
}
/* 竖屏下侧边形态不可用：说明贴着形态选择，不另起一块卡片 */
.hint {
  margin-top: 6px;
  font-size: calc(11.5px * var(--ui-zoom, 1));
  line-height: 1.6;
  color: var(--text-3);
}
</style>
