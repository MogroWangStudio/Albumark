<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { Check, ImagePlus } from 'lucide-vue-next'
import AppButton from '@/components/ui/AppButton.vue'
import AppDialog from '@/components/ui/AppDialog.vue'
import { renderTemplateThumb } from '@/core/sample'
import { isTauri, pickBinaryFile } from '@/core/platform'
import { coverDataUrl } from '@/core/thumbImage'
import { useI18n } from '@/i18n'
import { toast } from '@/stores/toast'
import { useTemplatesStore } from '@/stores/templates'
import type { WatermarkTemplate } from '@/types/watermark'

/**
 * 模板信息：名称 / 署名 / 说明 / 卡片封面一次编辑。
 * 模板库卡片菜单与工作室编辑页头共用这一个对话框，避免两份表单。
 */
const props = defineProps<{
  open: boolean
  template: WatermarkTemplate | null
}>()

const emit = defineEmits<{ close: [] }>()

const templates = useTemplatesStore()
const { t } = useI18n()

const infoName = ref('')
const infoAuthor = ref('')
const infoDesc = ref('')
/** 自选封面（data URL）；空串 = 按图层自动生成 */
const infoThumb = ref('')
const infoThumbEl = ref<HTMLCanvasElement | null>(null)
const thumbInput = ref<HTMLInputElement | null>(null)
let infoThumbSeq = 0

/** 打开时把模板当前信息填进表单；模板可读，内置模板由调用方挡在入口外 */
function hydrate(): void {
  const tpl = props.template
  if (!tpl) return
  infoName.value = tpl.name
  infoAuthor.value = tpl.author ?? ''
  infoDesc.value = tpl.description ?? ''
  infoThumb.value = tpl.thumbnail ?? ''
  void renderInfoThumb()
}

/** 对话框里的封面预览：没有自选封面时按图层现画一张（与卡片同一渲染函数） */
async function renderInfoThumb(): Promise<void> {
  const tpl = props.template
  if (!tpl || infoThumb.value) return
  const seq = ++infoThumbSeq
  await nextTick()
  const canvas = infoThumbEl.value
  if (seq !== infoThumbSeq || !canvas || props.template !== tpl || infoThumb.value) return
  await renderTemplateThumb(canvas, tpl.layers, tpl.assets)
}

// 「恢复自动生成」后预览画布重新出现，补画一张
watch(infoThumb, (v) => {
  if (!v) void renderInfoThumb()
})

watch(
  () => props.open,
  (open) => {
    if (open) hydrate()
  },
  { immediate: true },
)

/** 按文件名推断图片 MIME（原生选择器只给得出扩展名） */
function mimeOf(name: string): string {
  const ext = name.toLowerCase().split('.').pop()
  return ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg'
}

function chooseThumb(): void {
  if (isTauri) {
    void pickThumb()
    return
  }
  thumbInput.value?.click()
}

async function pickThumb(): Promise<void> {
  const picked = await pickBinaryFile(t('选择封面图片'), ['jpg', 'jpeg', 'png', 'webp'], t('图片文件（JPG/PNG/WEBP）'))
  if (!picked) return
  await applyThumb(new Blob([picked.bytes.slice().buffer as ArrayBuffer], { type: mimeOf(picked.name) }))
}

async function onThumbFile(e: Event): Promise<void> {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) await applyThumb(file)
}

async function applyThumb(blob: Blob): Promise<void> {
  try {
    infoThumb.value = await coverDataUrl(blob)
  } catch {
    toast(t('图片无法解析'), 'error')
  }
}

function confirm(): void {
  const tpl = props.template
  if (!tpl) return
  const ok = templates.setInfo(tpl.id, {
    name: infoName.value,
    author: infoAuthor.value,
    description: infoDesc.value,
    thumbnail: infoThumb.value || null,
  })
  if (!ok) {
    toast(t('模板过大，保存失败'), 'error')
    return
  }
  emit('close')
}
</script>

<template>
  <AppDialog :open="open" :title="t('编辑模板信息')" :width="460" @close="emit('close')">
    <div class="edit-info">
      <label class="field">
        <span class="field-label">{{ t('名称') }}</span>
        <input
          v-model="infoName"
          class="text-input"
          :placeholder="t('模板名称')"
          @keyup.enter="confirm"
        />
      </label>
      <label class="field">
        <span class="field-label">{{ t('署名（可选）') }}</span>
        <input
          v-model="infoAuthor"
          class="text-input"
          :placeholder="t('作者或工作室')"
          @keyup.enter="confirm"
        />
      </label>
      <label class="field">
        <span class="field-label">{{ t('说明（可选）') }}</span>
        <textarea
          v-model="infoDesc"
          class="text-input area"
          rows="3"
          :placeholder="t('这个模板适合什么场景、怎么用')"
        ></textarea>
      </label>
      <div class="field">
        <span class="field-label">{{ t('卡片封面') }}</span>
        <div class="cover-row">
          <!-- 预览与卡片同一画幅：自选封面直接显示，否则按照片样张现画一张 -->
          <div class="cover-preview">
            <img v-if="infoThumb" :src="infoThumb" alt="" />
            <canvas v-else ref="infoThumbEl" />
          </div>
          <div class="cover-side">
            <p class="cover-hint">
              {{ infoThumb ? t('已使用自选封面') : t('自动按照片样张生成') }}
            </p>
            <div class="cover-btns">
              <AppButton size="sm" @click="chooseThumb"><ImagePlus :size="13" />{{ t('选择图片…') }}</AppButton>
              <AppButton v-if="infoThumb" size="sm" variant="ghost" @click="infoThumb = ''">
                {{ t('恢复自动生成') }}
              </AppButton>
            </div>
          </div>
        </div>
      </div>
    </div>
    <div class="confirm-btns">
      <AppButton variant="ghost" @click="emit('close')">{{ t('取消') }}</AppButton>
      <AppButton variant="primary" :disabled="!infoName.trim()" @click="confirm">
        <Check :size="13" />{{ t('保存') }}
      </AppButton>
    </div>
    <input ref="thumbInput" type="file" accept="image/*" hidden @change="onThumbFile" />
  </AppDialog>
</template>

<style scoped>
/* 纵向表单，间距由 .field 的 gap 给 */
.edit-info {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.field-label {
  font-size: calc(11px * var(--ui-zoom, 1));
  color: var(--text-3);
}
.text-input {
  width: 100%;
  padding: 7px 10px;
  border: 1px solid var(--line-strong);
  border-radius: var(--r-s);
  background: var(--bg);
  font-size: calc(12.5px * var(--ui-zoom, 1));
  transition: border-color var(--dur-hover) var(--ease-soft);
}
.text-input:focus-visible {
  outline: none;
  border-color: var(--accent);
}
.text-input.area {
  height: auto;
  min-height: 68px;
  padding: 8px 10px;
  resize: vertical;
  font-family: inherit;
  line-height: 1.5;
}
/* 封面：预览在左（与卡片同一 16:10 画幅），说明与操作在右 */
.cover-row {
  display: flex;
  align-items: center;
  gap: 12px;
}
.cover-preview {
  flex: none;
  width: 160px;
  aspect-ratio: 16 / 10;
  overflow: hidden;
  border-radius: var(--r-s);
  border: 1px solid var(--line);
  background: color-mix(in srgb, var(--canvas) 88%, var(--text) 12%);
}
.cover-preview img,
.cover-preview canvas {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center;
}
.cover-side {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cover-hint {
  font-size: calc(11.5px * var(--ui-zoom, 1));
  color: var(--text-3);
}
.cover-btns {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.confirm-btns {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 16px;
}
</style>
