# 星焰作业板 · Windows / Linux 桌面端

Electron 包壳，直接复用 `apps/web` 的同一份 Vue 3 + Vuetify 3 渲染代码，UI、布局、交互逻辑与网页端、各平台之间完全一致。

## 为什么是 Electron

- 前端是 HTML/CSS/Vuetify 技术栈，换成 C++/Qt 或 Python 必须整套重画界面，无法做到「和网页端一样」；
- Electron 自带 Chromium，Win7 SP1 与 Win10/11 都能跑，一体机触摸、全屏、离线缓存可复用同一套前端逻辑；
- 用 CEF 手写浏览器壳的成本与直接使用 Electron 等价，还要自己解决打包、签名、自动更新；
- Linux 教室一体机越来越多，Electron 的 AppImage / deb 方案能复用同一套前端，不必为 Linux 单独维护另一套 UI。

## 通道（同一份源码，多套产物）

| 通道 | Electron | 架构 | 适用系统 | 说明 |
| --- | --- | --- | --- | --- |
| `win7-ia32` | 22.3.27 | ia32 | Win7 SP1 / 8 / 8.1 / 10 / 11（32+64 位） | Chromium 108，Win7 最后被支持的 Electron 大版本 |
| `win10-x64` | 33.4.11 | x64 | Win10 / 11 64 位 | 主力通道，性能与硬件加速最好 |
| `win10-ia32` | 33.4.11 | ia32 | Win10 / 11 32 位老一体机 | 系统太老装不了 x64 版时使用 |
| `linux-x64` | 33.4.11 | x64 | 主流 64 位发行版（Ubuntu / Debian / 统信 UOS / deepin 等） | 同时产出 AppImage（应用内自更新）与 deb（交给包管理器） |

通道定义集中在 `scripts/channels.cjs`，新增通道只需在这里加一项。

## 兼容基线

渲染代码需同时满足 Chromium 108（win7 通道），因此前端**不要**使用：

- CSS `oklch()` / `color-mix()` 之外的新色彩函数（`light-dark()` 等）
- View Transitions API、`@starting-style`
- `Object.groupBy` / `Array.fromAsync` / `Set.prototype.union` 等 ES2024+ 运行时 API
- Popover API、`<dialog>` 的新特性

Vite 构建目标见 `apps/web/vite.config.ts`（`build.target`）。

## 目录结构

```
apps/desktop
├─ build/                NSIS 图标与安装校验片段（Win7 / Win10 各一份）、Linux 图标
├─ renderer/             渲染进程产物（由 apps/web 构建而来，不纳入版本库）
├─ scripts/
│  ├─ channels.cjs       通道定义与更新源地址
│  ├─ build-main.mjs     用 esbuild 打包主进程 / 预加载脚本
│  ├─ build-renderer.mjs 调用 apps/web 的 vite 构建渲染进程
│  ├─ dev.mjs            本地开发：build-main → build-renderer → electron .
│  ├─ pack.mjs           打包入口（按通道产出 NSIS + 便携 zip）
│  └─ shot.mjs           截图验证：注入设备令牌后抓一张窗口截图
├─ src/main/             主进程（窗口、协议、IPC、缓存、自动更新）
├─ src/preload/          contextBridge 暴露的 window.sfDesktop
```

## 常用命令

```bash
# 本地运行（首次会先构建 renderer，约 30s）
node apps/desktop/scripts/dev.mjs

# 只构建主进程 / 渲染进程
node apps/desktop/scripts/build-main.mjs
node apps/desktop/scripts/build-renderer.mjs

# 打包（产物在 apps/desktop/release/<channel>/）
node apps/desktop/scripts/pack.mjs win10-x64
node apps/desktop/scripts/pack.mjs win7-ia32
node apps/desktop/scripts/pack.mjs linux-x64
node apps/desktop/scripts/pack.mjs all
```

`all` 只打当前构建机所属平台的通道（Windows 构建机打三个 Windows 通道，Linux 构建机打 `linux-x64`）。

打包会用 npmmirror 的 Electron / electron-builder 二进制镜像，可用环境变量覆盖：
`ELECTRON_MIRROR`、`ELECTRON_BUILDER_BINARIES_MIRROR`。

> **Linux 构建机（本仓库当前的打包环境）**
>
> - electron-builder 自带的 wine 11 工具链缺少 PE 内置库（`lib/wine/x86_64-windows`），
>   跑不起 `signtool.exe`，因此 `electron-builder.config.cjs` 里用 Linux 原生的
>   `osslsigncode` 作为自定义签名器（`win.signtoolOptions.sign`，SHA-256 + RFC3161 时间戳）；
> - NSIS 生成卸载器仍需 wine，所以打包时要让 electron-builder 用系统 wine：
>   `USE_SYSTEM_WINE=true`（需要已安装 `wine`、`wine32:i386`、`osslsigncode`）；
> - 证书密码通过环境变量注入，例如：
>
>   ```bash
>   USE_SYSTEM_WINE=true SF_CERT_PASSWORD='<pfx 密码>' node apps/desktop/scripts/pack.mjs all
>   ```
>
> 没有证书时设置 `SF_SKIP_SIGN=1` 可跳过签名（产物未签名，不建议发布）。

> 注意：DSH 环境会注入 `ELECTRON_RUN_AS_NODE=1`，直接跑 electron 会退化成纯 Node 进程。
> 用脚本调用时务必删除该变量（`delete env.ELECTRON_RUN_AS_NODE`）。
### 安装包体积

`electron-builder.config.cjs` 里默认按「体积优先」配置，win10-x64 实测安装包 103.1MB → 95.9MB（便携 zip 127.6MB → 117.6MB）：

- `electronLanguages: ['zh-CN', 'zh-TW', 'en-US']`：Electron 默认会把全部 55 种 `locales/*.pak` 打进包里（解包后约 41MB），只保留三份后解包目录从 288MB 降到 249MB；
- `compression: 'maximum'`：app 文件用 7z 最高档压缩（NSIS 自身仍是 zlib），单通道打包时间从约 6 分钟涨到约 20 分钟；
- `files` 不再包含 `build/icon.ico`（图标已经走 `extraResources`，避免 asar 里再存一份）。

内嵌的 50 张壁纸（`renderer/wallpapers/gallery`，约 15MB）与 `vk_swiftshader.dll` 等软件渲染组件**保留**：
壁纸要保证断网也能用，软渲染是无硬件加速老机器/虚拟机的渲染兜底。要再压体积需要单独决策（壁纸改在线加载约省 15MB）。


## 产物与发布

每个通道产出：

Windows 通道：

- `StarflameWorkboard-<version>-<versionCode>-<arch>.exe`：NSIS 安装包（可选安装目录、创建桌面与开始菜单快捷方式）
- `StarflameWorkboard-<version>-<versionCode>-<arch>.zip`：便携版（解压即用）
- `latest.yml`：electron-updater 的更新清单（含 sha512 与 blockMap，以及客户端用来做数字比较的 `versionCode`）

Linux 通道：

- `StarflameWorkboard-<version>-<versionCode>-x64.AppImage`：单文件免安装版，支持应用内自动更新
- `StarflameWorkboard-<version>-<versionCode>-x64.deb`：Debian 系安装包，更新交给 `apt`（应用内只提示，不弹提权）
- `latest-linux.yml`：AppImage 的更新清单（字段与 `latest.yml` 相同，含 `versionCode`）

打包脚本会自动把 `packages/shared/src/constants.ts` 里的 `APP_VERSION_CODE` 写成 `latest.yml` 的 `versionCode`，
并校验 `APP_VERSION` 与 `apps/desktop/package.json` 的 `version` 一致（不一致直接报错退出）。
客户端（v1.2.1 起）优先按这个数字判断有没有新版本，所以**每次发布都必须递增 `APP_VERSION_CODE`**，
否则显示版本号相同、只是重新构建的包，已安装的设备会认为「已经是最新」而收不到。

更新源与发布目录一致，统一放在七牛 CDN 的稳定目录：`https://zyoss.yanhuoyiyou.cn/download/update/<channel>/`。
主服务器与备用服务器**不再承载任何安装包与更新清单**（`/desktop/` 只保留下载页本身）。目录里是固定文件名：

- `latest.yml`（Windows，含 `versionCode`） / `latest-linux.yml`（Linux AppImage）
- 清单所引用的 `StarflameWorkboard-<version>-<versionCode>-<arch>.exe` 及 `*.blockmap`

每次发版只覆盖同名清单与同名安装包，历史版本不在 CDN 留存——回退走 GitHub Release 的历史资产。
发布步骤：

```bash
node apps/desktop/scripts/pack.mjs win10-x64
# 把 release/win10-x64/ 下的 exe、latest.yml、*.blockmap 上传到七牛
# download/update/win10-x64/（linux-x64 同理：AppImage + latest-linux.yml）
```

更新**检查**只有一条清单源（七牛），下载**包体**时先并发测速五个主下载通道
（GitHub Release 加速代理：`ghfast.top`、`gh-proxy.com`、`ghproxy.cfd`、`gh.nxnow.top`、
`ghproxy.homeboyc.cn`，见 `src/main/updateChannels.ts`），从延迟最低的可用通道开始下载；
任一通道失败依次换下一个更慢的主通道，五个全部连接失败/超时（或全部下载失败）才改用
七牛云备用通道（清单里给出的安装包地址）。

下载走**分片并行下载**（`src/main/updateDownloader.ts`）：把整包切成 4MB 小块，最多 6 条独立 TCP
连接并行 Range 请求（不走 Chromium HTTP/2 多路复用，避免多片挤在同一条连接上），下载完成后按清单
sha512 整体校验，再以 `/S --force-run --updated` 静默启动安装包（Linux AppImage 则替换正在运行的
镜像文件后拉起新版本）；临时目录空间不足（< 1.2 倍包体）或全部通道失败时自动回退到
electron-updater 的标准单连接下载。`SF_UPDATE_PARALLEL=0` 可强制关闭并行下载用于排查。

CDN 与 GitHub 之外，Gitee 的发行版附件也要**同批上传**：
三通道的安装包 `.exe`、统一引导安装器 `StarflameWorkboard-Setup-<version>-<versionCode>.exe`；
**GitHub Release 还必须一并上传三通道便携版 `.zip`**，不能让便携版只在 CDN 提供。
Release 说明的安装包表同时列出便携版下载。

NSIS 安装包内的 `nsis-require-win7.nsh` / `nsis-require-win10.nsh` 会在安装前校验系统版本，
不满足时直接提示并中止，避免用户在错误系统上装出打不开的程序。
覆盖发布时先上传带构建号的新文件，再切换 `latest.yml`；不要覆盖旧清单还在引用的包。显示版本号更低但构建号更高时（如 1.2.2/1012 → 1.2.1/1013），旧客户端仍按数字版本号自动升级。

## Linux 版

### 构建

Linux 版**在 Linux 构建机上直接构建**，不需要 wine / NSIS：

```bash
node apps/desktop/scripts/pack.mjs linux-x64
# 产物在 apps/desktop/release/linux-x64/
```

构建机需要 `fuse`（仅运行 AppImage 时需要，打包不需要）、`dpkg`/`fakeroot`（electron-builder 生成 deb 时自动使用）。
图标是 `build/icon.png`（512×512，从 `apps/web/public/pwa-512.png` 复制而来），可执行名为 `starflame-workboard`。

### 安装与运行

- AppImage：`chmod +x StarflameWorkboard-*.AppImage` 后双击即可；部分发行版需先装 `libfuse2`（Ubuntu 24.04 为 `libfuse2t64`）；
- deb：`sudo apt install ./StarflameWorkboard-*.deb`，装完在应用菜单出现「星焰作业板」，卸载用 `sudo apt remove starflame-workboard`；
- 桌面端仍通过 `app://local` 加载前端、走平台层判断能力，网页端业务代码无需改。

### 平台差异

| 能力 | Windows | Linux |
| --- | --- | --- |
| 开机自启 | 注册表 `Run`（`loginItemSettings`） | 写 `~/.config/autostart/starflame-workboard.desktop`（XDG） |
| 系统音量 | Core Audio（`svcl.exe` / WASAPI） | `wpctl` → `pactl` → `amixer` 三级回退，取不到时静默降级 |
| 应用内更新 | NSIS 静默安装 | 仅 AppImage 自更新；deb 版提示走包管理器 |
| 卸载 | 调用 NSIS 卸载器 | deb 走 `apt remove`，AppImage 直接删除文件（应用内提示） |

`process.env.APPIMAGE` 存在时才会启用应用内更新；因此从源码运行或 deb 安装时，「检查更新」返回的是禁用状态而不是报错。

### 签名与校验（自签名）

发布产物使用项目自签名 GPG 密钥签名，**在 `pack.mjs` 之后执行**：

```bash
node apps/desktop/scripts/sign-linux.mjs linux-x64
# 等价于 npm run sign:linux-x64
```

脚本会：

1. 给 deb 写入内嵌 `_gpgorigin` 签名（SHA-512）——等价于 `debsigs --sign=origin`，但显式用 SHA-512，因为新版 `debsig-verify` 默认拒绝 SHA-1；
2. 把签名后的 deb 的 `sha512` / `size` 写回 `latest-linux.yml`；
3. 生成 `SHA256SUMS`，并对 AppImage / deb / `latest-linux.yml` / `SHA256SUMS` 各出一份 `*.asc` 分离签名；
4. 导出公钥与 debsig 校验政策：`starflame-signing-key.asc`、`debsig/starflame.pol`、`debsig/starflame.gpg`。

使用者校验：

```bash
gpg --import starflame-signing-key.asc
gpg --verify StarflameWorkboard-1.4.0-1022-x64.AppImage.asc StarflameWorkboard-1.4.0-1022-x64.AppImage
sha256sum -c SHA256SUMS

# deb 内嵌签名（需要 debsig 政策目录，keyring 目录名 = 密钥长 ID）
sudo mkdir -p /etc/debsig/policies/13DF83C91C7F2F28 /usr/share/debsig/keyrings/13DF83C91C7F2F28
sudo cp debsig/starflame.pol /etc/debsig/policies/13DF83C91C7F2F28/
sudo cp debsig/starflame.gpg /usr/share/debsig/keyrings/13DF83C91C7F2F28/
debsig-verify StarflameWorkboard-1.4.0-1022-x64.deb
```

注意：单独下载 `.deb` 时 apt 不会校验包内签名（apt 只校验仓库的 `Release` 签名）；内嵌签名主要给 `debsig-verify` 与离线分发用。密钥私钥只保存在构建机 `~/.gnupg`，不要入库。

## 主进程能力（window.sfDesktop）

| 命名空间 | 方法 |
| --- | --- |
| `app` | `info()` `quit()` `relaunch()` `openExternal(url)` |
| `window` | `state()` `toggleFullscreen()` `setFullscreen(on)` `minimize()` `maximize()` `close()` |
| `cache` | `read(key)` `write(key, value)` `remove(key)` `list()`（userData/cache/*.json，单键上限 4MB） |
| `update` | `status()` `check()` `download()` `install()` `onStatus(cb)` |
| `print` | `page()` |
| `autostart` | `autostart()` `setAutostart(on)`（Windows 注册表 / Linux XDG autostart） |

前端通过 `apps/web/src/lib/platform` 访问：网页端自动降级为 Fullscreen API / localStorage / 空操作，
因此**业务代码不要直接判断 `window.sfDesktop`**，统一走平台层。

## 安全约束

- `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`；
- 渲染进程通过自定义协议 `app://local` 加载，协议处理器做了目录穿越防护，并按 nginx `try_files` 语义补 `.html`；
- 外部链接一律交系统浏览器打开，`will-navigate` 拦截非 `app://` 跳转；
- 服务端 CORS 已把 `app://local` 加入白名单（`CORS_ORIGINS`）。

## 常见问题

**窗口全黑、日志刷 `did-fail-load -3 app://local/xxx`**：协议处理器没补 `.html` 或 renderer 目录缺失，先确认
`apps/desktop/renderer/index.html` 存在。

**接口全部 CORS 报错**：服务端 `.env` 的 `CORS_ORIGINS` 少了 `app://local`。

**打包报 `Application entry file "dist/main/index.js" ... not found`**：electron-builder 未读到本目录的
`electron-builder.config.cjs`（输出目录会退回默认的 `dist` 并抹掉主进程产物），确认 `pack.mjs` 里带了
`--config electron-builder.config.cjs`。

## 统一安装引导与下载页

- `build/bootstrap.nsi` + `scripts/build-bootstrap.mjs` → `release/bootstrap/StarflameWorkboard-Setup-<version>.exe`（版本号取自 `apps/desktop/package.json`）
  （按 `AtLeastWin10` / `RunningX64` 选通道，用系统自带的 PowerShell/.NET 走 **https** 从七牛下载后拉起真正的安装包）；
- `download-page/index.html` → 发布为 `https://zy.starflameleap.com/desktop/`。

```bash
node apps/desktop/scripts/build-bootstrap.mjs
# 上传 release/bootstrap/StarflameWorkboard-Setup-<version>.exe 到七牛
# download/update/<channel>/（与 latest.yml 同目录）与 download/v<version>/windows/
```

> `build/bootstrap.nsi` 必须保存为 **UTF-8 带 BOM**（`Unicode true` 要求），否则 makensis 报
> `Bad text encoding`。NSISdl 只能下 http 且七牛强制跳 https，所以引导安装器改用
> `powershell -Command "(New-Object Net.WebClient).DownloadFile(...)"` 下载；Win7 未打 TLS1.2 补丁的机器
> 会失败并提示改用浏览器手动下载。
