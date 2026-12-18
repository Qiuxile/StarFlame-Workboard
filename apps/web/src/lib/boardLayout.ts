/**
 * 看板布局编辑模式的数据模型（纯本机，不进云端）。
 *
 * 「这台设备怎么排卡片」和班级数据是两回事：一体机、手机、老师电脑各自屏幕不同，
 * 把排序同步到云端只会互相覆盖。所以布局只写 localStorage（走 lib/localSettings）。
 *
 * 三个维度：
 * - order     所有卡片 key 的先后顺序；没记录过的 key 按自然顺序排在后面
 * - hidden    被删掉的卡片 key（只是隐藏，随时能从组件库加回来）
 * - shown     班级设置里默认关掉、但用户手动加回来的卡片 key
 * - fontScale 单张卡片的字号倍率（0.6 ~ 1.8）
 * - extras    组件库加进来的功能卡：timer / stopwatch / countdown
 */
import { computed } from 'vue'
import { localSettings, writeLocalSetting } from './localSettings'

export const BOARD_LAYOUT_KEY = 'board.layout'

export type ExtraKind = 'timer' | 'stopwatch' | 'countdown' | 'weather-daily' | 'weather-realtime' | 'whiteboard'

export const EXTRA_KEYS: Record<ExtraKind, string> = {
  timer: 'extra-timer',
  stopwatch: 'extra-stopwatch',
  countdown: 'extra-countdown',
  'weather-daily': 'extra-weather-daily',
  'weather-realtime': 'extra-weather-realtime',
  whiteboard: 'extra-whiteboard',
}

export const EXTRA_KEY_LIST = Object.values(EXTRA_KEYS)

/** 内置卡片（班级设置里有开关）的 key */
export const TIME_CARD_KEY = 'time-card'
export const HITOKOTO_CARD_KEY = 'hitokoto-card'
export const ATTENDANCE_CARD_KEY = 'attendance-card'

export const FONT_SCALE_MIN = 0.6
export const FONT_SCALE_MAX = 1.8
export const FONT_SCALE_STEP = 0.1

export interface BoardLayoutState {
  order: string[]
  hidden: string[]
  shown: string[]
  fontScale: Record<string, number>
  extras: ExtraKind[]
}

const EMPTY: BoardLayoutState = { order: [], hidden: [], shown: [], fontScale: {}, extras: [] }

function strArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function readState(): BoardLayoutState {
  const raw = localSettings.value[BOARD_LAYOUT_KEY]
  if (!raw || typeof raw !== 'object') return { ...EMPTY }
  const source = raw as Partial<BoardLayoutState>
  const fontScale: Record<string, number> = {}
  if (source.fontScale && typeof source.fontScale === 'object') {
    for (const [key, value] of Object.entries(source.fontScale)) {
      if (typeof value === 'number' && Number.isFinite(value)) fontScale[key] = value
    }
  }
  const extras = strArray(source.extras).filter((item): item is ExtraKind =>
    (Object.keys(EXTRA_KEYS) as ExtraKind[]).includes(item as ExtraKind),
  )
  return {
    order: strArray(source.order),
    hidden: strArray(source.hidden),
    shown: strArray(source.shown),
    fontScale,
    extras,
  }
}

/** 当前布局（响应式）：看板读、编辑模式写 */
export const boardLayout = computed<BoardLayoutState>(() => readState())

function commit(patch: Partial<BoardLayoutState>): void {
  writeLocalSetting(BOARD_LAYOUT_KEY, { ...readState(), ...patch })
}

function without(list: string[], key: string): string[] {
  return list.filter((item) => item !== key)
}

/** 这张卡片现在是否应该出现在看板上（fallback = 班级设置给出的默认可见性） */
export function cardVisible(key: string, fallback: boolean): boolean {
  const state = boardLayout.value
  if (state.hidden.includes(key)) return false
  if (state.shown.includes(key)) return true
  return fallback
}

/** 单张卡片的字号倍率 */
export function cardFontScale(key: string): number {
  const value = boardLayout.value.fontScale[key]
  if (typeof value !== 'number' || !Number.isFinite(value)) return 1
  return Math.min(FONT_SCALE_MAX, Math.max(FONT_SCALE_MIN, value))
}

export function bumpCardFontScale(key: string, delta: number): void {
  const next = Math.round((cardFontScale(key) + delta) * 100) / 100
  const clamped = Math.min(FONT_SCALE_MAX, Math.max(FONT_SCALE_MIN, next))
  const fontScale = { ...boardLayout.value.fontScale, [key]: clamped }
  commit({ fontScale })
}

/** 把 key 记进顺序表（没记过的追加到末尾），返回新的顺序表 */
function ensureOrder(order: string[], keys: string[]): string[] {
  const next = [...order]
  for (const key of keys) {
    if (!next.includes(key)) next.push(key)
  }
  return next
}

/**
 * 按布局顺序重排：order 里有的按其位置，order 里没有的保持自然顺序排在后面。
 * 同时把这次见到的 key 补进 order，以后新增的卡片就不会再被挤到末尾之外。
 */
export function sortByLayout<T extends { key: string }>(items: T[]): T[] {
  const state = boardLayout.value
  const known = new Map(state.order.map((key, index) => [key, index]))
  return items
    .map((item, index) => ({ item, index, slot: known.get(item.key) }))
    .sort((a, b) => {
      const sa = a.slot ?? Number.MAX_SAFE_INTEGER
      const sb = b.slot ?? Number.MAX_SAFE_INTEGER
      if (sa !== sb) return sa - sb
      return a.index - b.index
    })
    .map((entry) => entry.item)
}

/** 把 from 挪到 to 之前（to 为空则挪到末尾） */
export function moveCard(from: string, to: string | null, allKeys: string[]): void {
  if (from === to) return
  const state = readState()
  const order = ensureOrder(state.order, allKeys)
  const rest = without(order, from)
  if (!to) {
    commit({ order: [...rest, from] })
    return
  }
  const at = rest.indexOf(to)
  if (at < 0) {
    commit({ order: [...rest, from] })
    return
  }
  rest.splice(at, 0, from)
  commit({ order: rest })
}

/** 从组件库加一张卡片：取消隐藏、必要时记进 shown、并排到 to 之前 */
export function addCardToLayout(key: string, to: string | null, allKeys: string[], needsShown = false): void {
  const state = readState()
  const order = ensureOrder(state.order, allKeys)
  const rest = without(order, key)
  const at = to ? rest.indexOf(to) : -1
  if (at >= 0) rest.splice(at, 0, key)
  else rest.push(key)
  commit({
    order: rest,
    hidden: without(state.hidden, key),
    shown: needsShown ? [...without(state.shown, key), key] : state.shown,
  })
}

/** 编辑模式下删除一张卡片（只是隐藏） */
export function removeCardFromLayout(key: string): void {
  const state = readState()
  commit({
    hidden: [...without(state.hidden, key), key],
    shown: without(state.shown, key),
  })
}

/** 功能卡（计时器 / 秒表 / 放学倒计时）是否存在 */
export function hasExtra(kind: ExtraKind): boolean {
  return boardLayout.value.extras.includes(kind)
}

export function addExtra(kind: ExtraKind): void {
  const state = readState()
  if (state.extras.includes(kind)) return
  commit({ extras: [...state.extras, kind] })
}

export function removeExtra(kind: ExtraKind): void {
  const state = readState()
  commit({ extras: state.extras.filter((item) => item !== kind) })
}

/** 恢复默认布局（顺序、隐藏、字号、功能卡全部清空） */
export function resetBoardLayout(): void {
  writeLocalSetting(BOARD_LAYOUT_KEY, { ...EMPTY })
}
