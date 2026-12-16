<template>
  <v-main tag="div" class="thome-scroll">
    <main class="thome-content">
      <header class="thome-hero">
        <div class="thome-brand">
          <img class="brand-logo" :src="logoUrl" alt="" />
          <div class="thome-brand-copy">
            <span class="thome-brand-name">星焰作业板 · 教师端</span>
            <span class="thome-brand-sub">{{ className }}</span>
          </div>
        </div>
        <v-btn
          class="thome-theme"
          :aria-label="isDark ? '切换到亮色模式' : '切换到暗色模式'"
          :icon="isDark ? 'mdi-weather-night' : 'mdi-weather-sunny'"
          title="切换深色/浅色模式"
          variant="text"
          @click="onToggleTheme"
        />
        <h1>今天要做什么？</h1>
        <p>布置作业、发送通知、管理班级，都从这里开始。</p>
      </header>

      <section class="thome-primary" aria-labelledby="thome-primary-title">
        <h2 id="thome-primary-title">常用操作</h2>
        <div class="primary-grid">
          <button
            v-for="item in primaryActions"
            :key="item.key"
            :class="['primary-card', 'primary-card--' + item.key]"
            type="button"
            @click="item.run()"
          >
            <span class="primary-icon" aria-hidden="true"><v-icon :icon="item.icon" size="28" /></span>
            <span class="primary-title">{{ item.title }}</span>
            <span class="primary-desc">{{ item.desc }}</span>
            <v-icon class="primary-arrow" aria-hidden="true" :icon="item.external ? 'mdi-open-in-new' : 'mdi-arrow-right'" size="20" />
          </button>
        </div>
      </section>

      <section class="thome-secondary" aria-labelledby="thome-secondary-title">
        <h2 id="thome-secondary-title">更多工具</h2>
        <div class="secondary-grid">
          <button
            v-for="item in secondaryActions"
            :key="item.key"
            class="secondary-button"
            type="button"
            @click="item.run()"
          >
            <v-icon :icon="item.icon" size="20" />
            <span>{{ item.title }}</span>
          </button>
        </div>
      </section>
    </main>

    <!-- 随机点名：与看板同一套组件，设置与名单都读当前班级 -->
    <random-picker
      v-model="randomOpen"
      :attendance="attendanceStatus"
      :default-count="randomDefaultCountSetting"
      :default-exclude-absent="randomExcludeAbsentDefault"
      :default-exclude-excluded="randomExcludeExcludedSetting"
      :default-exclude-late="randomExcludeLateSetting"
      :default-mode="randomPickerModeSetting"
      :max-number="randomMaxNumberSetting"
      :min-number="randomMinNumberSetting"
      :spin-animation="randomAnimationSetting"
      :students="board.students"
    />

    <urgent-notification-dialog v-model="notifyOpen" @sent="onNoticeSent" />

    <homework-transfer-dialog v-model="transferOpen" />

    <v-snackbar v-model="snack.show" :color="snack.color" timeout="2600">{{ snack.text }}</v-snackbar>
  </v-main>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import logoUrl from '@/assets/logo.svg'
import { getData } from '@/lib/api'
import { ADMIN_PANEL_URL } from '@/lib/adminPanel'
import { ds } from '@/lib/dataSource'
import { localSettings } from '@/lib/localSettings'
import { markTeacherHomeVisited, navigate, ROUTES } from '@/lib/nav'
import { settingsCloudSyncEnabled } from '@/lib/settingsScope'
import {
  boolSetting,
  intSetting,
  randomExcludeAbsentSetting,
  randomModeSetting,
} from '@/lib/settingsCompat'
import { applyStoredTheme, currentTheme, toggleTheme, type ThemeMode } from '@/lib/theme'
import { useBoardStore } from '@/stores/board'
import { useSessionStore } from '@/stores/session'
import RandomPicker from '@/components/RandomPicker.vue'
import UrgentNotificationDialog from '@/components/UrgentNotificationDialog.vue'
import HomeworkTransferDialog from '@/components/home/HomeworkTransferDialog.vue'

const session = useSessionStore()
const board = useBoardStore()

const themeMode = ref<ThemeMode>(currentTheme())
const isDark = computed(() => themeMode.value === 'dark')
const randomOpen = ref(false)
const notifyOpen = ref(false)
const transferOpen = ref(false)
const attendanceStatus = ref<Record<string, string>>({})
const snack = reactive({ show: false, text: '', color: 'success' })

const className = computed(() => session.classInfo?.name || board.data?.class?.name || '未命名班级')

/** 与看板一致：非一体机设备（教师手机 / 办公电脑）的设置只在本机生效，读取时要叠上本机值 */
const settings = computed(() => {
  const base = (board.data?.settings ?? {}) as Record<string, unknown>
  if (settingsCloudSyncEnabled.value) return base
  return { ...base, ...localSettings.value }
})

const randomPickerModeSetting = computed(() => randomModeSetting(settings.value))
const randomExcludeAbsentDefault = computed(() => randomExcludeAbsentSetting(settings.value))
const randomExcludeExcludedSetting = computed(() =>
  boolSetting(settings.value, 'randomPicker.excludeExcluded', true),
)
const randomDefaultCountSetting = computed(() =>
  intSetting(settings.value, 'randomPicker.defaultCount', 1, 1, 20),
)
const randomMinNumberSetting = computed(() => intSetting(settings.value, 'randomPicker.minNumber', 1, 1, 99))
const randomMaxNumberSetting = computed(() => intSetting(settings.value, 'randomPicker.maxNumber', 60, 1, 200))
const randomExcludeLateSetting = computed(() => boolSetting(settings.value, 'randomPicker.excludeLate', false))
const randomAnimationSetting = computed(() => boolSetting(settings.value, 'randomPicker.animation', true))

/** 本地数据模式没有通知服务；只读授权码（家长 / 学生 / 游客）不允许发通知 */
const noticeSupported = computed(() => !session.readOnly && ds.mode !== 'local')

interface HomeAction {
  key: string
  title: string
  desc: string
  icon: string
  external?: boolean
  run: () => void
}

const primaryActions: HomeAction[] = [
  {
    key: 'board',
    title: '查看 / 布置作业',
    desc: '进入作业看板，查看今天的内容并直接编辑',
    icon: 'mdi-monitor-dashboard',
    run: () => {
      // 标记已逛过首页：本标签页内再回到看板不会被弹回首页
      markTeacherHomeVisited()
      navigate('board')
    },
  },
  {
    key: 'notify',
    title: '发送通知',
    desc: '向班级设备推送通知，可定时、置顶或整屏展示',
    icon: 'mdi-bullhorn-outline',
    run: () => openNoticeDialog(),
  },
  {
    key: 'admin',
    title: '管理后台',
    desc: '注册班级、配置授权码与设备，在新标签页打开',
    icon: 'mdi-view-dashboard-edit-outline',
    external: true,
    run: () => {
      window.open(ADMIN_PANEL_URL, '_blank', 'noopener')
    },
  },
]

const secondaryActions: HomeAction[] = [
  {
    key: 'exams',
    title: '考试看板',
    desc: '',
    icon: 'mdi-calendar-check',
    run: () => {
      markTeacherHomeVisited()
      navigate('exams')
    },
  },
  {
    key: 'list',
    title: '名单管理',
    desc: '',
    icon: 'mdi-account-group',
    run: () => {
      markTeacherHomeVisited()
      navigate('list')
    },
  },
  {
    key: 'random',
    title: '随机点名',
    desc: '',
    icon: 'mdi-dice-multiple',
    run: () => {
      randomOpen.value = true
    },
  },
  {
    key: 'templates',
    title: '作业模板',
    desc: '',
    icon: 'mdi-book-open-variant',
    run: () => {
      markTeacherHomeVisited()
      navigate('templates')
    },
  },
  {
    key: 'transfer',
    title: '导入 / 导出',
    desc: '',
    icon: 'mdi-swap-vertical-bold',
    run: () => {
      transferOpen.value = true
    },
  },
  {
    key: 'settings',
    title: '设置',
    desc: '',
    icon: 'mdi-cog',
    run: () => {
      markTeacherHomeVisited()
      navigate('settings')
    },
  },
]

function notify(text: string, color = 'success'): void {
  snack.text = text
  snack.color = color
  snack.show = true
}

function openNoticeDialog(): void {
  if (!noticeSupported.value) {
    notify(
      session.readOnly ? '当前授权码为只读，不能发送通知' : '本地数据模式不支持发送通知，切换到服务器数据后即可使用',
      'warning',
    )
    return
  }
  notifyOpen.value = true
}

function onNoticeSent(): void {
  notify('通知已发送')
  void board.refresh()
}

function onToggleTheme(event: MouseEvent): void {
  const point = { x: event.clientX, y: event.clientY }
  themeMode.value = toggleTheme(point)
}

/** 随机点名要按当天考勤排除缺勤 / 迟到学生，首页同样拉一份 */
async function refreshAttendance(): Promise<void> {
  try {
    const result = await getData<{ records: Array<{ studentId: string; status: string }> }>('/board/attendance', {
      date: board.date,
    })
    const map: Record<string, string> = {}
    for (const record of result.records) map[record.studentId] = record.status
    attendanceStatus.value = map
  } catch {
    // 考勤拿不到不阻塞首页：点名弹窗按「不排除」处理
  }
}

onMounted(async () => {
  applyStoredTheme()
  themeMode.value = currentTheme()
  try {
    await session.loadMe()
  } catch {
    // 拦截器会把失效令牌带回欢迎页
    return
  }
  // 首页只给教师码登录的设备：其它角色（一体机 / 学生 / 家长 / 游客）直接回看板
  if (session.role !== 'teacher') {
    window.location.replace(ROUTES.board)
    return
  }
  markTeacherHomeVisited()
  await board.refresh()
  await refreshAttendance()
})
</script>

<style scoped>
.thome-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  background: var(--bg-page-accent), var(--bg-page);
  color: var(--text-1);
}

.thome-content {
  max-width: 1120px;
  margin-inline: auto;
  padding: clamp(18px, 4vw, 44px) clamp(16px, 4vw, 32px) calc(68px + env(safe-area-inset-bottom));
}

.thome-hero {
  position: relative;
  padding: clamp(20px, 4.5vw, 40px);
  border: 1px solid var(--border-strong);
  border-radius: var(--r-xl);
  background: radial-gradient(ellipse at 100% 0%, var(--brand-soft), transparent 68%), var(--bg-card);
}

.thome-brand {
  display: flex;
  align-items: center;
  gap: 12px;
}

.brand-logo {
  width: 42px;
  height: 42px;
  border-radius: var(--r-xs);
  box-shadow: var(--shadow-sm);
}

.thome-brand-copy {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.thome-brand-name {
  font-size: var(--fs-base);
  font-weight: 750;
  letter-spacing: 0.04em;
}

.thome-brand-sub {
  overflow: hidden;
  color: var(--text-2);
  font-size: var(--fs-sm);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.thome-theme {
  position: absolute;
  top: clamp(10px, 2vw, 16px);
  inset-inline-end: clamp(8px, 2vw, 14px);
}

.thome-hero h1 {
  margin: 18px 0 8px;
  font-size: clamp(1.75rem, 5.2vw, 2.7rem);
  line-height: 1.18;
  letter-spacing: -0.03em;
}

.thome-hero p {
  max-width: 40rem;
  color: var(--text-2);
  font-size: var(--fs-md);
  line-height: 1.65;
}

.thome-primary,
.thome-secondary {
  margin-top: clamp(18px, 4vw, 28px);
}

.thome-primary h2,
.thome-secondary h2 {
  margin-bottom: 10px;
  font-size: var(--fs-lg);
}

/* 三个大按钮横排；窄屏（手机）改为单列，避免文字被挤断 */
.primary-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
}

.primary-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 168px;
  padding: clamp(16px, 2.4vw, 22px);
  border: 1px solid var(--border-strong);
  border-radius: var(--r-lg);
  background: var(--bg-card);
  color: var(--text-1);
  text-align: start;
  cursor: pointer;
  transition: transform 0.16s var(--ease), border-color 0.16s var(--ease), box-shadow 0.16s var(--ease);
}

.primary-card:hover {
  transform: translateY(-2px);
  border-color: var(--brand-2);
  box-shadow: var(--shadow-md);
}

.primary-card:focus-visible {
  outline: 2px solid var(--brand-2);
  outline-offset: 3px;
}

.primary-card--board {
  border-color: color-mix(in srgb, var(--brand-2) 43%, var(--border-strong));
  background: color-mix(in srgb, var(--brand-soft) 52%, var(--bg-card));
}

.primary-icon {
  display: grid;
  place-items: center;
  width: 52px;
  height: 52px;
  border-radius: var(--r-sm);
  background: var(--bg-card-sub);
  color: var(--text-2);
}

.primary-card--board .primary-icon,
.primary-card--notify .primary-icon {
  background: var(--grad-brand-btn);
  color: white;
}

.primary-title {
  margin-top: 6px;
  font-size: var(--fs-xl);
  font-weight: 750;
  line-height: 1.3;
}

.primary-desc {
  color: var(--text-2);
  font-size: var(--fs-sm);
  line-height: 1.55;
}

.primary-arrow {
  position: absolute;
  top: clamp(14px, 2.2vw, 20px);
  inset-inline-end: clamp(12px, 2vw, 18px);
  color: var(--text-2);
}

.secondary-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.secondary-button {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  padding: 8px 16px;
  border: 1px solid var(--border-strong);
  border-radius: var(--r-pill);
  background: var(--bg-card);
  color: var(--text-1);
  font-size: var(--fs-base);
  cursor: pointer;
}

.secondary-button:hover {
  border-color: var(--brand-2);
  background: var(--bg-hover);
}

.secondary-button:focus-visible {
  outline: 2px solid var(--brand-2);
  outline-offset: 2px;
}

@media (max-width: 760px) {
  .primary-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .primary-card {
    min-height: 0;
  }
}
</style>
