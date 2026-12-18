import { createApp, h, type Component } from 'vue'
import { LIQUID_RENDERER_KEY } from '@/lib/liquidGlassSettings'
import { createPinia } from 'pinia'
import { VApp } from 'vuetify/components'
import vuetify from '@/plugins/vuetify'
import { initDesktopScale } from '@/lib/uiScale'
import { initDeviceMode } from '@/lib/deviceMode'
import { initGlowPointer } from '@/lib/glowPointer'
import { setUnauthorizedHandler, startApiBaseWatchdog } from '@/lib/api'
import { ROUTES } from '@/lib/nav'
import { applyStoredTheme } from '@/lib/theme'
import { applyStoredCardTheme, CARD_THEME_KEY } from '@/lib/cardTheme'
import { hydrateLocalSettings, reloadLocalSettings, writeLocalSetting } from '@/lib/localSettings'
import { APP_VERSION_CODE } from '@starflame/shared'
import VersionBadge from '@/components/VersionBadge.vue'
import UpdateNoticeDialog from '@/components/UpdateNoticeDialog.vue'
import UpdateProgressDialog from '@/components/UpdateProgressDialog.vue'
import ToolPopupPage from '@/pages/ToolPopupPage.vue'
import ExamBoardHost from '@/components/ExamBoardHost.vue'
import DesktopTitleBar from '@/components/DesktopTitleBar.vue'
import { initDataSource } from '@/lib/dataSource'
import { initDesktopFloating } from '@/lib/desktopFloating'
import { initSilentUpdatePreference } from '@/lib/updatePreference'
import { initNoticePositionSync } from '@/lib/noticeDisplay'
import { loadReleaseNotes } from '@/lib/changelogStore'
import { installDiagnostics } from '@/lib/diagnostics'
import { initOffline } from '@/lib/offline'
import { startPresence } from '@/lib/presence'
import { connectRealtime } from '@/lib/realtime'
import { startDeviceCommands } from '@/lib/deviceCommands'
import '@/styles/mdi-subset.css'
import '@/styles/main.scss'

initDesktopScale()
// 设备模式检测要在缩放之后：它用「未缩放逻辑宽度」判断手机/桌面
initDeviceMode()
// 首页卡片的「光感」跟随指针：document 级委托，所有 .glow-track 卡片共用一套坐标
initGlowPointer()

/**
 * 白屏兜底：脚本报错或组件挂载抛异常时，#app 会留空，用户只看到一片空白。
 * 这里监听首屏错误并渲染一张「重新加载」卡片，同时避免错误被静默吞掉。
 */
function installBootErrorGuard(): void {
  const renderFallback = (detail: string): void => {
    const host = document.getElementById('app')
    if (!host || host.childElementCount > 0) return
    host.innerHTML =
      '<div style="min-height:100vh;display:flex;flex-direction:column;align-items:center;' +
      'justify-content:center;gap:16px;padding:24px;text-align:center;' +
      'font-family:\'Microsoft YaHei\',\'PingFang SC\',system-ui,sans-serif;color:#F7F6F4;background:#16130F">' +
      '<div style="font-size:20px;font-weight:700;letter-spacing:.04em">页面加载出错</div>' +
      '<div style="max-width:520px;font-size:13px;line-height:1.8;color:#B8AFA6">' +
      detail.replace(/</g, '&lt;') +
      '</div>' +
      '<button onclick="location.reload()" style="padding:10px 26px;border-radius:999px;border:0;cursor:pointer;' +
      'background:linear-gradient(135deg,#E2683C,#F0A44B);color:#16130F;font-weight:700;font-size:14px">' +
      '重新加载</button></div>'
  }

  window.addEventListener('error', (event) => {
    const message = event.error instanceof Error ? event.error.message : String(event.message || '')
    if (message) renderFallback(message)
  })
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason
    renderFallback(reason instanceof Error ? reason.message : String(reason || ''))
  })
}

/**
 * 液态玻璃参数改版迁移。
 *
 * 折射贴图的算法和默认值又换回 vue-bits 原版 GlassSurface 那一套
 * （-90 / edgeBend 那组参数 → -180 / refractBlur 那组）。
 * 随后默认值按「亮色去泛白、暗色不发灰」重调过两版：
 *   · 亮色：霜层/高光/描边压到一半左右；
 *   · 暗色：霜层更薄、描边更亮，边缘厚度与内晕改用白色高光；
 * 之后又把暗色卡片的底色从近黑抬到暖灰、高光/描边/厚度各提一档（「稍微亮一点」）。
 * 最近一次把折射调细：折射强度 -220 → -70、折射带宽度 0.09 → 0.05、绿/蓝通道偏移 10/20 → 2/5。
 * 老设备本机存着按上一套数值调出来的 liquid.* 值，套到新数值上观感是错的，
 * 所以这里做一次性清理：清掉残留的 liquid.* 设置，让新的默认值生效。
 * 用版本号标记，只清一次。
 */
const LIQUID_DEFAULTS_VERSION = '7'
function migrateLiquidGlassDefaults(): void {
  const key = 'sf.liquidDefaults.v'
  try {
    if (localStorage.getItem(key) === LIQUID_DEFAULTS_VERSION) return
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const name = localStorage.key(i)
      if (!name || !name.startsWith('sf.setting.liquid.')) continue
      // 渲染方式（liquid.renderer）不是数值参数，用户选过就该保留，别被这次清理带走
      if (name === 'sf.setting.' + LIQUID_RENDERER_KEY) continue
      localStorage.removeItem(name)
    }
    localStorage.setItem(key, LIQUID_DEFAULTS_VERSION)
    // localSettings 在模块加载时就快照过一份，清完要让响应式值重新读一次
    reloadLocalSettings()
  } catch {
    // 隐私模式拿不到 localStorage：直接用默认值即可
  }
}

/**
 * 历史迁移：1.2.2 把默认材质改回「磨砂玻璃」。
 *
 * 当时液态玻璃是「每卡一个 WebGL 画布」的实现，低配一体机上卡顿明显，
 * 所以该版本首次启动时一次性把本机 theme.card 写回 glass。
 * 现在折射层已经换回 vue-bits 的 GlassSurface（逐卡 SVG 位移滤镜），
 * 这条迁移保留下来只为兼容还停在 1014 及更早版本、之后才升级的设备：
 * 已经跑过的设备有标记，不会再动用户的选择。
 */
const CARD_THEME_GLASS_VERSION = 1015
const CARD_THEME_GLASS_MARK = 'sf.cardThemeGlass.v'
function migrateCardThemeToGlass(): void {
  try {
    if (Number(localStorage.getItem(CARD_THEME_GLASS_MARK) || 0) >= CARD_THEME_GLASS_VERSION) return
    // 版本号尚未到该版本时先不动，等发版后首次启动再执行
    if (APP_VERSION_CODE < CARD_THEME_GLASS_VERSION) return
    writeLocalSetting(CARD_THEME_KEY, 'glass')
    localStorage.setItem(CARD_THEME_GLASS_MARK, String(CARD_THEME_GLASS_VERSION))
  } catch {
    // 隐私模式拿不到 localStorage：保持原选择即可
  }
}

type FloatingToolKind = 'random' | 'homework' | 'timer' | 'stopwatch'

/** 悬浮球工具窗参数：index.html?floatingTool=random|homework|timer|stopwatch(&subjectId=...) */
function readFloatingTool(): { kind: FloatingToolKind; subjectId?: string } | null {
  try {
    const params = new URLSearchParams(window.location.search)
    const kind = params.get('floatingTool')
    if (kind === 'random' || kind === 'homework' || kind === 'timer' || kind === 'stopwatch') {
      return { kind, subjectId: params.get('subjectId') || undefined }
    }
  } catch {
    // 取不到参数时按普通页面挂载
  }
  return null
}

export function mountPage(PageComponent: Component, options?: { public?: boolean; versionBadge?: boolean; ownTitleBar?: boolean }): void {
  // 桌面端悬浮球打开的独立工具窗：同一个 index.html，只挂一个对话框
  const floatingTool = readFloatingTool()
  // 看板 / 设置页的原有顶栏本身充当桌面标题栏（内置窗口操作按钮），不再叠一条新标题栏
  const ownTitleBar = !floatingTool && options?.ownTitleBar === true
  const app = createApp({
    // 版本号徽标只在首页显示（首页入口传 versionBadge: true），其他页面不再挂它
    // UpdateNoticeDialog 只在桌面端且刚被自动更新过时弹一次
    render: () =>
      h(VApp, null, {
        default: () => [
          // 桌面端统一的自定义标题栏（网页端不渲染）
          ...(!ownTitleBar ? [h(DesktopTitleBar)] : []),
          floatingTool
            ? h(ToolPopupPage as unknown as Component, {
                kind: floatingTool.kind,
                subjectId: floatingTool.subjectId,
              })
            : h(PageComponent),
          ...(!floatingTool && options?.versionBadge ? [h(VersionBadge)] : []),
          // 考试看板联动：任何页面都挂着，开考前到点自动打开看板、考试中收一言
          ...(!floatingTool ? [h(ExamBoardHost)] : []),
          h(UpdateNoticeDialog),
          h(UpdateProgressDialog),
        ],
      }),
  })
  app.use(createPinia())
  app.use(vuetify)

  // 令牌失效时跳到绑定页（多页面下不再用 hash 路由）
  setUnauthorizedHandler(() => {
    const localMode = localStorage.getItem('sf.datasource.mode') === 'local'
    localStorage.removeItem('sf.deviceToken')
    // 本地模式本来就没有登录：某个接口 401 不应该把用户踢回欢迎页
    if (localMode) return
    const current = window.location.pathname
    if (current !== ROUTES.welcome && current !== ROUTES.bind) {
      window.location.href = ROUTES.welcome
    }
  })

  // 非公开页面：无设备令牌时先进入欢迎页，由用户选择绑定或恢复
  // 手动本地模式（免登录）直接放行：即使本机还没有任何缓存，也能先生成空白看板使用
  const localReady = localStorage.getItem('sf.datasource.mode') === 'local'
  if (!options?.public && !localStorage.getItem('sf.deviceToken') && !localReady) {
    window.location.replace(ROUTES.welcome)
    return
  }

  installBootErrorGuard()

  // 主接口域名连不上时自动降级到备用域名，恢复后自动切回（见 lib/api.ts）
  // 手动本地模式整页不连服务器，探测本身没有意义，还会在控制台刷失败请求
  if (!localReady) {
    try {
      startApiBaseWatchdog()
    } catch (err) {
      console.error('[boot] 接口域名探测启动失败：', err)
    }
  }

  // 桌面端：把「静默自动更新」的选择同步给主进程（网页端为空操作）
  try {
    initSilentUpdatePreference()
  } catch (err) {
    console.error('[boot] 同步静默更新开关失败：', err)
  }

  // 桌面端：把「通知悬浮窗位置」同步给主进程，更新悬浮窗跟随同一角落
  try {
    initNoticePositionSync()
  } catch (err) {
    console.error('[boot] 同步通知悬浮窗位置失败：', err)
  }

  // 挂载前先套用上次的主题与卡片材质，避免闪一帧默认色
  migrateLiquidGlassDefaults()
  migrateCardThemeToGlass()
  applyStoredTheme()
  applyStoredCardTheme()
  // 背景图存在 IndexedDB（体积超过 localStorage 配额），异步补读，读到后响应式自动生效
  void hydrateLocalSettings()
  // 数据源与离线模块失败不能连累整页：任何一个抛异常都会让 #app 保持空白
  try {
    initDataSource()
  } catch (err) {
    console.error('[boot] 数据源初始化失败：', err)
  }
  try {
    // 非公开页面启用断网自动切换到本地缓存
    if (!options?.public) initOffline()
  } catch (err) {
    console.error('[boot] 离线模块初始化失败：', err)
  }

  // 更新日志的后台覆盖层：异步拉取，拉不到就用 bundle 里的默认内容
  void loadReleaseNotes()

  // 反馈用的诊断日志：只记在内存里，用户勾选后才随反馈提交，见 lib/diagnostics.ts
  try {
    installDiagnostics()
  } catch (err) {
    console.error('[boot] 诊断日志初始化失败：', err)
  }

  app.mount('#app')

  // 工具窗只服务一次操作：不接悬浮球动作，也不重复建立心跳 / 实时连接
  if (floatingTool) return

  // 桌面端常驻悬浮球：推送开关配置并接住它发来的菜单动作
  try {
    initDesktopFloating()
  } catch (err) {
    console.error('[boot] 桌面悬浮球初始化失败：', err)
  }

  // 全站常驻心跳：后台的「在线」判据是最近 3 分钟内有活动，
  // 只靠看板页挂载时发一次会让休眠/切网/重连后的设备长期显示离线
  if (!options?.public) {
    try {
      startPresence()
    } catch (err) {
      console.error('[boot] 心跳启动失败：', err)
    }
    // 后台远程指令（如卸载）走实时连接下发，任何页面都要能收到：
    // 之前只有看板页建立连接，停在设置页/花名册时就收不到指令
    try {
      startDeviceCommands()
      connectRealtime()
    } catch (err) {
      console.error('[boot] 实时连接启动失败：', err)
    }
  }
}
