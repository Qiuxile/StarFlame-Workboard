<template>
  <!-- 共享折射画布：整块看板只有这一个 WebGL 上下文 -->
  <canvas ref="canvasRef" :key="gen" aria-hidden="true" class="glass-scene" />
  <!-- ?debug=1 时显示的现场状态：走的是共享 GPU 还是回退到 SVG、当前帧率 -->
  <div v-if="debug" class="glass-debug">{{ label }}</div>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { debugFlag } from '@/lib/nav'
import { drawStats, mapStats, mountScene, sceneActive, sceneFailReason, sceneFailed, sceneStatus } from '@/lib/glassScene'
import { liquidGlassRenderer } from '@/lib/liquidGlassSettings'

const canvasRef = ref<HTMLCanvasElement | null>(null)
let dispose: (() => void) | null = null
/** 换 canvas 用：上下文丢失后原 canvas 无法复用，必须换一个新的元素 */
const gen = ref(0)
let retried = false
/** 偶发拿不到 WebGL2 时的重试次数（Firefox 会在 GPU 进程切换后短暂失败） */
let noWebglRetries = 0

function mount(): void {
  dispose?.()
  dispose = null
  // 用户选了「SVG 位移」：不建共享上下文，直接把回退标记置真，卡片走逐卡 SVG
  if (liquidGlassRenderer.value === 'svg') {
    sceneStatus.value = 'forced-svg'
    sceneFailed.value = true
    return
  }
  if (canvasRef.value) dispose = mountScene(canvasRef.value)
  // 共享画布接管折射后，卡片自身不能再叠 backdrop-filter（会重复计算）
  const syncShared = (): void => {
    document.documentElement.classList.toggle('sf-glass-shared', sceneActive.value && !sceneFailed.value)
  }
  syncShared()
  watch([sceneActive, sceneFailed], syncShared, { flush: 'post' })
}

// 上下文丢了先自动重建一次（例如切后台、GPU 重置），还不行就保持回退
watch(liquidGlassRenderer, async (mode) => {
  if (mode === 'svg') {
    // 切到 SVG 前必须先销毁旧的 WebGL 场景，否则滚动/尺寸/可见性监听和上下文会残留
    dispose?.()
    dispose = null
    sceneStatus.value = 'forced-svg'
    sceneFailed.value = true
    return
  }
  dispose?.()
  dispose = null
  retried = false
  noWebglRetries = 0
  sceneFailed.value = false
  sceneStatus.value = 'init'
  gen.value += 1
  await nextTick()
  mount()
})

watch(sceneFailed, async (bad) => {
  // 壁纸 CORS / 纹理上传 / 着色器失败都是永久性的，盲目清状态重建会出现
  // 「画布空着、卡片也没折射」的死状态
  if (!bad || liquidGlassRenderer.value === 'svg') return
  const reason = sceneFailReason.value
  if (reason === 'context-lost' && !retried) {
    retried = true
    sceneStatus.value = 'retry'
    sceneFailed.value = false
    gen.value += 1
    await nextTick()
    mount()
    return
  }
  // 偶发拿不到上下文 / 着色器编译失败（Firefox 切 GPU 进程后会短暂失败）：换一个新 canvas
  // 再试几次，一直失败才真正回退到 SVG
  if ((reason === 'no-webgl' || reason === 'shader') && noWebglRetries < 3) {
    noWebglRetries += 1
    sceneStatus.value = 'no-webgl-retry'
    window.setTimeout(async () => {
      if (liquidGlassRenderer.value === 'svg') return
      sceneFailed.value = false
      sceneStatus.value = 'retry'
      gen.value += 1
      await nextTick()
      mount()
    }, 700)
  }
})

const debug = debugFlag()
// 初始就填上主题类，白卡片那一秒也能看到状态（不然要等第一个 500ms 才更新）
const initialClass = () => {
  const cls = document.documentElement.classList
  return cls.contains('ct-liquid') ? 'liquid' : cls.contains('ct-glass') ? 'glass' : '默认'
}
const label = ref('初始化 · 类:' + initialClass())
let frames = 0
let last = 0
let raf = 0

const REASON: Record<string, string> = {
  init: '未挂载',
  ok: '共享 GPU',
  'no-webgl': '设备无 WebGL2',
  'no-webgl-retry': '重试创建上下文',
  shader: '着色器失败',
  program: '程序链接失败',
  lost: '上下文丢失',
  'forced-svg': '强制 SVG',
  'wallpaper-cors': '壁纸不可采样',
  'texture-tainted': '纹理上传失败',
  'stalled': '渲染卡死',
  retry: '重建中',
}

const tick = (now: number): void => {
  frames += 1
  if (!last) last = now
  if (now - last >= 500) {
    const fps = Math.round((frames * 1000) / (now - last))
    frames = 0
    last = now
    const mode = REASON[sceneStatus.value] ?? sceneStatus.value
    // 共享模式数注册到画布的卡片；回退模式数真正出图的 SVG 折射层
    const shared = sceneActive.value && !sceneFailed.value
    const layers = shared
      ? document.querySelectorAll('.glass-layer').length
      : document.querySelectorAll('.glass-surface--svg').length
    const maps = mapStats.value
    const mapText = maps.error ? '贴图失败' : '贴图 ' + maps.loaded + '/' + maps.total
    const d = drawStats.value
    const cls = document.documentElement.classList
    const theme = cls.contains('ct-liquid') ? 'liquid' : cls.contains('ct-glass') ? 'glass' : '默认'
    const blurState = (window as unknown as { __glassBlur?: { mix: number; hasTexture: boolean } }).__glassBlur
    const blurText = blurState ? (blurState.hasTexture ? '' : '无纹理 ') + blurState.mix.toFixed(2) : 'n/a'
    let stored = ''
    try {
      stored = (localStorage.getItem('sf.setting.theme.card') || '').replace(/^"|"$/g, '')
    } catch (e) {}
    const broken = [...document.images].filter((img) => !img.complete || img.naturalWidth === 0).length
    const firstBroken = [...document.images].find((img) => !img.complete || img.naturalWidth === 0)
    label.value =
      mode + ' · ' + fps + 'fps · ' + layers + ' 层 · ' + mapText +
      ' · draw ' + d.frames + '/' + d.items + (d.errors ? ' · err ' + d.errors : '') +
      ' · blur ' + blurText +
      ' · 类:' + theme + (stored && stored !== theme ? ' (存:' + stored + ')' : '') +
      ' · 坏图 ' + broken + (firstBroken ? ':' + String(firstBroken.className).split(' ')[0] : '')
  }
  raf = requestAnimationFrame(tick)
}

onMounted(() => {
  // 首屏关键路径上不做重活：拍平一张 dpr 倍大小的背景纹理 + 编译着色器 会明显拖慢加载。
  raf = requestAnimationFrame(() => {
    raf = 0
    mount()
    if (debug) raf = requestAnimationFrame(tick)
  })
})

onBeforeUnmount(() => {
  if (raf) cancelAnimationFrame(raf)
  raf = 0
  dispose?.()
  dispose = null
})
</script>

<style scoped>
.glass-scene {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  z-index: 0;
}

.glass-debug {
  position: fixed;
  right: 8px;
  top: 64px;
  z-index: 9999;
  padding: 4px 8px;
  border-radius: 6px;
  background: rgba(0, 0, 0, 0.72);
  color: #9fe870;
  font: 12px/1.4 ui-monospace, monospace;
  pointer-events: none;
}
</style>
