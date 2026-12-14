#!/usr/bin/env node
/**
 * 给 Linux 发布产物做自签名（GPG）。
 *
 * 做的事：
 *  1. deb：重写 ar 归档，把 `_gpgorigin` 签名（SHA-512）作为最后一个成员写进包，
 *     等于 debsigs --sign=origin，但显式用 SHA-512，避开 debsig-verify 拒绝 SHA-1 的问题。
 *  2. 同步 latest-linux.yml 里 deb 的 sha512 / size（签名后字节变了）。
 *  3. 生成 SHA256SUMS，并对 AppImage / deb / latest-linux.yml / SHA256SUMS 各出一份
 *     `*.asc` 分离签名（AppImage 没有内嵌签名位，这是官方推荐的校验方式）。
 *  4. 导出公钥 + debsig 校验政策到 release 目录，便于使用者验证。
 *
 * 用法：
 *   node apps/desktop/scripts/sign-linux.mjs [linux-x64]
 * 环境变量：
 *   SF_SIGN_KEY  指定 GPG 密钥指纹（默认按 dev@starflameleap.com 找第一个签名密钥）
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const channel = process.argv[2] || 'linux-x64'
const root = resolve(import.meta.dirname, '..')
const dir = join(root, 'release', channel)
const KEY_EMAIL = 'dev@starflameleap.com'

function fail(message) {
  console.error(`[sign] ${message}`)
  process.exit(1)
}

function run(cmd, args) {
  return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

function runBuffer(cmd, args) {
  return execFileSync(cmd, args, { encoding: 'buffer', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024 })
}

if (!existsSync(dir)) fail(`发布目录不存在：${dir}（先跑 pack.mjs ${channel}）`)

const manifestPath = join(dir, 'latest-linux.yml')
const manifestText = existsSync(manifestPath) ? readFileSync(manifestPath, 'utf8') : ''
// 目录里会保留历史版本的包（例如 1022 旧包），优先按最新清单里的文件名取，
// 避免把旧 deb 当成这次要签的产物（1022 排序在 1023 前面）。
function fromManifest(ext) {
  const m = manifestText.match(new RegExp(`- url: ([^\\n]+\\.${ext})`))
  return m ? m[1].trim() : ''
}
const files = readdirSync(dir)
const debName = fromManifest('deb') || files.filter((n) => n.endsWith('.deb')).sort().pop()
const appImageName = fromManifest('AppImage') || files.filter((n) => n.endsWith('.AppImage')).sort().pop()
if (!debName) fail('没有找到 .deb')
const debPath = join(dir, debName)
const appImagePath = appImageName ? join(dir, appImageName) : null

// ---------- GPG 密钥 ----------
const fingerprint =
  process.env.SF_SIGN_KEY ||
  (() => {
    const cols = run('gpg', ['--batch', '--with-colons', '--list-secret-keys', KEY_EMAIL]).split('\n')
    const fpr = cols.find((line) => line.startsWith('fpr:'))
    if (!fpr) fail(`找不到签名私钥（${KEY_EMAIL}），先用 gpg --gen-key 生成`)
    return fpr.split(':')[9]
  })()
if (!/^[0-9A-F]{16,40}$/i.test(fingerprint)) fail(`密钥指纹不合法：${fingerprint}`)
console.log(`[sign] 使用密钥 ${fingerprint}`)

// ---------- ar 解析 / 重写 ----------
const AR_HEADER = 60

function parseDeb(buf) {
  if (buf.subarray(0, 8).toString('latin1') !== '!<arch>\n') fail(`${debName} 不是 ar 归档`)
  const members = []
  let offset = 8
  while (offset + AR_HEADER <= buf.length) {
    const header = buf.subarray(offset, offset + AR_HEADER)
    const name = header.subarray(0, 16).toString('latin1').trim().replace(/\/$/, '')
    const size = Number.parseInt(header.subarray(48, 58).toString('latin1').trim(), 10)
    if (!Number.isFinite(size) || size < 0) fail('无法解析 ar 成员大小')
    const dataStart = offset + AR_HEADER
    const data = buf.subarray(dataStart, dataStart + size)
    members.push({ name, header, data })
    offset = dataStart + size + (size % 2)
  }
  return members
}

function makeHeader(name, size) {
  const field = (text, width) => text.padEnd(width, ' ').slice(0, width)
  const mtime = Math.floor(Date.now() / 1000)
  return Buffer.from(
    field(name, 16) + field(String(mtime), 12) + field('0', 6) + field('0', 6) + field('100644', 8) + field(String(size), 10) + '`\n',
    'latin1',
  )
}

function buildDeb(members) {
  const chunks = [Buffer.from('!<arch>\n', 'latin1')]
  for (const member of members) {
    chunks.push(member.header, member.data)
    if (member.data.length % 2 === 1) chunks.push(Buffer.from('\n', 'latin1'))
  }
  return Buffer.concat(chunks)
}

function signPayload(fingerprint, payload) {
  const tmp = join(dir, '.sign-payload.tmp')
  const sig = join(dir, '.sign-payload.tmp.sig')
  writeFileSync(tmp, payload)
  try {
    run('gpg', ['--batch', '--yes', '--detach-sign', '--digest-algo', 'SHA512', '--default-key', fingerprint, '--output', sig, tmp])
    return readFileSync(sig)
  } finally {
    rmSync(tmp, { force: true })
    rmSync(sig, { force: true })
  }
}

// ---------- deb 内嵌签名 ----------
const debBytes = readFileSync(debPath)
const members = parseDeb(debBytes)
const byName = new Map(members.map((m) => [m.name, m]))
const control = members.find((m) => /^control\.tar(\.gz|\.xz)?$/.test(m.name))
const data = members.find((m) => /^data\.tar(\.gz|\.xz|\.bz2|\.lzma)?$/.test(m.name))
if (!byName.has('debian-binary') || !control || !data) fail('deb 缺少 debian-binary/control/data 成员')

const payload = Buffer.concat([byName.get('debian-binary').data, control.data, data.data])
const signature = signPayload(fingerprint, payload)

// 去掉旧签名，保留其余成员顺序，把新签名放最后（与 debsigs 一致）
const nextMembers = members.filter((m) => m.name !== '_gpgorigin')
nextMembers.push({ name: '_gpgorigin', header: makeHeader('_gpgorigin', signature.length), data: signature })
writeFileSync(debPath, buildDeb(nextMembers))
console.log(`[sign] deb 已内嵌 _gpgorigin 签名（SHA-512，${signature.length} 字节）`)

// ---------- 同步 latest-linux.yml 的 deb 摘要 ----------
function sha512Base64(path) {
  return createHash('sha512').update(readFileSync(path)).digest('base64')
}

if (existsSync(manifestPath)) {
  const yml = readFileSync(manifestPath, 'utf8')
  const size = statSync(debPath).size
  const pattern = new RegExp(
    `(- url: ${debName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n\\s+sha512: )([^\\n]+)(\\n\\s+size: )\\d+`,
  )
  if (!pattern.test(yml)) fail(`latest-linux.yml 里找不到 ${debName} 的条目`)
  writeFileSync(manifestPath, yml.replace(pattern, `$1${sha512Base64(debPath)}$3${size}`))
  console.log(`[sign] latest-linux.yml 已同步 deb 的 sha512 / size（${size} 字节）`)
}

// ---------- SHA256SUMS + 分离签名 ----------
const checksumTargets = files.filter(
  (n) =>
    !n.endsWith('.asc') &&
    !n.startsWith('SHA256SUMS') &&
    !n.startsWith('.sign-') &&
    statSync(join(dir, n)).isFile(),
)
const sums = checksumTargets
  .map((name) => `${createHash('sha256').update(readFileSync(join(dir, name))).digest('hex')}  ${name}`)
  .sort()
  .join('\n')
writeFileSync(join(dir, 'SHA256SUMS'), sums + '\n')

const detached = ['SHA256SUMS', ...(appImageName ? [appImageName] : []), debName]
if (existsSync(manifestPath)) detached.push('latest-linux.yml')
for (const name of detached) {
  const target = join(dir, name)
  run('gpg', ['--batch', '--yes', '--armor', '--detach-sign', '--digest-algo', 'SHA512', '--default-key', fingerprint, '--output', `${target}.asc`, target])
}
console.log(`[sign] 已生成 SHA256SUMS 与 ${detached.length} 个 .asc 分离签名`)

// ---------- 公钥与 debsig 政策 ----------
mkdirSync(join(dir, 'debsig'), { recursive: true })
writeFileSync(join(dir, 'starflame-signing-key.asc'), run('gpg', ['--batch', '--armor', '--export', fingerprint]) + '\n')
writeFileSync(join(dir, 'debsig', 'starflame.gpg'), runBuffer('gpg', ['--batch', '--export', fingerprint]))
writeFileSync(
  join(dir, 'debsig', 'starflame.pol'),
  `<?xml version="1.0"?>
<!DOCTYPE Policy SYSTEM "https://www.debian.org/debsig/1.0/policy.dtd">
<Policy xmlns="https://www.debian.org/debsig/1.0/">
  <Origin Name="starflame" id="${fingerprint}" Description="星焰作业板 自签名政策"/>
  <Selection>
    <Required Type="origin" File="starflame.gpg" id="${fingerprint}"/>
  </Selection>
  <Verification MinOptional="0">
    <Required Type="origin" File="starflame.gpg" id="${fingerprint}"/>
  </Verification>
</Policy>
`,
)
// ---------- 校验 ----------
try {
  const verified = run('debsig-verify', ['--quiet', debPath])
  console.log('[sign] debsig-verify 通过', verified)
} catch (error) {
  console.warn('[sign] debsig-verify 未通过（本机可能没装 /etc/debsig 政策）：', String(error.stderr || error.message).trim())
}
for (const name of detached) {
  run('gpg', ['--batch', '--verify', `${join(dir, name)}.asc`, join(dir, name)])
}
console.log('[sign] 所有分离签名校验通过')

if (appImagePath) console.log(`[sign] AppImage：${appImagePath}`)
console.log(`[sign] 完成 → ${dir}`)
