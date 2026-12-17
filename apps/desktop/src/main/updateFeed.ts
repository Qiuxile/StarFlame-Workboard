/**
 * 更新清单源：七牛 CDN 上的稳定目录。
 *
 * 主服务器与备用服务器已不再承载安装包和更新清单，这里只有一条固定清单源：
 *   <UPDATE_FEED_BASE>/<channel>/latest.yml        （Windows）
 *   <UPDATE_FEED_BASE>/<channel>/latest-linux.yml  （Linux）
 * 清单与安装包同目录，electron-updater 按清单里的相对文件名拼接出七牛地址。
 *
 * 注意：清单给出的七牛地址现在是**备用**下载通道。真正下载包体时优先并发测速五个
 * GitHub Release 加速代理（见 updateChannels.ts），最快的通道都不可用时才用这里的七牛地址。
 */
export const UPDATE_ORIGIN = 'https://zyoss.yanhuoyiyou.cn'

/** 稳定更新目录：每次发版只覆盖同名清单，历史版本不在 CDN 留存 */
export const UPDATE_FEED_BASE = UPDATE_ORIGIN + '/download/update'

/** 各平台 electron-builder 生成的清单文件名 */
export function updateManifestName(platform: NodeJS.Platform = process.platform): string {
  if (platform === 'darwin') return 'latest-mac.yml'
  if (platform === 'linux') return 'latest-linux.yml'
  return 'latest.yml'
}

/** 通道目录：win10-x64 / win10-ia32 / win7-ia32 / linux-x64 */
export function updateFeedUrl(channel: string): string {
  return UPDATE_FEED_BASE + '/' + channel + '/'
}
