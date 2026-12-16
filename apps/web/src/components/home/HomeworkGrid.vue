<template>
  <div
    ref="gridContainer"
    :class="{
      'grid-masonry': true,
      'no-card-hover': !cardHoverEffect,
      'enhanced-touch': enhancedTouch,
      'fixed-rows': !dynamicSort,
    }"
  >
    <TransitionGroup name="grid">
      <div
        v-for="item in sortedItems"
        :key="item.key"
        ref="items"
        :data-key="item.key"
        :data-card-key="item.key"
        :style="{ '--card-font-scale': fontScaleOf(item.key) }"
        class="grid-item"
        :class="{
          'is-editing': editMode,
          'is-dragging': editMode && boardDrag.moved && boardDrag.kind === 'card' && boardDrag.key === item.key,
          'is-drop-target': editMode && boardDrag.moved && boardDrag.overKey === item.key && boardDrag.key !== item.key,
        }"
        v-on="editMode ? {} : longPress"
      >
        <!-- 编辑模式：每张卡片右上角的控制条（拖拽把手 / 字号 / 删除） -->
        <div v-if="editMode" class="grid-item-controls">
          <button
            class="ctrl ctrl-drag"
            title="拖动排序"
            type="button"
            @pointerdown.stop.prevent="startDrag($event, item)"
          >
            <v-icon size="18">mdi-swap-vertical-bold</v-icon>
          </button>
          <span class="ctrl-gap" />
          <button class="ctrl" title="缩小字号" type="button" @click.stop="bumpFont(item.key, -1)">
            <v-icon size="18">mdi-format-font-size-decrease</v-icon>
          </button>
          <button class="ctrl" title="放大字号" type="button" @click.stop="bumpFont(item.key, 1)">
            <v-icon size="18">mdi-format-font-size-increase</v-icon>
          </button>
          <button class="ctrl ctrl-danger" title="从看板移除" type="button" @click.stop="removeCard(item.key)">
            <v-icon size="18">mdi-delete-outline</v-icon>
          </button>
        </div>

        <div v-if="item.type === 'time'" class="grid-item-inner">
          <time-card :bell="bell" :hide-countdown="countdownDetached" :use12h="clock12h" :weekly="weekly" />
        </div>

        <div v-else-if="item.type === 'hitokoto'" class="grid-item-inner">
          <hitokoto-card />
        </div>

        <div v-else-if="item.type === 'timer'" class="grid-item-inner">
          <timer-card />
        </div>

        <div v-else-if="item.type === 'stopwatch'" class="grid-item-inner">
          <stopwatch-card />
        </div>

        <div v-else-if="item.type === 'countdown'" class="grid-item-inner">
          <countdown-card :bell="bell" :weekly="weekly" />
        </div>

        <div v-else-if="item.type === 'weather-daily'" class="grid-item-inner">
          <multi-day-weather-card />
        </div>

        <div v-else-if="item.type === 'weather-realtime'" class="grid-item-inner">
          <realtime-weather-card />
        </div>

        <v-card v-else-if="item.type === 'whiteboard'" border class="grid-item-inner" rounded="xl">
          <LiquidGlass />
          <whiteboard-card :card-key="item.key" :disabled="editMode || isReadOnly" :read-only="isReadOnly" />
        </v-card>

        <div v-else-if="item.type === 'exam' && examOf(item)" class="grid-item-inner">
          <concise-exam-card :content-style="scaledContentStyle(item.key)" :exam="examOf(item)!" :subjects="subjects" @open="$emit('open-exam', $event)" />
        </div>

        <v-card
          v-else-if="item.type === 'attendance'"
          :class="{
            'glow-highlight': highlightedCards[item.key],
            'cursor-not-allowed': isEditingDisabled,
            'cursor-pointer': !isEditingDisabled,
          }"
          border
          class="glow-track grid-item-inner attendance-card"
          @click="handleCardClick('attendance')"
        >
          <LiquidGlass />
          <v-card-title class="d-flex align-center">
            <v-icon class="mr-2" color="primary" icon="mdi-account-group" />
            出勤统计
          </v-card-title>
          <v-card-text v-if="item.data">
            <div class="d-flex justify-space-between align-center mb-2">
              <span>应到/实到</span>
              <span class="text-h6">{{ item.data.present }}/{{ item.data.total }}</span>
            </div>
            <v-divider class="mb-2" />
            <div v-if="item.data.absent > 0" class="mb-2">
              <div class="text-error text-caption mb-1">请假 ({{ item.data.absent }})</div>
            </div>
            <div v-if="item.data.late > 0" class="mb-2">
              <div class="text-warning text-caption mb-1">迟到 ({{ item.data.late }})</div>
            </div>
            <div v-if="item.data.absent === 0 && item.data.late === 0" class="text-success text-center mt-2">
              全勤
            </div>
          </v-card-text>
        </v-card>

        <v-card
          v-else
          :class="{
            'glow-highlight': highlightedCards[item.key],
            'cursor-not-allowed': isEditingDisabled,
            'cursor-pointer': !isEditingDisabled,
          }"
          border
          class="glow-track grid-item-inner"
          rounded="xl"
          @click="handleCardClick('dialog', item.key)"
        >
          <LiquidGlass />
          <v-card-title class="sf-subject-title">{{ item.name }}</v-card-title>
          <v-card-text class="sf-body" :style="scaledContentStyle(item.key)">
            <div v-for="(text, lineIndex) in linesOf(item.key)" :key="lineIndex" class="sf-body-line">
              {{ text }}
            </div>
            <div v-if="linesOf(item.key).length === 0" class="sf-body-empty">暂无作业，点击添加</div>
          </v-card-text>
        </v-card>
      </div>
    </TransitionGroup>
  </div>

  <div class="empty-subjects mt-4">
    <div v-if="isMobile" class="d-flex flex-wrap justify-center">
      <LiquidGlassPill v-for="subject in unusedSubjects" :key="subject.id">
        <v-chip
          class="ma-1"
          color="primary"
          variant="tonal"
          @click="handleCardClick('dialog', subject.id)"
        >
          <v-icon start size="small">{{ isReadOnly ? 'mdi-cancel' : 'mdi-plus' }}</v-icon>
          {{ subject.name }}
        </v-chip>
      </LiquidGlassPill>
      <LiquidGlassPill v-for="card in unusedCustom" :key="card.id">
        <v-chip
          class="ma-1"
          color="primary"
          variant="tonal"
          @click="handleCardClick('dialog', 'custom-' + card.id)"
        >
          <v-icon start size="small">{{ isReadOnly ? 'mdi-cancel' : 'mdi-plus' }}</v-icon>
          {{ card.title }}
        </v-chip>
      </LiquidGlassPill>
    </div>

    <template v-else-if="emptySubjectDisplay === 'button'">
      <div class="empty-buttons">
        <LiquidGlassPill v-for="subject in unusedSubjects" :key="subject.id">
          <v-btn class="empty-btn" rounded="pill" variant="tonal" @click="handleCardClick('dialog', subject.id)">
            <v-icon start size="18">{{ isReadOnly ? 'mdi-cancel' : 'mdi-plus' }}</v-icon>
            {{ subject.name }}
          </v-btn>
        </LiquidGlassPill>
        <LiquidGlassPill v-for="card in unusedCustom" :key="card.id">
          <v-btn class="empty-btn" rounded="pill" variant="tonal" @click="handleCardClick('dialog', 'custom-' + card.id)">
            <v-icon start size="18">{{ isReadOnly ? 'mdi-cancel' : 'mdi-plus' }}</v-icon>
            {{ card.title }}
          </v-btn>
        </LiquidGlassPill>
      </div>
    </template>

    <div v-else class="empty-subjects-grid">
      <TransitionGroup name="v-list">
        <v-card
          v-for="card in unusedCustom"
          :key="card.id"
          border
          class="empty-subject-card"
          rounded="xl"
          @click="handleCardClick('dialog', 'custom-' + card.id)"
        >
          <LiquidGlass />
          <v-card-title class="sf-subject-title sf-subject-title--empty">{{ card.title }}</v-card-title>
          <v-card-text class="text-center">
            <template v-if="isReadOnly">
              <v-icon color="grey" size="small">mdi-cancel</v-icon>
              <div class="text-caption text-grey">暂无内容</div>
            </template>
            <template v-else>
              <v-icon color="grey" size="small">mdi-plus</v-icon>
              <div class="text-caption text-grey">点击编辑内容</div>
            </template>
          </v-card-text>
        </v-card>
        <v-card
          v-for="subject in unusedSubjects"
          :key="subject.id"
          border
          class="empty-subject-card"
          rounded="xl"
          @click="handleCardClick('dialog', subject.id)"
        >
          <LiquidGlass />
          <v-card-title class="sf-subject-title sf-subject-title--empty">{{ subject.name }}</v-card-title>
          <v-card-text class="text-center">
            <template v-if="isReadOnly">
              <v-icon color="grey" size="small">mdi-cancel</v-icon>
              <div class="text-caption text-grey">当日无作业</div>
            </template>
            <template v-else>
              <v-icon color="grey" size="small">mdi-plus</v-icon>
              <div class="text-caption text-grey">点击添加作业</div>
            </template>
          </v-card-text>
        </v-card>
      </TransitionGroup>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { SubjectInfo } from '@starflame/shared'
import type { ExamItem } from '@starflame/shared'
import TimeCard from '@/components/TimeCard.vue'
import HitokotoCard from '@/components/HitokotoCard.vue'
import ConciseExamCard from '@/components/home/ConciseExamCard.vue'
import TimerCard from '@/components/home/TimerCard.vue'
import StopwatchCard from '@/components/home/StopwatchCard.vue'
import CountdownCard from '@/components/home/CountdownCard.vue'
import MultiDayWeatherCard from '@/components/home/MultiDayWeatherCard.vue'
import RealtimeWeatherCard from '@/components/home/RealtimeWeatherCard.vue'
import WhiteboardCard from '@/components/home/WhiteboardCard.vue'
import LiquidGlass from '@/components/ui/LiquidGlass.vue'
import LiquidGlassPill from '@/components/ui/LiquidGlassPill.vue'

import type { GridItem } from '@/types/board'
import type { BellOffsetConfig } from '@/lib/bellOffset'
import { boardDrag, beginBoardDrag } from '@/lib/boardDrag'
import { useLongPress } from '@/lib/longPress'
import {
  EXTRA_KEYS,
  EXTRA_KEY_LIST,
  FONT_SCALE_STEP,
  bumpCardFontScale,
  cardFontScale,
  moveCard,
  removeCardFromLayout,
  removeExtra,
} from '@/lib/boardLayout'

const props = withDefaults(
  defineProps<{
    sortedItems: GridItem[]
    unusedSubjects: SubjectInfo[]
    emptySubjectDisplay?: string
    isMobile?: boolean
    isEditingDisabled?: boolean
    isReadOnly?: boolean
    contentStyle?: Record<string, string>
    highlightedCards?: Record<string, boolean>
    fontScale?: number
    clock12h?: boolean
    weekly?: Record<string, { start: string; end: string; endBoarding?: string | null } | null>
    exams?: ExamItem[]
    subjects?: SubjectInfo[]
    unusedCustom?: Array<{ id: string; title: string }>
    /** 鼠标悬停时卡片上浮 */
    cardHoverEffect?: boolean
    /** 为触摸屏放大点击区域 */
    enhancedTouch?: boolean
    /** 按内容高度自动调整卡片（关闭后按固定行高排列） */
    dynamicSort?: boolean
    /** 课铃偏移：只影响时间卡的放学倒计时 */
    bell?: BellOffsetConfig
    /** 编辑模式：显示每张卡片的控制条，屏蔽卡片自身的点击与长按 */
    editMode?: boolean
    /** 「放学倒计时」已单独放成卡片：时间卡片隐藏自己的倒计时板块 */
    countdownDetached?: boolean
  }>(),
  {
    emptySubjectDisplay: 'card',
    isMobile: false,
    isEditingDisabled: false,
    isReadOnly: false,
    contentStyle: () => ({}),
    highlightedCards: () => ({}),
    fontScale: 1,
    clock12h: false,
    weekly: () => ({}),
    exams: () => [],
    subjects: () => [],
    unusedCustom: () => [],
    cardHoverEffect: true,
    enhancedTouch: true,
    dynamicSort: true,
    bell: () => ({ seconds: 0 }),
    editMode: false,
    countdownDetached: false,
  },
)

function examOf(item: GridItem): ExamItem | undefined {
  if (!item.examId) return undefined
  return props.exams.find((exam) => exam.id === item.examId)
}

const emit = defineEmits<{
  'open-dialog': [key: string]
  'open-attendance': []
  'open-exam': [id: string]
  'enter-edit': []
}>()

// ---------- 编辑模式 ----------
const longPress = useLongPress(() => emit('enter-edit'))

function fontScaleOf(key: string): number {
  return cardFontScale(key)
}

/** 单卡字号：把班级/本机给的正文字号按这张卡的倍率放大 */
function scaledContentStyle(key: string): Record<string, string> {
  const scale = cardFontScale(key)
  const base = parseFloat(props.contentStyle.fontSize ?? '')
  if (scale === 1 || !Number.isFinite(base)) return props.contentStyle
  return { ...props.contentStyle, fontSize: Math.round(base * scale) + 'px' }
}

function bumpFont(key: string, direction: number): void {
  bumpCardFontScale(key, direction * FONT_SCALE_STEP)
}

function removeCard(key: string): void {
  removeCardFromLayout(key)
  // 功能卡（计时器 / 秒表 / 放学倒计时）额外记在 extras 里，一并移除才能从组件库重新添加
  const extraKey = EXTRA_KEY_LIST.find((item) => item === key)
  if (extraKey) {
    const kind = (Object.keys(EXTRA_KEYS) as Array<keyof typeof EXTRA_KEYS>).find((item) => EXTRA_KEYS[item] === extraKey)
    if (kind) removeExtra(kind)
  }
}

function startDrag(event: PointerEvent, item: GridItem): void {
  const allKeys = props.sortedItems.map((entry) => entry.key)
  beginBoardDrag(event, {
    kind: 'card',
    key: item.key,
    label: item.name,
    onDrop: (toKey) => moveCard(item.key, toKey && toKey !== item.key ? toKey : null, allKeys),
  })
}

const gridContainer = ref<HTMLElement | null>(null)
const items = ref<HTMLElement[]>([])
let observer: ResizeObserver | null = null

/**
 * 每行最大学科作业卡数
 * 需求：根据屏幕宽度自动计算，最多 3 列
 */
const MAX_COLUMNS = 3
/** 单卡最小可读宽度（再窄就挤了） */
const MIN_CARD_WIDTH = 300
/** 网格容器左右内边距之和（.grid-masonry padding: 8px * 2） */
const GRID_GUTTER = 16

const columns = ref(MAX_COLUMNS)

/** 根据容器可用宽度算出列数，夹在 1~3 之间 */
function computeColumns(): number {
  const grid = gridContainer.value
  if (!grid) return MAX_COLUMNS
  const width = grid.clientWidth - GRID_GUTTER
  if (width <= 0) return MAX_COLUMNS
  const fitted = Math.floor((width + 16) / (MIN_CARD_WIDTH + 16))
  return Math.min(MAX_COLUMNS, Math.max(1, fitted))
}

/** 把列数写进内联样式，覆盖 CSS 里的固定 3 列 */
function applyColumns(): void {
  const grid = gridContainer.value
  if (!grid) return
  const next = computeColumns()
  if (next !== columns.value) columns.value = next
  grid.style.gridTemplateColumns = 'repeat(' + next + ', minmax(0, 1fr))'
}

/** 缓存上一次的跨度，避免浮点误差造成反复重排 */
let lastSpan = new WeakMap<HTMLElement, number>()

/**
 * 卡片内容节点（测量高度 / 监听尺寸的对象）。
 * 必须按类名取，不能取 firstElementChild：编辑模式下控制条排在卡片前面，
 * 拿 firstElementChild 会把 42px 高的控制条当成卡片内容，
 * 行跨度被压成 ~58px，所有卡片互相叠压。
 */
function cardBodyOf(item: HTMLElement): HTMLElement | null {
  return item.querySelector<HTMLElement>(':scope > .grid-item-inner')
}

/** 卡片之间的垂直间距（由行跨度补出来，所以 .grid-masonry 的 row-gap 是 0） */
const GRID_ROW_GAP = 16

function resizeGridItem(item: HTMLElement): void {
  const grid = gridContainer.value
  if (!grid) return

  // 关闭「按内容高度自动调整卡片顺序」时按固定行高排列，不做跨度测量
  if (!props.dynamicSort) {
    if (item.style.gridRowEnd) item.style.gridRowEnd = ''
    return
  }

  const style = window.getComputedStyle(grid)
  const rowHeight = parseFloat(style.getPropertyValue('grid-auto-rows')) || 1

  const content = cardBodyOf(item)
  if (!content) return

  // 桌面端（>=960px）整站有 zoom: 1.15，此时 getBoundingClientRect() 返回的是
  // 缩放后的尺寸，而网格的 grid-auto-rows（1px）与 offsetHeight 都是未缩放的布局
  // 尺寸。两者混用会让跨度凭空多出 15%，表现为卡片下方多出一段空隙。
  // 这里先用「矩形宽度 / 布局宽度」求出缩放系数，把所有测量值折算回布局像素。
  const layoutWidth = grid.offsetWidth
  const rectWidth = grid.getBoundingClientRect().width
  const zoomScale = layoutWidth > 0 && rectWidth > 0 ? rectWidth / layoutWidth : 1

  // 用自然内容高度测量，而不是被网格行跨度反向约束后的高度
  const height = Math.max(
    content.scrollHeight,
    content.offsetHeight,
    content.getBoundingClientRect().height / zoomScale,
  )
  if (height <= 0) return

  // 行高 1px 且 row-gap 为 0：卡片自身占 ceil(height / rowHeight) 行，
  // 再额外多占 GRID_ROW_GAP 行作为与下一张卡的间距。
  // 这样卡片之间的空隙恒为 16px，不会像「按 row-gap 反解 span」那样
  // 每张卡下面最多多出 16px 累积余量（表现为卡片间距忽大忽小）。
  const gapRows = Math.max(1, Math.round(GRID_ROW_GAP / rowHeight))
  const span = Math.max(gapRows, Math.ceil(height / rowHeight) + gapRows)

  if (lastSpan.get(item) === span) return
  lastSpan.set(item, span)

  item.style.gridRowEnd = 'span ' + span
}

function resizeAll(): void {
  items.value.forEach((item) => resizeGridItem(item))
}

function observeItems(): void {
  if (!observer) return
  items.value.forEach((item) => {
    const content = cardBodyOf(item)
    if (content) observer?.observe(content)
  })
}

/** 字体、图片等异步资源就绪后再测一次，避免首屏高度偏差 */
function remeasureLater(): void {
  nextTick(() => {
    resizeAll()
  })
  window.setTimeout(resizeAll, 120)
  window.setTimeout(resizeAll, 400)
  if (document.fonts?.ready) {
    void document.fonts.ready.then(() => resizeAll())
  }
  // 卡片内图片加载完成后高度会变
  for (const item of items.value) {
    for (const img of Array.from(item.querySelectorAll('img'))) {
      if (!img.complete) {
        img.addEventListener('load', () => resizeAll(), { once: true })
        img.addEventListener('error', () => resizeAll(), { once: true })
      }
    }
  }
}

/** 窗口尺寸变化会改变列宽与缩放系数，需要同时重算列数与跨度 */
function handleWindowResize(): void {
  applyColumns()
  resizeAll()
  remeasureLater()
}

onMounted(() => {
  observer = new ResizeObserver(() => {
    applyColumns()
    resizeAll()
  })
  if (gridContainer.value) observer.observe(gridContainer.value)
  nextTick(() => {
    applyColumns()
    resizeAll()
    observeItems()
    remeasureLater()
  })
  window.addEventListener('resize', handleWindowResize)
})

onBeforeUnmount(() => {
  observer?.disconnect()
  window.removeEventListener('resize', handleWindowResize)
})

watch(
  () => props.sortedItems,
  () =>
    nextTick(() => {
      applyColumns()
      resizeAll()
      observeItems()
      remeasureLater()
    }),
  { deep: true },
)

// 进出编辑模式会插入 / 移除控制条，必须丢掉旧的跨度缓存再量一次：
// 编辑态曾按控制条高度写进 58 行，退出后若缓存还在，卡片会一直叠着。
watch(
  () => [props.editMode, props.dynamicSort] as const,
  () =>
    nextTick(() => {
      lastSpan = new WeakMap()
      applyColumns()
      resizeAll()
      observeItems()
      remeasureLater()
    }),
)

function handleCardClick(type: 'attendance' | 'dialog', key?: string): void {
  if (props.isEditingDisabled || props.editMode) return
  if (type === 'attendance') {
    emit('open-attendance')
    return
  }
  if (key) emit('open-dialog', key)
}

function splitPoint(content?: string): string[] {
  return (content || '').split('\n').filter((text) => text.trim())
}

/** 每张卡的正文行只算一次：原来模板里 v-for 与 v-if 各调一次 splitPoint，等于每帧重算两遍 */
const bodyLines = computed<Record<string, string[]>>(() => {
  const map: Record<string, string[]> = {}
  for (const item of props.sortedItems) map[item.key] = splitPoint(item.content)
  return map
})

function linesOf(key: string): string[] {
  return bodyLines.value[key] ?? []
}

// 光感坐标统一由 lib/glowPointer.ts 的 document 级委托写入（所有 .glow-track 卡片生效），
// 这里不再逐卡挂事件，避免同一张卡被两套坐标逻辑重复改写。
</script>

<style scoped>
/* ===== 作业卡片科目名：两端都放大，作为卡片的主视觉信息 ===== */
.sf-subject-title {
  font-size: calc(var(--fs-display) * var(--card-font-scale, 1)) !important;
  font-weight: 700;
  line-height: 1.3 !important;
  letter-spacing: 0.02em;
  padding: 14px 16px 6px !important;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 没有作业的科目卡：标题同样放大，但下方还有大图标，留白略小 */
.sf-subject-title--empty {
  font-size: calc(var(--fs-2xl) * var(--card-font-scale, 1)) !important;
  padding: 12px 16px 2px !important;
}

@media (max-width: 960px) {
  .sf-subject-title {
    font-size: calc(var(--fs-2xl) * var(--card-font-scale, 1)) !important;
    padding: 12px 14px 4px !important;
  }

  .sf-subject-title--empty {
    font-size: calc(var(--fs-display-sm) * var(--card-font-scale, 1)) !important;
  }
}

/* ===== 编辑模式 ===== */
.grid-item {
  position: relative;
}

/* 编辑时卡片本身不再响应点击（避免误开编辑弹窗 / 全屏时钟），控制条压在卡片之上 */
.grid-item.is-editing .grid-item-inner {
  pointer-events: none;
  user-select: none;
  -webkit-user-select: none;
}

.grid-item.is-editing {
  outline: 2px dashed rgba(var(--v-theme-primary), 0.45);
  outline-offset: 4px;
  border-radius: 16px;
}

.grid-item.is-dragging .grid-item-inner {
  opacity: 0.35;
}

.grid-item.is-drop-target::before {
  content: '';
  position: absolute;
  left: -8px;
  top: 0;
  bottom: 0;
  width: 4px;
  border-radius: 2px;
  background: rgb(var(--v-theme-primary));
}

.grid-item-controls {
  position: absolute;
  top: -12px;
  right: -6px;
  z-index: 3;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--bg-card, #fff) 92%, transparent);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.18);
}

.grid-item-controls .ctrl {
  width: 34px;
  height: 34px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: rgb(var(--v-theme-on-surface));
  cursor: pointer;
  touch-action: none;
  transition: background-color 0.15s ease, transform 0.15s ease;
}

.grid-item-controls .ctrl:hover {
  background: rgba(var(--v-theme-primary), 0.14);
}

.grid-item-controls .ctrl:active {
  transform: scale(0.92);
}

.grid-item-controls .ctrl-drag {
  cursor: grab;
  background: rgba(var(--v-theme-primary), 0.12);
}

.grid-item-controls .ctrl-danger:hover {
  background: rgba(var(--v-theme-error), 0.16);
  color: rgb(var(--v-theme-error));
}

.grid-item-controls .ctrl-gap {
  width: 6px;
}

.grid-enter-active,
.grid-leave-active {
  transition: all 0.3s ease;
}

.grid-enter-from,
.grid-leave-to {
  opacity: 0;
  transform: scale(0.9);
}

.grid-move {
  transition: transform 0.3s ease;
}

.cursor-not-allowed {
  cursor: not-allowed !important;
}

.cursor-pointer {
  cursor: pointer;
}

.v-card.cursor-not-allowed:hover {
  transform: none !important;
}

/* ===== 作业卡片正文：靠左对齐 ===== */
.sf-body {
  padding: 6px 16px 18px !important;
  text-align: left !important;
}

.sf-body-line {
  white-space: pre-wrap;
  text-align: left;
  line-height: 1.6;
}

.sf-body-line + .sf-body-line {
  margin-top: 8px;
}

.sf-body-empty {
  color: var(--text-3, #8a8078);
  font-size: var(--fs-md);
}

/* ===== 空科目按钮：更扁、更松 ===== */
.empty-buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  padding: 2px 0;
}

.empty-buttons .empty-btn {
  flex: none;
  height: 40px !important;
  min-height: 40px !important;
  padding-inline: 20px !important;
  /* 科目名在默认 button 布局下就是这些胶囊按钮的文字，一并放大 */
  font-size: var(--fs-lg);
  font-weight: 600;
  letter-spacing: 0.02em;
  text-transform: none;
  box-shadow: none !important;
  transition: transform 0.18s ease, filter 0.18s ease;
}

.empty-buttons .empty-btn:hover {
  transform: translateY(-2px);
  filter: brightness(1.05);
}

/* 移动端空科目是 chip，同样放大科目名 */
.empty-subjects :deep(.v-chip) {
  flex: none;
  font-size: var(--fs-base);
  font-weight: 600;
}

/* 出勤卡片是内联在网格里的 v-card，标题与数字也要跟着单卡字号缩放走 */
.attendance-card :deep(.v-card-title) {
  font-size: calc(var(--fs-lg) * var(--card-font-scale, 1)) !important;
}

.attendance-card :deep(.text-h6) {
  font-size: calc(var(--fs-2xl) * var(--card-font-scale, 1)) !important;
}

.attendance-card :deep(.v-card-text) {
  font-size: calc(var(--fs-sm) * var(--card-font-scale, 1));
}

</style>
