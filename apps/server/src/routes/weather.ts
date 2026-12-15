import { Router, type Request, type Response } from 'express'
import { ERROR_CODE } from '@starflame/shared'
import { ok } from '../lib/http.js'
import { rateLimit } from '../middleware/rateLimit.js'
import { getAirNow, getDailyForecast, getHourlyForecast, getNowWeather } from '../services/weather.js'
import { lookupCityByCoords, lookupCityByIp, searchCities } from '../services/weatherGeo.js'

const router = Router()

/** 和风天气默认城市：北京 */
const DEFAULT_LOCATION = '101010100'
/**
 * 限流只用来挡恶意刷量：真正决定上游消耗的是 getNowWeather 等函数里的
 * 「同一地区 60 分钟只打一次和风」缓存，响应基本都命中服务端缓存。
 * 而一个班级/学校往往几十台设备共用一个出口 IP，看板上的天气胶囊、实时天气卡、
 * 多日天气卡又会各取一次数据，阈值太低会互相挤占，表现为「部分天气数据获取失败」。
 */
const weatherLimiter = rateLimit({ name: 'weather.now', windowMs: 60_000, max: 120 })
/** 定位反查与城市搜索都是低频操作，但同样是按次计费，单独限流 */
const lookupLimiter = rateLimit({ name: 'weather.lookup', windowMs: 60_000, max: 30 })
const searchLimiter = rateLimit({ name: 'weather.search', windowMs: 60_000, max: 30 })
/** 多日/逐小时/空气质量：看板卡片各取所需，但同样按次计费，分开限流 */
const forecastLimiter = rateLimit({ name: 'weather.forecast', windowMs: 60_000, max: 60 })
const hourlyLimiter = rateLimit({ name: 'weather.hourly', windowMs: 60_000, max: 60 })
const airLimiter = rateLimit({ name: 'weather.air', windowMs: 60_000, max: 60 })

function parseLocation(raw: unknown): string | null {
  const value = typeof raw === 'string' ? raw.trim() : ''
  const location = value || DEFAULT_LOCATION
  return /^\d{5,10}$/.test(location) ? location : null
}

/**
 * 手动刷新（fresh=1）时要求浏览器别用本地 HTTP 缓存，一定问一次服务器；
 * 服务端仍受「同一地区 60 分钟只打一次上游」的限制，命中服务器缓存就立即返回。
 */
function setWeatherCache(req: Request, res: Response, result: { cached: boolean; stale: boolean }, maxAge: number): void {
  res.setHeader('X-Cache', result.stale ? 'STALE' : result.cached ? 'HIT' : 'MISS')
  res.setHeader('Cache-Control', req.query.fresh === '1' ? 'no-store' : 'public, max-age=' + maxAge)
}

router.get('/now', weatherLimiter, async (req, res) => {
  const location = parseLocation(req.query.location)
  if (!location) {
    res.status(400).json({ code: ERROR_CODE.BAD_REQUEST, message: 'location 需为和风天气城市 ID（数字）', data: null })
    return
  }

  try {
    const result = await getNowWeather(location)
    // 便于验收「第二次是否真的走缓存」；同时告诉浏览器 5 分钟内可复用
    setWeatherCache(req, res, result, 300)
    ok(res, result.data)
  } catch {
    res.status(502).json({ code: 50200, message: '天气获取失败，请稍后再试', data: null })
  }
})

/**
 * 多日预报：默认返回 4 天（今天 + 往后三天）。
 * 卡片上半部分用第 0 天，下面列后面三天。
 */
router.get('/forecast', forecastLimiter, async (req, res) => {
  const location = parseLocation(req.query.location)
  if (!location) {
    res.status(400).json({ code: ERROR_CODE.BAD_REQUEST, message: 'location 需为和风天气城市 ID（数字）', data: null })
    return
  }
  const days = Math.min(7, Math.max(1, Math.trunc(Number(req.query.days ?? 4)) || 4))

  try {
    const result = await getDailyForecast(location, days)
    setWeatherCache(req, res, result, 1800)
    ok(res, result.data)
  } catch {
    res.status(502).json({ code: 50200, message: '天气预报获取失败，请稍后再试', data: null })
  }
})

/** 逐小时预报：默认返回未来 5 小时，供实时天气卡下半部分使用 */
router.get('/hourly', hourlyLimiter, async (req, res) => {
  const location = parseLocation(req.query.location)
  if (!location) {
    res.status(400).json({ code: ERROR_CODE.BAD_REQUEST, message: 'location 需为和风天气城市 ID（数字）', data: null })
    return
  }
  const hours = Math.min(24, Math.max(1, Math.trunc(Number(req.query.hours ?? 5)) || 5))

  try {
    const result = await getHourlyForecast(location, hours)
    setWeatherCache(req, res, result, 1800)
    ok(res, result.data)
  } catch {
    res.status(502).json({ code: 50200, message: '逐小时预报获取失败，请稍后再试', data: null })
  }
})

/** 实时空气质量：AQI 数值 + 等级，两张天气卡都会用到 */
router.get('/air', airLimiter, async (req, res) => {
  const location = parseLocation(req.query.location)
  if (!location) {
    res.status(400).json({ code: ERROR_CODE.BAD_REQUEST, message: 'location 需为和风天气城市 ID（数字）', data: null })
    return
  }

  try {
    const result = await getAirNow(location)
    setWeatherCache(req, res, result, 1800)
    ok(res, result.data)
  } catch {
    res.status(502).json({ code: 50200, message: '空气质量获取失败，请稍后再试', data: null })
  }
})

/**
 * 经纬度 → 城市（和风 GeoAPI 代理）。
 * 浏览器定位只给经纬度，这里换回和风城市 ID（如 101280109），后续天气请求都用它。
 */
router.get('/lookup-by-coords', lookupLimiter, async (req, res) => {
  const lon = Number(typeof req.query.lon === 'string' ? req.query.lon : NaN)
  const lat = Number(typeof req.query.lat === 'string' ? req.query.lat : NaN)
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || lon < -180 || lon > 180 || lat < -90 || lat > 90) {
    res.status(400).json({ code: ERROR_CODE.BAD_REQUEST, message: 'lon/lat 需为合法经纬度', data: null })
    return
  }

  try {
    const city = await lookupCityByCoords(lon, lat)
    if (!city) {
      res.status(404).json({ code: 40400, message: '该坐标没有匹配的城市', data: null })
      return
    }
    res.setHeader('Cache-Control', 'private, max-age=86400')
    ok(res, city)
  } catch {
    res.status(502).json({ code: 50200, message: '定位解析失败，请稍后再试', data: null })
  }
})

/**
 * 来源 IP → 城市（和风 GeoAPI 代理），供桌面端自动定位使用。
 * Electron 内置窗口没有可用的浏览器定位服务（navigator.geolocation 必然超时），
 * 改为由服务端按请求来源 IP 反查；req.ip 在 trust proxy=1 下取的是
 * 代理追加的真实来源地址，客户端自己伪造的 X-Forwarded-For 前缀不会被采用。
 */
router.get('/lookup-by-ip', lookupLimiter, async (req, res) => {
  const raw = req.ip || req.socket.remoteAddress || ''
  try {
    const city = await lookupCityByIp(raw)
    if (!city) {
      res.status(404).json({ code: 40400, message: '未能根据网络位置匹配城市', data: null })
      return
    }
    res.setHeader('Cache-Control', 'private, max-age=3600')
    ok(res, city)
  } catch {
    res.status(502).json({ code: 50200, message: '定位解析失败，请稍后再试', data: null })
  }
})

/** 城市名搜索（「天河」→ 广东省 广州市 天河区），供设置页选择地区 */
router.get('/search-city', searchLimiter, async (req, res) => {
  const keyword = (typeof req.query.keyword === 'string' ? req.query.keyword : '').trim()
  if (!keyword || keyword.length > 40) {
    res.status(400).json({ code: ERROR_CODE.BAD_REQUEST, message: 'keyword 长度需在 1–40 之间', data: null })
    return
  }

  try {
    const list = await searchCities(keyword)
    res.setHeader('Cache-Control', 'public, max-age=600')
    ok(res, list)
  } catch {
    res.status(502).json({ code: 50200, message: '城市搜索失败，请稍后再试', data: null })
  }
})

export default router
