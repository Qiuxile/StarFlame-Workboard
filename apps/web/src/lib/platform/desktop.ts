/**
 * 桌面端（Electron）桥接类型与实现。
 * 主进程通过 contextBridge 暴露 window.sfDesktop，网页端不存在该对象。
 */
export interface SfUpdateStatus {
  state:
    | 'idle'
    | 'disabled'
    | 'checking'
    | 'available'
    | 'not-available'
    | 'downloading'
    | 'downloaded'
    | 'installing'
    | 'error'
  version?: string
  percent?: number
  message?: string
}

/** 回退版本的下载进度（主进程 sf:update:rollback 事件） */
export interface SfRollbackProgress {
  version: string
  state: 'downloading' | 'launching' | 'done' | 'error'
  percent: number
  received: number
  total: number
  message?: string
}

export interface SfRollbackResult {
  ok: boolean
  message?: string
  file?: string
}

export interface SfAppInfo {
  channel: string
  /** 安装包真实版本（主进程 app.getVersion()） */
  version: string
  /** 编译进主进程的数字版本号（APP_VERSION_CODE），旧版主进程可能没有该字段 */
  versionCode?: number
  electron: string
  chrome: string
  node: string
  packaged: boolean
  locale: string
}

/** 静默更新重启后主进程给出的一次性提示 */
export interface SfStartupNotice {
  /** 更新前版本（无从得知时为 null） */
  from: string | null
  /** 当前版本，即「已更新到」的版本 */
  to: string
}

/** 检查更新节点模式：自动测速推荐 / 固定节点 1 / 固定节点 2 */
export type SfUpdateNodeMode = 'auto' | 'primary' | 'secondary'
export type SfUpdateNodeId = 'primary' | 'secondary'

/** 主进程当前的更新节点状态（含测速结果与临时换道标记） */
export interface SfUpdateNodeState {
  mode: SfUpdateNodeMode
  preferred: SfUpdateNodeId
  effective: SfUpdateNodeId
  latencies: { primary: number | null; secondary: number | null }
  measuredAt: number
  degraded: boolean
  probing: boolean
  channel: string
}

/** 每天的一节课程：用于「上课时段暂停静默更新」 */
export interface SfClassPeriod {
  name: string
  start: string
  end: string
}

/** 推给桌面主进程的作息时间表（web 端由 updateScheduleSync.ts 组装） */
export interface SfUpdateSchedule {
  /** 总开关，默认开启 */
  pauseDuringClass: boolean
  /** 每天的上学 → 放学整段（某天没配节次时回退） */
  weekly: Record<string, { start: string; end: string } | null>
  /** 每天的上课节次，优先于 weekly */
  periods: Record<string, SfClassPeriod[]>
}

export type NoticePopupPosition = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

/** 桌面窗口当前状态：自定义标题栏用它切换「最大化 / 还原」图标并在全屏时隐藏 */
export interface SfWindowState {
  maximized: boolean
  fullscreen: boolean
  focused: boolean
}

/** 桌面端内置悬浮通知窗的显示参数 */
export interface SfNoticePopupPayload {
  title: string
  content: string
  urgent?: boolean
  position?: NoticePopupPosition
  theme?: 'light' | 'dark'
  /** 设置页预览：立即替换当前悬浮窗内容，不进队列 */
  preview?: boolean
}

export interface SfDesktopBridge {
  isDesktop: true
  platform: string
  versions: { electron: string; chrome: string; node: string }
  app: {
    info(): Promise<SfAppInfo>
    /** 刚被自动更新过时返回一次提示，否则 null */
    startupNotice(): Promise<SfStartupNotice | null>
    quit(): Promise<void>
    relaunch(): Promise<void>
    /** 后台远程卸载：启动系统卸载程序并退出；返回是否成功发起 */
    uninstall(): Promise<{ ok: boolean; message?: string }>
    openExternal(url: string): Promise<boolean>
  }
  window: {
    state(): Promise<SfWindowState>
    /** 监听窗口最大化 / 全屏 / 焦点变化（旧版主进程没有此方法，调用前先判断） */
    onStateChange?(cb: (state: SfWindowState) => void): () => void
    toggleFullscreen(): Promise<boolean>
    setFullscreen(on: boolean): Promise<boolean>
    minimize(): Promise<void>
    maximize(): Promise<void>
    close(): Promise<void>
  }
  tool: {
    /** 工具弹窗（随机点名/布置作业/计时器/秒表）关闭自己这个独立小窗 */
    close(): Promise<void>
  }
  cache: {
    read<T>(key: string): Promise<T | null>
    write(key: string, value: unknown): Promise<boolean>
    remove(key: string): Promise<boolean>
    list(): Promise<string[]>
  }
  update: {
    /** 新桌面端为 true：更新提醒由主进程悬浮窗呈现，网页端不再弹内置对话框 */
    popup?: boolean
    status(): Promise<SfUpdateStatus>
    check(): Promise<SfUpdateStatus>
    download(): Promise<SfUpdateStatus>
    install(): Promise<void>
  /** 立即更新：绕过静默开关与上课时段，下载完直接装 */
  now?(): Promise<SfUpdateStatus | null>
    /** 上课时段暂停静默更新的时间表 */
    setSchedule(config: SfUpdateSchedule): Promise<boolean>
    onStatus(cb: (status: SfUpdateStatus) => void): () => void
    /** 回退到指定历史版本：下载安装包并启动安装程序 */
    rollback(version: string): Promise<SfRollbackResult>
    onRollback(cb: (progress: SfRollbackProgress) => void): () => void
    /** 静默自动更新开关（旧版主进程没有这两个方法，调用前先判断） */
    silentAuto?(): Promise<{ silentAutoDownload: boolean }>
    setSilentAuto?(enabled: boolean): Promise<{ silentAutoDownload: boolean }>
    /** 检查更新节点（旧版主进程没有，调用前先判断） */
    node?(): Promise<SfUpdateNodeState>
    setNode?(mode: SfUpdateNodeMode): Promise<SfUpdateNodeState>
    onNode?(cb: (state: SfUpdateNodeState) => void): () => void
  }
  print: { page(): Promise<void> }
  /** 系统主音量（仅 Windows 桌面端提供；旧版主进程或网页端为 undefined） */
  volume?: {
    /** 读取系统主音量 0~100；不支持时为 null */
    get(): Promise<number | null>
    /** 设置系统主音量 0~100；成功返回 true */
    set(level: number): Promise<boolean>
  }
  notice: {
    /** 在屏幕指定角落弹出内置悬浮通知窗；返回是否成功显示 */
    popup(payload: SfNoticePopupPayload): Promise<boolean>
    /** 收起悬浮窗并清空排队中的通知 */
    hide(): Promise<boolean>
    /** 把「悬浮窗位置」同步给主进程：更新悬浮窗等常驻窗口跟随同一个角落 */
    setPosition(position: NoticePopupPosition): Promise<boolean>
  }
  /** 桌面常驻悬浮球（新版主进程提供；旧版主进程为 undefined） */
  floating?: {
    /** 总开关与菜单项，写入主进程浮动配置并落盘 */
    configure(config: { enabled: boolean; items: string[]; scale?: number }): Promise<boolean>
    /** 设置页「重置悬浮球位置」：回到默认的右下角、距整屏最下方 1/8 屏高 */
    resetPosition(): Promise<{ corner: string; x: number; y: number }>
    /** 布置作业菜单要列出的科目清单 */
    setSubjects(subjects: Array<{ id: string; name: string }>): Promise<boolean>
    /** 悬浮球菜单被点击：网页端负责打开对应界面 */
    onAction(cb: (payload: { kind: string; subjectId?: string }) => void): () => void
  }
}

declare global {
  interface Window {
    sfDesktop?: SfDesktopBridge
  }
}

export function getDesktopBridge(): SfDesktopBridge | null {
  return typeof window !== 'undefined' && window.sfDesktop ? window.sfDesktop : null
}

export const desktopBridge = getDesktopBridge()
