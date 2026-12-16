// 构建通道矩阵：同一份前端源码，配不同 Electron 运行时 / 平台
// win7-ia32  → Electron 22.3.27（官方最后一个支持 Win7/8 的版本），ia32 在 64 位 Win7 上同样可运行
// win10-*    → Electron 33（当前 33.x 线最新），按系统位数二选一
// linux-x64  → 同一份 Electron 33，产物为 AppImage（应用内自更新）与 deb（由包管理器维护）
// 更新清单与安装包统一放在七牛 CDN 的稳定目录（主服务器/备用服务器不再承载应用包体）：
//   https://zyoss.yanhuoyiyou.cn/download/update/<channel>/latest*.yml
const UPDATE_BASE_URL = 'https://zyoss.yanhuoyiyou.cn/download/update'

const CHANNELS = {
  'win7-ia32': {
    electronVersion: '22.3.27',
    arch: 'ia32',
    platform: 'win',
    label: 'Windows 7 SP1 / 8 / 8.1（32 位与 64 位）',
    minWindows: '7',
  },
  'win10-x64': {
    electronVersion: '33.4.11',
    arch: 'x64',
    platform: 'win',
    label: 'Windows 10 / 11 64 位',
    minWindows: '10',
  },
  'win10-ia32': {
    electronVersion: '33.4.11',
    arch: 'ia32',
    platform: 'win',
    label: 'Windows 10 / 11 32 位',
    minWindows: '10',
  },
  'linux-x64': {
    electronVersion: '33.4.11',
    arch: 'x64',
    platform: 'linux',
    label: 'Linux x86_64（AppImage / deb）',
    minWindows: '',
  },
}

/** 当前构建机宿主平台：Windows 上只能出 Windows 包，Linux 上只能出 Linux 包 */
const HOST_PLATFORM = process.platform === 'win32' ? 'win' : 'linux'

module.exports = { CHANNELS, UPDATE_BASE_URL, HOST_PLATFORM }
