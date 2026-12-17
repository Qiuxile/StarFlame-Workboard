<template>
  <v-card border class="linkage-card mb-4">
    <v-card-item>
      <template #prepend>
        <v-icon class="mr-2" icon="mdi-link-variant" size="large" />
      </template>
      <v-card-title class="text-h6">星焰考试看板联动</v-card-title>
      <v-card-subtitle>考试到点自动打开看板，考试期间自动收起首页「一言」卡片，进入看板可自动调整系统音量</v-card-subtitle>
    </v-card-item>

    <v-card-text>
      <v-list>
        <v-list-item>
          <template #prepend>
            <v-icon class="mr-3" icon="mdi-projector-screen-outline" />
          </template>
          <v-list-item-title>开考前自动打开考试看板</v-list-item-title>
          <v-list-item-subtitle>每场（每科目）考试开始前按设定分钟数自动打开所选应用；考试进行中不会重复触发</v-list-item-subtitle>
          <template #append>
            <v-switch
              :model-value="autoOpen"
              color="primary"
              density="comfortable"
              hide-details
              inset
              @update:model-value="(v) => emit('update', EXAM_AUTO_OPEN_KEY, Boolean(v))"
            />
          </template>
        </v-list-item>

        <template v-if="autoOpen">
          <v-divider class="my-1" />
          <v-list-item class="flex-column align-start py-3">
            <div class="d-flex align-center mb-2 w-100">
              <v-icon class="mr-3" icon="mdi-application-outline" />
              <div class="flex-grow-1">
                <div class="font-weight-medium">自动打开目标</div>
                <div class="text-caption text-medium-emphasis">开考前自动打开哪个应用</div>
              </div>
            </div>
            <v-btn-toggle
              :model-value="autoOpenTargetValue"
              color="primary"
              density="comfortable"
              divided
              mandatory
              variant="outlined"
              @update:model-value="onTargetChange"
            >
              <v-btn value="board">星焰考试看板</v-btn>
              <v-btn value="examschedule">ExamSchedule</v-btn>
              <v-btn value="ea2">EA2 播放器</v-btn>
            </v-btn-toggle>
          </v-list-item>

          <v-divider class="my-1" />
          <v-list-item class="flex-column align-start py-3">
            <div class="d-flex align-center mb-1 w-100">
              <v-icon class="mr-3" icon="mdi-timer-sand" />
              <div class="flex-grow-1">
                <div class="font-weight-medium">提前时间</div>
                <div class="text-caption text-medium-emphasis">考试开始前多少分钟打开看板，可在 3–60 分钟内自由设定</div>
              </div>
              <v-text-field
                :model-value="leadMinutes"
                class="lead-input ml-3"
                density="compact"
                hide-details
                max="60"
                min="3"
                single-line
                suffix="分钟"
                type="number"
                variant="outlined"
                @update:model-value="onLeadInput"
              />
            </div>
            <v-slider
              :max="EXAM_LEAD_MAX"
              :min="EXAM_LEAD_MIN"
              :model-value="leadMinutes"
              :step="1"
              class="mt-2 w-100"
              color="primary"
              density="comfortable"
              hide-details
              thumb-label
              @update:model-value="onLeadInput"
            />
          </v-list-item>
        </template>

        <v-divider class="my-1" />

        <v-list-item>
          <template #prepend>
            <v-icon class="mr-3" icon="mdi-comment-off-outline" />
          </template>
          <v-list-item-title>考试期间自动收起首页「一言」</v-list-item-title>
          <v-list-item-subtitle>考试开始后自动隐藏一言卡片，考试结束后自动恢复（只影响显示，不改一言设置）</v-list-item-subtitle>
          <template #append>
            <v-switch
              :model-value="hideHitokoto"
              color="primary"
              density="comfortable"
              hide-details
              inset
              @update:model-value="(v) => emit('update', EXAM_HIDE_HITOKOTO_KEY, Boolean(v))"
            />
          </template>
        </v-list-item>

        <v-divider class="my-1" />

        <v-list-item>
          <template #prepend>
            <v-icon class="mr-3" icon="mdi-volume-high" />
          </template>
          <v-list-item-title>进入考试看板时自动调整系统音量</v-list-item-title>
          <v-list-item-subtitle>打开星焰考试看板时把系统音量调到下方设定值，退出看板后自动恢复原系统音量（仅桌面端生效）</v-list-item-subtitle>
          <template #append>
            <v-switch
              :model-value="boardVolumeEnabledValue"
              color="primary"
              density="comfortable"
              hide-details
              inset
              @update:model-value="(v) => emit('update', EXAM_BOARD_VOLUME_ENABLED_KEY, Boolean(v))"
            />
          </template>
        </v-list-item>

        <template v-if="boardVolumeEnabledValue">
          <v-divider class="my-1" />
          <v-list-item class="flex-column align-start py-3">
            <div class="d-flex align-center mb-1 w-100">
              <v-icon class="mr-3" icon="mdi-volume-medium" />
              <div class="flex-grow-1">
                <div class="font-weight-medium">看板系统音量</div>
                <div class="text-caption text-medium-emphasis">进入看板时系统音量的目标值，可在 0–100% 内自由调节（默认 50%）</div>
              </div>
              <v-text-field
                :model-value="boardVolumePercentValue"
                class="lead-input ml-3"
                density="compact"
                hide-details
                max="100"
                min="0"
                single-line
                suffix="%"
                type="number"
                variant="outlined"
                @update:model-value="onVolumeInput"
              />
            </div>
            <v-slider
              :max="100"
              :min="0"
              :model-value="boardVolumePercentValue"
              :step="1"
              class="mt-2 w-100"
              color="primary"
              density="comfortable"
              hide-details
              thumb-label
              @update:model-value="onVolumeInput"
            />
          </v-list-item>
        </template>
      </v-list>
    </v-card-text>
  </v-card>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { boolSetting, numberSetting } from '@/lib/settingsCompat'
import {
  EXAM_AUTO_OPEN_KEY,
  EXAM_AUTO_OPEN_LEAD_KEY,
  EXAM_AUTO_OPEN_TARGET_KEY,
  EXAM_BOARD_VOLUME_ENABLED_KEY,
  EXAM_BOARD_VOLUME_PERCENT_KEY,
  EXAM_HIDE_HITOKOTO_KEY,
  EXAM_LEAD_DEFAULT,
  EXAM_LEAD_MAX,
  EXAM_LEAD_MIN,
  autoOpenTarget,
  boardVolumeEnabled,
  boardVolumePercent,
} from '@/lib/examLinkage'

const props = defineProps<{ model: Record<string, unknown> }>()
const emit = defineEmits<{ update: [key: string, value: unknown] }>()

const autoOpen = computed(() => boolSetting(props.model, EXAM_AUTO_OPEN_KEY, false))
const autoOpenTargetValue = computed(() => autoOpenTarget(props.model))

function onTargetChange(value: unknown): void {
  if (typeof value !== 'string' || !value) return
  emit('update', EXAM_AUTO_OPEN_TARGET_KEY, value)
}
const hideHitokoto = computed(() => boolSetting(props.model, EXAM_HIDE_HITOKOTO_KEY, false))
const leadMinutes = computed(() => {
  const value = numberSetting(props.model, EXAM_AUTO_OPEN_LEAD_KEY, EXAM_LEAD_DEFAULT)
  if (!Number.isFinite(value)) return EXAM_LEAD_DEFAULT
  return Math.min(EXAM_LEAD_MAX, Math.max(EXAM_LEAD_MIN, Math.round(value)))
})

/** 输入框允许自由输入，失焦/改值时收敛到 3–60 */
function onLeadInput(value: unknown): void {
  const num = Number(value)
  if (!Number.isFinite(num)) return
  emit('update', EXAM_AUTO_OPEN_LEAD_KEY, Math.min(EXAM_LEAD_MAX, Math.max(EXAM_LEAD_MIN, Math.round(num))))
}

const boardVolumeEnabledValue = computed(() => boardVolumeEnabled(props.model))
const boardVolumePercentValue = computed(() => boardVolumePercent(props.model))

/** 输入框允许自由输入，改值时收敛到 0–100 */
function onVolumeInput(value: unknown): void {
  const num = Number(value)
  if (!Number.isFinite(num)) return
  emit('update', EXAM_BOARD_VOLUME_PERCENT_KEY, Math.min(100, Math.max(0, Math.round(num))))
}
</script>

<style scoped>
.linkage-card {
  border-radius: 12px;
}
.lead-input {
  max-width: 132px;
  flex: 0 0 auto;
}
</style>
