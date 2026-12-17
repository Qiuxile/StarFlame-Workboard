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
  beginDrag: () => ipcRenderer.send('floating:drag-begin'),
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
