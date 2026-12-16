import { contextBridge, ipcRenderer } from 'electron'

/** 暴露给渲染进程的白名单 API：只走 IPC，不放开 Node 能力 */
const api = {
  isDesktop: true as const,
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
  app: {
    info: () => ipcRenderer.invoke('sf:app:info'),
    startupNotice: () => ipcRenderer.invoke('sf:app:startupNotice'),
    quit: () => ipcRenderer.invoke('sf:app:quit'),
    relaunch: () => ipcRenderer.invoke('sf:app:relaunch'),
    uninstall: () => ipcRenderer.invoke('sf:app:uninstall') as Promise<{ ok: boolean; message?: string }>,
    openExternal: (url: string) => ipcRenderer.invoke('sf:app:openExternal', url),
    tray: () => ipcRenderer.invoke('sf:app:tray') as Promise<{ enabled: boolean }>,
    show: () => ipcRenderer.invoke('sf:app:show') as Promise<boolean>,
    autostart: () => ipcRenderer.invoke('sf:app:autostart') as Promise<{ openAtLogin: boolean }>,
    setAutostart: (value: boolean) =>
      ipcRenderer.invoke('sf:app:setAutostart', value) as Promise<{ openAtLogin: boolean }>,
  },
  window: {
    state: () => ipcRenderer.invoke('sf:window:state'),
    onStateChange: (cb: (state: unknown) => void) => {
      const handler = (_e: unknown, state: unknown): void => cb(state)
      ipcRenderer.on('sf:window:state-changed', handler)
      return () => ipcRenderer.removeListener('sf:window:state-changed', handler)
    },
    toggleFullscreen: () => ipcRenderer.invoke('sf:window:toggleFullscreen'),
    setFullscreen: (value: boolean) => ipcRenderer.invoke('sf:window:setFullscreen', value),
    minimize: () => ipcRenderer.invoke('sf:window:minimize'),
    maximize: () => ipcRenderer.invoke('sf:window:maximize'),
    close: () => ipcRenderer.invoke('sf:window:close'),
  },
  tool: {
    /** 工具弹窗（随机点名/布置作业/计时器/秒表）关闭自己那个窗口 */
    close: () => ipcRenderer.invoke('sf:tool:close') as Promise<void>,
  },
  notice: {
    popup: (payload: unknown) => ipcRenderer.invoke('sf:notice:popup', payload) as Promise<boolean>,
    hide: () => ipcRenderer.invoke('sf:notice:popup:hide') as Promise<boolean>,
    // 让更新悬浮窗等常驻窗口跟随「通知悬浮窗位置」设置
    setPosition: (position: unknown) => ipcRenderer.invoke('sf:notice:position', position) as Promise<boolean>,
  },
  floating: {
    /** 设置页开关与菜单项：enabled 控制悬浮球是否常驻 */
    configure: (config: { enabled: boolean; items: string[] }) =>
      ipcRenderer.invoke('sf:floating:configure', config) as Promise<boolean>,
    /** 设置页「重置悬浮球位置」：回到默认的右下角、距整屏最下方 1/8 屏高 */
    resetPosition: () =>
      ipcRenderer.invoke('sf:floating:reset-position') as Promise<{ corner: string; x: number; y: number }>,
    /** 把科目清单交给主进程，悬浮球的「布置作业」用它列科目 */
    setSubjects: (subjects: Array<{ id: string; name: string }>) =>
      ipcRenderer.invoke('sf:floating:subjects', subjects) as Promise<boolean>,
    /** 悬浮球点了菜单项：网页端负责打开对应界面 */
    onAction: (cb: (payload: { kind: string; subjectId?: string }) => void) => {
      const handler = (_e: unknown, payload: { kind: string; subjectId?: string }): void => cb(payload)
      ipcRenderer.on('sf:floating:action', handler)
      return () => ipcRenderer.removeListener('sf:floating:action', handler)
    },
  },
  cache: {
    read: (key: string) => ipcRenderer.invoke('sf:cache:read', key),
    write: (key: string, value: unknown) => ipcRenderer.invoke('sf:cache:write', key, value),
    remove: (key: string) => ipcRenderer.invoke('sf:cache:remove', key),
    list: () => ipcRenderer.invoke('sf:cache:list'),
  },
  update: {
    /** 更新提醒由主进程的悬浮窗呈现，网页端不再弹内置对话框 */
    popup: true,
    status: () => ipcRenderer.invoke('sf:update:status'),
    check: () => ipcRenderer.invoke('sf:update:check'),
    download: () => ipcRenderer.invoke('sf:update:download'),
    install: () => ipcRenderer.invoke('sf:update:install'),
    now: () => ipcRenderer.invoke('sf:update:now'),
    silentAuto: () => ipcRenderer.invoke('sf:update:silent:get') as Promise<{ silentAutoDownload: boolean }>,
    setSilentAuto: (enabled: boolean) => ipcRenderer.invoke('sf:update:silent:set', enabled) as Promise<{ silentAutoDownload: boolean }>,
    /** 检查更新节点：auto（启动测速自动选）/ primary / secondary */
    node: () => ipcRenderer.invoke('sf:update:node:get') as Promise<unknown>,
    setNode: (mode: unknown) => ipcRenderer.invoke('sf:update:node:set', mode) as Promise<unknown>,
    onNode: (cb: (state: unknown) => void) => {
      const handler = (_e: unknown, state: unknown): void => cb(state)
      ipcRenderer.on('sf:update:node', handler)
      return () => ipcRenderer.removeListener('sf:update:node', handler)
    },
    setSchedule: (config: unknown) => ipcRenderer.invoke('sf:update:schedule', config) as Promise<boolean>,
    onStatus: (cb: (status: unknown) => void) => {
      const handler = (_e: unknown, status: unknown): void => cb(status)
      ipcRenderer.on('sf:update:status', handler)
      return () => ipcRenderer.removeListener('sf:update:status', handler)
    },
    rollback: (version: string) => ipcRenderer.invoke('sf:update:rollback', version),
    onRollback: (cb: (progress: unknown) => void) => {
      const handler = (_e: unknown, progress: unknown): void => cb(progress)
      ipcRenderer.on('sf:update:rollback', handler)
      return () => ipcRenderer.removeListener('sf:update:rollback', handler)
    },
  },
  print: {
    page: () => ipcRenderer.invoke('sf:print:page'),
  },
  volume: {
    get: () => ipcRenderer.invoke('sf:volume:get') as Promise<number | null>,
    set: (level: number) => ipcRenderer.invoke('sf:volume:set', level) as Promise<boolean>,
  },
}

contextBridge.exposeInMainWorld('sfDesktop', api)

export type SfDesktopApi = typeof api
