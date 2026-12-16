import { BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { APP_ENTRY_URL } from './protocol'
import { ICON_PATH } from './paths'
import { bindWindowStateEvents } from './windowState'

export type ToolKind = 'random' | 'homework' | 'timer' | 'stopwatch'

interface ToolSpec {
  width: number
  height: number
  minWidth: number
  minHeight: number
  title: string
}

const TOOL_SPECS: Record<ToolKind, ToolSpec> = {
  random: { width: 700, height: 840, minWidth: 560, minHeight: 560, title: '随机点名 · 星焰作业板' },
  homework: { width: 960, height: 800, minWidth: 720, minHeight: 520, title: '布置作业 · 星焰作业板' },
  timer: { width: 640, height: 720, minWidth: 520, minHeight: 520, title: '计时器 · 星焰作业板' },
  stopwatch: { width: 640, height: 720, minWidth: 520, minHeight: 520, title: '秒表 · 星焰作业板' },
}

const toolWindows = new Map<ToolKind, BrowserWindow>()

let toolIpcReady = false

/**
 * 工具窗里的「关闭」：Chromium 对非脚本打开的窗口会忽略 window.close()，
 * 所以渲染层统一调 sf:tool:close，由主进程关掉发起请求的那个窗口。
 */
function ensureToolIpc(): void {
  if (toolIpcReady) return
  toolIpcReady = true
  ipcMain.handle('sf:tool:close', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (win && !win.isDestroyed()) win.close()
  })
}

/**
 * 工具弹窗：独立小窗，在屏幕工作区正中打开。
 *
 * 悬浮球菜单里的「布置作业 / 随机点名 / 计时器 / 秒表」都走这里，
 * 不再先把主窗口拉起来、再在主窗口里弹对话框——投影/上课时主窗口
 * 往往被收进托盘，弹出整个看板既打断课堂也挡住了弹窗。
 */
export function openToolWindow(kind: ToolKind, subjectId?: string): void {
  ensureToolIpc()
  const existing = toolWindows.get(kind)
  if (existing && !existing.isDestroyed()) {
    if (!existing.isVisible()) existing.show()
    existing.focus()
    return
  }

  const spec = TOOL_SPECS[kind]
  const win = new BrowserWindow({
    width: spec.width,
    height: spec.height,
    minWidth: spec.minWidth,
    minHeight: spec.minHeight,
    center: true,
    show: false,
    // 工具窗同样使用网页内的自定义标题栏
    frame: false,
    title: spec.title,
    backgroundColor: '#14100C',
    autoHideMenuBar: true,
    icon: ICON_PATH,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  })

  toolWindows.set(kind, win)
  bindWindowStateEvents(win)
  // 页面里的 document.title 会盖掉窗口标题，工具窗始终用自己的标题
  win.on('page-title-updated', (event) => {
    event.preventDefault()
    win.setTitle(spec.title)
  })

  const query = new URLSearchParams({ floatingTool: kind })
  if (subjectId) query.set('subjectId', subjectId)
  void win.loadURL(`${APP_ENTRY_URL}?${query.toString()}`)

  const showOnce = (): void => {
    if (win.isDestroyed() || win.isVisible()) return
    win.show()
    win.focus()
  }
  win.once('ready-to-show', showOnce)
  const showFallback = setTimeout(showOnce, 4000)
  win.on('closed', () => {
    clearTimeout(showFallback)
    if (toolWindows.get(kind) === win) toolWindows.delete(kind)
  })
}

/** 退出前统一收掉工具窗，免得退出时还剩打不开的空白窗口 */
export function closeToolWindows(): void {
  for (const win of toolWindows.values()) {
    if (!win.isDestroyed()) win.destroy()
  }
  toolWindows.clear()
}
