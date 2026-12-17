import { spawn } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { chmod, copyFile, rename, statfs } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { app, powerMonitor } from 'electron'
import { autoUpdater, type UpdateInfo } from 'electron-updater'
import { APP_VERSION_CODE, CHANNEL } from './env'
import { getMainWindow } from './window'
import { resetUpdatePopupDismissal, showUpdatePopup } from './updatePopup'
import { readJson, writeJson } from './store'
import { setQuitting } from './appState'
import { updateFeedUrl } from './updateFeed'
import { downloadParallel, updateCachePath, warmUpUpdateUrl } from './updateDownloader'
import { speedTestMainChannels } from './updateChannels'
import {
  evaluateUpdateWindow,
  setUpdateScheduleChangeListener,
  setUpdateScheduleLogger,
} from './updateSchedule'

export type UpdateState =
  | 'idle'
  | 'disabled'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'installing'
  | 'error'

export interface UpdateStatus {
  state: UpdateState
  version?: string
  percent?: number
  message?: string
}

/** 更新偏好：静默自动下载是否开启（关闭后只提示、不自动下载/安装） */
const PREFS_FILE = 'update-prefs.json'

interface UpdatePrefs {
  silentAutoDownload: boolean
}

const DEFAULT_PREFS: UpdatePrefs = { silentAutoDownload: true }

let prefs: UpdatePrefs = { ...DEFAULT_PREFS }

export function readUpdatePrefs(): UpdatePrefs {
  const raw = readJson<Partial<UpdatePrefs>>(PREFS_FILE, {})
  return {
    silentAutoDownload: raw.silentAutoDownload !== false,
  }
}

export function isSilentAutoDownload(): boolean {
  return prefs.silentAutoDownload
}

/**
 * 设置静默自动下载。关闭时立刻停止后续的自动下载 / 自动安装：
 * 已经在下的一包不中断（半包没法用），只是不再自动开始新的下载。
 */
export function setSilentAutoDownload(enabled: boolean): UpdatePrefs {
  const next = { ...prefs, silentAutoDownload: enabled !== false }
  if (next.silentAutoDownload === prefs.silentAutoDownload) return prefs
  prefs = next
  writeJson(PREFS_FILE, prefs)
  log('info', prefs.silentAutoDownload ? '已开启静默自动更新' : '已关闭静默自动更新：发现新版本只提示，不自动下载')
  if (prefs.silentAutoDownload && status.state === 'available') {
    // 关闭期间积攒的版本，重新打开后立刻开始下载
    void checkForUpdatesThenDownload()
  }
  return prefs
}

async function checkForUpdatesThenDownload(): Promise<void> {
  maybeDownload(status.version)
}

/** 常驻轮询间隔：5 分钟一次，新版本上线后最多 5 分钟就能被教室机器发现 */
const CHECK_INTERVAL_MS = 5 * 60 * 1000
/** 检查/下载出错后的重试间隔 */
const RETRY_DELAY_MS = 60 * 1000
/** 连续失败超过这个次数就不再主动重试（等下一轮 5 分钟轮询），避免打爆接口 */
const MAX_RETRIES = 5
/** 下载完成后稍等一会再退出安装：给渲染进程落盘与 IPC 收尾的时间 */
const INSTALL_DELAY_MS = 2000
/** 下载进度超过这个时间没有变化就判定卡死，重新下载 */
const STALL_TIMEOUT_MS = 3 * 60 * 1000
/** quitAndInstall 之后进程仍未退出的兜底判定时间 */
const INSTALL_WATCHDOG_MS = 20 * 1000
/** 更新日志文件上限：超过就重建，避免常年累月无限增长 */
const LOG_MAX_BYTES = 512 * 1024
/**
 * 静默安装前要求安装分区至少还有这么多可用空间。
 *
 * NSIS 更新流程是「旧版本先被卸载 → 7z 解压到临时目录 → 复制回 $INSTDIR」，
 * 中间同时占用「安装包 + 解压结果」，实测一个 86MB 的包峰值要 2 倍以上空间。
 * 空间不足时复制阶段反复失败，旧版本已被删而新版本写不进去，
 * 用户看到的就是「更新之后应用消失了」。所以在退出前先拦住这种必然失败的安装。
 */
const MIN_FREE_BYTES = 700 * 1024 * 1024
/** 因磁盘空间不足跳过安装后，隔多久再试一次（只做 statfs，不重新下载） */
const SPACE_RETRY_MS = 15 * 60 * 1000

/**
 * Linux 只有 AppImage 能在应用内自更新（electron-updater 的 AppImageUpdater 依赖
 * $APPIMAGE 指向可写文件）。deb/rpm 由系统包管理器维护，应用内下载会要求提权、
 * 还会和 apt 状态打架，所以这类安装直接关闭应用内更新，只提示走包管理器。
 */
const APPIMAGE_PATH = process.env.APPIMAGE && process.env.APPIMAGE.length > 0 ? process.env.APPIMAGE : ''
const AUTO_UPDATE_SUPPORTED = process.platform !== 'linux' || APPIMAGE_PATH !== ''

/**
 * 单次「检查更新」的最长等待（毫秒）。
 *
 * electron-updater 的 HTTP 请求没有设置超时：当首选更新节点被防火墙丢弃 SYN（黑洞）时，
 * checkForUpdates() 会永久挂起，既不触发 error 事件也不 reject，checking 一直为 true；
 * 后续检查还会复用同一个挂起的 promise —— 表现就是「一个节点不可用时不自动切换」。
 */
const CHECK_TIMEOUT_MS = envMs('SF_UPDATE_CHECK_TIMEOUT_MS', 20_000)

let status: UpdateStatus = { state: 'idle' }

/**
 * 数字版本号检测（自 v1.2.1 起启用）。
 *
 * 背景：electron-updater 只比较 semver，`latest.yml` 里的 version 与已装版本相同时会直接判「无更新」
 * （见 AppUpdater.isUpdateAvailable：`semver.eq(latestVersion, currentVersion) => false`），
 * 所以「只换安装包、不改显示版本号」的覆盖发布会永远推不下去。
 * 现在打包脚本会往 `latest.yml` 里写自定义字段 `versionCode`（来自 APP_VERSION_CODE），
 * 这里优先按数字版本号比较；文件里没有这个字段（老服务端 / 手工改坏的清单）时退回原来的 semver 比较。
 * isUpdateAvailable 在 electron-updater 的类型声明里标了 private，但运行时是实例方法，可以直接覆盖，
 * 覆盖需要这个结构类型。
 */
interface UpdateAvailabilityChecker {
  isUpdateAvailable: (info: UpdateInfo) => Promise<boolean>
  isUpdateSupported: (info: UpdateInfo) => boolean | Promise<boolean>
  isUserWithinRollout: (info: UpdateInfo) => boolean | Promise<boolean>
}

function readVersionCode(info: UpdateInfo): number | null {
  const raw = (info as UpdateInfo & { versionCode?: unknown }).versionCode
  const parsed =
    typeof raw === 'number' ? raw : typeof raw === 'string' ? Number.parseInt(raw.trim(), 10) : Number.NaN
  if (!Number.isFinite(parsed) || parsed <= 0) return null
  return Math.trunc(parsed)
}

let intervalTimer: ReturnType<typeof setInterval> | null = null
let retryTimer: ReturnType<typeof setTimeout> | null = null
let installTimer: ReturnType<typeof setTimeout> | null = null
let spaceTimer: ReturnType<typeof setTimeout> | null = null
let stallTimer: ReturnType<typeof setTimeout> | null = null
/** 上课时段推迟更新的定时器：到点再检查一次闸门 */
let pauseTimer: ReturnType<typeof setTimeout> | null = null
let statusListener: ((next: UpdateStatus) => void) | null = null
/** 当前这轮下载失败已经处理过：error 事件与 downloadUpdate() 的 reject 只处理一次 */
let downloadFailureHandled = false

/** 一次性状态标记：防止并发检查、重复下载、重复安装 */
let checking = false
let downloading = false
let installStarted = false
/** 用户点了「立即更新」：忽略静默开关与上课时段，下载完直接装 */
let immediateUpdate = false
let retries = 0
let currentPercent = -1

/** 并行下载好的安装包：有值时安装阶段直接运行它，不再走 electron-updater 的临时文件 */
let pendingInstaller: { path: string; version: string } | null = null
let downloadCancel: AbortController | null = null

let logPath = ''

/** 未知异常的文案提取（strict 模式下 catch 变量是 unknown） */
function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const message = (err as { message?: unknown }).message
    if (typeof message === 'string') return message
  }
  return String(err)
}

/** 读正整数环境变量（毫秒），用于测试注入超时 */
function envMs(name: string, fallback: number): number {
  const raw = process.env[name]
  const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

/** 检查更新超时：与普通失败区分，超时后需要清掉 electron-updater 内部挂起的 promise */
class UpdateCheckTimeoutError extends Error {
  constructor() {
    super('检查更新超时')
    this.name = 'UpdateCheckTimeoutError'
  }
}

/**
 * electron-updater 会把正在进行的检查缓存在 `checkForUpdatesPromise`，
 * 只有该 promise 自己 resolve/reject 时才清空。请求黑洞导致挂起时它永远不会清，
 * 换节点后的下一次检查会直接复用这个挂起的 promise。超时后手动清空，让重试真正发出新请求。
 */
function resetUpdaterCheckInFlight(): void {
  const internals = autoUpdater as unknown as { checkForUpdatesPromise?: unknown }
  if ('checkForUpdatesPromise' in internals) internals.checkForUpdatesPromise = null
}

/**
 * 更新链路的本地日志。
 *
 * 静默更新全程没有界面，出问题只能靠日志排查：把 electron-updater 的事件与错误
 * 追加写到 userData/update.log（超过 512KB 自动重建），
 * 现场机器出问题时直接看这个文件即可。
 */
function ensureLogPath(): string {
  if (logPath) return logPath
  try {
    const dir = app.getPath('userData')
    mkdirSync(dir, { recursive: true })
    logPath = join(dir, 'update.log')
    if (existsSync(logPath) && statSync(logPath).size > LOG_MAX_BYTES) rmSync(logPath, { force: true })
  } catch {
    logPath = ''
  }
  return logPath
}

function log(level: 'info' | 'warn' | 'error', message: unknown): void {
  const text = typeof message === 'string' ? message : errorMessage(message)
  const line = `[${new Date().toISOString()}] ${level.toUpperCase()} ${text}\n`
  try {
    const file = ensureLogPath()
    if (file) appendFileSync(file, line)
  } catch {
    // 日志失败不能影响更新本身
  }
  if (level === 'error') console.error('[update]', text)
  else console.log('[update]', text)
}

function push(next: UpdateStatus): void {
  status = next
  log('info', `state=${next.state}${next.version ? ' v' + next.version : ''}${next.percent != null ? ' ' + next.percent + '%' : ''}${next.message ? ' ' + next.message : ''}`)
  const win = getMainWindow()
  if (win && !win.isDestroyed()) win.webContents.send('sf:update:status', next)
  if (statusListener) statusListener(next)
  // 桌面端用悬浮窗（与通知悬浮窗同样式）提示更新，网页端的内置弹窗会自动让位
  showUpdatePopup(next, prefs.silentAutoDownload)
}

/** 托盘菜单需要跟着更新状态刷新文案 */
export function setUpdateStatusListener(fn: ((next: UpdateStatus) => void) | null): void {
  statusListener = fn
}

export function getUpdateStatus(): UpdateStatus {
  return status
}

/**
 * 关闭 electron-updater 内置的 Authenticode 校验。
 *
 * 我们用的是自签名证书（CN=焰火工作室），用户机器没把这个根证书装进「受信任的根证书颁发机构」，
 * Windows 的 Get-AuthenticodeSignature 会返回非 Valid 状态，electron-updater 随即以
 * ERR_UPDATER_INVALID_SIGNATURE 拒绝安装——这正是 1.0.0 → 1.1.0 更新报错的原因。
 * 更新包的完整性由 latest.yml 里的 sha512 + HTTPS 保证，签名只用于标识发布者，
 * 所以这里直接跳过该校验，避免要求每台教室机器都手工导入根证书。
 */
function disableSignatureCheck(): void {
  const updater = autoUpdater as unknown as {
    verifyUpdateCodeSignature?: (publisherNames: string[], file: string) => Promise<string | null>
  }
  updater.verifyUpdateCodeSignature = async () => null
}

/** 下载卡死检测：进度长时间不动就取消重来，不让机器永远停在 43% */
function armStallTimer(): void {
  if (stallTimer) clearTimeout(stallTimer)
  stallTimer = setTimeout(() => {
    stallTimer = null
    if (!downloading) return
    log('warn', `下载进度停在 ${currentPercent}%，重新下载`)
    onDownloadFailure('下载超时，稍后自动重试')
  }, STALL_TIMEOUT_MS)
}

function disarmStallTimer(): void {
  if (stallTimer) {
    clearTimeout(stallTimer)
    stallTimer = null
  }
}

/**
 * 上课时段闸门：把「稍后再更新」挂到一个定时器上。
 *
 * 只有在真正处在上课时段时才推迟；已经下课或没配置课表时什么都不做，
 * 调用方直接走原来的下载 / 安装流程。
 */
function scheduleResume(): void {
  const gate = evaluateUpdateWindow()
  if (!gate.paused || gate.resumeAt == null) return
  if (pauseTimer) clearTimeout(pauseTimer)
  const delay = Math.max(1000, gate.resumeAt - Date.now())
  log('info', `${gate.reason}（约 ${Math.max(1, Math.round(delay / 60000))} 分钟后重试）`)
  pauseTimer = setTimeout(() => {
    pauseTimer = null
    const next = evaluateUpdateWindow()
    if (next.paused) {
      scheduleResume()
      return
    }
    log('info', '下课已满 5 分钟，继续静默更新')
    if (installStarted) return
    if (status.state === 'downloaded' || status.state === 'installing') scheduleInstall(status.version)
    else if (status.state === 'available') void startDownload()
    else void checkForUpdates()
  }, delay)
}

/** 时间表在设置里被改动后重新评估：上课中就继续推迟，已经下课就马上接着更新 */
function onScheduleChanged(): void {
  if (installStarted || downloading) return
  if (pauseTimer) {
    clearTimeout(pauseTimer)
    pauseTimer = null
  }
  if (status.state !== 'available' && status.state !== 'downloaded' && status.state !== 'installing') return
  const gate = evaluateUpdateWindow()
  if (gate.paused) {
    scheduleResume()
    return
  }
  log('info', '作息时间已更新，当前不在上课时段，继续静默更新')
  if (status.state === 'downloaded' || status.state === 'installing') scheduleInstall(status.version)
  else void startDownload()
}

/** 下载闸门：上课时段不下载（不抢教室网络），下课 5 分钟后再来 */
function maybeDownload(version?: string, manual = false): void {
  if (!app.isPackaged || downloading || installStarted) return
  // 关闭静默更新时只发一条「有新版本」状态，把下载留给用户点：不占带宽、不打扰上课
  if (!manual && !prefs.silentAutoDownload) {
    log('info', `已发现新版本 ${version ?? ''}，静默更新已关闭，等待手动下载`)
    push({ state: 'available', version, message: '已发现新版本，静默更新已关闭' })
    return
  }
  // 手动点「下载」是明确的用户意图：上课时段也立刻开始，不再推迟
  if (!manual) {
    const gate = evaluateUpdateWindow()
    if (gate.paused) {
      log('info', `已发现新版本，${gate.reason}`)
      push({ state: 'available', version, message: '上课时段，已推迟更新' })
      scheduleResume()
      return
    }
  }
  void startDownload(manual)
}

/** 下载阶段失败：记录原因并排一次重试 */
function onDownloadFailure(message: string): void {
  if (downloadFailureHandled) return
  downloadFailureHandled = true
  downloading = false
  disarmStallTimer()
  // 取消还在进行的并行下载，避免它在错误提示后继续占带宽
  downloadCancel?.abort()
  downloadCancel = null
  push({ state: 'error', message })
  scheduleRetry()
}

/**
 * 拿当前更新信息里的安装包地址与校验信息。
 *
 * Windows 取 .exe 安装包，Linux 只在 AppImage 运行时取 .AppImage（deb 版交给系统包管理器）。
 * 只有检查成功后 electron-updater 才有 updateInfoAndProvider；拿不到就回退标准下载。
 */
function resolveInstallerTarget(): { url: string; fileName: string; total: number; sha512?: string; version: string } | null {
  const useAppImage = process.platform === 'linux' && APPIMAGE_PATH !== ''
  if (process.platform !== 'win32' && !useAppImage) return null
  if (process.env.SF_UPDATE_PARALLEL === '0') return null
  const holder = autoUpdater as unknown as {
    updateInfoAndProvider?: {
      info: UpdateInfo
      provider: { resolveFiles?: (info: UpdateInfo) => Array<{ url: URL; info: { size?: number; sha512?: string } }> }
    } | null
  }
  const snapshot = holder.updateInfoAndProvider
  if (!snapshot?.info || typeof snapshot.provider?.resolveFiles !== 'function') return null
  try {
    const files = snapshot.provider.resolveFiles(snapshot.info)
    const wanted = useAppImage ? '.appimage' : '.exe'
    const picked = files.find((f) => f.url.pathname.toLowerCase().endsWith(wanted))
    if (!picked) return null
    const fileName = picked.url.pathname.split('/').pop() || `StarflameWorkboard-${snapshot.info.version}${wanted}`
    const total = Number(picked.info?.size ?? 0)
    return {
      url: picked.url.toString(),
      fileName,
      total,
      sha512: typeof picked.info?.sha512 === 'string' ? picked.info.sha512 : undefined,
      version: snapshot.info.version,
    }
  } catch {
    return null
  }
}

/** 发现新版本后提前和 CDN 握手，让真正下载时少付一次建连时间 */
function warmUpFeed(): void {
  const target = resolveInstallerTarget()
  if (target) warmUpUpdateUrl(target.url)
}

/**
 * 优先走多通道并行下载：先并发测速五个主通道，从最快的一个开始下载。
 * 任一通道失败就换下一个更慢的主通道，五个全部失败/超时才用七牛云备用通道。
 * 成功则直接进入安装流程并返回 true；全部失败只记日志并返回 false，
 * 让调用方回退到 electron-updater 的标准下载，保证更新不会因为加速而彻底失败。
 */
async function tryParallelDownload(): Promise<boolean> {
  const target = resolveInstallerTarget()
  if (!target) return false
  const destination = updateCachePath(target.fileName)
  // 临时目录空间不够就别再照样下一个 100MB 的包，交给 electron-updater 自己的流程处理
  try {
    const info = await statfs(dirname(destination))
    const freeBytes = Number(info.bavail) * Number(info.bsize)
    if (freeBytes < target.total * 1.2) {
      log('warn', `临时目录剩余 ${Math.round(freeBytes / 1048576)}MB，不足以并行下载 ${target.fileName}`)
      return false
    }
  } catch {
    // 拿不到分区信息就继续下载
  }
  downloadCancel = new AbortController()
  const signal = downloadCancel.signal
  const startedAt = Date.now()
  try {
    // 测速五个主通道：延迟最低的排最前，失败的排最后
    const probes = await speedTestMainChannels(target.version, target.fileName, { signal })
    const reachable = probes.filter((p) => p.latencyMs != null)
    for (const probe of probes) {
      log(
        'info',
        probe.latencyMs == null
          ? `更新通道 ${probe.channel.label} 连接失败或超时`
          : `更新通道 ${probe.channel.label} 测速 ${probe.latencyMs}ms`,
      )
    }
    const candidates: Array<{ label: string; url: string }> = reachable.map((p) => ({
      label: p.channel.label,
      url: p.url,
    }))
    // 五个主通道全挂（或测速后全部下不动）才走七牛云
    candidates.push({ label: '七牛云（备用）', url: target.url })
    if (reachable.length === 0) {
      log('warn', '五个主下载通道全部连接失败或超时，改用备用通道（七牛云）下载')
    } else {
      log('info', `测速完成，从最快的通道 ${reachable[0].channel.label} 开始下载 ${target.fileName}（${Math.round(target.total / 1048576)}MB）`)
    }
    for (const candidate of candidates) {
      if (signal.aborted) return false
      log('info', `开始从 ${candidate.label} 并行下载 ${target.fileName}`)
      try {
        const file = await downloadParallel({
          url: candidate.url,
          destination,
          total: target.total,
          sha512: target.sha512,
          signal,
          onProgress: (percent) => {
            currentPercent = percent
            armStallTimer()
            push({ state: 'downloading', percent })
          },
        })
        const seconds = Math.max(0.1, (Date.now() - startedAt) / 1000)
        log(
          'info',
          `通道 ${candidate.label} 下载完成，用时 ${seconds.toFixed(1)}s，均速 ${Math.round(target.total / 1048576 / seconds)}MB/s`,
        )
        pendingInstaller = { path: file, version: target.version }
        retries = 0
        downloadFailureHandled = false
        push({ state: 'downloaded', version: target.version })
        scheduleInstall(target.version, immediateUpdate, immediateUpdate)
        immediateUpdate = false
        return true
      } catch (err) {
        if (signal.aborted) return false
        log('warn', `通道 ${candidate.label} 下载失败：${errorMessage(err)}`)
      }
    }
    log('warn', '五个主通道与七牛云备用通道均下载失败，回退到标准下载')
    return false
  } catch (err) {
    if (!signal.aborted) log('warn', `并行下载不可用，回退到标准下载：${errorMessage(err)}`)
    return false
  } finally {
    downloadCancel = null
  }
}

/** 主动下载（autoDownload 之外再兜一层，某些代理/镜像配置下不会自动触发） */
async function startDownload(manual = false): Promise<void> {
  if (!app.isPackaged || downloading || installStarted) return
  // 静默更新关闭时只允许手动触发下载（托盘/设置页点「下载」）
  if (!manual && !prefs.silentAutoDownload) {
    push({ state: 'available', version: status.version, message: '已发现新版本，静默更新已关闭' })
    return
  }
  downloading = true
  currentPercent = -1
  downloadFailureHandled = false
  armStallTimer()
  if (await tryParallelDownload()) return
  // 并行下载失败（Linux AppImage / 服务端不支持 Range / 校验失败等）时走标准下载
  if (!downloading) return
  try {
    await autoUpdater.downloadUpdate()
  } catch (err) {
    onDownloadFailure(errorMessage(err))
  }
}

/**
 * 下载完成 → 静默安装。
 *
 * Windows：quitAndInstall(true, true) 会用 `/S --force-run --updated` 启动 NSIS 安装包，
 * 全程无界面、覆盖原目录、装完自动把应用重新拉起来，用户不需要点任何东西。
 * Linux AppImage：安装器原地替换 AppImage 文件，静默参数无意义，传 false 即可。
 */
function scheduleInstall(version?: string, force = false, ignoreGate = false): void {
  if (installStarted) return
  if (!force && !prefs.silentAutoDownload) {
    // 已下载完成也不自动重启：教室里重启大屏必须在用户点「立即安装」时发生
    disarmStallTimer()
    downloading = false
    log('info', '新版本已下载，静默安装已关闭，等待手动安装')
    push({ state: 'downloaded', version, message: '新版本已下载，等待手动安装' })
    return
  }
  const gate = ignoreGate ? { paused: false, reason: '', resumeAt: null } : evaluateUpdateWindow()
  if (gate.paused) {
    // 已下载完成也先不装：静默安装会退出并重启应用，上课中途不能打断大屏
    log('info', `安装已推迟：${gate.reason}`)
    push({ state: 'downloaded', version, message: '上课时段，下课后 5 分钟自动安装' })
    scheduleResume()
    return
  }
  installStarted = true
  disarmStallTimer()
  downloading = false
  push({ state: 'installing', version })
  if (installTimer) clearTimeout(installTimer)
  installTimer = setTimeout(() => {
    installTimer = null
    void performInstall(version)
  }, INSTALL_DELAY_MS)
}

/**
 * 安装分区剩余空间检查。
 *
 * 返回 false 时不要调用 quitAndInstall：NSIS 会先删旧版本再解压，
 * 空间不够等于把用户的应用删掉却装不回新版本。
 */
async function hasEnoughDiskSpace(): Promise<{ ok: boolean; freeMb: number; installDir: string }> {
  // AppImage 运行时 exe 位于只读临时挂载点，要看 AppImage 文件所在分区的空间；
  // deb 安装则看真实安装目录
  const installDir = APPIMAGE_PATH ? dirname(APPIMAGE_PATH) : dirname(app.getPath('exe'))
  try {
    const info = await statfs(installDir)
    const freeBytes = Number(info.bavail) * Number(info.bsize)
    return { ok: freeBytes >= MIN_FREE_BYTES, freeMb: Math.round(freeBytes / 1024 / 1024), installDir }
  } catch (err) {
    // 拿不到分区信息就不阻塞更新，只记日志
    log('warn', `读取磁盘剩余空间失败：${errorMessage(err)}`)
    return { ok: true, freeMb: -1, installDir }
  }
}

/** 启动安装器/新版应用后退出当前进程；安装器起不来时恢复状态并排一次重试 */
function launchInstallerThenQuit(executable: string, args: string[], label: string): void {
  const child = spawn(executable, args, { detached: true, stdio: 'ignore' })
  child.once('spawn', () => {
    log('info', `已启动${label}：${executable} ${args.join(' ')}`)
    pendingInstaller = null
    setTimeout(() => app.quit(), 800)
  })
  child.once('error', (err) => {
    installStarted = false
    setQuitting(false)
    pendingInstaller = null
    log('error', `启动${label}失败：${errorMessage(err)}`)
    push({ state: 'error', message: errorMessage(err) })
    scheduleRetry()
  })
  child.unref()
}

async function performInstall(version?: string): Promise<void> {
  log('info', `开始静默安装 v${version ?? status.version ?? '?'}`)
  const space = await hasEnoughDiskSpace()
  if (!space.ok) {
    // 保留旧版本不动：只占位等待空间，不重新下载，也不让别的检查把流程打乱
    log('error', `安装分区空间不足：${space.installDir} 仅剩 ${space.freeMb}MB，已取消本次静默安装（需要 700MB）`)
    push({ state: 'error', message: `磁盘剩余空间不足（${space.freeMb}MB），已暂停更新，请清理磁盘`, version })
    if (spaceTimer) clearTimeout(spaceTimer)
    spaceTimer = setTimeout(() => {
      spaceTimer = null
      void performInstall(version)
    }, SPACE_RETRY_MS)
    return
  }
  log('info', `安装分区 ${space.installDir} 剩余 ${space.freeMb}MB，开始静默安装`)
  try {
    // 先标记退出：否则「关闭即收进托盘」的逻辑会把退出拦下来
    setQuitting(true)
    if (pendingInstaller && existsSync(pendingInstaller.path)) {
      if (process.platform === 'win32') {
        // 并行下载好的安装包不经过 electron-updater，用与 quitAndInstall 相同的静默参数启动
        launchInstallerThenQuit(pendingInstaller.path, ['--updated', '/S', '--force-run'], '安装程序')
      } else if (process.platform === 'linux' && APPIMAGE_PATH) {
        // AppImage：原地替换正在运行的镜像文件，再拉起新版本（运行中的旧进程不受影响）
        const target = APPIMAGE_PATH
        const staged = `${target}.new`
        await copyFile(pendingInstaller.path, staged)
        await chmod(staged, 0o755)
        await rename(staged, target)
        log('info', `已替换 AppImage：${target}`)
        launchInstallerThenQuit(target, [], '新版本 AppImage')
      } else {
        autoUpdater.quitAndInstall(false, true)
      }
    } else {
      autoUpdater.quitAndInstall(process.platform === 'linux' ? false : true, true)
    }
  } catch (err) {
    installStarted = false
    setQuitting(false)
    push({ state: 'error', message: errorMessage(err) })
    scheduleRetry()
    return
  }
  // 兜底：万一安装包没能拉起来，进程会在 20 秒后仍存活。此时恢复运行状态，
  // 依靠 autoInstallOnAppQuit 在下次退出时完成安装，避免机器一直「假死」。
  setTimeout(() => {
    if (!app.isReady()) return
    installStarted = false
    setQuitting(false)
    log('error', '安装程序未能启动，改为退出应用时安装')
    push({ state: 'downloaded', version, message: '安装程序未能启动，退出应用时会自动完成安装' })
  }, INSTALL_WATCHDOG_MS)
}

function scheduleRetry(): void {
  if (retryTimer || installStarted) return
  if (retries >= MAX_RETRIES) {
    log('warn', `连续失败 ${retries} 次，等待下一轮常规轮询`)
    return
  }
  retries += 1
  retryTimer = setTimeout(() => {
    retryTimer = null
    void checkForUpdates()
  }, RETRY_DELAY_MS)
}

/**
 * 每次检查更新前把 feed 指向七牛稳定更新目录。
 * electron-updater 启动时会从 app-update.yml 读默认源，这里显式覆盖，避免旧配置残留。
 */
function applyUpdateFeed(): void {
  try {
    autoUpdater.setFeedURL({ provider: 'generic', url: updateFeedUrl(CHANNEL) })
  } catch (err) {
    log('warn', `设置更新源失败：${errorMessage(err)}`)
  }
}

/** 只在打包后的正式版本启用；开发态没有 app-update.yml，检查会直接报错 */
export function setupAutoUpdate(): void {
  if (!app.isPackaged) {
    status = { state: 'disabled', message: '开发模式不检查更新' }
    return
  }
  if (!AUTO_UPDATE_SUPPORTED) {
    status = { state: 'disabled', message: 'deb 安装版请通过系统包管理器更新' }
    return
  }
  disableSignatureCheck()
  prefs = readUpdatePrefs()
  log('info', prefs.silentAutoDownload ? '静默自动更新：开启' : '静默自动更新：关闭（只提示，不自动下载）')
  setUpdateScheduleLogger((level, message) => log(level, message))
  setUpdateScheduleChangeListener(() => onScheduleChanged())
  // 全静默链路：自动检查 → 自动下载 → 自动静默安装 → 自动重启
  // autoDownload 关掉：改由 maybeDownload() 统一走上课时段闸门后再下载
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.autoRunAppAfterInstall = true
  autoUpdater.disableWebInstaller = true
  autoUpdater.allowPrerelease = false
  autoUpdater.logger = { info: (m) => log('info', m), warn: (m) => log('warn', m), error: (m) => log('error', m), debug: () => undefined }

  // 「有更新吗」这一步改为数字版本号优先（见 readVersionCode 注释）。
  // isUpdateAvailable 在 electron-updater 的类型声明里是 private，但运行时是实例方法，可直接覆盖。
  const updaterInternals = autoUpdater as unknown as UpdateAvailabilityChecker
  const semverIsUpdateAvailable = updaterInternals.isUpdateAvailable.bind(autoUpdater)
  updaterInternals.isUpdateAvailable = async (info: UpdateInfo): Promise<boolean> => {
    const remoteCode = readVersionCode(info)
    if (remoteCode === null) return semverIsUpdateAvailable(info)
    // 清单有构建号时只按构建号判断，防止旧的 1.2.2/1012 缓存把 1.2.1/1013 回退。
    if (remoteCode <= APP_VERSION_CODE) return false
    log('info', `数字版本号比较：本机 ${APP_VERSION_CODE}，服务端 ${remoteCode}（显示版本 ${app.getVersion()} → ${info.version}）`)
    // 数字版本号只能判断新旧，系统兼容性与灰度这两道检查仍沿用 electron-updater 的
    if (!(await Promise.resolve(updaterInternals.isUpdateSupported(info)))) return false
    return await Promise.resolve(updaterInternals.isUserWithinRollout(info))
  }

  log('info', `自动更新启动：当前 v${app.getVersion()}，安装目录 ${app.getPath('exe')}`)

  autoUpdater.on('checking-for-update', () => {
    checking = true
    push({ state: 'checking' })
  })
  autoUpdater.on('update-available', (info) => {
    checking = false
    push({ state: 'available', version: info.version })
    warmUpFeed()
    maybeDownload(info.version, immediateUpdate)
  })
  autoUpdater.on('update-not-available', (info) => {
    checking = false
    retries = 0
    push({ state: 'not-available', version: info.version })
  })
  autoUpdater.on('download-progress', (p) => {
    currentPercent = Math.round(p.percent)
    armStallTimer()
    push({ state: 'downloading', percent: currentPercent })
  })
  autoUpdater.on('update-downloaded', (info) => {
    retries = 0
    downloadFailureHandled = false
    push({ state: 'downloaded', version: info.version })
    scheduleInstall(info.version, immediateUpdate, immediateUpdate)
    immediateUpdate = false
  })
  autoUpdater.on('error', (err) => {
    const message = errorMessage(err)
    const wasChecking = checking
    const wasDownloading = downloading
    log('error', message)
    checking = false
    // 检查阶段失败由 checkForUpdates 的 catch 统一处理，
    // 下载阶段失败走统一的重试处理，安装阶段错误只排一次重试。
    if (wasDownloading) {
      onDownloadFailure(message)
    } else {
      downloading = false
      disarmStallTimer()
      push({ state: 'error', message })
      if (!wasChecking) scheduleRetry()
    }
  })

  // 启动即检查一次，之后每 5 分钟轮询
  void checkForUpdates()
  intervalTimer = setInterval(() => {
    void checkForUpdates()
  }, CHECK_INTERVAL_MS)

  // 唤醒/合上盖子打开后立刻补一次：教室机器经常整夜休眠，醒来时正好拿到新版本
  try {
    powerMonitor.on('resume', () => {
      void checkForUpdates()
    })
  } catch {
    // 某些平台不支持 powerMonitor，忽略
  }
}

export function stopAutoUpdate(): void {
  if (intervalTimer) clearInterval(intervalTimer)
  if (installTimer) clearTimeout(installTimer)
  if (retryTimer) clearTimeout(retryTimer)
  if (spaceTimer) clearTimeout(spaceTimer)
  if (pauseTimer) clearTimeout(pauseTimer)
  disarmStallTimer()
  downloadCancel?.abort()
  downloadCancel = null
  intervalTimer = null
  installTimer = null
  retryTimer = null
  spaceTimer = null
  pauseTimer = null
}

export async function checkForUpdates(manual = false): Promise<UpdateStatus> {
  if (!AUTO_UPDATE_SUPPORTED) {
    push({ state: 'disabled', message: 'deb 安装版请通过系统包管理器更新' })
    return status
  }
  if (!app.isPackaged || checking || downloading || installStarted) return status
  // 用户主动检查更新时，之前点过「稍后」的版本也应该重新提示
  if (manual) resetUpdatePopupDismissal()
  checking = true
  downloadFailureHandled = false
  try {
    // 每次检查都把 feed 对齐到固定的更新源
    applyUpdateFeed()
    const pending = autoUpdater.checkForUpdates()
    // 超时后这次请求仍可能最终失败并 reject：先兜住，避免「未处理的 Promise 拒绝」
    void pending.catch(() => undefined)
    let timeoutId: ReturnType<typeof setTimeout> | null = null
    try {
      await Promise.race([
        pending,
        new Promise<never>((_, reject) => {
          timeoutId = setTimeout(() => reject(new UpdateCheckTimeoutError()), CHECK_TIMEOUT_MS)
        }),
      ])
    } finally {
      if (timeoutId) clearTimeout(timeoutId)
    }
  } catch (err) {
    const timedOut = err instanceof UpdateCheckTimeoutError
    if (timedOut) resetUpdaterCheckInFlight()
    checking = false
    push({ state: 'error', message: errorMessage(err) })
    scheduleRetry()
  }
  return status
}

export async function downloadUpdate(): Promise<UpdateStatus> {
  // 手动点「下载更新」：不受静默开关限制
  resetUpdatePopupDismissal()
  maybeDownload(status.version, true)
  return status
}

/** 界面上手动点「立即安装」也走静默安装，保持行为一致 */
export function installUpdate(): void {
  if (!app.isPackaged) return
  resetUpdatePopupDismissal()
  // 用户手动点「立即安装」：上课时段也直接装
  scheduleInstall(status.version, true, true)
}

/**
 * 用户点「立即更新」：立刻下载，下载完直接安装重启。
 * 绕过静默开关与上课时段限制——手动操作就是要现在更新。
 */
export function startImmediateUpdate(): void {
  if (!app.isPackaged) return
  resetUpdatePopupDismissal()
  immediateUpdate = true
  if (status.state === 'downloaded') {
    scheduleInstall(status.version, true, true)
    immediateUpdate = false
    return
  }
  if (status.state === 'available') {
    maybeDownload(status.version, true)
    return
  }
  if (checking) return
  log('info', '用户要求立即更新，开始检查')
  void checkForUpdates().catch(() => undefined)
}
