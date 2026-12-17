import http from 'node:http'
import https from 'node:https'

/**
 * 更新包下载通道。
 *
 * 五个主通道是 GitHub Release 的公共加速代理，安装包本体放在 GitHub Release 上；
 * 备用通道是七牛云 CDN（更新清单里给出的安装包地址）。
 *
 * 下载前并发探测五个主通道（HEAD 请求跟随重定向，测建连 + 首包延迟），
 * 从延迟最低的可用通道开始下载；五个通道全部连接失败或超时则改用七牛云。
 */

export interface UpdateMainChannel {
  /** 日志里显示的名字 */
  label: string
  /** 代理前缀，后面直接拼 GitHub Release 资产地址 */
  prefix: string
}

export const UPDATE_MAIN_CHANNELS: UpdateMainChannel[] = [
  { label: 'ghfast', prefix: 'https://ghfast.top/' },
  { label: 'gh-proxy', prefix: 'https://gh-proxy.com/' },
  { label: 'ghproxy-cfd', prefix: 'https://ghproxy.cfd/' },
  { label: 'nxnow', prefix: 'https://gh.nxnow.top/' },
  { label: 'homeboyc', prefix: 'https://ghproxy.homeboyc.cn/' },
]

/** 单通道探测超时（含 HEAD 失败后改用 GET 的总耗时） */
const PROBE_TIMEOUT_MS = 6000
/** 跟随重定向的最大次数（HEAD 到代理会 302 到 GitHub/存储节点） */
const MAX_REDIRECTS = 5

/** GitHub Release 上的资产地址 */
export function githubReleaseAssetUrl(version: string, fileName: string): string {
  const tag = version.startsWith('v') ? version : `v${version}`
  return `https://github.com/StarFlame-Studio/StarFlame-Workboard/releases/download/${tag}/${encodeURIComponent(fileName)}`
}

/** 某个主通道的完整下载地址 */
export function mainChannelUrl(channel: UpdateMainChannel, version: string, fileName: string): string {
  return channel.prefix + githubReleaseAssetUrl(version, fileName)
}

type ProbeReply = { status: 'ok' | 'error' } | { status: 'redirect'; location: string }

/**
 * 探测单个地址的响应耗时（毫秒），失败/超时返回 null。
 * 先 HEAD（不传包体），HEAD 被拒或失败时改用 GET 只读响应头即中止。
 * 所有请求（含重定向）必须在该通道的总超时预算内完成才算可用，避免慢通道拖住整体测速。
 */
export async function probeChannel(
  url: string,
  options: { timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<number | null> {
  const timeoutMs = options.timeoutMs ?? PROBE_TIMEOUT_MS
  const startedAt = Date.now()
  const ok = await probeWithRedirects(url, startedAt + timeoutMs, options.signal, 0)
  return ok ? Date.now() - startedAt : null
}

async function probeWithRedirects(
  url: string,
  deadline: number,
  signal: AbortSignal | undefined,
  redirects: number,
): Promise<boolean> {
  let reply = await probeRequest(url, 'HEAD', deadline, signal)
  if (reply.status === 'redirect') {
    if (redirects >= MAX_REDIRECTS) return false
    return probeWithRedirects(reply.location, deadline, signal, redirects + 1)
  }
  if (reply.status === 'ok') return true
  // HEAD 被拒（405/501）或出错：改用 GET 再确认一次
  reply = await probeRequest(url, 'GET', deadline, signal)
  if (reply.status === 'redirect') {
    if (redirects >= MAX_REDIRECTS) return false
    return probeWithRedirects(reply.location, deadline, signal, redirects + 1)
  }
  return reply.status === 'ok'
}

/** 发一次请求，只读响应头就断开，不下载包体 */
function probeRequest(
  url: string,
  method: 'HEAD' | 'GET',
  deadline: number,
  signal?: AbortSignal,
): Promise<ProbeReply> {
  return new Promise((resolve) => {
    const remaining = deadline - Date.now()
    if (remaining <= 0 || signal?.aborted) {
      resolve({ status: 'error' })
      return
    }
    let target: URL
    try {
      target = new URL(url)
    } catch {
      resolve({ status: 'error' })
      return
    }
    const transport = target.protocol === 'http:' ? http : https
    let settled = false
    const finish = (reply: ProbeReply) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      request.destroy()
      resolve(reply)
    }
    const onAbort = () => finish({ status: 'error' })
    const timer = setTimeout(() => finish({ status: 'error' }), remaining)
    const request = transport.request(
      target,
      { method, agent: false, headers: { 'user-agent': 'StarflameWorkboard-Update' } },
      (response) => {
        const status = response.statusCode ?? 0
        const location = response.headers.location
        response.resume()
        if (status >= 300 && status < 400 && location) {
          let next: string
          try {
            next = new URL(location, url).toString()
          } catch {
            finish({ status: 'error' })
            return
          }
          finish({ status: 'redirect', location: next })
          return
        }
        finish(status >= 200 && status < 400 ? { status: 'ok' } : { status: 'error' })
      },
    )
    request.on('error', () => finish({ status: 'error' }))
    if (signal) signal.addEventListener('abort', onAbort, { once: true })
    request.end()
  })
}

export interface ChannelProbeResult {
  channel: UpdateMainChannel
  url: string
  /** 响应耗时（毫秒），null 表示连接失败或超时 */
  latencyMs: number | null
}

/** 并发测速五个主通道，返回全部结果（含失败项），成功项按耗时升序排列 */
export async function speedTestMainChannels(
  version: string,
  fileName: string,
  options: { timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<ChannelProbeResult[]> {
  const results = await Promise.all(
    UPDATE_MAIN_CHANNELS.map(async (channel) => {
      const url = mainChannelUrl(channel, version, fileName)
      const latencyMs = await probeChannel(url, options)
      return { channel, url, latencyMs }
    }),
  )
  return results.sort((a, b) => {
    if (a.latencyMs == null && b.latencyMs == null) return 0
    if (a.latencyMs == null) return 1
    if (b.latencyMs == null) return -1
    return a.latencyMs - b.latencyMs
  })
}
