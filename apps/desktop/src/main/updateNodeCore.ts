/**
 * 「检查更新节点」的纯逻辑：节点定义、测速结果如何选节点、不可用时如何临时换道。
 *
 * 这里刻意不引入 electron / node:https，方便在无界面环境里单独跑逻辑测试；
 * 真正的网络探测、落盘与定时器在 updateNode.ts。
 */

export type UpdateNodeId = 'primary' | 'secondary'
export type UpdateNodeMode = 'auto' | UpdateNodeId

/**
 * 两个更新源与「服务器节点」同域名：节点 1 走 starflameleap.com，节点 2 走 yanhuoyiyou.cn。
 * 更新清单（latest.yml）与安装包都放在各自域名的 /desktop/<通道>/ 下。
 */
export const UPDATE_NODE_ORIGINS: Record<UpdateNodeId, string> = {
  primary: 'https://zy.starflameleap.com',
  secondary: 'https://zy.yanhuoyiyou.cn',
}

export const UPDATE_NODE_LABELS: Record<UpdateNodeId, string> = {
  primary: '节点 1',
  secondary: '节点 2',
}

export interface UpdateNodeLatencies {
  primary: number | null
  secondary: number | null
}

export interface UpdateNodeChoice {
  effective: UpdateNodeId
  degraded: boolean
}

export function otherNode(node: UpdateNodeId): UpdateNodeId {
  return node === 'primary' ? 'secondary' : 'primary'
}

export function isUpdateNodeMode(value: unknown): value is UpdateNodeMode {
  return value === 'auto' || value === 'primary' || value === 'secondary'
}

/** 更新清单地址：同一套 /desktop/<通道>/latest.yml，只换域名 */
export function updateFeedUrl(node: UpdateNodeId, channel: string): string {
  return `${UPDATE_NODE_ORIGINS[node]}/desktop/${channel}/`
}

/**
 * 更新清单文件名：必须和 electron-updater 的 Provider 规则一致。
 * Provider.getChannelFilePrefix() 在 Linux 取 `-linux`（x64 无架构后缀，
 * 其它架构追加 `-<arch>`），macOS 取 `-mac`，Windows 不带后缀。
 * 之前这里写死 latest.yml，Linux 上探测到的是站点首页 HTML（nginx 兜底 200），
 * 两个节点都判成不可用，自动推荐永远选不到低延迟节点。
 */
export function updateManifestName(
  platform: string = process.platform,
  arch: string = process.arch,
): string {
  if (platform === 'linux') {
    const archSuffix = arch === 'x64' ? '' : `-${arch}`
    return `latest-linux${archSuffix}.yml`
  }
  if (platform === 'darwin') return 'latest-mac.yml'
  return 'latest.yml'
}

/** 探测时带随机参数，绕过 CDN / nginx 的清单缓存，测到的才是当下延迟 */
export function probeUrl(
  node: UpdateNodeId,
  channel: string,
  stamp = Date.now(),
  platform: string = process.platform,
  arch: string = process.arch,
): string {
  return `${updateFeedUrl(node, channel)}${updateManifestName(platform, arch)}?probe=${stamp}`
}

/**
 * 「自动推荐」选节点：延迟数字小的优先；只测到一个可用就用它；
 * 两个都测不到时保留上一次的选择（fallback），不来回跳。
 */
export function choosePreferred(
  mode: UpdateNodeMode,
  latencies: UpdateNodeLatencies,
  fallback: UpdateNodeId = 'primary',
): UpdateNodeId {
  if (mode !== 'auto') return mode
  const primary = latencies.primary
  const secondary = latencies.secondary
  if (primary == null && secondary == null) return fallback
  if (primary == null) return 'secondary'
  if (secondary == null) return 'primary'
  return secondary < primary ? 'secondary' : 'primary'
}

/**
 * 实际生效节点：选中的节点可达就用它；不可达但另一节点可达就临时换道并标记 degraded
 * （等选中节点恢复后由恢复回探切回）。两个都不可达时仍先在选中节点上重试，
 * 避免把一个「暂时探不到」误判成永久切换；这时不算「临时换道」，degraded 为 false。
 */
export function chooseEffective(preferred: UpdateNodeId, latencies: UpdateNodeLatencies): UpdateNodeChoice {
  if (latencies[preferred] != null) return { effective: preferred, degraded: false }
  const other = otherNode(preferred)
  if (latencies[other] != null) return { effective: other, degraded: true }
  return { effective: preferred, degraded: false }
}

/** 毫秒延迟的展示文案：测不到显示「—」 */
export function formatLatency(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return '—'
  return `${Math.max(1, Math.round(ms))} ms`
}
