/** 用户选择的天气地区（与后端 /weather/lookup-by-coords、/weather/search-city 返回结构一致） */
export interface WeatherLocation {
  /** 和风城市 ID，如 101280109 */
  id: string
  /** 区/县名，如 天河 */
  name: string
  /** 一级行政区，如 广东省 */
  adm1: string
  /** 二级行政区，如 广州 */
  adm2: string
  /** 是否由自动定位得到（仅本机存储用来恢复「自动定位 / 手动选择」标签，不提交给后端） */
  auto?: boolean
}

/** localStorage 键：设置页保存后，看板天气与设置页共用同一份 */
export const WEATHER_LOCATION_KEY = 'weather_location_config'
/** 地区变更事件：看板上的天气胶囊监听后立即刷新，不用等下次挂载 */
export const WEATHER_LOCATION_EVENT = 'sf:weather-location-changed'

/** 兜底地区：北京（和风城市 ID 固定） */
export const DEFAULT_WEATHER_LOCATION: WeatherLocation = {
  id: '101010100',
  name: '北京市',
  adm1: '',
  adm2: '',
}

function clean(value: unknown, max = 40): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

/**
 * 读取本地保存的地区。
 * localStorage 可能被手动改过或残留脏数据，这里必须整体校验后再用，
 * 任何异常都当作「没有保存过」，交给自动定位流程处理。
 */
export function readWeatherLocation(): WeatherLocation | null {
  try {
    const raw = localStorage.getItem(WEATHER_LOCATION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<WeatherLocation> | null
    const id = clean(parsed?.id, 10)
    if (!parsed || typeof parsed !== 'object' || !/^\d{5,10}$/.test(id)) return null
    const location: WeatherLocation = {
      id,
      name: clean(parsed.name),
      adm1: clean(parsed.adm1),
      adm2: clean(parsed.adm2),
    }
    if (parsed.auto === true) location.auto = true
    return location
  } catch {
    return null
  }
}

export function writeWeatherLocation(location: WeatherLocation): void {
  try {
    localStorage.setItem(WEATHER_LOCATION_KEY, JSON.stringify(location))
  } catch {
    // 隐私模式 / 配额满：不阻断当前设置，只是下次打开需要重新定位
  }
}

export function clearWeatherLocation(): void {
  try {
    localStorage.removeItem(WEATHER_LOCATION_KEY)
  } catch {
    // 同上
  }
}

/**
 * 订阅「地区可能变了」：同页手动选择（自定义事件）、其它窗口/文档改写
 * localStorage（storage 事件）都会通知；从往返缓存恢复（pageshow）或页面
 * 重新可见时也补一次，因为页面被冻结期间的事件不会被派发。
 * 返回取消订阅函数。
 */
export function watchWeatherLocationChanges(handler: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined

  const onStorage = (event: StorageEvent): void => {
    // key 为 null 表示整份 localStorage 被清空
    if (event.key === null || event.key === WEATHER_LOCATION_KEY) handler()
  }
  const onPageShow = (event: PageTransitionEvent): void => {
    if (event.persisted) handler()
  }
  const onVisibility = (): void => {
    if (document.visibilityState === 'visible') handler()
  }

  window.addEventListener(WEATHER_LOCATION_EVENT, handler)
  window.addEventListener('storage', onStorage)
  window.addEventListener('pageshow', onPageShow)
  document.addEventListener('visibilitychange', onVisibility)
  return () => {
    window.removeEventListener(WEATHER_LOCATION_EVENT, handler)
    window.removeEventListener('storage', onStorage)
    window.removeEventListener('pageshow', onPageShow)
    document.removeEventListener('visibilitychange', onVisibility)
  }
}

/**
 * 展示用全名：「广东省 广州 天河」。
 * 和风对直辖市会返回 adm1=北京市、adm2=北京、name=东城这种层级，
 * 这里按行政区后缀归一化去重，避免出现「北京市 北京 东城」。
 */
export function locationLabel(location: WeatherLocation): string {
  const normalize = (value: string): string => value.replace(/[省市自治区特别行政区]+$/g, '')
  const parts: string[] = []
  for (const part of [location.adm1, location.adm2, location.name]) {
    const value = part.trim()
    if (!value) continue
    const key = normalize(value)
    if (!key) continue
    if (parts.some((prev) => normalize(prev) === key)) continue
    parts.push(value)
  }
  return parts.join(' ') || '默认地区'
}
