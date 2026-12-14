/**
 * 桌面端「检查更新节点」：给 electron-updater 选一个更新源（节点 1 / 节点 2），
 * 并在所选节点连不上时临时换道、恢复后自动切回。
 *
 * - 自动推荐：启动时测两个节点更新清单（按平台取 latest.yml / latest-linux.yml）的延迟，
 *   选更快的；之后每 30 分钟复测一次。
 * - 节点 1 / 节点 2：固定所选节点；该节点不可用时临时用另一节点并标记 degraded，
 *   每 60 秒回探所选节点，恢复后自动切回。
 *
 * 偏好存 userData/update-node.json，和静默更新开关分开，避免升级时互相覆盖。
 */
import { appendFileSync, existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { app, net } from 'electron'
import { CHANNEL } from './env'
import { readJson, writeJson } from './store'
import {
  UPDATE_NODE_LABELS,
  chooseEffective,
  choosePreferred,
  isUpdateNodeMode,
  otherNode,
  probeUrl,
  updateFeedUrl,
  type UpdateNodeId,
  type UpdateNodeLatencies,
  type UpdateNodeMode,
} from './updateNodeCore'

export interface UpdateNodeState {
  mode: UpdateNodeMode
  /** 选中的节点：自动推荐时是测速更快的那个，固定模式时是用户选择 */
  preferred: UpdateNodeId
  /** 实际生效的节点：选中节点不可用时会临时换到另一节点 */
  effective: UpdateNodeId
  latencies: UpdateNodeLatencies
  measuredAt: number
  /** true 表示「选中的节点不可用，正在临时使用另一节点」 */
  degraded: boolean
  probing: boolean
  channel: string
}

interface PersistedNodePrefs {
  mode?: unknown
  preferred?: unknown
  latencies?: Partial<UpdateNodeLatencies>
  measuredAt?: unknown
}

const PREFS_FILE = 'update-node.json'
/** 测试或现场排查时可用环境变量压缩定时器；生产不设置就走默认值 */
function envMs(name: string, fallback: number): number {
  const parsed = Number(process.env[name])
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}
/** 单次测速上限：超时按「不可用」处理，不拖住启动检查 */
const PROBE_TIMEOUT_MS = envMs('SF_UPDATE_NODE_PROBE_TIMEOUT_MS', 4000)
/** 临时换道后回探选中节点的间隔 */
const RECOVERY_PROBE_MS = envMs('SF_UPDATE_NODE_RECOVERY_MS', 60 * 1000)
/** 自动推荐模式的复测间隔：网络环境变了也能跟上 */
const AUTO_REPROBE_MS = envMs('SF_UPDATE_NODE_AUTO_REPROBE_MS', 30 * 60 * 1000)
const LOG_MAX_BYTES = 512 * 1024
/** 更新清单（latest.yml / latest-linux.yml）的特征行；防止某些站点对未知路径返回 index.html 把测速打假 */
const MANIFEST_HINT = /^(version|versionCode|files):/m

let mode: UpdateNodeMode = 'auto'
let preferred: UpdateNodeId = 'primary'
let effective: UpdateNodeId = 'primary'
let latencies: UpdateNodeLatencies = { primary: null, secondary: null }
let measuredAt = 0
let degraded = false
let probing = false
let started = false
let readyPromise: Promise<void> | null = null
let probingPromise: Promise<UpdateNodeState> | null = null
let recoveryTimer: ReturnType<typeof setInterval> | null = null
let autoTimer: ReturnType<typeof setInterval> | null = null
let listener: ((state: UpdateNodeState) => void) | null = null
let logPath = ''

function log(level: 'info' | 'warn', message: string): void {
  const line = `[${new Date().toISOString()}] [update-node] ${level.toUpperCase()} ${message}\n`
  try {
    if (!logPath) {
      const dir = app.getPath('userData')
      mkdirSync(dir, { recursive: true })
      logPath = join(dir, 'update.log')
      if (existsSync(logPath) && statSync(logPath).size > LOG_MAX_BYTES) rmSync(logPath, { force: true })
    }
    appendFileSync(logPath, line)
  } catch {
    // 日志失败不影响更新
  }
  console.log('[update-node]', message)
}

function toNode(value: unknown, fallback: UpdateNodeId): UpdateNodeId {
  return value === 'primary' || value === 'secondary' ? value : fallback
}

function toLatency(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : null
}

function state(): UpdateNodeState {
  return {
    mode,
    preferred,
    effective,
    latencies,
    measuredAt,
    degraded,
    probing,
    channel: CHANNEL,
  }
}

function persist(): void {
  writeJson(PREFS_FILE, {
    mode,
    preferred,
    latencies,
    measuredAt,
  })
}

function push(): void {
  if (!listener) return
  try {
    listener(state())
  } catch {
    // 渲染进程不在也不影响主进程
  }
}

/**
 * 探测一个节点的更新清单延迟。
 * 用 GET 而不是 HEAD：nginx / 七牛对 HEAD 的处理不一致，GET 更接近真实拉清单耗时。
 * 必须走 Electron 的 net（Chromium 网络栈），与 electron-updater 的实际更新请求同一条路：
 * node:https 不走系统代理 / PAC、不用系统证书库，Windows 上开了系统代理（Clash、学校代理）
 * 或杀软做 HTTPS 拦截时，会出现「更新检查正常、但两个节点测速都失败」。
 * 超时由自己计时并 abort，覆盖 DNS / TCP / TLS 建连阶段（Node 的 timeout 只管 socket）。
 */
function probe(node: UpdateNodeId): Promise<number | null> {
  const url = probeUrl(node, CHANNEL)
  return new Promise((resolve) => {
    const startedAt = Date.now()
    let settled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const done = (value: number | null, reason?: string): void => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      if (value == null && reason) log('warn', `${UPDATE_NODE_LABELS[node]} 测速失败：${reason}`)
      resolve(value)
    }
    let req: Electron.ClientRequest
    try {
      req = net.request({ method: 'GET', url, redirect: 'follow' })
    } catch (err) {
      done(null, (err as Error).message || '请求创建失败')
      return
    }
    req.setHeader('cache-control', 'no-cache')
    req.setHeader('pragma', 'no-cache')
    timer = setTimeout(() => {
      req.abort()
      done(null, `超时（${PROBE_TIMEOUT_MS} ms）`)
    }, PROBE_TIMEOUT_MS)
    req.on('response', (res) => {
      if (res.statusCode !== 200) {
        res.on('data', () => undefined)
        res.on('end', () => done(null, `HTTP ${res.statusCode}`))
        res.on('error', () => done(null, `HTTP ${res.statusCode}`))
        return
      }
      let size = 0
      const chunks: Buffer[] = []
      res.on('data', (chunk: Buffer) => {
        if (size >= 2048) return
        chunks.push(chunk)
        size += chunk.length
      })
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8')
        if (MANIFEST_HINT.test(body)) done(Math.max(1, Date.now() - startedAt))
        else done(null, '响应不是更新清单')
      })
      res.on('error', (err: Error) => done(null, err.message || '响应读取失败'))
    })
    req.on('error', (err: Error) => done(null, err.message || '请求失败'))
    req.end()
  })
}

function stopRecovery(): void {
  if (recoveryTimer) {
    clearInterval(recoveryTimer)
    recoveryTimer = null
  }
}

/** 换道后每 60 秒回探选中节点：恢复了就切回去 */
function armRecovery(): void {
  if (recoveryTimer) return
  recoveryTimer = setInterval(() => {
    if (!degraded) {
      stopRecovery()
      return
    }
    void probe(preferred).then((ms) => {
      if (ms == null || !degraded) return
      latencies = { ...latencies, [preferred]: ms }
      effective = preferred
      degraded = false
      persist()
      push()
      log('info', `${UPDATE_NODE_LABELS[preferred]} 已恢复，切回所选节点（${ms} ms）`)
      stopRecovery()
    })
  }, RECOVERY_PROBE_MS)
}

/** 重新测速并按当前模式决定选中 / 生效节点 */
async function refresh(reason: string): Promise<UpdateNodeState> {
  if (probingPromise) return probingPromise
  probing = true
  push()
  probingPromise = (async (): Promise<UpdateNodeState> => {
    try {
      const [primary, secondary] = await Promise.all([probe('primary'), probe('secondary')])
      latencies = { primary, secondary }
      measuredAt = Date.now()
      preferred = choosePreferred(mode, latencies, preferred)
      const choice = chooseEffective(preferred, latencies)
      effective = choice.effective
      degraded = choice.degraded
      persist()
      log(
        'info',
        `${reason}：节点 1 ${latencies.primary ?? '—'} ms / 节点 2 ${latencies.secondary ?? '—'} ms，` +
          `模式 ${mode}，选中 ${UPDATE_NODE_LABELS[preferred]}，实际使用 ${UPDATE_NODE_LABELS[effective]}${degraded ? '（临时换道）' : ''}`,
      )
      if (degraded) armRecovery()
    } finally {
      probing = false
      probingPromise = null
    }
    push()
    return state()
  })()
  return probingPromise
}

/** 启动时调用：读偏好、测一次速、起自动复测定时器 */
export function initUpdateNode(): void {
  if (started) return
  started = true
  const saved = readJson<PersistedNodePrefs>(PREFS_FILE, {})
  mode = isUpdateNodeMode(saved.mode) ? saved.mode : 'auto'
  preferred = toNode(saved.preferred, 'primary')
  latencies = {
    primary: toLatency(saved.latencies?.primary),
    secondary: toLatency(saved.latencies?.secondary),
  }
  measuredAt = typeof saved.measuredAt === 'number' ? saved.measuredAt : 0
  effective = mode === 'auto' ? preferred : mode
  degraded = false
  readyPromise = refresh('启动测速').then(() => undefined)
  autoTimer = setInterval(() => {
    if (mode === 'auto') void refresh('自动复测')
  }, AUTO_REPROBE_MS)
}

/** 首次检查更新前等测速结束（最多等一轮探测，约 4 秒） */
export async function ensureUpdateNodeReady(): Promise<void> {
  if (readyPromise) await readyPromise
}

/** 当前实际生效节点的 feed 地址，交给 autoUpdater.setFeedURL */
export function currentUpdateFeed(): string {
  return updateFeedUrl(effective, CHANNEL)
}

export function getUpdateNodeState(): UpdateNodeState {
  return state()
}

export function setUpdateNodeListener(fn: ((state: UpdateNodeState) => void) | null): void {
  listener = fn
}

/** 用户切换模式：立刻按新模式重新测速并落盘 */
export async function setUpdateNodeMode(next: UpdateNodeMode): Promise<UpdateNodeState> {
  if (!isUpdateNodeMode(next)) next = 'auto'
  mode = next
  degraded = false
  effective = next === 'auto' ? preferred : next
  persist()
  push()
  return refresh(`切换到${next === 'auto' ? '自动推荐' : UPDATE_NODE_LABELS[next]}`)
}

/**
 * 检查更新 / 下载更新失败（网络类）时调用：临时换到另一节点。
 *
 * 检查失败会开始 60 秒回探（回探只发 latest.yml 请求，能覆盖“清单不可达”）；
 * 下载失败则不回探：下载走的是安装包文件，清单可达不代表文件可取，
 * 60 秒后贸然切回会让节点之间反复横跳。此时交给自动复测（自动模式）或下次启动重新衡量。
 *
 * 返回新的生效节点；已经在换道状态或没有可换的节点时返回 null。
 */
export function noteUpdateNodeFailure(source: 'check' | 'download' = 'check'): UpdateNodeId | null {
  if (degraded) return null
  const alt = otherNode(effective)
  log(
    'warn',
    `${UPDATE_NODE_LABELS[effective]} ${source === 'download' ? '下载更新失败' : '检查更新失败'}，临时切到 ${UPDATE_NODE_LABELS[alt]}`,
  )
  degraded = true
  effective = alt
  persist()
  push()
  if (source === 'check') armRecovery()
  return alt
}

export function stopUpdateNode(): void {
  if (autoTimer) {
    clearInterval(autoTimer)
    autoTimer = null
  }
  stopRecovery()
}
