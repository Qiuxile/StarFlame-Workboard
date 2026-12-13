<!--
  液态玻璃 · 折射层

  主路径：共享 WebGL（lib/glassScene.ts）—— 整块看板 1 个 canvas / 1 个上下文，
  这里只负责把宿主元素登记进去、把圆角量出来，不画任何东西。
  皮肤（霜层/描边/高光/投影）由 styles/liquid-glass.scss 的 --lg-* 提供。

  回退路径：没有 WebGL2 或上下文丢失时，退到 vue-bits 的 GlassSurface 逐卡 SVG 折射
  （慢，但画面正确）。两者互斥，不会同时生效。

  为什么不再默认用逐卡 backdrop-filter：它每帧对每张卡背后的画面重跑整条位移滤镜，
  主线程不忙但帧出不来；共享画布把 N 张卡合成一次绘制后滚动帧率翻倍。
-->
<template>
  <!-- 主路径：只占位，折射由共享画布绘制 -->
  <span v-if="!useFallback" ref="hostRef" aria-hidden="true" class="glass-layer" />

  <!-- 回退：逐卡 SVG 折射 -->
  <GlassSurface
    v-else-if="active"
    class="lg-layer glass-layer"
    width="100%"
    height="100%"
    :background-opacity="0"
    :border-radius="radius"
    :blur="config.refractBlur"
    :brightness="config.brightness"
    :displace="config.displace"
    :distortion-scale="config.distortionScale"
    :border-width="config.borderWidth"
    :opacity="config.neutralOpacity"
    :saturation="config.saturation"
    :red-offset="config.redOffset"
    :green-offset="config.greenOffset"
    :blue-offset="config.blueOffset"
  />
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { cardThemeMode } from '@/lib/cardTheme'
import { registerGlass, requestRedraw, sceneFailed } from '@/lib/glassScene'
import { liquidGlassConfig } from '@/lib/liquidGlassSettings'
import GlassSurface from './GlassSurface.vue'

const props = withDefaults(defineProps<{ radius?: number; forceFallback?: boolean }>(), {
  radius: 22,
  forceFallback: false,
})

const active = computed(() => cardThemeMode.value === 'liquid')
/**
 * WebGL 不可用/丢失时才走逐卡 SVG。
 * forceFallback：胶囊按钮（LiquidGlassPill）强制走逐卡 SVG —— 共享画布是按矩形
 * 排布玻璃面再在着色器里裁圆角的，胶囊这种窄长圆角、左右两端正好是半圆的地方，
 * 边缘折射会在右端收出一道月牙形暗斑；逐卡 SVG 用实际圆角算位移贴图，不会出这个问题。
 */
const useFallback = computed(() => props.forceFallback || sceneFailed.value)
const config = liquidGlassConfig

const hostRef = ref<HTMLElement | null>(null)
const radius = ref(props.radius)

/** 量宿主（父元素）的实际圆角；胶囊传 999，交给着色器夹到短边一半 */
function measure(): void {
  if (props.radius >= 100) {
    radius.value = props.radius
    return
  }
  const host = hostRef.value?.parentElement
  if (!host) return
  const px = Number.parseFloat(getComputedStyle(host).borderTopLeftRadius)
  if (Number.isFinite(px)) radius.value = Math.max(0, Math.round(px))
}

/**
 * 回退层尺寸 / 偏移一律交给布局（width/height 100% + inset 0），不再实测 px。
 *
 * 为什么不能实测：桌面端给 <html> 加了 zoom: 1.15（lib/uiScale.ts），
 * getBoundingClientRect() 返回的是「已缩放」的像素，再写回 width/height 的 CSS px
 * 会被浏览器二次缩放 —— 胶囊右缘多出 ~1.15× 的宽度（实测 16.5–25.4px 重影），
 * 下缘同理向上偏 5.8–8.1px。布局值是布局单位，随 zoom 一起缩放，永远自洽。
 *
 * 胶囊的对齐前提已由 LiquidGlassPill 保证：外边距挪到 .lg-pill 包装层、
 * 内层 .v-btn/.v-chip 的 margin 归零，所以包装层尺寸严格等于按钮本身。
 */

/** 包装层里除玻璃层之外的第一个元素，就是真正要贴合的按钮 / chip */
function findInner(wrapper: HTMLElement): HTMLElement | undefined {
  return [...wrapper.children].find((el) => !el.classList.contains('glass-layer')) as HTMLElement | undefined
}

let unregister: (() => void) | null = null

function sync(): void {
  unregister?.()
  unregister = null
  if (!active.value || useFallback.value) return
  // 胶囊模式下 span 是 inline-flex 包装层，尺寸把按钮的 margin 也算进去了，
  // 玻璃会比按钮大一圈；这里优先登记里面真正的按钮 / chip
  const wrapper = hostRef.value?.parentElement
  // 注意 wrapper.firstElementChild 可能是我们这个占位 span 自己，要跳过它
  const inner = wrapper
    ? ([...wrapper.children].find((el) => !el.classList.contains('glass-layer')) as HTMLElement | undefined)
    : undefined
  const host = (radius.value >= 100 ? inner : wrapper) ?? null
  if (host) unregister = registerGlass(host, radius.value)
}

let observer: ResizeObserver | null = null

onMounted(() => {
  measure()
  sync()
  // 圆角要等包装层样式生效后才准（胶囊传 999，直接返回，不受影响）
  requestAnimationFrame(() => {
    measure()
    requestRedraw()
  })
  // 兜底二次：Vuetify 的间距类在首帧后才落到 DOM 上，圆角随之可能变化
  window.setTimeout(() => {
    measure()
    requestRedraw()
  }, 120)
  const host = hostRef.value?.parentElement
  if (host && typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(() => {
      measure()
      requestRedraw()
    })
    observer.observe(host)
  }
})

watch(
  [active, radius, useFallback],
  () => {
    sync()
    requestAnimationFrame(() => {
      measure()
    })
  },
  { flush: 'post' },
)

onBeforeUnmount(() => {
  unregister?.()
  unregister = null
  observer?.disconnect()
  observer = null
})
</script>

<style>
/* 共享模式：占位层不画东西 */
.glass-layer {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

/* 回退模式：组件自带皮肤里的底色与投影关掉，只留 backdrop-filter */
html.ct-liquid .lg-layer {
  background: none !important;
  box-shadow: none !important;
  border-radius: inherit;
}

/* SVG 折射模式只做位移不模糊，看板是密集文字，加一点柔化才看得清 */
html.ct-liquid .glass-surface--svg.lg-layer {
  backdrop-filter: var(--filter-id, none) saturate(var(--glass-saturation, 1)) blur(var(--lg-blur, 3.5px));
  -webkit-backdrop-filter: var(--filter-id, none) saturate(var(--glass-saturation, 1)) blur(var(--lg-blur, 3.5px));
}
</style>
