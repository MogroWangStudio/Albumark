<script setup lang="ts">
/**
 * 工作区背景：预设（跟随主题 / 纯色 / 渐变 / 动效）+ 颜色与角度 + 动效款式、不透明度与帧率。
 * 改动即时生效——工作目录与工作项目页的背景直接读同一组设置。
 */
import { computed } from 'vue'
import AppSegment from '@/components/ui/AppSegment.vue'
import AppSlider from '@/components/ui/AppSlider.vue'
import { useI18n } from '@/i18n'
import {
  BG_FPS_DEFAULT,
  BG_FPS_MAX,
  BG_FPS_MIN,
  BG_COLOR_PRESETS,
  WORKSPACE_BG_EFFECTS,
  WORKSPACE_BG_PRESETS,
  useSettingsStore,
  type WorkspaceBgEffect,
  type WorkspaceBgPreset,
} from '@/stores/settings'

const settings = useSettingsStore()
const { t } = useI18n()

const presetModel = computed({
  get: () => settings.bgPreset,
  set: (v: string) => (settings.bgPreset = v as WorkspaceBgPreset),
})
const effectModel = computed({
  get: () => settings.bgCanvasEffect,
  set: (v: string) => (settings.bgCanvasEffect = v as WorkspaceBgEffect),
})
const angleModel = computed({
  get: () => settings.bgGradientAngle,
  set: (v: number) => (settings.bgGradientAngle = Math.round(v) % 360),
})
const opacityModel = computed({
  get: () => settings.bgCanvasOpacity,
  set: (v: number) => (settings.bgCanvasOpacity = Math.round(v)),
})
/** 帧率按 5 的倍数取整：滑杆拖动中不会出现 31、37 这类读数 */
const fpsModel = computed({
  get: () => settings.bgCanvasFps,
  set: (v: number) => (settings.bgCanvasFps = Math.round(v / 5) * 5),
})

/** 色板的当前值：纯色与渐变两处各取自己的字段 */
function isSolid(c: string): boolean {
  return settings.bgSolidColor.toLowerCase() === c.toLowerCase()
}
function gradientSlot(c: string): boolean {
  return (
    settings.bgGradientFrom.toLowerCase() === c.toLowerCase() ||
    settings.bgGradientTo.toLowerCase() === c.toLowerCase()
  )
}
</script>

<template>
  <div class="bg-panel">
    <AppSegment
      v-model="presetModel"
      wrap
      :options="WORKSPACE_BG_PRESETS.map((p) => ({ value: p.value, label: t(p.label) }))"
    />
    <p v-if="settings.bgPreset === 'theme'" class="hint">
      {{ t(WORKSPACE_BG_PRESETS[0].hint) }}
    </p>

    <!-- 纯色 -->
    <template v-else-if="settings.bgPreset === 'solid'">
      <div class="swatches" role="radiogroup" :aria-label="t('背景颜色')">
        <button
          v-for="c in BG_COLOR_PRESETS"
          :key="c"
          class="swatch"
          :class="{ on: isSolid(c) }"
          :style="{ background: c }"
          role="radio"
          :aria-checked="isSolid(c)"
          :aria-label="c"
          :title="c"
          @click="settings.bgSolidColor = c"
        />
        <label class="picker" :title="t('自定义颜色')">
          <input
            type="color"
            :value="settings.bgSolidColor"
            :aria-label="t('自定义颜色')"
            @input="settings.bgSolidColor = ($event.target as HTMLInputElement).value"
          />
        </label>
      </div>
    </template>

    <!-- 渐变 -->
    <template v-else-if="settings.bgPreset === 'gradient'">
      <div class="grad-row">
        <label class="grad-item">
          <span class="grad-label">{{ t('起色') }}</span>
          <input
            type="color"
            :value="settings.bgGradientFrom"
            :aria-label="t('起色')"
            @input="settings.bgGradientFrom = ($event.target as HTMLInputElement).value"
          />
        </label>
        <span class="grad-preview" :style="{ background: `linear-gradient(${settings.bgGradientAngle}deg, ${settings.bgGradientFrom}, ${settings.bgGradientTo})` }" aria-hidden="true" />
        <label class="grad-item">
          <span class="grad-label">{{ t('止色') }}</span>
          <input
            type="color"
            :value="settings.bgGradientTo"
            :aria-label="t('止色')"
            @input="settings.bgGradientTo = ($event.target as HTMLInputElement).value"
          />
        </label>
      </div>
      <div class="swatches">
        <button
          v-for="c in BG_COLOR_PRESETS"
          :key="c"
          class="swatch"
          :class="{ on: gradientSlot(c) }"
          :style="{ background: c }"
          :aria-label="c"
          :title="t('用作止色')"
          @click="settings.bgGradientTo = c"
        />
      </div>
      <AppSlider
        v-model="angleModel"
        :min="0"
        :max="359"
        :step="1"
        :label="t('角度')"
        :format="(v) => `${v}°`"
        :default="135"
        @reset="settings.bgGradientAngle = 135"
      />
    </template>

    <!-- canvas 动效 -->
    <template v-else>
      <AppSegment
        v-model="effectModel"
        wrap
        :options="WORKSPACE_BG_EFFECTS.map((e) => ({ value: e.value, label: t(e.label) }))"
      />
      <p class="hint">{{ t(WORKSPACE_BG_EFFECTS.find((e) => e.value === settings.bgCanvasEffect)?.hint ?? '') }}</p>
      <AppSlider
        v-model="opacityModel"
        :min="0"
        :max="100"
        :step="5"
        :label="t('不透明度')"
        :format="(v) => `${v}%`"
        :default="45"
        @reset="settings.bgCanvasOpacity = 45"
      />
      <AppSlider
        v-model="fpsModel"
        :min="BG_FPS_MIN"
        :max="BG_FPS_MAX"
        :step="5"
        :label="t('帧率')"
        :format="(v) => `${v} fps`"
        :default="BG_FPS_DEFAULT"
        @reset="settings.bgCanvasFps = BG_FPS_DEFAULT"
      />
      <p class="hint">
        {{ t('帧率越高动效越顺滑，也越费电；页面隐藏、离开工作区或系统要求减少动态效果时，动效会自动暂停。') }}
      </p>
    </template>
  </div>
</template>

<style scoped>
.bg-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.hint {
  font-size: calc(11.5px * var(--ui-zoom, 1));
  color: var(--text-3);
  line-height: 1.6;
}
/* 色板：小方块，选中以强调色描边 + 内圈留白 */
.swatches {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.swatch {
  width: 26px;
  height: 26px;
  border-radius: 7px;
  border: 1px solid var(--line-strong);
  transition: box-shadow var(--dur-hover) var(--ease-soft), border-color var(--dur-hover) var(--ease-soft);
}
.swatch:hover {
  border-color: var(--text-3);
}
.swatch.on {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-soft);
}
/* 自定义颜色：与旁边色块同尺寸的原生取色器 */
.picker {
  position: relative;
  width: 26px;
  height: 26px;
  border-radius: 7px;
  border: 1px dashed var(--line-strong);
  overflow: hidden;
  cursor: pointer;
}
.picker input {
  position: absolute;
  inset: -4px;
  width: calc(100% + 8px);
  height: calc(100% + 8px);
  padding: 0;
  border: none;
  background: none;
  cursor: pointer;
}
.grad-row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.grad-item {
  display: flex;
  align-items: center;
  gap: 6px;
}
.grad-label {
  font-size: calc(11.5px * var(--ui-zoom, 1));
  color: var(--text-3);
}
.grad-item input {
  width: 26px;
  height: 26px;
  padding: 0;
  border: 1px solid var(--line-strong);
  border-radius: 7px;
  background: none;
  cursor: pointer;
}
.grad-preview {
  flex: 1;
  height: 26px;
  border-radius: 7px;
  border: 1px solid var(--line);
}
</style>
