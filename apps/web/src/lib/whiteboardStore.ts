/**
 * 手写板数据：笔画按「卡片 key」存本机 IndexedDB。
 *
 * 为什么不走 localSettings：笔画是持续增长的大对象，localStorage 有几 MB 上限，
 * 写满会连带影响其他设置；IndexedDB 更合适。也不上云——不同设备屏幕不同，
 * 笔画坐标按归一化保存，云同步留给以后单独设计。
 */

export interface StrokePoint {
  /** 归一化坐标 0~1，随卡片尺寸缩放 */
  x: number
  y: number
  /** 压力（可选，部分触控笔才提供） */
  p?: number
}

export interface Stroke {
  color: string
  /** 归一化线宽：相对卡片短边的比例 */
  width: number
  points: StrokePoint[]
}

/** 单卡上限：超出后丢弃最早的笔画，避免无限增长 */
export const MAX_STROKES = 500
/** 单笔上限：超出后不再追加点 */
export const MAX_POINTS_PER_STROKE = 2000

const DB_NAME = 'sf-whiteboard'
const DB_VERSION = 1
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

export async function loadWhiteboard(key: string): Promise<Stroke[]> {
  const db = await openDb()
  if (!db) return []
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readonly')
      const request = tx.objectStore(STORE).get(key)
      request.onsuccess = () => {
        resolve(sanitizeStrokes(request.result))
      }
      request.onerror = () => resolve([])
    } catch {
      resolve([])
    }
  })
}

export async function saveWhiteboard(key: string, strokes: Stroke[]): Promise<void> {
  const db = await openDb()
  if (!db) return
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put(strokes, key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
      tx.onabort = () => resolve()
    } catch {
      resolve()
    }
  })
}

/** 容错：过滤掉结构不对的笔画与点，坐标夹到 0~1 —— 半截写入或旧数据不能把画布画崩 */
export function sanitizeStrokes(value: unknown): Stroke[] {
  if (!Array.isArray(value)) return []
  const out: Stroke[] = []
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue
    const item = raw as Partial<Stroke>
    if (typeof item.color !== 'string' || !Array.isArray(item.points)) continue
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
    out.push({ color: item.color, width, points })
  }
  return out
}

/** 裁剪到上限：保留最近的笔画 */
export function trimStrokes(strokes: Stroke[]): Stroke[] {
  return strokes.length > MAX_STROKES ? strokes.slice(strokes.length - MAX_STROKES) : strokes
}
