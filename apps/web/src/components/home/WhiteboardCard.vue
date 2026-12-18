<!--
  手写板卡片：手指 / 触控笔直接在卡片里写字。

  数据是可同步的笔画文档（存本机 IndexedDB），坐标归一化 0~1，换尺寸/换设备按比例还原。
  实时绘制用 Canvas 2D（增量画线段）；SVG 只在导出时由笔画现算。
  画布透明叠在卡片上，玻璃仍由外层的 LiquidGlass 提供，互不干扰。
-->
<template>
  <div ref="wrapRef" class="whiteboard" :class="'whiteboard--' + tool">
    <canvas
      ref="canvasRef"
      class="whiteboard-canvas"
      :class="{ 'is-idle': !ready || !started || disabled }"
      @pointercancel="onPointerUp"
      @pointerdown="onPointerDown"
      @lostpointercapture="onLostCapture"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
    />
    <div v-if="readOnly" class="whiteboard-readonly">当前为只读模式</div>

    <div v-if="ready && !started && !disabled" class="whiteboard-start">
      <button class="wb-start-btn" type="button" @click="started = true">
        <v-icon icon="mdi-pencil" size="16" />
        <span>开始书写</span>
      </button>
    </div>

    <div v-if="ready && !disabled" class="whiteboard-tools" @pointerdown.stop @pointerup.stop>
      <button class="wb-btn" :class="{ 'is-on': tool === 'pen' }" title="画笔" type="button" @click="tool = 'pen'">
        <v-icon icon="mdi-pencil" size="16" />
      </button>
      <button class="wb-btn" :class="{ 'is-on': tool === 'eraser' }" title="橡皮（整笔擦除）" type="button" @click="tool = 'eraser'">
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
      <button class="wb-btn" :disabled="strokeCount === 0" title="导出 PNG" type="button" @click="exportImage">
        <v-icon icon="mdi-download" size="16" />
      </button>
      <button class="wb-btn" :disabled="strokeCount === 0" title="导出 SVG" type="button" @click="exportSvg">
        <v-icon icon="mdi-image-outline" size="16" />
      </button>
    </div>

    <div v-if="saveFailed" class="whiteboard-warn">保存失败：本机存储空间不足</div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import {
  MAX_POINTS_PER_STROKE,
  emptyDoc,
  loadHistory,
  loadWhiteboard,
  newStrokeId,
  saveHistory,
  saveWhiteboard,
  trimDoc,
  trimHistory,
  type Stroke,
  type StrokePoint,
  type WhiteboardAction,
  type WhiteboardDoc,
} from '@/lib/whiteboardStore'
import { strokesToSvg } from '@/lib/whiteboardSvg'

const props = withDefaults(defineProps<{ cardKey: string; disabled?: boolean; readOnly?: boolean }>(), {
  disabled: false,
  readOnly: false,
})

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
/** 数据是否已从 IndexedDB 读完：读完前不开放交互，避免新笔画被初始化的读结果覆盖 */
const ready = ref(false)
const canUndo = ref(false)
/** 写入失败（IndexedDB 配额等）时提示，不能假装保存成功 */
const saveFailed = ref(false)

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

/**
 * 文档模型（见 lib/whiteboardStore.ts）：
 * - 每笔带稳定 id，删除写墓碑（deleted），清空递增 generation
 * - revision 每次保存 +1，为后续云端同步（乐观锁 / 合并）留好字段
 */
let doc: WhiteboardDoc = emptyDoc()
/** 撤销栈：与文档一起本机保存，刷新后仍能撤销 */
let actions: WhiteboardAction[] = []
let drawing: Stroke | null = null
let erasing = false
/** 当前这次手势的 pointerId：多指时只认第一根手指 */
let activePointerId: number | null = null
let erased: Array<{ index: number; stroke: Stroke }> = []
let dirty = false
let ro: ResizeObserver | null = null
const ctx = shallowRef<CanvasRenderingContext2D | null>(null)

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
  for (const stroke of doc.strokes) paintStroke(context, stroke)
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
  for (let i = doc.strokes.length - 1; i >= 0; i--) {
    const stroke = doc.strokes[i]!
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
      doc.strokes.splice(i, 1)
      if (!doc.deleted.includes(stroke.id)) doc.deleted.push(stroke.id)
      removed = true
    }
  }
  if (removed) {
    dirty = true
    redraw()
    strokeCount.value = doc.strokes.length
  }
}

function persistHistory(): void {
  actions = trimHistory(actions)
  canUndo.value = actions.length > 0
  void saveHistory(props.cardKey, actions)
}

/** 写盘：revision +1，记录更新时间；失败时提示用户，并保留 dirty 以便下次重试 */
async function persist(): Promise<void> {
  if (!dirty) return
  dirty = false
  doc = { ...doc, revision: doc.revision + 1, updatedAt: Date.now() }
  const ok = await saveWhiteboard(props.cardKey, doc)
  saveFailed.value = !ok
  if (!ok) dirty = true
}

/** 中断当前绘制：切后台、失焦、指针取消时调用，避免状态卡死 */
function cancelDrawing(): void {
  // 橡皮擦已经删掉的笔画必须生成撤销记录：否则数据已改、却无法撤销
  if (erasing && erased.length) {
    actions.push({ type: 'erase', items: erased })
    dirty = true
    persistHistory()
    void persist()
  }
  drawing = null
  erasing = false
  activePointerId = null
  erased = []
}

function onPointerDown(event: PointerEvent): void {
  if (props.disabled || !ready.value || !started.value) return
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
  drawing = { id: newStrokeId(), color: cssColor(), width: widthRatio.value, points: [point] }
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

function onPointerUp(event?: PointerEvent): void {
  if (event && activePointerId !== null && event.pointerId !== activePointerId) return
  activePointerId = null
  if (drawing) {
    doc.strokes.push(drawing)
    actions.push({ type: 'add', stroke: drawing })
    doc = trimDoc(doc)
    drawing = null
    dirty = true
    persistHistory()
    strokeCount.value = doc.strokes.length
    void persist()
  }
  if (erasing) {
    if (erased.length) {
      actions.push({ type: 'erase', items: erased })
      dirty = true
      persistHistory()
      void persist()
    }
    erased = []
    erasing = false
  }
}

function onLostCapture(): void {
  cancelDrawing()
}

function handleVisibility(): void {
  cancelDrawing()
  if (document.visibilityState === 'hidden') {
    // 切走前把未保存的笔画落盘（移动端 beforeunload 不可靠）
    void persist()
    return
  }
  // 回到前台：画布可能被清空/尺寸变化，重绘一次
  resizeCanvas()
}

function undo(): void {
  const action = actions.pop()
  if (!action) {
    canUndo.value = false
    return
  }
  if (action.type === 'add') {
    const index = doc.strokes.findIndex((s) => s.id === action.stroke.id)
    if (index >= 0) doc.strokes.splice(index, 1)
  } else if (action.type === 'erase') {
    for (const item of action.items.slice().sort((a, b) => a.index - b.index)) {
      doc.strokes.splice(Math.min(item.index, doc.strokes.length), 0, item.stroke)
    }
    doc.deleted = doc.deleted.filter((id) => !action.items.some((item) => item.stroke.id === id))
  } else {
    doc = { ...doc, generation: action.generation, strokes: action.strokes, deleted: action.deleted }
  }
  dirty = true
  persistHistory()
  strokeCount.value = doc.strokes.length
  redraw()
  void persist()
}

function clearAll(): void {
  if (!doc.strokes.length) return
  actions.push({ type: 'clear', strokes: [...doc.strokes], deleted: [...doc.deleted], generation: doc.generation })
  persistHistory()
  // 清空 = 新代数：旧代数的笔画不再保留（也防止旧设备离线数据被静默合并回来）
  doc = { ...doc, generation: doc.generation + 1, strokes: [], deleted: [] }
  strokeCount.value = 0
  canUndo.value = true
  dirty = true
  // 清空是「重新开始」的意图：把画布重新锁上，按钮回来，避免误触又画上
  started.value = false
  redraw()
  void persist()
}

function toggleWidth(): void {
  widthRatio.value = widthRatio.value === THIN ? THICK : THIN
}

function downloadBlob(blob: Blob | null, name: string): void {
  if (!blob) return
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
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
  downloadBlob(await new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/png')), '手写板.png')
}

function exportSvg(): void {
  const el = wrapRef.value
  const w = el?.clientWidth ?? 1
  const h = el?.clientHeight ?? 1
  const svg = strokesToSvg(doc, h / Math.max(1, w))
  downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), '手写板.svg')
}

watch(() => props.disabled, (disabled) => {
  if (disabled) cancelDrawing()
})

watch(() => props.cardKey, async (key) => {
  ready.value = false
  await persist()
  doc = await loadWhiteboard(key)
  actions = await loadHistory(key)
  canUndo.value = actions.length > 0
  strokeCount.value = doc.strokes.length
  redraw()
  ready.value = true
})

onMounted(async () => {
  document.addEventListener('visibilitychange', handleVisibility)
  window.addEventListener('blur', cancelDrawing)
  resizeCanvas()
  doc = await loadWhiteboard(props.cardKey)
  actions = await loadHistory(props.cardKey)
  canUndo.value = actions.length > 0
  strokeCount.value = doc.strokes.length
  redraw()
  ready.value = true
  ro = new ResizeObserver(() => resizeCanvas())
  if (wrapRef.value) ro.observe(wrapRef.value)
})

onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', handleVisibility)
  window.removeEventListener('blur', cancelDrawing)
  ro?.disconnect()
  ro = null
  void persist()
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

.whiteboard-readonly {
  position: absolute;
  top: 6px;
  left: 8px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  line-height: 1.6;
  color: inherit;
  opacity: 0.75;
  background: rgba(127, 127, 127, 0.2);
  pointer-events: none;
}

.whiteboard-warn {
  position: absolute;
  left: 6px;
  bottom: 4px;
  padding: 1px 6px;
  border-radius: 6px;
  font-size: 11px;
  color: #fff;
  background: rgba(220, 38, 38, 0.75);
  pointer-events: none;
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
