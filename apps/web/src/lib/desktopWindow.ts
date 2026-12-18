import { onBeforeUnmount, onMounted, ref } from 'vue'
import { desktopBridge, type SfWindowState } from '@/lib/platform/desktop'

/**
 * 桌面端窗口自定义标题栏共用的状态与操作。
 *
 * 主窗口与工具窗都是 frameless，窗口的最小化 / 最大化 / 关闭需要由渲染层发起；
 * 最大化 / 全屏状态则由主进程通过 sf:window:state-changed 推送。
 */
export function useDesktopWindowChrome() {
  const available = Boolean(desktopBridge)
  const state = ref<SfWindowState>({ maximized: false, fullscreen: false, focused: true })
  let stopState: (() => void) | null = null

  async function syncState(): Promise<void> {
    if (!desktopBridge) return
    try {
      state.value = { ...state.value, ...(await desktopBridge.window.state()) }
    } catch {
      // 旧版主进程 / 临时 IPC 错误：保留当前状态即可
    }
  }

  function minimizeWindow(): void {
    void desktopBridge?.window.minimize().catch(() => undefined)
  }

  async function toggleMaximizeWindow(): Promise<void> {
    if (!desktopBridge) return
    try {
      await desktopBridge.window.maximize()
      await syncState()
    } catch {
      // 忽略窗口操作失败
    }
  }

  function closeWindow(): void {
    void desktopBridge?.window.close().catch(() => undefined)
  }

  /** Windows / macOS 的原生拖动区域已处理双击，Linux 需要渲染层自己补上 */
  function onTitlebarDoubleClick(event: MouseEvent): void {
    if (desktopBridge?.platform !== 'linux') return
    const target = event.target as HTMLElement | null
    if (target?.closest('button, a, input, textarea, select, .v-btn, .v-chip, .v-menu, [role="button"]')) return
    void toggleMaximizeWindow()
  }

  onMounted(() => {
    if (!desktopBridge) return
    void syncState()
    stopState = desktopBridge.window.onStateChange?.((next) => {
      state.value = { ...state.value, ...next }
    }) ?? null
  })

  onBeforeUnmount(() => {
    stopState?.()
    stopState = null
  })

  return {
    available,
    state,
    minimizeWindow,
    toggleMaximizeWindow,
    closeWindow,
    onTitlebarDoubleClick,
  }
}
