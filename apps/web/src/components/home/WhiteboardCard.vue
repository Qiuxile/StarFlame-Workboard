<!--
  手写板卡片：手指 / 触控笔直接在卡片里写字。

  数据按「卡片 key」存本机 IndexedDB，坐标归一化（0~1），换尺寸/换设备按比例还原。
  画布是透明叠在卡片上的，玻璃仍由外层的 LiquidGlass 提供，互不干扰。
  绘制采用增量方式：pointermove 只画新线段，只有重绘/撤销时才全量重画。
-->
<template>
  <div ref="wrapRef" class="whiteboard" :class="'whiteboard--' + tool">
    <canvas
      ref="canvasRef"
      class="whiteboard-canvas"
      :class="{ 'is-idle': !started || disabled }"
      @pointercancel="onPointerUp"
      @pointerdown="onPointerDown"
      @lostpointercapture="onLostCapture"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
    />
    <div v-if="!started && !disabled" class="whiteboard-start">
      <button class="wb-start-btn" type="button" @click="started = true">
        <v-icon icon="mdi-pencil" size="16" />
        <span>开始书写</span>
      </button>
    </div>

    <div v-if="!disabled" class="whiteboard-tools" @pointerdown.stop @pointerup.stop>
      <button class="wb-btn" :class="{ 'is-on': tool === 'pen' }" title="画笔" type="button" @click="tool = 'pen'">
        <v-icon icon="mdi-pencil" size="16" />
      </button>
      <button class="wb-btn" :class="{ 'is-on': tool === 'eraser' }" title="橡皮（整笔擦除，图标：退格）" type="button" @click="tool = 'eraser'">
        <v-icon icon="mdi-backspace" size="16" />
      </button>
      <span class="wb-sep" />
      <button
        v-for="c in palette"
        :key="c.value"
        class="wb-dot"
        :class="{ 'is-on': color === c.value }"
        :style="{ background: c.preview }"
        :title="c.label"
        type="button"
        @click="color = c.value"
      />
      <span class="wb-sep" />
      <button class="wb-btn" :title="widthRatio === THIN ? '细笔' : '粗笔'" type="button" @click="toggleWidth">
        <span class="wb-width" :style="{ width: widthPxPreview + 'px', height: widthPxPreview + 'px' }" />
      </button>
      <span class="wb-sep" />
      <button class="wb-btn" :disabled="!canUndo" title="撤销" type="button" @click="undo">
        <v-icon icon="mdi-restore" size="16" />
      </button>
      <button class="wb-btn" :disabled="strokeCount === 0" title="清空" type="button" @click="clearAll">
        <v-icon icon="mdi-delete-outline" size="16" />
      </button>
      <button class="wb-btn" :disabled="strokeCount === 0" title="导出图片" type="button" @click="exportImage">
        <v-icon icon="mdi-download" size="16" />
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import {
  MAX_POINTS_PER_STROKE,
  loadWhiteboard,
  saveWhiteboard,
  trimStrokes,
  type Stroke,
  type StrokePoint,
} from '@/lib/whiteboardStore'

const props = withDefaults(defineProps<{ cardKey: string; disabled?: boolean }>(), { disabled: false })

/** 线宽按卡片短边比例存，缩放后观感一致 */
const THIN = 0.004
const THICK = 0.009
/** 橡皮半径同样是比例 */
const ERASER = 0.035

const wrapRef = ref<HTMLElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)
const tool = ref<'pen' | 'eraser'>('pen')
const color = ref(themeInk())
const widthRatio = ref(THIN)
const strokeCount = ref(0)
/** 是否已点「开始书写」：不持久化，刷新后重新出现，避免误触 */
const started = ref(false)
const canUndo = ref(false)

const palette = [
  { value: '#ffffff', label: '白色', preview: '#ffffff' },
  { value: '#111827', label: '黑色', preview: '#111827' },
  { value: '#dc2626', label: '红色', preview: '#dc2626' },
  { value: '#2563eb', label: '蓝色', preview: '#2563eb' },
]

function themeInk(): string {
  const dark = typeof document !== 'undefined' && document.documentElement.classList.contains('v-theme--dark')
  return dark ? '#ffffff' : '#111827'
}

/** 非响应式：画布自己维护，避免每次写点都触发 Vue 更新 */
let strokes: Stroke[] = []
let actions: Action[] = []
let drawing: Stroke | null = null
let erasing = false
/** 当前这次手势的 pointerId：多指时只认第一根手指 */
let activePointerId: number | null = null
let erased: Array<{ index: number; stroke: Stroke }> = []
let saveTimer = 0
let ro: ResizeObserver | null = null
const ctx = shallowRef<CanvasRenderingContext2D | null>(null)

type Action = { type: 'add'; stroke: Stroke } | { type: 'erase'; items: Array<{ index: number; stroke: Stroke }> }

const widthPxPreview = computed(() => (widthRatio.value === THIN ? 4 : 7))

function cssColor(): string {
  return color.value || themeInk()
}

function stretch(): number {
  const el = wrapRef.value
  if (!el) return 1
  return Math.min(el.clientWidth, el.clientHeight) || 1
}

function toPx(point: StrokePoint): { x: number; y: number } {
  const el = wrapRef.value
  const w = el?.clientWidth ?? 1
  const h = el?.clientHeight ?? 1
  return { x: point.x * w, y: point.y * h }
}

function resizeCanvas(): void {
  const el = wrapRef.value
  const canvas = canvasRef.value
  if (!el || !canvas) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const w = Math.max(1, Math.round(el.clientWidth * dpr))
  const h = Math.max(1, Math.round(el.clientHeight * dpr))
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
  canvas.style.width = '100%'
  canvas.style.height = '100%'
  ctx.value = canvas.getContext('2d')
  ctx.value?.setTransform(dpr, 0, 0, dpr, 0, 0)
  redraw()
}

function paintStroke(target: CanvasRenderingContext2D, stroke: Stroke): void {
  const pts = stroke.points
  if (!pts.length) return
  const base = stretch()
  const lineWidth = Math.max(0.6, stroke.width * base)
  target.strokeStyle = stroke.color
  target.fillStyle = stroke.color
  target.lineWidth = lineWidth
  target.lineCap = 'round'
  target.lineJoin = 'round'
  if (pts.length === 1) {
    const p = toPx(pts[0]!)
    target.beginPath()
    target.arc(p.x, p.y, lineWidth / 2, 0, Math.PI * 2)
    target.fill()
    return
  }
  target.beginPath()
  let prev = toPx(pts[0]!)
  target.moveTo(prev.x, prev.y)
  for (let i = 1; i < pts.length; i++) {
    const cur = toPx(pts[i]!)
    const mid = { x: (prev.x + cur.x) / 2, y: (prev.y + cur.y) / 2 }
    target.quadraticCurveTo(prev.x, prev.y, mid.x, mid.y)
    prev = cur
  }
  target.lineTo(prev.x, prev.y)
  target.stroke()
}

function redraw(): void {
  const canvas = canvasRef.value
  const context = ctx.value
  if (!canvas || !context) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  context.save()
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.clearRect(0, 0, canvas.width, canvas.height)
  context.restore()
  context.setTransform(dpr, 0, 0, dpr, 0, 0)
  for (const stroke of strokes) paintStroke(context, stroke)
}

function eventPoint(event: PointerEvent): StrokePoint {
  const el = wrapRef.value
  const rect = el?.getBoundingClientRect() ?? { left: 0, top: 0, width: 1, height: 1 }
  // 夹到 0~1：指针捕获后可能拖出画布，越界点会让缩放/导出错位
  return {
    x: Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width))),
    y: Math.min(1, Math.max(0, (event.clientY - rect.top) / Math.max(1, rect.height))),
    p: event.pressure > 0 ? event.pressure : undefined,
  }
}

function drawSegment(stroke: Stroke): void {
  const context = ctx.value
  if (!context) return
  const pts = stroke.points
  if (pts.length < 2) {
    paintStroke(context, { ...stroke, points: [pts[0]!] })
    return
  }
  const a = toPx(pts[pts.length - 2]!)
  const b = toPx(pts[pts.length - 1]!)
  context.strokeStyle = stroke.color
  context.lineWidth = Math.max(0.6, stroke.width * stretch())
  context.lineCap = 'round'
  context.lineJoin = 'round'
  context.beginPath()
  context.moveTo(a.x, a.y)
  context.lineTo(b.x, b.y)
  context.stroke()
}

function distanceToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  const lengthSq = dx * dx + dy * dy
  if (!lengthSq) return Math.hypot(px - ax, py - ay)
  let t = ((px - ax) * dx + (py - ay) * dy) / lengthSq
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

function eraseAt(point: StrokePoint): void {
  const el = wrapRef.value
  if (!el) return
  const px = point.x * el.clientWidth
  const py = point.y * el.clientHeight
  const radius = ERASER * stretch()
  let removed = false
  for (let i = strokes.length - 1; i >= 0; i--) {
    const stroke = strokes[i]!
    const hitRadius = radius + (stroke.width * stretch()) / 2
    const pts = stroke.points
    let hit = false
    if (pts.length === 1) {
      const p = toPx(pts[0]!)
      hit = Math.hypot(px - p.x, py - p.y) <= hitRadius
    } else {
      for (let j = 1; j < pts.length && !hit; j++) {
        const a = toPx(pts[j - 1]!)
        const b = toPx(pts[j]!)
        hit = distanceToSegment(px, py, a.x, a.y, b.x, b.y) <= hitRadius
      }
    }
    if (hit) {
      erased.unshift({ index: i, stroke })
      strokes.splice(i, 1)
      removed = true
    }
  }
  if (removed) {
    redraw()
    strokeCount.value = strokes.length
  }
}

function scheduleSave(): void {
  window.clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => {
    void saveWhiteboard(props.cardKey, strokes)
  }, 800)
}

function onPointerDown(event: PointerEvent): void {
  if (props.disabled || !started.value) return
  if (activePointerId !== null) return
  const canvas = canvasRef.value
  if (!canvas) return
  try {
    canvas.setPointerCapture(event.pointerId)
  } catch {
    // 指针已经抬起等极端情况：不捕获也能在画布内继续画
  }
  activePointerId = event.pointerId
  const point = eventPoint(event)
  if (tool.value === 'eraser') {
    erasing = true
    erased = []
    eraseAt(point)
    return
  }
  drawing = { color: cssColor(), width: widthRatio.value, points: [point] }
  drawSegment(drawing)
}

function onPointerMove(event: PointerEvent): void {
  if (props.disabled) return
  if (activePointerId !== null && event.pointerId !== activePointerId) return
  const point = eventPoint(event)
  if (erasing) {
    eraseAt(point)
    return
  }
  if (!drawing) return
  const last = drawing.points[drawing.points.length - 1]!
  const el = wrapRef.value
  const w = el?.clientWidth ?? 1
  const h = el?.clientHeight ?? 1
  // 距离过近的点丢弃，控制点数上限
  if (Math.hypot((point.x - last.x) * w, (point.y - last.y) * h) < 1) return
  if (drawing.points.length < MAX_POINTS_PER_STROKE) drawing.points.push(point)
  drawSegment(drawing)
}

/** 中断当前绘制：切后台、失焦、指针取消时调用，避免状态卡死 */
function cancelDrawing(): void {
  drawing = null
  erasing = false
  activePointerId = null
  erased = []
}

function onPointerUp(event?: PointerEvent): void {
  if (event && activePointerId !== null && event.pointerId !== activePointerId) return
  activePointerId = null
  if (drawing) {
    strokes.push(drawing)
    actions.push({ type: 'add', stroke: drawing })
    strokes = trimStrokes(strokes)
    drawing = null
    canUndo.value = true
    strokeCount.value = strokes.length
    scheduleSave()
  }
  if (erasing) {
    if (erased.length) {
      actions.push({ type: 'erase', items: erased })
      canUndo.value = true
      scheduleSave()
    }
    erased = []
    erasing = false
  }
}

function onLostCapture(): void {
  cancelDrawing()
}

function handleVisibility(): void {
  if (document.visibilityState === 'visible') {
    cancelDrawing()
    // 切回来时画布可能被清空/尺寸变化，重绘一次
    resizeCanvas()
  } else {
    cancelDrawing()
  }
}

function undo(): void {
  const action = actions.pop()
  if (!action) {
    canUndo.value = false
    return
  }
  if (action.type === 'add') {
    const index = strokes.indexOf(action.stroke)
    if (index >= 0) strokes.splice(index, 1)
  } else {
    for (const item of action.items.slice().sort((a, b) => a.index - b.index)) {
      strokes.splice(Math.min(item.index, strokes.length), 0, item.stroke)
    }
  }
  canUndo.value = actions.length > 0
  strokeCount.value = strokes.length
  redraw()
  scheduleSave()
}

function clearAll(): void {
  const items = strokes.map((stroke, index) => ({ index, stroke }))
  if (!items.length) return
  actions.push({ type: 'erase', items })
  strokes = []
  strokeCount.value = 0
  canUndo.value = true
  // 清空是「重新开始」的意图：把画布重新锁上，按钮回来，避免误触又画上
  started.value = false
  redraw()
  scheduleSave()
}

function toggleWidth(): void {
  widthRatio.value = widthRatio.value === THIN ? THICK : THIN
}

async function exportImage(): Promise<void> {
  const canvas = canvasRef.value
  if (!canvas) return
  const out = document.createElement('canvas')
  out.width = canvas.width
  out.height = canvas.height
  const context = out.getContext('2d')
  if (!context) return
  // 透明底导出会变黑：先铺卡片底色，取不到就用主题 surface
  const bg = getComputedStyle(wrapRef.value ?? document.documentElement).backgroundColor
  const transparent = !bg || bg === 'transparent' || bg.endsWith(', 0)')
  const surface = getComputedStyle(document.documentElement).getPropertyValue('--v-theme-surface').trim()
  context.fillStyle = !transparent ? bg : surface ? 'rgb(' + surface + ')' : '#ffffff'
  context.fillRect(0, 0, out.width, out.height)
  context.drawImage(canvas, 0, 0)
  const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/png'))
  if (!blob) return
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = '手写板.png'
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

watch(() => props.disabled, (disabled) => {
  if (disabled) cancelDrawing()
})

watch(() => props.cardKey, async (key) => {
  strokes = await loadWhiteboard(key)
  actions = []
  canUndo.value = false
  strokeCount.value = strokes.length
  redraw()
})

onMounted(async () => {
  document.addEventListener('visibilitychange', handleVisibility)
  window.addEventListener('blur', cancelDrawing)
  resizeCanvas()
  strokes = await loadWhiteboard(props.cardKey)
  strokeCount.value = strokes.length
  redraw()
  ro = new ResizeObserver(() => resizeCanvas())
  if (wrapRef.value) ro.observe(wrapRef.value)
})

onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', handleVisibility)
  window.removeEventListener('blur', cancelDrawing)
  ro?.disconnect()
  ro = null
  window.clearTimeout(saveTimer)
  void saveWhiteboard(props.cardKey, strokes)
})
</script>

<style scoped>
.whiteboard {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 120px;
  border-radius: inherit;
  overflow: hidden;
}

.whiteboard-canvas {
  display: block;
  width: 100%;
  height: 100%;
  /* 只在画布内阻止滚动，画布外照常滚动看板 */
  touch-action: none;
  cursor: crosshair;
}

/* 未点「开始书写」前画布不接收指针：从卡片上滑过照常滚动页面、不会误写 */
.whiteboard-canvas.is-idle {
  pointer-events: none;
  touch-action: auto;
  cursor: default;
}

.whiteboard--eraser .whiteboard-canvas {
  cursor: cell;
}

.whiteboard-start {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}

.wb-start-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 14px;
  border-radius: 999px;
  font-size: 13px;
  color: inherit;
  opacity: 0.8;
  background: rgba(127, 127, 127, 0.18);
  pointer-events: auto;
}

.wb-start-btn:hover {
  opacity: 1;
}

.whiteboard-tools {
  position: absolute;
  top: 4px;
  right: 4px;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 2px;
  /* 卡片窄时换行，而不是被 overflow 裁掉两端 */
  max-width: calc(100% - 8px);
  padding: 2px 3px;
  border-radius: 10px;
  background: rgba(0, 0, 0, 0.06);
  backdrop-filter: blur(8px);
  opacity: 0;
  transition: opacity 0.15s;
}

.whiteboard:hover .whiteboard-tools,
.whiteboard:focus-within .whiteboard-tools {
  opacity: 1;
}

/* 触屏没有 hover：工具栏常驻，否则手机上根本点不到 */
@media (hover: none) {
  .whiteboard-tools {
    opacity: 1;
  }
}

.wb-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 22px;
  width: 22px;
  height: 22px;
  overflow: hidden;
  border-radius: 6px;
  color: inherit;
  opacity: 0.7;
}

.wb-btn:hover,
.wb-btn.is-on {
  opacity: 1;
  background: rgba(127, 127, 127, 0.16);
}

.wb-btn:disabled {
  opacity: 0.3;
}

.wb-dot {
  flex: 0 0 12px;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 1px solid rgba(127, 127, 127, 0.4);
}

.wb-dot.is-on {
  outline: 2px solid currentColor;
  outline-offset: 1px;
}

/* 白色/浅色圆点在亮底上要描边 */
.wb-dot {
  box-shadow: inset 0 0 0 1px rgba(127, 127, 127, 0.35);
}

.wb-sep {
  flex: 0 0 1px;
  width: 1px;
  height: 12px;
  background: rgba(127, 127, 127, 0.3);
}

.wb-width {
  display: block;
  border-radius: 50%;
  background: currentColor;
}
</style>
