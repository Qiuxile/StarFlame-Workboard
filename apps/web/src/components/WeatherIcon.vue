<template>
  <svg
    class="weather-icon"
    :class="props.class"
    :width="sizePx"
    :height="sizePx"
    viewBox="0 0 24 24"
    aria-hidden="true"
    focusable="false"
  >
    <g :transform="`translate(${GLYPH_OFFSET_X} ${GLYPH_OFFSET_Y})`">
      <path :d="path" fill="currentColor" />
    </g>
  </svg>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { WEATHER_ICON_PATHS } from '@/lib/weatherIconPaths'

/**
 * 天气图标统一用内联 SVG 渲染，不再依赖 MDI 图标字体的码位。
 * 图标字体在桌面端旧渲染包 / 缓存不同步时可能把某个码位画成别的字形，
 * 天气图标是动态数据驱动的，必须保证「雾就是雾」。
 */
const props = withDefaults(
  defineProps<{
    icon: string
    /** 边长（px），默认跟随字号 */
    size?: number | string
    class?: string
  }>(),
  { size: 16 },
)

const sizePx = computed(() => {
  const n = Number(props.size)
  return Number.isFinite(n) ? `${n}px` : String(props.size)
})

/**
 * 这批路径来自图标字体的字形网格，整体比 24×24 视口偏低约 3 个单位：
 * 不修正时云下的雨滴、雪花、温度计水银球等底部笔画会被 viewBox 裁掉（卡片/胶囊上显示不全）。
 * 这里统一平移，使全部图标落在 0–24 之内并大致居中；平移量由各图标 bbox 并集算出。
 */
const GLYPH_OFFSET_X = 0.98
const GLYPH_OFFSET_Y = -2.92

const path = computed(
  () => WEATHER_ICON_PATHS[props.icon] ?? WEATHER_ICON_PATHS['mdi-weather-cloudy'] ?? '',
)
</script>

<style scoped>
.weather-icon {
  display: inline-block;
  flex: none;
  vertical-align: middle;
}
</style>
