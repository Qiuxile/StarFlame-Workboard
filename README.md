# 星焰作业板 · StarFlame Workboard

面向中小学课堂的作业看板系统：教室一体机 / 老师设备 / 学生设备通过「班级码 + 授权码」接入，实时同步作业、考试、模板与课程时间段。

[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-orange.svg)](./LICENSE)
![Version](https://img.shields.io/badge/version-1.2.0-blue)
![Node](https://img.shields.io/badge/node-%3E%3D20-green)

- GitHub：<https://github.com/StarFlame-Studio/StarFlame-Workboard>
- Gitee：<https://gitee.com/starflame-studio/starflame-workboard>
- 官网：<https://zy.starflameleap.com> ｜ 后台管理：<https://zyadmin.starflameleap.com>
- 桌面端下载：<https://zy.starflameleap.com/desktop/>

> 本项目以 GNU AGPL-3.0 协议开源，欢迎 Issue / PR。

## 与原项目的关系

星焰作业板是在 **Classworks**（<https://github.com/Moonrend/Classworks>）基础上的二次开发版本，并非从零实现。

- 原项目：**Classworks** — 适用于班级大屏的作业板小工具，作者 [Moonrend](https://github.com/Moonrend)，同样是 AGPL-3.0 协议开源。
- 本项目的界面版式、看板交互与核心使用场景沿用原项目，并在此之上重写了后端与数据层、补充了多端接入与运维能力，因此与原项目的「纯前端 + KV 存储」形态已不等同。

相对原项目的主要改动：

| 方向 | 改动 |
| --- | --- |
| 架构 | 由前端直连 KV 存储改为独立服务端（Express + Drizzle + MySQL + Socket.IO），数据不再依赖浏览器端 KV |
| 多端 | 拆分为作业看板（PWA）、后台管理面板、Electron 桌面端三个应用，共享 `packages/shared` 的类型与校验 |
| 设备接入 | 新增班级码 + 授权码的设备接入模型、设备在线状态与批量吊销、游客只读模式 |
| 部署运维 | 新增静默自动更新（electron-updater，win7 / win10 三通道独立更新源）、NSIS 安装器选盘与免提权安装 |
| 功能 | 新增课程时间段与上课暂停更新、考试管理、模板中心、后台数据统计等模块 |

感谢原项目作者的开源工作。按 AGPL-3.0 要求，本项目同样以 AGPL-3.0 发布，完整源码见下方仓库链接。

## 功能概览

| 模块 | 说明 |
| --- | --- |
| 作业看板 | 今日/本周作业、临时作业、状态流转（未交 / 已交 / 补交）、按班级与课程时间段分组 |
| 考试管理 | 考试安排、考场与座位、成绩录入与统计 |
| 模板中心 | 作业模板、批量套用、按学科分类 |
| 设备接入 | 班级码 + 授权码登录，设备名称可留空自动按授权码类型命名，设备在线状态与批量吊销 |
| 后台管理 | 班级 / 教师 / 学生 / 设备 / 授权码 / 数据统计，游客只读模式 |
| 桌面端 | Electron 大屏客户端，静默自动更新（electron-updater），支持 win7 / win10 / win11 |

## 技术栈

- 前端：Vue 3 + Vite + TypeScript + Vuetify 3 + Pinia + socket.io-client，PWA（vite-plugin-pwa / Workbox）
- 后台：Vue 3 + Vite + TypeScript + Vuetify 3
- 服务端：Node.js + Express + TypeScript + Drizzle ORM + MySQL + Socket.IO + JWT + Zod
- 桌面端：Electron（win10 走 33.x，win7 走 22.x）+ electron-builder（NSIS 安装器、三通道独立更新源）
- 工程：pnpm monorepo（apps/web、apps/admin、apps/server、apps/desktop、packages/shared）

## 目录结构

```
apps/
  web/        作业看板前端（PWA）
  admin/      后台管理面板
  server/     API 服务（Express + Drizzle + MySQL + Socket.IO）
  desktop/    Electron 桌面端 + NSIS 安装器脚本（build/*.nsh）+ 打包脚本
packages/
  shared/     共享类型、Zod schema、常量（APP_VERSION 单点版本源）
```

## 本地开发

需要 Node.js >= 20 与 pnpm 12。

先配置环境

```bash
pnpm install

# 复制并填写服务端环境变量（数据库、JWT 密钥、七牛等）
cp apps/server/.env.example apps/server/.env
```

再运行以下4个命令启动项目

```bash
pnpm build:shared      # 先构建共享包
pnpm dev:server        # API，默认 3002(常驻，需要单独的一个shell)
pnpm dev:web           # 作业看板，默认 3031(常驻，需要单独的一个shell)
pnpm dev:admin         # 后台管理，默认 3032(常驻，需要单独一个shell)

pnpm dev:desktop       # 桌面端启动
```

或者直接运行以下1个命令，自动运行以上4个命令

```bash
pnpm dev
```

数据库使用 MySQL，`pnpm db:generate` / `pnpm db:migrate` / `pnpm db:seed` 分别用于生成迁移、执行迁移与写入初始数据（初始管理员密码由 `SEED_PASSWORD` 环境变量决定）。

## 构建与发布

```bash
pnpm build                                   # 构建 shared + 全部应用

# 桌面端（三种通道：win7-ia32 / win10-x64 / win10-ia32）
cd apps/desktop
node scripts/pack.mjs win10-x64              # 也可 all
node scripts/build-bootstrap.mjs             # 统一引导下载安装器
```

桌面端安装包产物在 `apps/desktop/release/<channel>/`。安装器界面与默认安装路径逻辑见 `apps/desktop/build/starflame-installer.nsh`：默认装到所选磁盘的 `StarFlame\StarFlameWorkboard` 目录（C 盘落在当前用户 `%LOCALAPPDATA%` 下，全程不请求管理员权限），并在选盘页提示「若一体机开启了冰点还原，推荐安装在 C 盘以外的磁盘」。

## 版本号

版本号单点维护在 `packages/shared/src/constants.ts` 的 `APP_VERSION` / `APP_VERSION_CODE`，同时需同步 `apps/desktop/package.json` 与 `apps/web/src/lib/changelog.ts` 的更新日志。

数字版本号（`APP_VERSION_CODE`）自 v1.2.0 起改为固定四位数，每个版本递增 1：v1.2.0 = 1010、v1.2.1 = 1011；之后无论是升版本号，还是显示版本号不变、只换构建的覆盖发布（例如 1.2.1 覆盖发布 = 1012），都把上一版的值 +1 即可，不再按「主版本 × 100 + 次版本 × 10 + 修订号」计算。

界面里的版本号有两个来源，别混：桌面端必须读安装包自身的真实版本（主进程 `app.getVersion()`，经 `apps/web/src/lib/appVersion.ts` 的 `loadAppVersion()` 注入），网页端才用构建时打进 bundle 的 `APP_VERSION`。为避免「只改了版本常量却忘了重建 shared」把旧版本号打进页面，构建链有两道校验：`apps/desktop/scripts/build-renderer.mjs` 在构建渲染进程前强制重建 `@starflame/shared`；`apps/web` 的 `prebuild` 会跑 `scripts/check-shared-build.mjs` 比对源码与 `packages/shared/dist` 的版本号，不一致直接构建失败。

桌面端自动更新自 v1.2.1 起按**数字版本号**判断新旧：打包脚本把 `APP_VERSION_CODE` 作为 `versionCode` 写进各通道的 `latest.yml`，客户端按这个数字比较，`latest.yml` 没有有效构建号时才退回 semver 比较。自构建 1013 起，客户端拒绝构建号小于或等于本机的清单，即使其显示版本更高。因此哪怕显示版本号不变（例如只改了一个构建），只要 `APP_VERSION_CODE` 递增，已安装的设备也能收到更新。**每次发版都必须让 `APP_VERSION_CODE` 严格递增，否则同版本号的设备收不到新包。**

## 下载

安装包不进入版本库，统一发布在各平台的发行版附件：

GitHub 发行版的每个版本都要同时上传三个通道（`win10-x64` / `win10-ia32` / `win7-ia32`）的
安装包 `.exe` 与便携版 `.zip`，以及统一引导安装器 `StarflameWorkboard-Setup-<版本>-<构建号>.exe`；
便携版与安装包同批构建、同批上传，不能只发布安装包。

- GitHub Releases：<https://github.com/StarFlame-Studio/StarFlame-Workboard/releases>
- Gitee 发行版：<https://gitee.com/starflame-studio/starflame-workboard/releases>
- 官网下载页：<https://zy.starflameleap.com/desktop/>

## 安全说明

- 仓库不包含任何生产环境密钥：数据库连接串、JWT 密钥、七牛密钥、签名证书密码一律通过环境变量注入，见 `apps/server/.env.example`。
- 签名证书（`*.pfx`）、安装包、构建产物、内部日志均已加入 `.gitignore`。
- 发现安全问题请通过 Issue 私密反馈或邮件联系维护者，不要公开提交漏洞细节。

## 许可证

本项目基于 [GNU Affero General Public License v3.0](./LICENSE)（AGPL-3.0）开源，
Copyright © 2022-2026 焰火工作室（StarFlame Studio）。

本项目为 **Classworks**（<https://github.com/Moonrend/Classworks>，Copyright © Moonrend，AGPL-3.0）的二次开发版本，
原项目的版权与许可声明同样适用于其保留下来的部分。

AGPL-3.0 是强著佐权（strong copyleft）协议，要点：

- 你可以自由使用、修改、分发本软件，包括商业使用。
- 分发本软件或其衍生作品时，必须以同一协议开源，并提供完整对应源码。
- **通过网络向用户提供服务（SaaS / 云部署）也视同分发**：必须向这些用户提供获取源码的途径。
- 本软件按「现状」提供，不附带任何担保。

如需在闭源商业场景中使用，请联系维护者获取商业授权。
