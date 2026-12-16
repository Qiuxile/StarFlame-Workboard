<template>
  <v-main tag="div" class="welcome-scroll">
    <main class="welcome-content">
      <header class="welcome-hero">
        <div class="welcome-brand">
          <img class="brand-logo" :src="logoUrl" alt="" />
          <span>星焰作业板</span>
        </div>
        <h1>把今天交给大屏</h1>
        <p>在班级大屏集中展示作业。登录班级连接云端，或直接从本地模式开始。</p>
      </header>

      <section class="quick-start" aria-label="快速开始">
        <v-btn
          block
          class="quick-start-btn"
          color="primary"
          prepend-icon="mdi-rocket-launch-outline"
          size="large"
          variant="elevated"
          @click="openQuickStart"
        >
          快速开始
        </v-btn>
        <p class="quick-start-hint">
          第一次使用？用向导创建班级：先选云端或本地，再填班级信息，一分钟完成。
        </p>
      </section>

      <v-alert
        v-if="offline && !offlineDismissed"
        class="welcome-offline"
        closable
        density="compact"
        type="warning"
        variant="tonal"
        @click:close="offlineDismissed = true"
      >
        <strong>当前处于离线模式</strong><br />
        <span class="text-body-2">显示缓存数据，联网后将自动同步</span>
      </v-alert>

      <section class="mode-section" aria-labelledby="mode-title">
        <h2 id="mode-title">选择使用方式</h2>
        <div class="mode-grid">
          <button
            v-for="entry in entries"
            :key="entry.key"
            :class="['mode-button', 'mode-button--' + entry.key]"
            type="button"
            @click="handleEntry(entry)"
          >
            <span class="mode-icon" aria-hidden="true"><v-icon :icon="entry.icon" size="23" /></span>
            <span class="mode-copy">
              <span class="mode-title">{{ entry.title }}</span>
              <span class="mode-description">{{ entry.desc }}</span>
            </span>
            <v-icon class="mode-arrow" aria-hidden="true" :icon="entry.key === 'admin' ? 'mdi-open-in-new' : 'mdi-arrow-right'" size="20" />
          </button>
        </div>
      </section>

      <section v-if="showDesktopCard" class="desktop-card" aria-labelledby="desktop-title">
        <span class="mode-icon" aria-hidden="true"><v-icon icon="mdi-microsoft-windows" size="23" /></span>
        <div class="desktop-body">
          <h2 id="desktop-title">Windows 桌面端 <span>推荐一体机</span></h2>
          <p>支持开机自启、离线使用和一键更新。Win10 / 11 与 Win7 均有对应版本，约 70–86 MB。</p>
        </div>
        <v-btn
          class="desktop-download"
          :href="DOWNLOAD_PAGE_URL"
          prepend-icon="mdi-download"
          rel="noopener"
          target="_blank"
          variant="outlined"
        >
          前往下载页
        </v-btn>
      </section>

      <nav class="welcome-options" aria-label="其他入口">
        <v-btn
          v-for="action in actions"
          :key="action.key"
          :prepend-icon="action.icon"
          variant="text"
          @click="action.run()"
        >
          {{ action.title }}
        </v-btn>
        <v-btn prepend-icon="mdi-code-tags" variant="text" @click="aboutOpen = true">查看版本信息</v-btn>
      </nav>
    </main>

    <!-- 输入设备令牌 -->
    <v-dialog v-model="tokenOpen" max-width="500">
      <v-card>
        <v-card-title>输入设备令牌</v-card-title>
        <v-card-text>
          <p class="text-body-2 text-medium-emphasis mb-4">
            如果你之前登录过这台设备，可以粘贴令牌直接恢复，无需重新输入班级码与授权码。
          </p>
          <v-textarea
            v-model="tokenInput"
            auto-grow
            density="comfortable"
            hide-details="auto"
            label="设备令牌"
            placeholder="粘贴形如 c9f3... 的令牌"
            rows="2"
            variant="outlined"
          />
          <v-alert v-if="tokenError" class="mt-3" density="compact" type="error" variant="tonal">
            {{ tokenError }}
          </v-alert>
        </v-card-text>
        <v-card-actions class="pa-4">
          <v-spacer />
          <v-btn variant="text" @click="tokenOpen = false">取消</v-btn>
          <v-btn :loading="tokenLoading" color="primary" variant="elevated" @click="submitToken">
            验证并进入
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- 首次进入本地模式：创建本地班级 -->
    <v-dialog v-model="localClassOpen" max-width="460" persistent>
      <v-card>
        <v-card-title class="text-h6 d-flex align-center">
          <v-icon class="mr-2" color="success" icon="mdi-harddisk" />
          创建本地班级
        </v-card-title>
        <v-card-text>
          <p class="text-body-2 text-medium-emphasis mb-4">
            这是这台设备第一次使用本地模式。请先给班级起个名字，看板会用它显示班级名称。
          </p>
          <v-text-field
            v-model="localClassName"
            autofocus
            counter="30"
            density="comfortable"
            hide-details="auto"
            label="班级名称"
            maxlength="30"
            placeholder="例如：三年二班"
            variant="outlined"
            @keyup.enter="submitLocalClass"
          />
          <v-alert v-if="localClassError" class="mt-3" density="compact" type="error" variant="tonal">
            {{ localClassError }}
          </v-alert>
        </v-card-text>
        <v-card-actions class="pa-4">
          <v-spacer />
          <v-btn variant="text" @click="localClassOpen = false">取消</v-btn>
          <v-btn color="success" variant="elevated" @click="submitLocalClass">创建并进入</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- 快速开始：新建班级向导 -->
    <v-dialog v-model="quickOpen" max-width="680" persistent>
      <v-card class="quick-card">
        <v-card-title class="d-flex align-center ga-2">
          <v-icon color="primary" icon="mdi-rocket-launch-outline" />
          快速开始
          <v-spacer />
          <v-btn :disabled="quickBusy" icon="mdi-close" variant="text" @click="closeQuickStart" />
        </v-card-title>
        <v-card-text>
          <!-- 第一步：选择模式 -->
          <template v-if="quickStep === 0">
            <p class="text-body-2 text-medium-emphasis mb-4">
              班级数据存在哪里？两种模式的差别如下，创建后也可以通过数据源设置切换。
            </p>
            <div class="quick-mode-grid">
              <button
                v-for="option in quickModes"
                :key="option.key"
                :class="['quick-mode', quickMode === option.key ? 'quick-mode--active' : '']"
                type="button"
                @click="quickMode = option.key"
              >
                <span class="quick-mode-head">
                  <v-icon :icon="option.icon" size="22" />
                  <span>{{ option.title }}</span>
                  <v-chip v-if="option.badge" color="primary" size="x-small" variant="flat">{{ option.badge }}</v-chip>
                </span>
                <ul class="quick-mode-list">
                  <li v-for="line in option.lines" :key="line" :class="{ 'quick-mode-no': line.startsWith('✗') }">
                    {{ line }}
                  </li>
                </ul>
              </button>
            </div>
          </template>

          <!-- 第二步：云端模式 -->
          <template v-else-if="quickStep === 1 && quickMode === 'cloud'">
            <p class="text-body-2 text-medium-emphasis mb-4">
              填写班级信息，马上创建一个云端班级。年级与学校可以留空。
            </p>
            <v-text-field
              v-model="cloudName"
              autofocus
              counter="32"
              density="comfortable"
              hide-details="auto"
              label="班级名称"
              maxlength="32"
              placeholder="例如：三年二班"
              variant="outlined"
            />
            <div class="quick-row mt-3">
              <v-text-field
                v-model="cloudGrade"
                density="comfortable"
                hide-details="auto"
                label="年级（可选）"
                maxlength="16"
                placeholder="例如：三年级"
                variant="outlined"
              />
              <v-text-field
                v-model="cloudSchool"
                density="comfortable"
                hide-details="auto"
                label="学校（可选）"
                maxlength="64"
                placeholder="例如：星焰小学"
                variant="outlined"
              />
            </div>
            <v-alert v-if="quickError" class="mt-3" density="compact" type="error" variant="tonal">
              {{ quickError }}
            </v-alert>
            <p class="text-caption text-medium-emphasis mt-3 mb-0">
              创建后会生成班级码与教师授权码；也可以让管理员在后台分配。后台账号可以先不绑定，之后「设置 → 服务器」会提示。
            </p>
          </template>

          <!-- 第二步：本地模式 -->
          <template v-else-if="quickStep === 1 && quickMode === 'local'">
            <p class="text-body-2 text-medium-emphasis mb-4">
              本地模式不需要登录，数据只保存在这台设备上。先给班级起个名字。
            </p>
            <v-text-field
              v-model="localQuickName"
              autofocus
              counter="30"
              density="comfortable"
              hide-details="auto"
              label="班级名称"
              maxlength="30"
              placeholder="例如：三年二班"
              variant="outlined"
            />
            <v-alert v-if="quickError" class="mt-3" density="compact" type="error" variant="tonal">
              {{ quickError }}
            </v-alert>
          </template>

          <!-- 完成：云端班级已创建 -->
          <template v-else>
            <v-alert class="mb-4" density="compact" type="success" variant="tonal">
              班级「{{ createdClass?.className || cloudName }}」已创建，下面这些信息只显示一次，请妥善保存。
            </v-alert>
            <div class="quick-code-grid">
              <div class="quick-code">
                <span class="quick-code-label">班级码（登录用）</span>
                <strong class="quick-code-value">{{ createdClass?.classCode }}</strong>
                <v-btn size="small" variant="tonal" @click="copyQuickValue(createdClass?.classCode || '', '班级码')">复制</v-btn>
              </div>
              <div class="quick-code">
                <span class="quick-code-label">教师授权码（管理用）</span>
                <strong class="quick-code-value">{{ createdClass?.teacherCode }}</strong>
                <v-btn size="small" variant="tonal" @click="copyQuickValue(createdClass?.teacherCode || '', '教师授权码')">复制</v-btn>
              </div>
              <div class="quick-code">
                <span class="quick-code-label">后台绑定码</span>
                <strong class="quick-code-value">{{ createdClass?.claimCode }}</strong>
                <v-btn size="small" variant="tonal" @click="copyQuickValue(createdClass?.claimCode || '', '绑定码')">复制</v-btn>
              </div>
            </div>
            <ol class="quick-steps">
              <li>打开后台管理面板，用星焰通行证登录；</li>
              <li>进入「班级管理」，点「绑定班级」，粘贴上面的绑定码；</li>
              <li>回到大屏，用班级码 + 教师授权码登录，即可开始使用。</li>
            </ol>
            <p class="text-caption text-medium-emphasis mb-0">
              暂时不绑定也可以先登录使用，之后在「设置 → 服务器」里会一直提示。
            </p>
          </template>
        </v-card-text>
        <v-card-actions class="pa-4">
          <v-btn v-if="quickStep === 1" variant="text" @click="quickStep = 0">上一步</v-btn>
          <v-spacer />
          <template v-if="quickStep === 0">
            <v-btn color="primary" :disabled="!quickMode" variant="elevated" @click="quickStep = 1">下一步</v-btn>
          </template>
          <template v-else-if="quickStep === 1">
            <v-btn
              color="primary"
              :loading="quickBusy"
              variant="elevated"
              @click="quickMode === 'cloud' ? submitQuickCloud() : submitQuickLocal()"
            >
              创建班级
            </v-btn>
          </template>
          <template v-else>
            <v-btn variant="text" @click="closeQuickStart">稍后绑定</v-btn>
            <v-btn color="primary" prepend-icon="mdi-arrow-right" variant="elevated" @click="enterCreatedClass">
              用班级码登录
            </v-btn>
          </template>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- 版本信息 -->
    <v-dialog v-model="aboutOpen" max-width="420">
      <v-card>
        <v-card-title>关于星焰作业板</v-card-title>
        <v-card-text>
          <v-table density="compact">
            <tbody>
              <tr><td class="text-medium-emphasis">产品</td><td>星焰作业板</td></tr>
              <tr><td class="text-medium-emphasis">定位</td><td>适用于班级大屏的作业展示工具</td></tr>
              <tr><td class="text-medium-emphasis">版本</td><td>{{ appVersion }}</td></tr>
              <tr><td class="text-medium-emphasis">接口</td><td>{{ apiBase }}</td></tr>
            </tbody>
          </v-table>
        </v-card-text>
        <v-card-actions class="pa-4">
          <v-spacer />
          <v-btn variant="text" @click="aboutOpen = false">关闭</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-snackbar v-model="snack.show" :color="snack.color" timeout="2600">{{ snack.text }}</v-snackbar>
  </v-main>
</template>

<script setup lang="ts">
import logoUrl from '@/assets/logo.svg'
import { computed, onMounted, reactive, ref } from 'vue'
import { DEVICE_TOKEN_STORAGE_KEY } from '@starflame/shared'
import { apiBase, getData, postData } from '@/lib/api'
import { ADMIN_PANEL_URL } from '@/lib/adminPanel'
import { appVersion, loadAppVersion } from '@/lib/appVersion'
import { navigate, ROUTES } from '@/lib/nav'
import { captureSnapshot, createLocalClass, ensureLocalBoard, hasLocalClass, setMode } from '@/lib/dataSource'
import { isDesktop } from '@/lib/platform'

/** 桌面端下载页（与网页端同源部署，目录 /desktop/） */
const DOWNLOAD_PAGE_URL = '/desktop/'
/** 桌面端应用内不再提示下载自己 */
const showDesktopCard = computed(() => !isDesktop)

const offline = ref(!navigator.onLine)
const offlineDismissed = ref(false)
const tokenOpen = ref(false)
const tokenInput = ref('')
const tokenError = ref('')
const tokenLoading = ref(false)
const aboutOpen = ref(false)
const localClassOpen = ref(false)
const localClassName = ref('')
const localClassError = ref('')
const snack = reactive({ show: false, text: '', color: 'success' })

interface QuickClassResult {
  classId: string
  className?: string
  classCode: string
  classUid: string
  claimCode: string
  terminalCode: string
  teacherCode: string
}

const quickOpen = ref(false)
const quickStep = ref<0 | 1 | 2>(0)
const quickMode = ref<'' | 'cloud' | 'local'>('')
const quickBusy = ref(false)
const quickError = ref('')
const cloudName = ref('')
const cloudGrade = ref('')
const cloudSchool = ref('')
const localQuickName = ref('')
const createdClass = ref<QuickClassResult | null>(null)

const quickModes = [
  {
    key: 'cloud' as const,
    title: '云端模式',
    icon: 'mdi-cloud-outline',
    badge: '推荐',
    lines: [
      '✓ 多台设备同步：大屏、手机、后台共用一份数据',
      '✓ 手机扫码发通知、远程管理作业',
      '✓ 作业与设置云端备份，换设备不丢',
      '✗ 需要联网，远程管理前要绑定后台账号',
    ],
  },
  {
    key: 'local' as const,
    title: '本地模式',
    icon: 'mdi-harddisk',
    badge: '',
    lines: [
      '✓ 免登录、断网也能用',
      '✓ 数据只保存在这台设备，不上传',
      '✗ 不同设备之间不同步',
      '✗ 没有后台管理功能',
    ],
  },
]

function openQuickStart(): void {
  quickStep.value = 0
  quickMode.value = ''
  quickBusy.value = false
  quickError.value = ''
  cloudName.value = ''
  cloudGrade.value = ''
  cloudSchool.value = ''
  localQuickName.value = ''
  createdClass.value = null
  quickOpen.value = true
}

function closeQuickStart(): void {
  if (quickBusy.value) return
  quickOpen.value = false
}

function quickErrorMessage(error: unknown): string {
  const candidate = error as { response?: { data?: { message?: string } }; message?: string }
  return candidate?.response?.data?.message || candidate?.message || '操作失败，请稍后重试'
}

async function submitQuickCloud(): Promise<void> {
  const name = cloudName.value.trim()
  if (!name) {
    quickError.value = '请输入班级名称'
    return
  }
  quickBusy.value = true
  quickError.value = ''
  try {
    createdClass.value = await postData<QuickClassResult>('/onboarding/quick-class', {
      name,
      grade: cloudGrade.value.trim() || null,
      school: cloudSchool.value.trim() || null,
    })
    createdClass.value.className = name
    quickStep.value = 2
  } catch (error) {
    quickError.value = quickErrorMessage(error)
  } finally {
    quickBusy.value = false
  }
}

function submitQuickLocal(): void {
  const name = localQuickName.value.trim()
  if (!name) {
    quickError.value = '请输入班级名称'
    return
  }
  createLocalClass(name)
  quickOpen.value = false
  setMode('local')
  navigate('board')
}

function enterCreatedClass(): void {
  const result = createdClass.value
  if (!result) return
  const query = new URLSearchParams({ c: result.classCode, k: result.teacherCode, autoAuth: '0' })
  window.location.href = `/bind?${query.toString()}`
}

async function copyQuickValue(value: string, label: string): Promise<void> {
  if (!value) return
  try {
    await navigator.clipboard.writeText(value)
    snack.text = label + '已复制'
    snack.color = 'success'
  } catch {
    snack.text = '复制失败，请手动选择复制'
    snack.color = 'warning'
  }
  snack.show = true
}

const hasToken = computed(() => Boolean(localStorage.getItem(DEVICE_TOKEN_STORAGE_KEY)))

/**
 * 进入本地模式：在线且已绑定设备时顺手抓一份最新快照；
 * 未登录 / 无网络 / 本机完全没有缓存时也能进——此时生成一份空白本地看板。
 * 这台设备第一次进本地模式（没有任何本地班级）时，先让用户输入班级名称创建班级。
 */
async function enterLocalMode(): Promise<void> {
  const canFetch = navigator.onLine && Boolean(localStorage.getItem(DEVICE_TOKEN_STORAGE_KEY))
  const snapshot = canFetch ? await captureSnapshot() : null
  if (!snapshot && !hasLocalClass()) {
    localClassName.value = ''
    localClassError.value = ''
    localClassOpen.value = true
    return
  }
  if (!snapshot) ensureLocalBoard()
  setMode('local')
  navigate('board')
}

/** 首次进入本地模式：按输入的班级名建本地班级，随后进入看板 */
function submitLocalClass(): void {
  const name = localClassName.value.trim()
  if (!name) {
    localClassError.value = '请输入班级名称'
    return
  }
  createLocalClass(name)
  localClassOpen.value = false
  setMode('local')
  navigate('board')
}

interface Entry {
  key: string
  title: string
  desc: string
  icon: string
  color: string
  gradient?: string
  badge?: string
  disabled?: boolean
  run: () => void
}

const entries = computed<Entry[]>(() => [
  {
    key: 'new',
    title: '登录班级',
    desc: '用班级码登录。填写授权码可按权限管理看板。',
    icon: 'mdi-key-variant',
    color: 'primary',
    gradient: 'gradient-new',
    badge: 'NEW',
    run: () => navigate('bind'),
  },
  {
    key: 'local',
    title: '使用本地模式',
    desc: '免登录，断网也能用。之后登录可连接班级云端。',
    icon: 'mdi-harddisk',
    color: 'success',
    gradient: 'gradient-registered',
    run: () => {
      void enterLocalMode()
    },
  },
  {
    key: 'admin',
    title: '后台管理面板',
    desc: '可注册新班级并配置授权码',
    icon: 'mdi-view-dashboard-edit-outline',
    color: 'info',
    run: () => {
      window.open(ADMIN_PANEL_URL, '_blank', 'noopener')
    },
  },
])

const actions = [
  {
    key: 'bind',
    title: '使用班级码登录',
    icon: 'mdi-key-variant',
    run: () => navigate('bind'),
  },
  {
    key: 'token',
    title: '输入设备令牌',
    icon: 'mdi-shield-key-outline',
    run: () => {
      tokenError.value = ''
      tokenOpen.value = true
    },
  },

  {
    key: 'board',
    title: hasToken.value ? '我已绑定，直接进入' : '进入作业看板',
    icon: 'mdi-monitor-dashboard',
    run: () => {
      if (hasToken.value) navigate('board')
      else navigate('bind')
    },
  },
]

function handleEntry(entry: Entry): void {
  if (entry.disabled) {
    snack.text = '请先完成设备登录'
    snack.color = 'warning'
    snack.show = true
    return
  }
  entry.run()
}

/** 校验令牌是否有效：请求 /device/me，成功即写入本地 */
async function submitToken(): Promise<void> {
  if (tokenLoading.value) return
  const token = tokenInput.value.trim()
  if (!token) {
    tokenError.value = '请粘贴设备令牌'
    return
  }
  tokenLoading.value = true
  tokenError.value = ''
  const previous = localStorage.getItem(DEVICE_TOKEN_STORAGE_KEY)
  localStorage.setItem(DEVICE_TOKEN_STORAGE_KEY, token)
  try {
    await getData('/device/me')
    window.location.href = ROUTES.board
  } catch (e) {
    if (previous) localStorage.setItem(DEVICE_TOKEN_STORAGE_KEY, previous)
    else localStorage.removeItem(DEVICE_TOKEN_STORAGE_KEY)
    tokenError.value = e instanceof Error ? e.message : '令牌无效或已失效'
  } finally {
    tokenLoading.value = false
  }
}

onMounted(() => {
  window.addEventListener('online', () => { offline.value = false })
  window.addEventListener('offline', () => { offline.value = true })
  void loadAppVersion()
})
</script>
<style scoped>
.welcome-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  background: var(--bg-page-accent), var(--bg-page);
  color: var(--text-1);
}

.welcome-content {
  max-width: 1000px;
  margin-inline: auto;
  padding: clamp(18px, 4vw, 48px) clamp(16px, 4vw, 32px) calc(68px + env(safe-area-inset-bottom));
}

.welcome-hero {
  padding: clamp(22px, 5vw, 50px);
  border: 1px solid var(--border-strong);
  border-radius: var(--r-xl);
  background: radial-gradient(ellipse at 100% 0%, var(--brand-soft), transparent 68%), var(--bg-card);
}

.welcome-brand {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: var(--fs-base);
  font-weight: 750;
  letter-spacing: 0.04em;
}

.brand-logo {
  width: 42px;
  height: 42px;
  border-radius: var(--r-xs);
  box-shadow: var(--shadow-sm);
}

.welcome-hero h1 {
  margin: 16px 0 8px;
  font-size: clamp(1.95rem, 5.8vw, 3.15rem);
  line-height: 1.18;
  letter-spacing: -0.035em;
}

.welcome-hero p,
.desktop-card p {
  max-width: 40rem;
  color: var(--text-2);
  font-size: var(--fs-md);
  line-height: 1.65;
}

.welcome-offline,
.mode-section {
  margin-top: clamp(18px, 4vw, 28px);
}

.mode-section h2 {
  margin-bottom: 10px;
  font-size: var(--fs-lg);
}

.mode-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.mode-button {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  gap: 12px;
  align-items: center;
  width: 100%;
  min-height: 96px;
  padding: 16px;
  border: 1px solid var(--border-strong);
  border-radius: var(--r-md);
  background: var(--bg-card);
  color: var(--text-1);
  text-align: start;
  cursor: pointer;
}

.mode-button--new {
  border-color: color-mix(in srgb, var(--brand-2) 43%, var(--border-strong));
  background: color-mix(in srgb, var(--brand-soft) 52%, var(--bg-card));
}

.mode-button--admin {
  grid-column: 1 / -1;
  min-height: 70px;
}

.mode-button:hover {
  border-color: var(--brand-2);
  background: var(--bg-hover);
}

.mode-button:focus-visible {
  outline: 2px solid var(--brand-2);
  outline-offset: 3px;
}

.mode-title,
.mode-description {
  display: block;
}

.mode-title {
  font-weight: 750;
}

.mode-description {
  margin-top: 4px;
  color: var(--text-2);
  font-size: var(--fs-sm);
  line-height: 1.5;
}

.mode-icon {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: var(--r-xs);
  background: var(--bg-card-sub);
  color: var(--text-2);
}

.mode-button--new .mode-icon {
  background: var(--grad-brand-btn);
  color: white;
}

.mode-arrow { color: var(--text-2); }

.desktop-card {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  margin-top: 20px;
  padding: 16px;
  border: 1px solid var(--border-strong);
  border-radius: var(--r-md);
  background: var(--bg-card-sub);
}

.desktop-card h2 { font-size: var(--fs-base); }
.desktop-card p { margin-top: 4px; font-size: var(--fs-sm); }
.desktop-card h2 span {
  display: inline-block;
  margin-inline-start: 4px;
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--brand-soft);
  color: var(--text-2);
  font-size: var(--fs-2xs);
  white-space: nowrap;
}

.welcome-options {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 14px;
}

.welcome-options :deep(.v-btn),
.desktop-download { min-height: 44px; }

@media (max-width: 620px) {
  .mode-grid { grid-template-columns: minmax(0, 1fr); gap: 8px; }
  .mode-button { min-height: 74px; padding: 12px; }
  .desktop-card { grid-template-columns: auto minmax(0, 1fr); align-items: start; }
  .desktop-download { grid-column: 2; justify-self: start; }
  .welcome-options { gap: 0; }
  .welcome-options :deep(.v-btn) { padding-inline: 8px; }
}

.quick-start { display: grid; gap: 6px; margin: 2px 0 6px; }
.quick-start-btn { min-height: 52px; font-size: 1.02rem; letter-spacing: 0.04em; }
.quick-start-hint { margin: 0; color: var(--text-3, rgba(0, 0, 0, 0.6)); font-size: var(--fs-sm, 0.85rem); text-align: center; }
.quick-card { overflow: hidden; }
.quick-mode-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.quick-mode { text-align: left; border: 2px solid rgba(127, 127, 127, 0.28); border-radius: 14px; padding: 12px; background: rgba(127, 127, 127, 0.06); cursor: pointer; transition: border-color 0.15s, box-shadow 0.15s; }
.quick-mode--active { border-color: rgb(var(--v-theme-primary)); box-shadow: 0 6px 18px rgba(var(--v-theme-primary), 0.18); }
.quick-mode-head { display: flex; align-items: center; gap: 6px; font-weight: 700; }
.quick-mode-list { margin: 8px 0 0; padding: 0; list-style: none; display: grid; gap: 4px; color: var(--text-2, rgba(0, 0, 0, 0.75)); font-size: var(--fs-sm, 0.85rem); }
.quick-mode-no { opacity: 0.55; }
.quick-row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.quick-code-grid { display: grid; gap: 10px; }
.quick-code { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 2px 12px; border: 1px solid rgba(127, 127, 127, 0.3); border-radius: 12px; padding: 8px 12px; }
.quick-code-label { grid-column: 1; font-size: 0.75rem; color: var(--text-3, rgba(0, 0, 0, 0.6)); }
.quick-code-value { grid-column: 1; font-size: 1.15rem; letter-spacing: 0.08em; }
.quick-code :deep(.v-btn) { grid-row: 1 / span 2; }
.quick-steps { margin: 14px 0 8px; padding-left: 20px; color: var(--text-2, rgba(0, 0, 0, 0.75)); font-size: var(--fs-sm, 0.85rem); display: grid; gap: 4px; }
@media (max-width: 640px) {
  .quick-mode-grid,
  .quick-row { grid-template-columns: 1fr; }
}
</style>
