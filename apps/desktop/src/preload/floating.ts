import { contextBridge, ipcRenderer } from 'electron'

/** 常驻悬浮窗自己的 preload：只暴露悬浮球需要的最小能力 */
export interface FloatingSubject {
  id: string
  name: string
}

export interface FloatingInit {
  corner: 'lt' | 'rt' | 'lb' | 'rb'
  items: string[]
  subjects: FloatingSubject[]
}

const api = {
  init: () => ipcRenderer.invoke('floating:init') as Promise<FloatingInit>,
  setExpanded: (expanded: boolean) => ipcRenderer.invoke('floating:set-expanded', expanded) as Promise<boolean>,
  /** 鼠标不传坐标（主进程读系统光标）；触屏传触点屏幕坐标 */
  beginDrag: (x?: number, y?: number) => ipcRenderer.send('floating:drag-begin', { x, y }),
  /** 触屏拖动中的触点屏幕坐标 */
  dragTo: (x: number, y: number) => ipcRenderer.send('floating:drag-move', { x, y }),
  endDrag: () => ipcRenderer.invoke('floating:drag-end') as Promise<{ corner: FloatingInit['corner']; clicked: boolean }>,
  cancelDrag: () => ipcRenderer.send('floating:drag-cancel'),
  action: (kind: string, subjectId?: string) =>
    ipcRenderer.invoke('floating:action', { kind, subjectId }) as Promise<boolean>,
  onConfig: (cb: (cfg: FloatingInit) => void) => {
    const handler = (_e: unknown, cfg: FloatingInit): void => cb(cfg)
    ipcRenderer.on('floating:config', handler)
    return () => ipcRenderer.removeListener('floating:config', handler)
  },
}

contextBridge.exposeInMainWorld('sfFloating', api)

export type SfFloatingApi = typeof api
