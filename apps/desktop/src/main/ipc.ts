import { app, BrowserWindow, ipcMain, shell, type IpcMainInvokeEvent } from 'electron'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CACHE_DIR } from './paths'
import { APP_VERSION_CODE, CHANNEL } from './env'
import { getMainWindow } from './window'
import { takeStartupNotice } from './startupNotice'
import { checkForUpdates, downloadUpdate, getUpdateStatus, installUpdate, readUpdatePrefs, setSilentAutoDownload, startImmediateUpdate } from './updater'
import { getUpdateNodeState, setUpdateNodeMode } from './updateNode'
import { rollbackToVersion } from './rollback'
import { registerUpdateScheduleIpc } from './updateSchedule'
import { destroyTray, hasTray, showMainWindow } from './tray'
import { setQuitting } from './appState'
import { uninstallSelf } from './uninstall'
import { getAutostart, setAutostart } from './autostart'
import { windowStateOf } from './windowState'
import { reflowNoticePopup, registerNoticePopupIpc, setNoticePosition } from './noticePopup'
import { registerSystemVolumeIpc } from './systemVolume'
import { hideUpdatePopup, reflowUpdatePopup, registerUpdatePopupIpc, setUpdatePopupActions } from './updatePopup'

const MAX_CACHE_BYTES = 4 * 1024 * 1024
const EXTRA_HOSTS = ['starflameleap.com', 'yanhuoyiyou.cn']

function cacheFile(key: string): string | null {
  if (!/^[\w.@-]{1,80}$/.test(key)) return null
  return join(CACHE_DIR, key + '.json')
}

function canOpenExternal(url: string): boolean {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false
    return EXTRA_HOSTS.some((h) => parsed.hostname === h || parsed.hostname.endsWith('.' + h))
  } catch {
    return false
  }
}

function withWindow<T>(fn: (win: NonNullable<ReturnType<typeof getMainWindow>>) => T): T | null {
  const win = getMainWindow()
  if (!win) return null
  return fn(win)
}

/** 窗口操作（最小化 / 最大化 / 关闭 / 状态）作用于发起调用的那个窗口，兼容主窗口与工具窗 */
function withSenderWindow<T>(event: IpcMainInvokeEvent, fn: (win: BrowserWindow) => T): T | null {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (!win || win.isDestroyed()) return null
  return fn(win)
}

export function registerIpcHandlers(): void {
  registerNoticePopupIpc()
  // 通知悬浮窗位置：网页端设置变化时同步过来，更新悬浮窗跟随同一位置
  ipcMain.handle('sf:notice:position', (_event, position: unknown) => {
    const ok = setNoticePosition(position)
    if (ok) {
      reflowNoticePopup()
      reflowUpdatePopup()
    }
    return ok
  })
  registerSystemVolumeIpc()
  registerUpdatePopupIpc()
  setUpdatePopupActions({
    now: () => {
      startImmediateUpdate()
    },
    auto: () => {
      setSilentAutoDownload(true)
    },
    later: () => {
      hideUpdatePopup()
    },
  })

  ipcMain.handle('sf:app:info', () => ({
    channel: CHANNEL,
    // 以安装包内 package.json 的真实版本为准（与版本徽标、更新检查一致）
    version: app.getVersion(),
    versionCode: APP_VERSION_CODE,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    packaged: app.isPackaged,
    locale: app.getLocale(),
  }))

  // 静默更新重启后的「已更新到 x.y.z」提示；取过一次即为 null
  ipcMain.handle('sf:app:startupNotice', () => takeStartupNotice())

  ipcMain.handle('sf:app:quit', () => {
    setQuitting(true)
    app.quit()
    return true
  })

  ipcMain.handle('sf:app:relaunch', () => {
    setQuitting(true)
    app.relaunch()
    app.exit(0)
    return true
  })

  // 托盘常驻：关闭窗口只是隐藏，需要显式退出时走 sf:app:quit
  ipcMain.handle('sf:app:tray', () => ({ enabled: hasTray() }))
  ipcMain.handle('sf:app:show', () => {
    showMainWindow()
    return true
  })
  ipcMain.handle('sf:app:hideTray', () => {
    destroyTray()
    return true
  })

  // 开机自启动：Windows 写注册表 Run 项，Linux 写 ~/.config/autostart/*.desktop
  // （Electron 的 setLoginItemSettings 在 Linux 上是空操作，见 autostart.ts）
  ipcMain.handle('sf:app:autostart', () => ({ openAtLogin: getAutostart() }))
  ipcMain.handle('sf:app:setAutostart', (_e, value: unknown) => {
    const open = value === true
    setAutostart(open)
    return { openAtLogin: getAutostart() }
  })

  // 后台远程卸载：静默运行卸载程序后退出，网页端不会走到这里
  ipcMain.handle('sf:app:uninstall', () => uninstallSelf())

  ipcMain.handle('sf:app:openExternal', async (_e, url: unknown) => {
    if (typeof url !== 'string' || !canOpenExternal(url)) return false
    await shell.openExternal(url)
    return true
  })

  ipcMain.handle('sf:window:state', (event) =>
    withSenderWindow(event, windowStateOf),
  )

  ipcMain.handle('sf:window:toggleFullscreen', (event) =>
    withSenderWindow(event, (win) => {
      win.setFullScreen(!win.isFullScreen())
      return win.isFullScreen()
    }),
  )

  ipcMain.handle('sf:window:setFullscreen', (event, value: unknown) =>
    withSenderWindow(event, (win) => {
      win.setFullScreen(value === true)
      return win.isFullScreen()
    }),
  )

  ipcMain.handle('sf:window:minimize', (event) =>
    withSenderWindow(event, (win) => { win.minimize(); return true }),
  )
  ipcMain.handle('sf:window:maximize', (event) =>
    withSenderWindow(event, (win) => {
      if (win.isMaximized()) win.unmaximize()
      else win.maximize()
      return win.isMaximized()
    }),
  )
  ipcMain.handle('sf:window:close', (event) =>
    withSenderWindow(event, (win) => {
      // 工具窗直接关；主窗口有托盘时关闭 = 收进托盘
      if (win !== getMainWindow()) {
        win.close()
        return true
      }
      // 有托盘时关闭 = 收进托盘；没有托盘（极端情况）才真正关闭
      if (hasTray()) {
        win.hide()
        return true
      }
      setQuitting(true)
      win.close()
      return true
    }),
  )

  ipcMain.handle('sf:cache:read', (_e, key: unknown) => {
    if (typeof key !== 'string') return null
    const file = cacheFile(key)
    if (!file || !existsSync(file)) return null
    try {
      return JSON.parse(readFileSync(file, 'utf8'))
    } catch {
      return null
    }
  })

  ipcMain.handle('sf:cache:write', (_e, key: unknown, value: unknown) => {
    if (typeof key !== 'string') return false
    const file = cacheFile(key)
    if (!file) return false
    try {
      const text = JSON.stringify(value)
      if (text.length > MAX_CACHE_BYTES) return false
      mkdirSync(CACHE_DIR, { recursive: true })
      writeFileSync(file, text, 'utf8')
      return true
    } catch {
      return false
    }
  })

  ipcMain.handle('sf:cache:remove', (_e, key: unknown) => {
    if (typeof key !== 'string') return false
    const file = cacheFile(key)
    if (!file) return false
    try {
      rmSync(file, { force: true })
      return true
    } catch {
      return false
    }
  })

  ipcMain.handle('sf:cache:list', () => {
    try {
      if (!existsSync(CACHE_DIR)) return []
      return readdirSync(CACHE_DIR).filter((n) => n.endsWith('.json')).map((n) => n.slice(0, -5))
    } catch {
      return []
    }
  })

  ipcMain.handle('sf:print:page', () => withWindow((win) => { win.webContents.print({}); return true }))

  // 渲染进程推送作息时间表（上课时段暂停静默更新）
  registerUpdateScheduleIpc()

  ipcMain.handle('sf:update:status', () => getUpdateStatus())
  ipcMain.handle('sf:update:check', () => checkForUpdates(true))
  ipcMain.handle('sf:update:download', () => downloadUpdate())
  ipcMain.handle('sf:update:now', () => { startImmediateUpdate(); return getUpdateStatus() })
  ipcMain.handle('sf:update:install', () => { installUpdate(); return true })
  // 静默更新开关：渲染进程（设置页）读写，主进程落盘并立刻生效
  ipcMain.handle('sf:update:silent:get', () => readUpdatePrefs())
  ipcMain.handle('sf:update:silent:set', (_e, enabled: unknown) => setSilentAutoDownload(enabled !== false))
  // 检查更新节点：auto / primary / secondary，切换后立即重新测速并落盘
  ipcMain.handle('sf:update:node:get', () => getUpdateNodeState())
  ipcMain.handle('sf:update:node:set', (_e, mode: unknown) =>
    setUpdateNodeMode(mode === 'primary' || mode === 'secondary' ? mode : 'auto'),
  )
  // 历史版本回退：下载对应通道的旧安装包并启动它（仅打包后的正式版本可用）
  ipcMain.handle('sf:update:rollback', (_e, version: unknown) =>
    typeof version === 'string' ? rollbackToVersion(version) : { ok: false, message: '版本号无效' },
  )
}
