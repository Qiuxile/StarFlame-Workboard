import { ref } from 'vue'
import { ROUTES } from './nav'
import { desktopBridge, getDesktopBridge } from '@/lib/platform/desktop'

/**
 * 桌面端常驻悬浮球：网页端与 Electron 主进程之间的配置与动作桥。
 *
 * - 开关与菜单项存在 localStorage，通过 sfDesktop.floating.configure 推给主进程；
 * - 科目清单由看板页推送，悬浮球的「布置作业」据此列科目；
 * - 悬浮球点了菜单项，主进程把动作发回来，网页端负责打开对应界面。
 */

export type FloatingMenuItemId = 'board' | 'homework' | 'random' | 'timer' | 'stopwatch'

export interface FloatingMenuItemOption {
  id: FloatingMenuItemId
  label: string
  icon: string
  hint: string
}

export const FLOATING_MENU_OPTIONS: FloatingMenuItemOption[] = [
  { id: 'board', label: '作业看板', icon: 'mdi-view-dashboard-variant-outline', hint: '打开作业看板' },
  { id: 'homework', label: '布置作业', icon: 'mdi-pencil-outline', hint: '选科目后在屏幕中间打开作业窗' },
  { id: 'random', label: '随机点名', icon: 'mdi-dice-multiple', hint: '在弹出的点名窗里抽人' },
  { id: 'timer', label: '计时器', icon: 'mdi-timer-outline', hint: '打开全屏计时器' },
  { id: 'stopwatch', label: '秒表', icon: 'mdi-timer-sand', hint: '打开全屏秒表' },
]

export interface FloatingMenuConfig {
  enabled: boolean
  items: FloatingMenuItemId[]
  /** 悬浮球大小百分比（80–150），默认 90 */
  scale: number
}

export interface FloatingAction {
  kind: string
  subjectId?: string
}

const CONFIG_KEY = 'sf.floating.menu.v1'
const PENDING_KEY = 'sf.floating.pending.v1'

const DEFAULT_CONFIG: FloatingMenuConfig = {
  enabled: false,
  items: FLOATING_MENU_OPTIONS.map((item) => item.id),
  scale: 90,
}

const SCALE_MIN = 80
const SCALE_MAX = 150
const SCALE_DEFAULT = 90

export function sanitizeFloatingScale(value: unknown): number {
  const n = Math.round(Number(value))
  if (!Number.isFinite(n)) return SCALE_DEFAULT
  return Math.min(SCALE_MAX, Math.max(SCALE_MIN, n))
}

function readConfig(): FloatingMenuConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY)
    if (!raw) return { ...DEFAULT_CONFIG, items: [...DEFAULT_CONFIG.items] }
    const parsed = JSON.parse(raw) as Partial<FloatingMenuConfig>
    const items = Array.isArray(parsed.items)
      ? FLOATING_MENU_OPTIONS.filter((item) => parsed.items?.includes(item.id)).map((item) => item.id)
      : [...DEFAULT_CONFIG.items]
    return {
      enabled: parsed.enabled === true,
      items: items.length ? items : [...DEFAULT_CONFIG.items],
      scale: sanitizeFloatingScale(parsed.scale),
    }
  } catch {
    return { ...DEFAULT_CONFIG, items: [...DEFAULT_CONFIG.items] }
  }
}

export const floatingMenuConfig = ref<FloatingMenuConfig>(readConfig())

function pushConfig(): void {
  const bridge = desktopBridge ?? getDesktopBridge()
  // 注意：contextBridge 的结构化克隆不接受 Vue 的响应式 Proxy（会抛
  // "An object could not be cloned"），所以这里一律传纯值副本。
  const config = floatingMenuConfig.value
  const items = config.items.map((id) => id)
  void bridge?.floating?.configure({
    enabled: config.enabled,
    items,
    scale: config.scale,
  })
}

function persist(next: FloatingMenuConfig): void {
  floatingMenuConfig.value = { enabled: next.enabled, items: [...next.items], scale: sanitizeFloatingScale(next.scale) }
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(floatingMenuConfig.value))
  } catch {
    /* 隐私模式写不进去就只在本次生效 */
  }
  pushConfig()
}

export function setFloatingEnabled(enabled: boolean): void {
  persist({ enabled, items: floatingMenuConfig.value.items, scale: floatingMenuConfig.value.scale })
}

export function setFloatingMenuItems(items: FloatingMenuItemId[]): void {
  const valid = FLOATING_MENU_OPTIONS.filter((option) => items.includes(option.id)).map((option) => option.id)
  persist({
    enabled: floatingMenuConfig.value.enabled,
    items: valid.length ? valid : [...DEFAULT_CONFIG.items],
    scale: floatingMenuConfig.value.scale,
  })
}

/** 设置页「悬浮球大小」：80%–150%，推给主进程后窗口与球体一起缩放 */
export function setFloatingScale(scale: number): void {
  persist({ enabled: floatingMenuConfig.value.enabled, items: [...floatingMenuConfig.value.items], scale })
}

/** 设置页「重置悬浮球位置」：回到默认的右下角、距整屏最下方 1/8 屏高 */
export async function resetFloatingPosition(): Promise<boolean> {
  const bridge = desktopBridge ?? getDesktopBridge()
  if (!bridge?.floating?.resetPosition) return false
  await bridge.floating.resetPosition()
  return true
}

/** 看板数据变化时把科目清单同步给悬浮球 */
export function pushFloatingSubjects(subjects: Array<{ id: string; name: string }>): void {
  const bridge = desktopBridge ?? getDesktopBridge()
  // 同上：科目列表可能来自看板的响应式数据，先转成纯对象再跨桥
  const plain = subjects.map((subject) => ({ id: String(subject.id), name: String(subject.name) }))
  void bridge?.floating?.setSubjects(plain)
}

let actionHandler: ((action: FloatingAction) => void) | null = null
let started = false

function readPending(): FloatingAction | null {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as FloatingAction
    return typeof parsed?.kind === 'string' ? parsed : null
  } catch {
    return null
  }
}

/** 由看板页注册：悬浮窗动作在本页直接执行 */
export function setFloatingActionHandler(handler: ((action: FloatingAction) => void) | null): void {
  actionHandler = handler
  if (!handler) return
  const pending = readPending()
  if (pending) {
    sessionStorage.removeItem(PENDING_KEY)
    handler(pending)
  }
}

function deliver(action: FloatingAction): void {
  if (actionHandler) {
    actionHandler(action)
    return
  }
  // 不在看板页：记下动作跳到看板，由看板挂载后消费
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify(action))
  } catch {
    return
  }
  if (window.location.pathname !== ROUTES.board) window.location.assign(ROUTES.board)
}

/** 每个页面入口挂载时调用一次：接住悬浮窗动作并推送当前开关配置 */
export function initDesktopFloating(): void {
  const bridge = desktopBridge ?? getDesktopBridge()
  if (!bridge?.floating || started) return
  started = true
  // 只有本机存过配置才推给主进程：站点数据被清空时沿用主进程 floating.json 里的状态，
  // 否则默认值 enabled:false 会把用户已经开着的球关掉（看起来像「悬浮球没了」）。
  try {
    if (localStorage.getItem(CONFIG_KEY) !== null) pushConfig()
  } catch {
    /* 存储不可用时不推送，交给主进程保持原状 */
  }
  bridge.floating.onAction((payload) => {
    const action: FloatingAction = { kind: String(payload?.kind ?? ''), subjectId: payload?.subjectId }
    if (action.kind === 'board') {
      if (window.location.pathname !== ROUTES.board) window.location.assign(ROUTES.board)
      return
    }
    deliver(action)
  })
}
