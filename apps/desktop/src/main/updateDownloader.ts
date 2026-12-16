import { app } from 'electron'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, open, rm } from 'node:fs/promises'
import http from 'node:http'
import https from 'node:https'
import { dirname, join } from 'node:path'
import type { Readable } from 'node:stream'

/**
 * 更新包的分片并行下载。
 *
 * electron-updater 走 generic 源时是单连接整包下载，国内到七牛的链路单连接经常只有
 * 一两百 KB/s，100MB 的安装包要下十几分钟。这里把同一个文件切成固定大小的小块，
 * 用多条连接（默认 6 条）并行 Range 请求，CDN 侧各自限速的情况下总吞吐能翻几倍。
 *
 * 只做「下载」：清单解析、校验状态推送、安装启动仍由 updater.ts 负责。
 * 任何一步不符合预期（服务端不支持 Range、大小未知、校验失败）都抛错，
 * 由调用方回退到 electron-updater 的标准下载，保证更新不会因为加速而失败。
 */

const CHUNK_SIZE = 4 * 1024 * 1024
const MAX_CONNECTIONS = 6
const MIN_CONNECTIONS = 2
const CHUNK_RETRIES = 3
const CHUNK_IDLE_TIMEOUT_MS = 60 * 1000
const PROGRESS_INTERVAL_MS = 250

/** 服务端不支持 Range 或信息不足：调用方应回退标准下载 */
export class RangeUnsupportedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RangeUnsupportedError'
  }
}

export interface ParallelDownloadOptions {
  url: string
  destination: string
  /** 清单里的文件大小，用于切片与进度 */
  total: number
  /** 清单里的 sha512（base64），下载完成后校验 */
  sha512?: string
  connections?: number
  onProgress?: (percent: number) => void
  signal?: AbortSignal
}

function chunkCount(total: number, connections: number): number {
  const wanted = Math.ceil(total / CHUNK_SIZE)
  return Math.max(1, Math.min(wanted, connections * 8))
}

function requestChunk(
  url: string,
  start: number,
  end: number,
  signal: AbortSignal | undefined,
): Promise<{ status: number; stream: Readable; response: http.IncomingMessage }> {
  // 注意：这里刻意不用 Electron net。Chromium 对 https 默认协商 HTTP/2，
  // 所有分片会挤在同一条 TCP 连接上，并行只剩多路复用，速度上不去。
  // Node 的 https 默认 HTTP/1.1，每条分片一条独立 TCP 连接，才能真正同时吃满带宽。
  const target = new URL(url)
  const transport = target.protocol === 'http:' ? http : https
  return new Promise((resolve, reject) => {
    let settled = false
    const fail = (err: Error) => {
      if (settled) return
      settled = true
      reject(err)
    }
    const onAbort = () => fail(new Error('下载已取消'))
    if (signal) {
      if (signal.aborted) {
        fail(new Error('下载已取消'))
        return
      }
      signal.addEventListener('abort', onAbort, { once: true })
    }
    const request = transport.request(
      target,
      {
        method: 'GET',
        headers: { Range: `bytes=${start}-${end}`, 'Accept-Encoding': 'identity' },
        // 不共享 keepAlive：一个分片一条独立连接，避免复用成串行
        agent: false,
      },
      (response) => {
        if (settled) {
          response.resume()
          return
        }
        settled = true
        signal?.removeEventListener('abort', onAbort)
        const status = response.statusCode ?? 0
        const location = response.headers.location
        if (status >= 300 && status < 400 && location) {
          response.resume()
          const next = new URL(location, target).toString()
          requestChunk(next, start, end, signal).then(resolve, reject)
          return
        }
        resolve({ status, stream: response, response })
      },
    )
    const abort = () => {
      try {
        request.destroy()
      } catch {
        // 已经结束时 destroy 会抛，忽略
      }
      fail(new Error('下载已取消'))
    }
    signal?.addEventListener('abort', abort, { once: true })
    request.on('error', (err) => fail(err instanceof Error ? err : new Error(String(err))))
    request.end()
  })
}

async function fetchChunk(
  handle: import('node:fs/promises').FileHandle,
  url: string,
  start: number,
  end: number,
  signal: AbortSignal | undefined,
  onBytes: (count: number) => void,
): Promise<void> {
  const { status, stream: response } = await requestChunk(url, start, end, signal)
  if (status !== 206) {
    response.resume()
    throw new RangeUnsupportedError(`服务端未按 Range 返回（HTTP ${status}）`)
  }
  const expected = end - start + 1
  let received = 0
  let writeChain: Promise<unknown> = Promise.resolve()

  await new Promise<void>((resolve, reject) => {
    let idle: NodeJS.Timeout | null = null
    const cleanup = () => {
      if (idle) clearTimeout(idle)
      idle = null
    }
    const resetIdle = () => {
      cleanup()
      idle = setTimeout(() => {
        cleanup()
        reject(new Error('分片下载超时'))
      }, CHUNK_IDLE_TIMEOUT_MS)
    }
    resetIdle()
    response.on('data', (chunk: Buffer) => {
      resetIdle()
      response.pause()
      const position = start + received
      received += chunk.length
      onBytes(chunk.length)
      // 同一连接内必须按顺序落盘：写入完成后再继续读，避免抢占内存
      writeChain = writeChain
        .then(() => handle.write(chunk, 0, chunk.length, position))
        .then(() => {
          response.resume()
        })
        .catch((err) => {
          cleanup()
          reject(err instanceof Error ? err : new Error(String(err)))
        })
    })
    response.on('end', () => {
      writeChain.then(() => {
        cleanup()
        if (received !== expected) {
          reject(new Error(`分片长度不符：期望 ${expected}，实际 ${received}`))
          return
        }
        resolve()
      }, reject)
    })
    response.on('error', (err) => {
      cleanup()
      reject(err instanceof Error ? err : new Error(String(err)))
    })
    response.on('aborted', () => {
      cleanup()
      reject(new Error('分片连接被中断'))
    })
  })
}

async function verifySha512(file: string, expected: string): Promise<void> {
  const hash = createHash('sha512')
  await new Promise<void>((resolve, reject) => {
    const stream = createReadStream(file)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', () => resolve())
  })
  const actual = hash.digest('base64')
  if (actual !== expected) throw new Error(`安装包校验失败：sha512 不一致`)
}

/**
 * 并行下载安装包到 destination，返回文件路径。
 * 失败时抛错（并已清理临时文件），调用方回退到 electron-updater 的标准下载。
 */
export async function downloadParallel(options: ParallelDownloadOptions): Promise<string> {
  const { url, destination, total, sha512, onProgress, signal } = options
  if (!Number.isFinite(total) || total <= 0) throw new RangeUnsupportedError('清单缺少文件大小')
  const connections = Math.max(
    MIN_CONNECTIONS,
    Math.min(options.connections ?? MAX_CONNECTIONS, Math.floor(total / (512 * 1024)) || MIN_CONNECTIONS),
  )

  await mkdir(dirname(destination), { recursive: true })
  await rm(destination, { force: true })
  const handle = await open(destination, 'w')
  try {
    // 先按大小预分配：磁盘不够会立刻失败，而不是下到一半才报
    await handle.truncate(total)
    const chunks = chunkCount(total, connections)
    const per = Math.ceil(total / chunks)
    let next = 0
    let received = 0
    let reportedAt = 0
    const report = (force = false) => {
      const now = Date.now()
      if (!force && now - reportedAt < PROGRESS_INTERVAL_MS) return
      reportedAt = now
      const percent = Math.max(0, Math.min(100, Math.round((received / total) * 100)))
      onProgress?.(percent)
    }
    const onBytes = (count: number) => {
      received += count
      report()
    }

    const worker = async () => {
      for (;;) {
        const index = next++
        if (index >= chunks) return
        const start = index * per
        const end = Math.min(total, start + per) - 1
        if (start > end) return
        let lastError: Error | null = null
        for (let attempt = 1; attempt <= CHUNK_RETRIES; attempt += 1) {
          if (signal?.aborted) throw new Error('下载已取消')
          // 分片重下会从头开始，先把这一片已计入的字节数扣回去，避免进度虚高
          const before = received
          try {
            await fetchChunk(handle, url, start, end, signal, onBytes)
            lastError = null
            break
          } catch (err) {
            received = before
            lastError = err instanceof Error ? err : new Error(String(err))
            if (lastError instanceof RangeUnsupportedError) throw lastError
          }
        }
        if (lastError) throw lastError
      }
    }

    await Promise.all(Array.from({ length: Math.min(connections, chunks) }, () => worker()))
    report(true)
    await handle.close()
    if (sha512) await verifySha512(destination, sha512)
    return destination
  } catch (err) {
    await handle.close().catch(() => undefined)
    await rm(destination, { force: true }).catch(() => undefined)
    throw err instanceof Error ? err : new Error(String(err))
  }
}

/** 安装包落盘位置：与 electron-updater 的临时目录分开，避免互相覆盖 */
export function updateCachePath(fileName: string): string {
  return join(app.getPath('temp'), 'starflame-workboard-update', fileName)
}

/**
 * 下载前预热：用和分片下载相同的传输方式提前做一次 HEAD（DNS + TLS 握手），
 * 降低首片启动时的等待。
 */
export function warmUpUpdateUrl(url: string): void {
  try {
    const target = new URL(url)
    const transport = target.protocol === 'http:' ? http : https
    const request = transport.request(
      target,
      { method: 'HEAD', agent: false },
      (response) => {
        response.resume()
      },
    )
    request.on('error', () => undefined)
    request.end()
  } catch {
    // 预热失败不影响后续下载
  }
}
