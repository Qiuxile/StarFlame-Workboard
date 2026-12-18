/**
 * 手写板数据模型：可同步的笔画文档，按「卡片 key」存本机 IndexedDB。
 *
 * 为什么是文档而不是裸数组：
 * - 每笔有稳定 id：合并时能判断「同一笔」，不会重复添加
 * - 删除写成墓碑（deleted）：远端合并时不会把已删的笔画复活
 * - generation：清空时 +1，旧代数的内容不会被静默合并回来
 * - revision：本地每次改动 +1，将来与服务端版本比对做乐观锁
 * 坐标归一化 0~1、线宽为短边比例，换设备/换尺寸按比例还原。
 */

export interface StrokePoint {
  /** 归一化坐标 0~1，随卡片尺寸缩放 */
  x: number
  y: number
  /** 压力（可选，部分触控笔才提供） */
  p?: number
}

export interface Stroke {
  /** 稳定 id：本地生成，合并时按它去重 */
  id: string
  color: string
  /** 归一化线宽：相对卡片短边的比例 */
  width: number
  points: StrokePoint[]
}

export interface WhiteboardDoc {
  /** 文档代数：清空一次 +1 */
  generation: number
  /** 本地修订号：每次保存 +1 */
  revision: number
  strokes: Stroke[]
  /** 已删除笔画的 id（墓碑），合并时用来防止被远端复活 */
  deleted: string[]
  updatedAt: number
}

/** 撤销 / 重做栈里的一步操作（本机保存，不参与云端合并） */
export interface HistoryItem {
  index: number
  stroke: Stroke
}

export type WhiteboardAction =
  | { type: 'add'; stroke: Stroke }
  | { type: 'erase'; items: HistoryItem[] }
  | { type: 'clear'; strokes: Stroke[]; deleted: string[]; generation: number }

/** 撤销栈上限：条数与序列化大小双限制 */
export const MAX_HISTORY = 50
export const MAX_HISTORY_BYTES = 256 * 1024

/** 单卡上限：超出后丢弃最早的笔画，避免无限增长 */
export const MAX_STROKES = 500
/** 单笔上限：超出后不再追加点 */
export const MAX_POINTS_PER_STROKE = 2000
/** 文档序列化后的字节上限（超出时同样丢最早的笔画） */
export const MAX_DOC_BYTES = 512 * 1024
/** 删除墓碑上限：反复擦除不能让 deleted 无限增长 */
export const MAX_DELETED = 1000

export function emptyDoc(): WhiteboardDoc {
  return { generation: 0, revision: 0, strokes: [], deleted: [], updatedAt: 0 }
}

export function newStrokeId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  } catch {
    // 忽略，走下面的兜底
  }
  return 's-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10)
}

const DB_NAME = 'sf-whiteboard'
const DB_VERSION = 2
const STORE = 'boards'

let dbPromise: Promise<IDBDatabase | null> | null = null

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION)
      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE)
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => resolve(null)
      request.onblocked = () => resolve(null)
    } catch {
      // 隐私模式等：退化为「只在内存里画」
      resolve(null)
    }
  })
  return dbPromise
}

export async function loadWhiteboard(key: string): Promise<WhiteboardDoc> {
  const db = await openDb()
  if (!db) return emptyDoc()
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readonly')
      const request = tx.objectStore(STORE).get(key)
      request.onsuccess = () => resolve(sanitizeDoc(request.result))
      request.onerror = () => resolve(emptyDoc())
    } catch {
      resolve(emptyDoc())
    }
  })
}

/**
 * 写入文档。返回 false 表示写入失败（如配额不足）—— 调用方应提示用户，
 * 不能假装保存成功。
 */
export async function saveWhiteboard(key: string, doc: WhiteboardDoc): Promise<boolean> {
  const db = await openDb()
  if (!db) return false
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put(doc, key)
      tx.oncomplete = () => resolve(true)
      tx.onerror = () => resolve(false)
      tx.onabort = () => resolve(false)
    } catch {
      resolve(false)
    }
  })
}

export function trimHistory(actions: WhiteboardAction[]): WhiteboardAction[] {
  let list = actions.length > MAX_HISTORY ? actions.slice(actions.length - MAX_HISTORY) : actions
  const size = (): number => {
    try {
      return JSON.stringify(list).length
    } catch {
      return Number.MAX_SAFE_INTEGER
    }
  }
  while (list.length > 0 && size() > MAX_HISTORY_BYTES) list = list.slice(1)
  return list
}

export function sanitizeHistory(value: unknown): WhiteboardAction[] {
  if (!Array.isArray(value)) return []
  const out: WhiteboardAction[] = []
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue
    const item = raw as Partial<WhiteboardAction> & Record<string, unknown>
    if (item.type === 'add') {
      const strokes = sanitizeStrokes([item.stroke])
      if (strokes[0]) out.push({ type: 'add', stroke: strokes[0] })
    } else if (item.type === 'erase' && Array.isArray(item.items)) {
      const items: HistoryItem[] = []
      for (const it of item.items) {
        if (!it || typeof it !== 'object') continue
        const entry = it as Partial<HistoryItem>
        const strokes = sanitizeStrokes([entry.stroke])
        if (!strokes[0]) continue
        items.push({ index: typeof entry.index === 'number' && entry.index >= 0 ? Math.floor(entry.index) : 0, stroke: strokes[0] })
      }
      if (items.length) out.push({ type: 'erase', items })
    } else if (item.type === 'clear') {
      out.push({
        type: 'clear',
        strokes: sanitizeStrokes(item.strokes),
        deleted: Array.isArray(item.deleted) ? item.deleted.filter((id): id is string => typeof id === 'string') : [],
        generation: typeof item.generation === 'number' && item.generation >= 0 ? Math.floor(item.generation) : 0,
      })
    }
  }
  return trimHistory(out)
}

export async function loadHistory(key: string): Promise<WhiteboardAction[]> {
  const db = await openDb()
  if (!db) return []
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readonly')
      const request = tx.objectStore(STORE).get(key + ':history')
      request.onsuccess = () => resolve(sanitizeHistory(request.result))
      request.onerror = () => resolve([])
    } catch {
      resolve([])
    }
  })
}

export async function saveHistory(key: string, actions: WhiteboardAction[]): Promise<void> {
  const db = await openDb()
  if (!db) return
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put(trimHistory(actions), key + ':history')
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
      tx.onabort = () => resolve()
    } catch {
      resolve()
    }
  })
}

/** 容错：过滤结构不对的数据，坐标夹到 0~1；兼容旧版裸数组（迁移成文档） */
export function sanitizeDoc(value: unknown): WhiteboardDoc {
  if (Array.isArray(value)) {
    return { ...emptyDoc(), strokes: sanitizeStrokes(value) }
  }
  if (!value || typeof value !== 'object') return emptyDoc()
  const raw = value as Partial<WhiteboardDoc>
  const generation = intField(raw.generation)
  const revision = intField(raw.revision)
  const deleted = Array.isArray(raw.deleted)
    ? raw.deleted.filter((id): id is string => typeof id === 'string' && id.length > 0)
    : []
  return {
    generation,
    revision,
    strokes: sanitizeStrokes(raw.strokes),
    deleted: [...new Set(deleted)],
    updatedAt: typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0,
  }
}

function intField(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0
}

export function sanitizeStrokes(value: unknown): Stroke[] {
  if (!Array.isArray(value)) return []
  const out: Stroke[] = []
  const seen = new Set<string>()
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue
    const item = raw as Partial<Stroke>
    if (typeof item.color !== 'string' || !Array.isArray(item.points)) continue
    const id = typeof item.id === 'string' && item.id && !seen.has(item.id) ? item.id : newStrokeId()
    seen.add(id)
    const width = typeof item.width === 'number' && Number.isFinite(item.width) ? item.width : 0.004
    const points: StrokePoint[] = []
    for (const p of item.points) {
      if (!p || typeof p !== 'object') continue
      const pt = p as Partial<StrokePoint>
      if (typeof pt.x !== 'number' || typeof pt.y !== 'number') continue
      if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue
      points.push({
        x: Math.min(1, Math.max(0, pt.x)),
        y: Math.min(1, Math.max(0, pt.y)),
        p: typeof pt.p === 'number' && Number.isFinite(pt.p) ? pt.p : undefined,
      })
    }
    if (!points.length) continue
    out.push({ id, color: item.color, width, points })
  }
  return out
}

/** 序列化大小（大致字节数，用于容量判断） */
export function docBytes(doc: WhiteboardDoc): number {
  try {
    return JSON.stringify(doc).length
  } catch {
    return Number.MAX_SAFE_INTEGER
  }
}

/** 按数量与字节上限裁剪：保留最近的笔画 */
export function trimDoc(doc: WhiteboardDoc): WhiteboardDoc {
  let strokes = doc.strokes
  if (strokes.length > MAX_STROKES) strokes = strokes.slice(strokes.length - MAX_STROKES)
  let deleted = doc.deleted
  if (deleted.length > MAX_DELETED) deleted = deleted.slice(deleted.length - MAX_DELETED)
  let next = strokes === doc.strokes && deleted === doc.deleted ? doc : { ...doc, strokes, deleted }
  while (next.strokes.length > 1 && docBytes(next) > MAX_DOC_BYTES) {
    next = { ...next, strokes: next.strokes.slice(1) }
  }
  return next
}
