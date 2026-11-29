<script setup lang="ts">
/**
 * 工作项目卡片布局：样式 / 布局方式 / 列数或最小宽度 / 高度 / 圆角。
 * 设置页「外观」与工作项目页的布局浮层共用这一份，两处调节的是同一组设置。
 */
import { computed } from 'vue'
import AppSegment from '@/components/ui/AppSegment.vue'
import AppSlider from '@/components/ui/AppSlider.vue'
import { useI18n } from '@/i18n'
import {
  PROJECT_CARD_COLUMNS_MAX,
  PROJECT_CARD_COLUMNS_MIN,
  PROJECT_CARD_FLOWS,
  PROJECT_CARD_HEIGHT_MAX,
  PROJECT_CARD_HEIGHT_MIN,
  PROJECT_CARD_MIN_WIDTH_DEFAULT,
  PROJECT_CARD_MIN_WIDTH_MAX,
  PROJECT_CARD_MIN_WIDTH_MIN,
  PROJECT_CARD_RADIUS_MAX,
  PROJECT_CARD_RADIUS_MIN,
  PROJECT_CARD_STYLES,
  useSettingsStore,
  type ProjectCardFlow,
  type ProjectCardStyle,
} from '@/stores/settings'

const settings = useSettingsStore()
const { t } = useI18n()

const styleModel = computed({
  get: () => settings.projectCardStyle,
  set: (v: string) => (settings.projectCardStyle = v as ProjectCardStyle),
})
const flowModel = computed({
  get: () => settings.projectCardFlow,
  set: (v: string) => (settings.projectCardFlow = v as ProjectCardFlow),
})
const columnsModel = computed({
  get: () => settings.projectCardColumns,
  set: (v: number) => (settings.projectCardColumns = Math.round(v)),
})
const minWidthModel = computed({
  get: () => settings.projectCardMinWidth,
  set: (v: number) => (settings.projectCardMinWidth = Math.round(v)),
})
const heightModel = computed({
  get: () => settings.projectCardHeight,
  set: (v: number) => (settings.projectCardHeight = Math.round(v)),
})
const radiusModel = computed({
  get: () => settings.projectCardRadius,
  set: (v: number) => (settings.projectCardRadius = Math.round(v)),
})
</script>

<template>
  <div class="card-panel">
    <div class="row">
      <span class="label">{{ t('卡片样式') }}</span>
      <AppSegment
        v-model="styleModel"
        small
        :options="PROJECT_CARD_STYLES.map((s) => ({ value: s.value, label: t(s.label) }))"
      />
    </div>
    <div class="row">
      <span class="label">{{ t('布局') }}</span>
      <AppSegment
        v-model="flowModel"
        small
        :options="PROJECT_CARD_FLOWS.map((f) => ({ value: f.value, label: t(f.label) }))"
      />
    </div>
    <!-- 固定列数调「几列」，自适应调「每张卡最窄多少」——同一位置的两种问法 -->
    <AppSlider
      v-if="settings.projectCardFlow === 'fixed'"
      v-model="columnsModel"
      :min="PROJECT_CARD_COLUMNS_MIN"
      :max="PROJECT_CARD_COLUMNS_MAX"
      :step="1"
      :label="t('列数')"
      :format="(v) => t('{0} 列', v)"
      :default="4"
      @reset="settings.projectCardColumns = 4"
    />
    <AppSlider
      v-else
      v-model="minWidthModel"
      :min="PROJECT_CARD_MIN_WIDTH_MIN"
      :max="PROJECT_CARD_MIN_WIDTH_MAX"
      :step="10"
      :label="t('卡片最小宽度')"
      :format="(v) => `${v} px`"
      :default="PROJECT_CARD_MIN_WIDTH_DEFAULT"
      @reset="settings.projectCardMinWidth = PROJECT_CARD_MIN_WIDTH_DEFAULT"
    />
    <AppSlider
      v-model="heightModel"
      :min="PROJECT_CARD_HEIGHT_MIN"
      :max="PROJECT_CARD_HEIGHT_MAX"
      :step="2"
      :label="t('高度')"
      :format="(v) => `${v} px`"
      :default="118"
      @reset="settings.projectCardHeight = 118"
    />
    <AppSlider
      v-model="radiusModel"
      :min="PROJECT_CARD_RADIUS_MIN"
      :max="PROJECT_CARD_RADIUS_MAX"
      :step="1"
      :label="t('圆角')"
      :format="(v) => `${v} px`"
      :default="10"
      @reset="settings.projectCardRadius = 10"
    />
  </div>
</template>

<style scoped>
.card-panel {
  display: flex;
  flex-direction: column;
}
.row {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
/* 行与行之间一条细线；首行由外层标题领着，不再画线。
   .field 是 AppSlider 的根节点，子组件根节点带父级 scope，可直接选中 */
.row + .row,
.row + .field,
.field + .row,
.field + .field {
  border-top: 1px solid var(--line);
  margin-top: 10px;
  padding-top: 10px;
}
.label {
  font-size: calc(13px * var(--ui-zoom, 1));
}
</style>
