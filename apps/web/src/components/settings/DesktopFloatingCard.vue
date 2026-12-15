<!--
  桌面端常驻悬浮球设置：总开关 + 菜单项多选。
  默认关闭；开启后主进程在屏幕边缘常驻一个小球，点开是扇形菜单。
-->
<template>
  <v-card class="settings-card" data-setting-key="floating.enabled" rounded="lg" variant="outlined">
    <v-card-title class="d-flex align-center">
      <v-icon class="mr-2" color="primary">mdi-circle</v-icon>
      桌面悬浮球
      <v-spacer />
      <v-switch
        :model-value="config.enabled"
        color="primary"
        density="compact"
        hide-details
        inset
        @update:model-value="onToggle"
      />
    </v-card-title>
    <v-card-text>
      <p class="text-body-2 text-medium-emphasis mb-3">
        开启后屏幕边缘常驻一个星焰图标，点一下展开菜单；可拖动，松手自动贴边。默认显示在右下角、距屏幕最下方约 1/8 屏高的位置。
      </p>

      <div class="d-flex align-center ga-3 mb-2">
        <span class="text-body-2">悬浮球大小</span>
        <v-slider
          class="floating-scale"
          :model-value="config.scale"
          color="primary"
          density="compact"
          hide-details
          :max="150"
          :min="80"
          :step="5"
          @update:model-value="onScale"
        />
        <span class="text-caption text-medium-emphasis floating-scale-value">{{ config.scale }}%</span>
      </div>
      <p class="text-caption text-medium-emphasis mb-3">
        默认 90%，可在 80%–150% 之间调整；改完立即生效，不需要重新开启悬浮球。
      </p>

      <div class="d-flex align-center ga-2 mb-3">
        <v-btn
          size="small"
          variant="outlined"
          prepend-icon="mdi-crosshairs-gps"
          :disabled="!config.enabled"
          @click="onReset"
        >
          重置悬浮球位置
        </v-btn>
        <span v-if="resetHint" class="text-caption text-medium-emphasis">已重置到默认位置</span>
      </div>

      <div class="text-subtitle-2 mb-2" data-setting-key="floating.items">菜单功能</div>
      <div class="d-flex flex-wrap ga-2">
        <v-chip
          v-for="option in FLOATING_MENU_OPTIONS"
          :key="option.id"
          :prepend-icon="option.icon"
          :color="config.items.includes(option.id) ? 'primary' : undefined"
          :variant="config.items.includes(option.id) ? 'flat' : 'outlined'"
          @click="toggleItem(option.id)"
        >
          {{ option.label }}
        </v-chip>
      </div>
      <p class="text-caption text-medium-emphasis mt-2">
        「布置作业」会先列科目，选中后在屏幕中间弹出对应科目的作业窗。
      </p>

      <v-divider class="my-4" />
      <div class="text-subtitle-2 mb-2" data-setting-key="floating.corner">计时器/秒表最小化位置</div>
      <div class="d-flex flex-wrap ga-2">
        <v-chip
          v-for="corner in CORNER_OPTIONS"
          :key="corner.id"
          :color="badgeCorner === corner.id ? 'primary' : undefined"
          :variant="badgeCorner === corner.id ? 'flat' : 'outlined'"
          @click="setBadgeCorner(corner.id)"
        >
          {{ corner.label }}
        </v-chip>
      </div>
    </v-card-text>
  </v-card>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import {
  FLOATING_MENU_OPTIONS,
  floatingMenuConfig,
  resetFloatingPosition,
  setFloatingEnabled,
  setFloatingMenuItems,
  setFloatingScale,
  type FloatingMenuItemId,
} from '@/lib/desktopFloating'
import { badgeCorner, setBadgeCorner, type BadgeCorner } from '@/lib/timeToolsBadge'

const config = floatingMenuConfig

const CORNER_OPTIONS: Array<{ id: BadgeCorner; label: string }> = [
  { id: 'top-left', label: '左上角（默认）' },
  { id: 'top-right', label: '右上角' },
  { id: 'bottom-left', label: '左下角' },
  { id: 'bottom-right', label: '右下角' },
]

const resetHint = ref(false)
let resetHintTimer: number | undefined

async function onReset(): Promise<void> {
  if (!(await resetFloatingPosition())) return
  resetHint.value = true
  if (resetHintTimer) window.clearTimeout(resetHintTimer)
  resetHintTimer = window.setTimeout(() => {
    resetHint.value = false
  }, 2200)
}

function onToggle(value: unknown): void {
  setFloatingEnabled(Boolean(value))
}

function onScale(value: number | string): void {
  setFloatingScale(Number(value))
}

function toggleItem(id: FloatingMenuItemId): void {
  const items = config.value.items.includes(id)
    ? config.value.items.filter((item) => item !== id)
    : [...config.value.items, id]
  setFloatingMenuItems(items)
}

</script>

<style scoped>
.settings-card {
  margin-bottom: 16px;
}

.floating-scale {
  flex: 1 1 auto;
  max-width: 240px;
}

.floating-scale-value {
  width: 40px;
  text-align: right;
}
</style>
