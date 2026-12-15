import { computed, ref, type ComputedRef, type Ref } from 'vue'
import { getDataExternal } from './api'
import { desktopBridge } from './platform/desktop'
import {
  DEFAULT_WEATHER_LOCATION,
  WEATHER_LOCATION_EVENT,
  clearWeatherLocation,
  readWeatherLocation,
  writeWeatherLocation,
  type WeatherLocation,
} from './weatherLocation'

/** 地区来源：手动保存 / 浏览器定位 / 兜底默认 */
export type WeatherLocationSource = 'saved' | 'geo' | 'default'

const LOCATION_TIMEOUT_MS = 10_000

interface UseWeatherLocation {
  /** 当前使用的地区（默认北京） */
  location: Ref<WeatherLocation>
  /** 当前地区的来源 */
  source: Ref<WeatherLocationSource>
  /** 定位中 */
  locating: Ref<boolean>
  /** 权限被拒绝（可在设置页提示用户去浏览器设置里恢复） */
  denied: Ref<boolean>
  /** 定位失败 / 使用默认地区时的提示文案；成功时为 '' */
  hint: ComputedRef<string>
  /** 按优先级解析地区：本地保存 → 浏览器定位 → 默认 */
  resolve: () => Promise<WeatherLocation>
  /** 保存用户选择的地区，并通知看板刷新 */
  setLocation: (next: WeatherLocation) => void
  /** 重新读取 localStorage 里的地区（跨页面/跨窗口/冻结页恢复后用），没有保存过返回 null */
  refreshFromStorage: () => WeatherLocation | null
  /** 清除保存的地址并重新自动定位（设置页「恢复自动定位」） */
  resetToAuto: () => Promise<WeatherLocation>
}

/**
 * 天气地区的唯一数据源：
 * ① localStorage 里有合法配置就直接用（手动选择优先，不再打扰定位）；
 * ② 没有则自动定位：Web 端用浏览器定位换经纬度，再由后端 /weather/lookup-by-coords 换回和风城市 ID；
 *    桌面端（Electron）没有可用的浏览器定位服务，改用后端 /weather/lookup-by-ip 按网络来源 IP 反查；
 * ③ 定位被拒绝 / 超时 / 页面不是 HTTPS 时，回退默认城市并给出可读提示。
 */
export function useWeatherLocation(): UseWeatherLocation {
  const location = ref<WeatherLocation>(DEFAULT_WEATHER_LOCATION)
  const source = ref<WeatherLocationSource>('default')
  const locating = ref(false)
  const denied = ref(false)
  const hintText = ref('')

  const hint = computed(() => hintText.value)

  /** 把「已保存的地区」落到当前实例：来源标记、提示文案一起对齐 */
  function applySaved(saved: WeatherLocation): WeatherLocation {
    location.value = saved
    source.value = saved.auto ? 'geo' : 'saved'
    denied.value = false
    hintText.value = ''
    return saved
  }

  function fallback(message: string): WeatherLocation {
    // 定位失败的这几秒里用户可能已经在设置页手动选了地区，不能把标签翻回默认
    const picked = readWeatherLocation()
    if (picked) return applySaved(picked)
    location.value = DEFAULT_WEATHER_LOCATION
    source.value = 'default'
    hintText.value = message
    return DEFAULT_WEATHER_LOCATION
  }

  /** 定位结果落地：定位期间用户若已手动选过地区，以用户选择为准 */
  function acceptFound(found: WeatherLocation): WeatherLocation {
    const picked = readWeatherLocation()
    if (picked) return applySaved(picked)
    const auto: WeatherLocation = { ...found, auto: true }
    writeWeatherLocation(auto)
    location.value = auto
    source.value = 'geo'
    denied.value = false
    hintText.value = ''
    return auto
  }

  async function locate(): Promise<WeatherLocation> {
    locating.value = true
    hintText.value = ''
    try {
      // 桌面端：Chromium 定位服务在 Electron 内置页里不可用（无系统定位通道，调用必超时），
      // 跳过浏览器定位，直接让后端按出口 IP 反查城市
      if (desktopBridge) {
        try {
          const found = await getDataExternal<WeatherLocation>('/weather/lookup-by-ip')
          if (!found || !/^\d{5,10}$/.test(found.id)) {
            return fallback('未能获取定位，已为您展示默认地区。')
          }
          return acceptFound(found)
        } catch {
          return fallback('未能获取定位，已为您展示默认地区。')
        }
      }

      if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
        return fallback('当前设备不支持定位，已为您展示默认地区。')
      }
      // 浏览器只在安全上下文（HTTPS 或 localhost）里允许定位
      if (typeof window !== 'undefined' && window.isSecureContext === false) {
        return fallback('当前页面不是 HTTPS，浏览器不允许定位，已为您展示默认地区。')
      }

      const position = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: false,
          timeout: LOCATION_TIMEOUT_MS,
          maximumAge: 5 * 60 * 1000,
        })
      })

      const found = await getDataExternal<WeatherLocation>('/weather/lookup-by-coords', {
        lon: Number(position.coords.longitude.toFixed(4)),
        lat: Number(position.coords.latitude.toFixed(4)),
      })
      if (!found || !/^\d{5,10}$/.test(found.id)) {
        return fallback('未能获取定位，已为您展示默认地区。')
      }

      return acceptFound(found)
    } catch (error) {
      // GeolocationPositionError.code === 1 表示用户拒绝授权
      const code = (error as { code?: number })?.code
      denied.value = code === 1
      if (code === 1) return fallback('定位权限被拒绝，已为您展示默认地区。可在浏览器地址栏允许定位，或手动选择地区。')
      if (code === 3) return fallback('定位超时，已为您展示默认地区。可手动选择地区。')
      return fallback('未能获取定位，已为您展示默认地区。')
    } finally {
      locating.value = false
    }
  }

  async function resolve(): Promise<WeatherLocation> {
    const saved = readWeatherLocation()
    if (saved) return applySaved(saved)
    return locate()
  }

  function setLocation(next: WeatherLocation): void {
    // 手动选择不带 auto 标记，来源标签与下次启动读回来的标签保持一致
    const manual: WeatherLocation = { id: next.id, name: next.name, adm1: next.adm1, adm2: next.adm2 }
    writeWeatherLocation(manual)
    location.value = manual
    source.value = 'saved'
    denied.value = false
    hintText.value = ''
    try {
      window.dispatchEvent(new Event(WEATHER_LOCATION_EVENT))
    } catch {
      // 非浏览器环境（测试）忽略
    }
  }

  /**
   * 重新读取本地保存的地区并同步到当前实例。
   * 跨页面跳转、其它窗口改地区、页面从往返缓存恢复时自定义事件不会送达，
   * 但 localStorage 已经是新值；返回 null 表示当前没有保存过地区。
   */
  function refreshFromStorage(): WeatherLocation | null {
    const saved = readWeatherLocation()
    if (!saved) return null
    if (saved.id === location.value.id) {
      // id 没变也补一下来源标记，避免「明明保存过却显示默认地区」
      source.value = saved.auto ? 'geo' : 'saved'
      return saved
    }
    return applySaved(saved)
  }

  async function resetToAuto(): Promise<WeatherLocation> {
    clearWeatherLocation()
    source.value = 'default'
    denied.value = false
    try {
      window.dispatchEvent(new Event(WEATHER_LOCATION_EVENT))
    } catch {
      // 同上
    }
    const next = await locate()
    // 自动定位成功后写回的是新地区，再通知一次，别让其它组件停在旧城市
    try {
      window.dispatchEvent(new Event(WEATHER_LOCATION_EVENT))
    } catch {
      // 同上
    }
    return next
  }

  return { location, source, locating, denied, hint, resolve, setLocation, refreshFromStorage, resetToAuto }
}
