import { env } from '../env.js'
import { logger } from '../logger.js'
import { isIP } from 'node:net'

/** 对外暴露的城市（和风 GeoAPI 的子集） */
export interface CityLocation {
  id: string
  name: string
  adm1: string
  adm2: string
}

interface QweatherGeoPayload {
  code?: string
  location?: Array<Record<string, unknown>>
}

/**
 * GeoAPI 的基址：
 * - 免费开发套餐：https://geoapi.qweather.com/v2/city/lookup
 * - 商业/专属 API Host：把 GeoAPI 挂在 /geo 下，即 https://{host}/geo/v2/city/lookup
 * 允许用 QWEATHER_GEO_API_HOST 显式覆盖（写完整基址，不带 /v2/city/lookup）。
 */
function geoBase(): string {
  if (env.qweather.geoApiHost) return env.qweather.geoApiHost
  const host = env.qweather.apiHost
  if (/^https?:\/\/devapi\.qweather\.com$/.test(host)) return 'https://geoapi.qweather.com'
  if (/^https?:\/\/geoapi\.qweather\.com$/.test(host)) return host
  return host + '/geo'
}

const REQUEST_TIMEOUT_MS = 8000
/** 城市搜索结果变化很慢，10 分钟内同一关键词只打一次上游（和风按次计费） */
const SEARCH_TTL_MS = 10 * 60 * 1000
/** 经纬度 → 城市 ID 的映射基本不会变，缓存 24 小时，避免反复定位刷额度 */
const COORD_TTL_MS = 24 * 60 * 60 * 1000
/** 出口 IP → 城市：家庭宽带/校园网出口一般较固定，移动网络会换出口，缓存 6 小时 */
const IP_TTL_MS = 6 * 60 * 60 * 1000

const searchCache = new Map<string, { at: number; data: CityLocation[] }>()
const coordCache = new Map<string, { at: number; data: CityLocation | null }>()
const ipCache = new Map<string, { at: number; data: CityLocation | null }>()
/** 同一参数的并发请求合并成一次上游调用 */
const inflight = new Map<string, Promise<unknown>>()

function pick(source: Record<string, unknown>, key: string): string {
  const value = source[key]
  return typeof value === 'string' ? value : ''
}

function toCity(item: Record<string, unknown>): CityLocation | null {
  const id = pick(item, 'id')
  if (!/^\d{5,10}$/.test(id)) return null
  return {
    id,
    name: pick(item, 'name'),
    adm1: pick(item, 'adm1'),
    adm2: pick(item, 'adm2'),
  }
}

async function requestCity(params: Record<string, string>): Promise<CityLocation[]> {
  if (!env.qweather.apiKey) throw new Error('QWEATHER_API_KEY 未配置')

  const url = new URL(geoBase() + '/v2/city/lookup')
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)
  url.searchParams.set('key', env.qweather.apiKey)
  url.searchParams.set('number', '10')
  url.searchParams.set('lang', 'zh')

  const response = await fetch(url, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: { accept: 'application/json' },
  })
  if (!response.ok) throw new Error('上游 HTTP ' + response.status)

  const body = (await response.json()) as QweatherGeoPayload
  if (body.code !== '200' || !Array.isArray(body.location)) {
    throw new Error('上游返回 code=' + (body.code ?? 'unknown'))
  }
  return body.location.map(toCity).filter((item): item is CityLocation => item !== null)
}

function dedupe(list: CityLocation[]): CityLocation[] {
  const seen = new Set<string>()
  return list.filter((item) => (seen.has(item.id) ? false : (seen.add(item.id), true)))
}

/** 经纬度反查城市：取和风返回的第一个结果（最精确的行政区） */
export async function lookupCityByCoords(lon: number, lat: number): Promise<CityLocation | null> {
  const cacheKey = lon.toFixed(4) + ',' + lat.toFixed(4)
  const now = Date.now()
  const hit = coordCache.get(cacheKey)
  if (hit && now - hit.at < COORD_TTL_MS) return hit.data

  const running = inflight.get('coord:' + cacheKey) as Promise<CityLocation | null> | undefined
  if (running) return running

  const task = (async () => {
    try {
      const list = await requestCity({ location: lon.toFixed(4) + ',' + lat.toFixed(4) })
      const data = list[0] ?? null
      coordCache.set(cacheKey, { at: Date.now(), data })
      return data
    } catch (error) {
      // 定位反查失败不致命：调用方会回退默认城市；有旧缓存时优先用旧缓存
      logger.warn({ err: error, lon, lat }, '[weather] GeoAPI 经纬度反查失败')
      return hit?.data ?? null
    } finally {
      inflight.delete('coord:' + cacheKey)
    }
  })()

  inflight.set('coord:' + cacheKey, task)
  return task
}

/** 规整各种来源的 IP 写法（IPv4 映射、带端口、方括号）；不合法返回 null */
function normalizeIp(raw: string): string | null {
  let value = raw.trim()
  if (!value) return null
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(value)
  if (bracketed) value = bracketed[1]!
  const v4WithPort = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(value)
  if (v4WithPort) value = v4WithPort[1]!
  if (value.startsWith('::ffff:')) value = value.slice(7)
  return isIP(value) === 0 ? null : value
}

/** 只把公网地址交给上游；内网/回环/链路本地等直接判定无法定位 */
function isPublicIp(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number) as [number, number]
    if (a === 0 || a === 10 || a === 127) return false
    if (a === 169 && b === 254) return false
    if (a === 172 && b >= 16 && b <= 31) return false
    if (a === 192 && b === 168) return false
    if (a === 100 && b >= 64 && b <= 127) return false
    if (a >= 224) return false
    return true
  }
  // IPv6 只接受全球单播 2000::/3，其余（::1、fc/fd、fe80 等）视为内网
  return /^[23][0-9a-f]{3}:/i.test(ip)
}

/**
 * IP 反查城市：桌面端（Electron）没有可用的浏览器定位服务，
 * 由服务端拿请求来源 IP 走和风 GeoAPI 反查，结果与经纬度反查一致。
 */
export async function lookupCityByIp(rawIp: string): Promise<CityLocation | null> {
  const ip = normalizeIp(rawIp)
  if (!ip || !isPublicIp(ip)) return null

  const now = Date.now()
  const hit = ipCache.get(ip)
  if (hit && now - hit.at < IP_TTL_MS) return hit.data

  const running = inflight.get('ip:' + ip) as Promise<CityLocation | null> | undefined
  if (running) return running

  const task = (async () => {
    try {
      const list = await requestCity({ location: ip })
      const data = list[0] ?? null
      ipCache.set(ip, { at: Date.now(), data })
      return data
    } catch (error) {
      // 反查失败不致命：调用方会回退默认城市；有旧缓存时优先用旧缓存
      logger.warn({ err: error }, '[weather] GeoAPI IP 反查失败')
      return hit?.data ?? null
    } finally {
      inflight.delete('ip:' + ip)
    }
  })()

  inflight.set('ip:' + ip, task)
  return task
}

/** 按名称搜索城市（「天河」→ 广东省 广州市 天河区） */
export async function searchCities(keyword: string): Promise<CityLocation[]> {
  const cacheKey = keyword.trim().toLowerCase()
  const now = Date.now()
  const hit = searchCache.get(cacheKey)
  if (hit && now - hit.at < SEARCH_TTL_MS) return hit.data

  const running = inflight.get('search:' + cacheKey) as Promise<CityLocation[]> | undefined
  if (running) return running

  const task = (async () => {
    try {
      const list = dedupe(await requestCity({ location: keyword.trim() }))
      searchCache.set(cacheKey, { at: Date.now(), data: list })
      return list
    } catch (error) {
      logger.warn({ err: error, keyword }, '[weather] GeoAPI 城市搜索失败')
      return hit?.data ?? []
    } finally {
      inflight.delete('search:' + cacheKey)
    }
  })()

  inflight.set('search:' + cacheKey, task)
  return task
}
