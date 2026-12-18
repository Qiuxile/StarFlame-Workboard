import type { BrowserWindow } from 'electron'

export interface DesktopWindowState {
  maximized: boolean
  fullscreen: boolean
  focused: boolean
}

export function windowStateOf(win: BrowserWindow): DesktopWindowState {
  return {
    maximized: win.isMaximized(),
    fullscreen: win.isFullScreen(),
    focused: win.isFocused(),
  }
}

/**
 * 通知渲染进程当前窗口的 最大化 / 全屏 / 焦点 状态。
 * 自定义标题栏靠它切换最大化按钮图标、全屏时隐藏标题栏，以及展示窗口激活态。
 */
export function emitWindowState(win: BrowserWindow): void {
  if (win.isDestroyed()) return
  const contents = win.webContents
  if (contents.isDestroyed()) return
  contents.send('sf:window:state-changed', windowStateOf(win))
}

/** 给主窗口 / 工具窗挂上状态变化监听，直到窗口销毁 */
export function bindWindowStateEvents(win: BrowserWindow): void {
  const emit = (): void => emitWindowState(win)
  win.on('maximize', emit)
  win.on('unmaximize', emit)
  win.on('restore', emit)
  win.on('enter-full-screen', emit)
  win.on('leave-full-screen', emit)
  win.on('focus', emit)
  win.on('blur', emit)
  // 首次加载 / 页面跳转（整页换入口）后重新补发一次，标题栏挂载后能立刻拿到状态
  win.webContents.on('did-finish-load', emit)
}
