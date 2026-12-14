import { apiBase } from '@/lib/api'

export interface BuiltInWallpaper {
  id: string
  name: string
  category: '自然' | '森林' | '山岳' | '海岸' | '城市'
  url: string
  thumbnail: string
}

export interface DynamicWallpaperSource {
  id: string
  name: string
  description: string
  url: string
}

const unsplash = (id: string, width = 1920, height = 1080): string =>
  'https://images.unsplash.com/photo-' + id + '?fit=crop&w=' + width + '&h=' + height + '&fm=jpg&q=80'

const photo = (id: string, name: string, category: BuiltInWallpaper['category']): BuiltInWallpaper => ({
  id,
  name,
  category,
  url: unsplash(id),
  thumbnail: unsplash(id, 480, 270),
})

/** Twenty fixed, directly hosted JPEG wallpapers; URLs have been response-checked. */
export const BUILT_IN_WALLPAPERS: BuiltInWallpaper[] = [
  photo('1470770841072-f978cf4d019e', '湖畔暮色', '山岳'),
  photo('1501785888041-af3ef285b470', '湖山晨光', '山岳'),
  photo('1470252649378-9c29740c9fa8', '日出云海', '自然'),
  photo('1441974231531-c6227db76b6e', '林间秘境', '森林'),
  photo('1500530855697-b586d89ba3ee', '旷野公路', '自然'),
  photo('1472396961693-142e6e269027', '鹿群原野', '自然'),
  photo('1472214103451-9374bd1c798e', '绿野溪流', '自然'),
  photo('1511497584788-876760111969', '林海', '森林'),
  photo('1464822759023-fed622ff2c3b', '雪峰', '山岳'),
  photo('1469474968028-56623f02e42e', '高山草甸', '山岳'),
  photo('1497250681960-ef046c08a56e', '阳光森林', '森林'),
  photo('1470071459604-3b5ec3a7fe05', '雾山', '山岳'),
  photo('1465146344425-f00d5f5c8f07', '秋林', '森林'),
  photo('1500534314209-a25ddb2bd429', '山谷远景', '山岳'),
  photo('1518837695005-2083093ee35b', '海浪', '海岸'),
  photo('1507525428034-b723cf961d3e', '蓝色海湾', '海岸'),
  photo('1519681393784-d120267933ba', '星空山脊', '山岳'),
  photo('1473448912268-2022ce9509d8', '森林步道', '森林'),
  photo('1523712999610-f77fbcfc3843', '林间光束', '森林'),
  photo('1500382017468-9049fed747ef', '山间牧场', '自然'),
]

const gallery = (photoId: number, name: string, category: BuiltInWallpaper['category']): BuiltInWallpaper => ({
  id: 'g-' + photoId,
  name,
  category,
  url: '/wallpapers/gallery/p-' + photoId + '.jpg',
  thumbnail: '/wallpapers/gallery/thumb/p-' + photoId + '.jpg',
})

/** 50 张本地风景壁纸（存于 public/wallpapers/gallery，随前端一起部署）。 */
export const GALLERY_WALLPAPERS: BuiltInWallpaper[] = [
  gallery(10, '湖畔青山', '山岳'),
  gallery(100, '沙丘弧线', '自然'),
  gallery(110, '金色原野', '自然'),
  gallery(120, '幽林小径', '森林'),
  gallery(140, '雪原孤树', '自然'),
  gallery(170, '稀树草原', '自然'),
  gallery(190, '林间公路', '森林'),
  gallery(200, '草原骏马', '自然'),
  gallery(260, '雪林', '森林'),
  gallery(280, '礁石海岸', '海岸'),
  gallery(330, '山谷绿野', '山岳'),
  gallery(340, '峡谷飞瀑', '山岳'),
  gallery(380, '日落山舍', '山岳'),
  gallery(440, '海岸岩礁', '海岸'),
  gallery(450, '高山湖泊', '山岳'),
  gallery(480, '田埂夕照', '自然'),
  gallery(560, '森林小径', '森林'),
  gallery(600, '雾锁深林', '森林'),
  gallery(610, '碧海金沙', '海岸'),
  gallery(630, '阳光雪林', '森林'),
  gallery(640, '沙滩浪花', '海岸'),
  gallery(700, '波光粼粼', '海岸'),
  gallery(788, '海滩落日', '海岸'),
  gallery(770, '层峦叠翠', '山岳'),
  gallery(11, '雾霭湖光', '山岳'),
  gallery(14, '礁岸涛声', '海岸'),
  gallery(17, '绿荫步道', '自然'),
  gallery(37, '海角远眺', '海岸'),
  gallery(164, '运河古镇', '城市'),
  gallery(176, '雪山云海', '山岳'),
  gallery(227, '幽湖倒影', '山岳'),
  gallery(256, '皑皑雪峰', '山岳'),
  gallery(361, '密林深处', '森林'),
  gallery(381, '海天一色', '海岸'),
  gallery(383, '暮色都市', '城市'),
  gallery(393, '苔原山脊', '自然'),
  gallery(469, '碧湖小舟', '自然'),
  gallery(93, '林缘夕照', '自然'),
  gallery(179, '惊涛拍岸', '海岸'),
  gallery(182, '公路风车', '自然'),
  gallery(294, '山城夕照', '城市'),
  gallery(397, '悬崖彩色村', '海岸'),
  gallery(421, '静谧海滩', '海岸'),
  gallery(424, '山间木屋', '山岳'),
  gallery(511, '山涧峡谷', '山岳'),
  gallery(542, '草原风云', '自然'),
  gallery(549, '盘山公路', '山岳'),
  gallery(577, '河畔饮马', '自然'),
  gallery(599, '云雾山峦', '山岳'),
  gallery(607, '海天云影', '海岸'),
]

/** 全部可选壁纸（内置 20 + 本地图库 50）。 */
export const ALL_WALLPAPERS: BuiltInWallpaper[] = [...BUILT_IN_WALLPAPERS, ...GALLERY_WALLPAPERS]

export interface GalleryWallpaperConfig {
  /** 是否启用「壁纸图库」接管背景 */
  enabled: boolean
  /** 是否每天轮换（否则固定第一张） */
  daily: boolean
  /** 已选壁纸 id（可多选） */
  ids: string[]
}

export const DEFAULT_GALLERY_WALLPAPER_CONFIG: GalleryWallpaperConfig = { enabled: false, daily: true, ids: [] }

/** 容错解析 background.gallery（可能是对象或 JSON 字符串，id 会过滤掉不存在的项）。 */
export function parseGalleryWallpaperConfig(value: unknown): GalleryWallpaperConfig {
  if (value === undefined || value === null || value === '') return { ...DEFAULT_GALLERY_WALLPAPER_CONFIG }
  let raw: unknown = value
  if (typeof value === 'string') {
    try {
      raw = JSON.parse(value)
    } catch {
      return { ...DEFAULT_GALLERY_WALLPAPER_CONFIG }
    }
  }
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_GALLERY_WALLPAPER_CONFIG }
  const obj = raw as Record<string, unknown>
  const ids = Array.isArray(obj.ids)
    ? obj.ids.filter((x): x is string => typeof x === 'string' && ALL_WALLPAPERS.some(w => w.id === x))
    : []
  return { enabled: Boolean(obj.enabled), daily: obj.daily !== false, ids }
}

/** 按配置解析当前应显示的图库壁纸；未启用或无有效选择时返回 null。 */
export function resolveGalleryWallpaper(config: GalleryWallpaperConfig, day: string): ResolvedWallpaper | null {
  if (!config.enabled || config.ids.length === 0) return null
  const pool = config.ids
    .map(id => ALL_WALLPAPERS.find(w => w.id === id))
    .filter((w): w is BuiltInWallpaper => Boolean(w))
  if (pool.length === 0) return null
  let item = pool[0]!
  if (config.daily && pool.length > 1) {
    const ordinal = Math.floor(Date.parse(day + 'T00:00:00Z') / 86_400_000)
    const index = Number.isFinite(ordinal) ? ((ordinal % pool.length) + pool.length) % pool.length : 0
    item = pool[index]!
  }
  return { url: item.url, thumbnail: item.thumbnail, name: item.name, builtin: true, daily: config.daily, mode: 'gallery' }
}

/** 默认内置的在线随机壁纸源（与后台首次初始化时写入的值一致；后台修改后以服务端为准）。 */
export const FALLBACK_DYNAMIC_WALLPAPER_SOURCES: DynamicWallpaperSource[] = [
  { id: 'scenery', name: '随机风景', description: 'imgapi.cn · 随机风景摄影', url: 'https://imgapi.cn/api.php?zd=zhutu&fl=fengjing' },
  { id: 'all', name: '随机综合', description: 'imgapi.cn · 随机高清图片', url: 'https://imgapi.cn/api.php?zd=zhutu&fl=suiji' },
  { id: 'anime-loliapi', name: '二次元', description: 'loliapi.com · 随机动漫壁纸', url: 'https://www.loliapi.com/acg/pc' },
  { id: 'anime-mwm', name: '动漫壁纸', description: 'mwm.moe · 随机动漫壁纸', url: 'https://t.mwm.moe/pc' },
  { id: 'anime-dmoe', name: '动漫图集', description: 'dmoe.cc · 随机动漫图片', url: 'https://www.dmoe.cc/random.php' },
]

const TOKEN_PREFIX = 'builtin-wallpaper:'

const SOURCES_CACHE_KEY = 'sf.wallpaper.sources.v1'
const SOURCES_TTL_MS = 60_000

/** 上次成功从后台拉到的图源目录：按设备缓存，断网时仍按后台设置显示。 */
function readCachedDynamicSources(): DynamicWallpaperSource[] {
  try {
    if (typeof localStorage === 'undefined') return []
    return sanitizeDynamicSources(JSON.parse(localStorage.getItem(SOURCES_CACHE_KEY) ?? 'null'))
  } catch {
    return []
  }
}

function writeCachedDynamicSources(list: DynamicWallpaperSource[]): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(SOURCES_CACHE_KEY, JSON.stringify(list))
  } catch {
    // 隐私模式/存储写满：忽略，下一次打开再试
  }
}

const cachedDynamicSources = readCachedDynamicSources()
let dynamicSources: DynamicWallpaperSource[] = cachedDynamicSources.length ? cachedDynamicSources : FALLBACK_DYNAMIC_WALLPAPER_SOURCES
let loadPromise: Promise<DynamicWallpaperSource[]> | null = null
let lastLoadedAt = 0

/** 当前生效的在线随机图源（后台可控；未拉到前用内置默认值保证旧 token 仍可用）。 */
export function dynamicWallpaperSources(): DynamicWallpaperSource[] {
  return dynamicSources
}

function sanitizeDynamicSources(raw: unknown): DynamicWallpaperSource[] {
  if (!Array.isArray(raw)) return []
  const list: DynamicWallpaperSource[] = []
  const seen = new Set<string>()
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const obj = entry as Record<string, unknown>
    const id = typeof obj.id === 'string' ? obj.id.trim() : ''
    const name = typeof obj.name === 'string' ? obj.name.trim() : ''
    const url = typeof obj.url === 'string' ? obj.url.trim() : ''
    if (!id || !name || !url || seen.has(id) || !/^https?:\/\//i.test(url)) continue
    seen.add(id)
    list.push({ id, name, description: typeof obj.description === 'string' ? obj.description.trim() : '', url })
  }
  return list
}

/**
 * 拉取后台维护的在线随机图源目录；失败时静默保留上次缓存或内置默认值。
 * 结果写入模块级变量，resolveWallpaperSource 会立即使用新值。
 */
export async function ensureWallpaperSources(force = false): Promise<DynamicWallpaperSource[]> {
  if (!force && loadPromise) return loadPromise
  if (!force && lastLoadedAt && Date.now() - lastLoadedAt < SOURCES_TTL_MS) return dynamicSources
  loadPromise = (async () => {
    try {
      const res = await fetch(apiBase + '/public/wallpaper-sources', { signal: AbortSignal.timeout(8000) })
      if (!res.ok) return dynamicSources
      const body = (await res.json()) as { data?: { items?: unknown } }
      // 后台返回空列表（全部停用）也要如实呈现，不能继续展示内置默认值
      if (!Array.isArray(body?.data?.items)) return dynamicSources
      dynamicSources = sanitizeDynamicSources(body.data.items)
      lastLoadedAt = Date.now()
      writeCachedDynamicSources(dynamicSources)
    } catch {
      // 断网/本地模式：继续用上次缓存的图源
    }
    return dynamicSources
  })()
  return loadPromise
}

export function onlineWallpaperSource(id: string): DynamicWallpaperSource | undefined {
  return dynamicSources.find(source => source.id === id)
}

/** 在线随机壁纸 token：builtin-wallpaper:online:<sourceId>[:<seed>]。无 seed 时按天固定，避免同一天反复刷新。 */
export function onlineWallpaperToken(id: string, seed = ''): string {
  return TOKEN_PREFIX + 'online:' + id + (seed ? ':' + seed : '')
}

function onlineWallpaperUrl(source: DynamicWallpaperSource, seed: string): string {
  return source.url + (source.url.includes('?') ? '&' : '?') + '_sfr=' + encodeURIComponent(seed)
}

export function isBuiltInWallpaper(source: string): boolean {
  return source.startsWith(TOKEN_PREFIX)
}

export function wallpaperToken(id: string, seed = ''): string {
  return TOKEN_PREFIX + id + (seed ? ':' + seed : '')
}

export function localWallpaperDate(date: Date): string {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
}

export function randomWallpaperToken(current: string): string {
  const choices = BUILT_IN_WALLPAPERS.filter(item => wallpaperToken('random', item.id) !== current && wallpaperToken('fixed', item.id) !== current)
  return wallpaperToken('random', choices[Math.floor(Math.random() * choices.length)]!.id)
}

function dailyPool(id: string): BuiltInWallpaper[] {
  if (id === 'daily-forest') return BUILT_IN_WALLPAPERS.filter(item => item.category === '森林')
  if (id === 'daily-mountain') return BUILT_IN_WALLPAPERS.filter(item => item.category === '山岳')
  if (id === 'daily-coast') return BUILT_IN_WALLPAPERS.filter(item => item.category === '海岸')
  return BUILT_IN_WALLPAPERS
}

export interface ResolvedWallpaper {
  url: string
  name: string
  builtin: boolean
  daily: boolean
  thumbnail?: string
  mode?: string
}

/** Resolve built-in settings tokens to an actual URL. Daily sources are stable for each local calendar day. */
export function resolveWallpaperSource(source: string, day: string): ResolvedWallpaper {
  if (!isBuiltInWallpaper(source)) return { url: source, name: '自定义图片', builtin: false, daily: false }
  const parts = source.slice(TOKEN_PREFIX.length).split(':')
  const [id, photoId] = parts
  if (id === 'fixed' || id === 'random') {
    const item = BUILT_IN_WALLPAPERS.find(wallpaper => wallpaper.id === photoId)
    if (item) return { url: item.url, thumbnail: item.thumbnail, name: item.name, builtin: true, daily: false, mode: id }
  }
  if (id === 'online') {
    const online = onlineWallpaperSource(photoId ?? '')
    if (online) {
      const seed = parts[2] || day
      return { url: onlineWallpaperUrl(online, seed), name: online.name, builtin: true, daily: !parts[2], mode: 'online' }
    }
    return { url: '', name: '壁纸图源不可用', builtin: true, daily: false }
  }
  // 兼容旧版保存的「每日风景 / 每日森林」等 token，继续走内置壁纸轮换。
  if (id && (id === 'daily' || id.startsWith('daily-'))) {
    const pool = dailyPool(id)
    // Parse the local calendar day as UTC to count days across daylight-saving changes.
    const ordinal = Math.floor(Date.parse(day + 'T00:00:00Z') / 86_400_000)
    const index = Number.isFinite(ordinal) ? ((ordinal % pool.length) + pool.length) % pool.length : 0
    const item = pool[index]!
    return { url: item.url, thumbnail: item.thumbnail, name: item.name, builtin: true, daily: true, mode: id }
  }
  return { url: '', name: '壁纸图源不可用', builtin: true, daily: false }
}
