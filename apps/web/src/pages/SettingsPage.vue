<template>
  <div class="settings-root">
    <v-app-bar
      class="settings-bar no-select"
      :class="{ 'sf-window-drag-bar': isDesktop }"
      elevation="0"
    >
      <template #prepend>
        <v-btn aria-label="返回看板" icon="mdi-arrow-left" title="返回看板" variant="text" @click="go('board')" />
      </template>
      <v-app-bar-title class="settings-bar-title">设置</v-app-bar-title>
      <template #append>
        <v-chip v-if="!compactNav" class="mr-3" :color="syncColor" size="small" variant="tonal" role="status">
          <v-icon start size="small">{{ syncIcon }}</v-icon>{{ syncText }}
        </v-chip>
        <v-btn v-if="!compactNav" :loading="saving" class="mr-2" color="primary" prepend-icon="mdi-cloud-upload" variant="tonal" @click="saveAll">{{ settingsCloudSyncEnabled ? '立即同步' : '保存设置' }}</v-btn>
        <v-btn v-else :loading="saving" :aria-label="settingsCloudSyncEnabled ? '立即同步' : '保存设置'" class="mr-1" icon="mdi-cloud-upload" :title="settingsCloudSyncEnabled ? '立即同步' : '保存设置'" variant="tonal" @click="saveAll" />
        <desktop-window-controls />
      </template>
    </v-app-bar>

    <v-navigation-drawer v-model="drawer" class="settings-drawer" :permanent="!compactNav" :temporary="compactNav" :width="248">
      <template #prepend>
        <div class="settings-search">
          <v-text-field
            v-model="tabQuery"
            aria-label="搜索设置项或键名"
            clearable
            density="compact"
            hide-details
            placeholder="搜索设置项或键名"
            prepend-inner-icon="mdi-magnify"
            variant="outlined"
          />
        </div>
      </template>
      <nav aria-label="设置导航">
        <!-- 输入关键词后：把「设置项」本身列出来（标题、说明、键名都能搜到），点一条直接跳过去 -->
        <template v-if="queryMode">
          <v-list class="settings-nav" density="compact" nav>
            <v-list-subheader>搜索结果 · {{ settingResults.length }} 项</v-list-subheader>
            <v-list-item
              v-for="item in settingResults"
              :key="item.key"
              class="settings-result"
              :prepend-icon="item.icon"
              :title="item.title"
              @click="jumpToSetting(item)"
            >
              <v-list-item-subtitle class="settings-result-sub">
                <span class="settings-result-key" :title="item.key">{{ item.key }}</span>
                <span class="settings-result-tab">{{ tabTitleOf(item.tab) }}</span>
              </v-list-item-subtitle>
            </v-list-item>
          </v-list>
          <!-- 分类本身也可以搜到：新加的设置分类即使还没登记到设置项索引，也能从这里进去 -->
          <v-list v-if="categoryResults.length > 0" class="settings-nav" density="compact" nav>
            <v-list-subheader>分类 · {{ categoryResults.length }} 个</v-list-subheader>
            <v-list-item
              v-for="tab in categoryResults"
              :key="'category-' + tab.value"
              :prepend-icon="tab.icon"
              :title="tab.title"
              @click="selectTab(tab.value)"
            >
              <v-list-item-subtitle>{{ tab.hint }}</v-list-item-subtitle>
            </v-list-item>
          </v-list>
          <p v-if="settingResults.length === 0 && categoryResults.length === 0" class="settings-no-results" role="status">
            没有匹配的设置项或分类，试试「音量」「壁纸」或键名 notification.volume。
          </p>
        </template>
        <!-- 未输入关键词：分类导航（输入关键词时也仍然过滤分类，保留原有习惯） -->
        <template v-else>
          <v-list v-for="section in visibleGroups" :key="section.label" class="settings-nav" nav density="compact">
            <v-list-subheader>{{ section.label }}</v-list-subheader>
            <p v-if="section.note" class="settings-nav-note">{{ section.note }}</p>
            <v-list-item
              v-for="tab in section.items"
              :key="tab.value"
              :active="activeTab === tab.value"
              :aria-current="activeTab === tab.value ? 'page' : undefined"
              color="primary"
              :prepend-icon="tab.icon"
              :title="tab.title"
              @click="selectTab(tab.value)"
            />
          </v-list>
          <p v-if="visibleGroups.length === 0" class="settings-no-results" role="status">找不到匹配的分类，试试「壁纸」或「科目」。</p>
        </template>
      </nav>
      <template #append>
        <div v-if="session.classInfo?.name || session.device?.name" class="settings-device">
          <strong>{{ session.classInfo?.name || '本机' }}</strong>
          <span v-if="session.device?.name">{{ session.device.name }}</span>
        </div>
      </template>
    </v-navigation-drawer>

    <v-main>
      <v-container class="settings-content" max-width="1024">
        <div ref="content">
          <header class="settings-heading">
            <span class="settings-heading-icon" aria-hidden="true"><v-icon :icon="currentTab.icon" /></span>
            <div class="settings-heading-text">
              <h1>{{ currentTab.title }}</h1>
              <p>{{ currentTab.hint }}</p>
            </div>
            <v-btn v-if="compactNav" aria-label="打开设置导航" aria-haspopup="true" :aria-expanded="drawer" class="settings-category" prepend-icon="mdi-menu" variant="tonal" @click="drawer = true">分类</v-btn>
          </header>
          <p v-if="compactNav" class="settings-scope" role="status"><v-icon :icon="syncIcon" size="small" />{{ syncText }}</p>
        </div>
        <template v-if="settingsLoading">
          <form-skeleton :rows-per-section="3" :sections="3" />
        </template>
        <template v-else>
        <!-- 首页 -->
        <template v-if="activeTab === 'index'">
          <settings-card icon="mdi-content-save" title="设置操作">
            <div class="d-flex flex-wrap" style="gap: 8px">
              <v-btn :loading="saving" color="primary" prepend-icon="mdi-content-save" variant="elevated" @click="saveAll">保存全部设置</v-btn>
              <v-btn prepend-icon="mdi-refresh" variant="tonal" @click="loadAll">重新加载</v-btn>
            </div>
          </settings-card>

          <settings-card icon="mdi-alert-circle-outline" title="提示">
            <v-alert class="mb-2" density="compact" type="info" variant="tonal">
              {{ settingsCloudSyncEnabled
                ? '设置会自动保存到班级云端，同一班级的所有大屏同步生效。'
                : '当前设备不是一体机（手机 / 平板 / 电脑）：设置只保存在本机，不会同步到班级云端；班级设置请在一体机上修改。' }}
            </v-alert>
            <v-alert density="compact" type="warning" variant="tonal">
              请不要使用浏览器清除站点数据，否则会导致本地配置丢失（云端数据不受影响）。
            </v-alert>
          </settings-card>

          <settings-card icon="mdi-gesture-tap" title="使用教程">
            <p class="text-body-2 text-medium-emphasis mb-2">
              重新观看基础教程：如何布置作业、调整字体大小、切换日期。下次打开作业板时教程会自动开始。
            </p>
            <p class="text-body-2 text-medium-emphasis mb-2">
              进阶教程：单独练习考试看板、随机点名{{ noticeUnsupported ? '' : '、发送通知' }}，每段都可以随时开始。
            </p>
            <template #actions>
              <v-btn color="primary" prepend-icon="mdi-play-circle" variant="tonal" @click="replayTutorial">重新观看使用教程</v-btn>
              <v-btn class="ml-2" prepend-icon="mdi-school" variant="tonal" @click="replayAdvanced">进阶教程</v-btn>
              <v-btn class="ml-2" prepend-icon="mdi-restore" variant="text" @click="restoreTutorialCard">显示首页教程卡片</v-btn>
            </template>
          </settings-card>

          <settings-card icon="mdi-link-variant" title="设备绑定">
            <p class="text-body-2 text-medium-emphasis mb-1">
              当前设备已绑定「{{ session.classInfo?.name || '未绑定' }}」，身份为「{{ session.roleText || '未知' }}」。
            </p>
            <p class="text-body-2 text-medium-emphasis mb-0">
              换教室、换授权码或想重新输入班级码时，可在这里重置；重置后会回到欢迎页重新绑定。
            </p>
            <template #actions>
              <device-binding-reset />
            </template>
          </settings-card>

          <!-- 桌面端已经是 Electron 包壳，不需要再引导下载 -->
          <desktop-app-card v-if="!isDesktop" />
          <attribution-card />
          <open-source-card />
          <about-card />
          <status-footer />
        </template>

        <!-- 服务器 -->
        <template v-else-if="activeTab === 'server'">
          <v-alert v-if="showOwnerBindingHint" class="mb-3" density="compact" type="warning" variant="tonal">
            <div class="d-flex flex-wrap align-center ga-2">
              <strong>当前班级尚未绑定后台账号</strong>
              <span class="text-body-2">
                绑定后才能在后台远程管理本班。在后台「班级管理 → 绑定班级」输入快速开始生成的绑定码即可。
              </span>
              <v-btn prepend-icon="mdi-open-in-new" size="small" variant="tonal" @click="openAdminPanelForBinding">
                打开后台
              </v-btn>
            </div>
          </v-alert>
          <data-source-card :provider="String(settings['server.provider'] ?? 'starflame-api')" @provider-changed="(v) => onSettingUpdate('server.provider', v)" />
          <kv-data-card />
        </template>

        <!-- 科目 -->
        <template v-else-if="activeTab === 'subject'">
          <subject-management-card @saved="loadSubjects" />
          <homework-template-card />
        </template>

        <!-- 花名册 -->
        <template v-else-if="activeTab === 'student'">
          <student-list-card :count="studentCount" @manage="go('list')" />
          <teacher-list-card />
        </template>

        <!-- 预配链接 -->
        <template v-else-if="activeTab === 'share'">
          <settings-link-generator />
        </template>

        <!-- 编辑 -->
        <template v-else-if="activeTab === 'edit'">
          <settings-card icon="mdi-cog" title="编辑设置">
            <template v-for="(key, index) in group.edit" :key="key">
              <setting-item :model-value="settings[key]" :setting-key="key" @update:setting-key="onSettingUpdate" />
              <v-divider v-if="index < group.edit.length - 1" class="my-2" />
            </template>
          </settings-card>
        </template>

        <!-- 显示 -->
        <template v-else-if="activeTab === 'display'">
          <settings-card icon="mdi-monitor" title="显示设置">
            <v-list-item>
              <template #prepend><v-icon class="mr-3" icon="mdi-theme-light-dark" /></template>
              <v-list-item-title>主题模式</v-list-item-title>
              <v-list-item-subtitle>本机设置，不同步云端（每台设备各自生效）</v-list-item-subtitle>
              <template #append>
                <v-btn-toggle :model-value="themeMode" color="primary" density="comfortable" mandatory @update:model-value="onThemeChange">
                  <v-btn value="light"><v-icon class="mr-2" icon="mdi-white-balance-sunny" />明亮</v-btn>
                  <v-btn value="dark"><v-icon class="mr-2" icon="mdi-moon-waning-crescent" />暗黑</v-btn>
                </v-btn-toggle>
              </template>
            </v-list-item>
            <v-divider class="my-2" />
            <template v-for="(key, index) in group.display" :key="key">
              <setting-item :model-value="settings[key]" :setting-key="key" @update:setting-key="onSettingUpdate" />
              <v-divider v-if="index < group.display.length - 1" class="my-2" />
            </template>
          </settings-card>
        </template>

        <!-- 时间同步 -->
        <template v-else-if="activeTab === 'timeSync'">
          <settings-card icon="mdi-timer-sync-outline" title="时间同步设置">
            <template v-for="(key, index) in group.timeSync" :key="key">
              <setting-item :model-value="settings[key]" :setting-key="key" @update:setting-key="onSettingUpdate" />
              <v-divider v-if="index < group.timeSync.length - 1" class="my-2" />
            </template>
          </settings-card>
          <v-alert v-if="timeSyncHintText" :type="timeSyncHintType" variant="tonal" density="comfortable" class="mt-4" :text="timeSyncHintText" />
        </template>

        <!-- 作息时间（按班级同步：网页端、后台作息页改的是同一份数据） -->
        <template v-else-if="activeTab === 'schedule'">
          <schedule-settings-card :model="settings" @save="flushSettings" @update="onSettingUpdate" />
        </template>

        <!-- 桌面端常驻悬浮球 -->
        <template v-else-if="activeTab === 'floating' && isDesktop">
          <v-alert
            type="warning"
            variant="tonal"
            density="comfortable"
            class="mb-4"
            icon="mdi-flask-outline"
            title="实验室功能"
            text="悬浮球尚未完全开发完毕，可能不稳定，请谨慎按需开启使用。"
          />
          <desktop-floating-card />
        </template>

        <!-- 通知：提示音、显示方式与朗读 -->
        <template v-else-if="activeTab === 'notification' && !noticeUnsupported">
          <desktop-notice-card v-if="isDesktop" :model="settings" @save="saveAll" @update="onSettingUpdate" />
          <notification-sound-card :model="settings" @save="saveAll" @update="onSettingUpdate" />
        </template>

        <!-- 一言 -->
        <template v-else-if="activeTab === 'hitokoto'">
          <hitokoto-settings-card :model="settings" @save="flushSettings" @update="onSettingUpdate" />
        </template>

        <!-- 天气地区（自动定位 / 手动搜索） -->
        <template v-else-if="activeTab === 'weather'">
          <weather-overview-card />
          <weather-settings-card />
        </template>

        <!-- 随机点名 -->
        <template v-else-if="activeTab === 'randomPicker'">
          <settings-card icon="mdi-cog" title="编辑设置">
            <template v-for="(key, index) in group.randomPicker" :key="key">
              <setting-item :model-value="settings[key]" :setting-key="key" @update:setting-key="onSettingUpdate" />
              <v-divider v-if="index < group.randomPicker.length - 1" class="my-2" />
            </template>
          </settings-card>
        </template>

        <!-- 主题（自定义背景 + 卡片材质） -->
        <template v-else-if="activeTab === 'theme'">
          <background-settings-card :model="settings" @save="saveAll" @update="onSettingUpdate" />
          <card-theme-card :model="settings" @update="onSettingUpdate" />
        </template>

        <!-- 备份迁移 -->
        <template v-else-if="activeTab === 'transfer'">
          <full-backup-card />
          <transfer-card />
        </template>

        <!-- 功能投票墙 -->
        <template v-else-if="activeTab === 'votes'">
          <feature-vote-card />
        </template>

        <!-- 帮助与反馈 -->
        <template v-else-if="activeTab === 'help'">
          <help-feedback-card page="settings" @navigate="selectTab" />
        </template>

        <!-- 关于 -->
        <template v-else-if="activeTab === 'about'">
          <attribution-card />
          <open-source-card />
          <about-card />
          <status-footer />
        </template>

        <!-- 更新：当前版本、检查更新 / 回退、更新方式与完整更新日志 -->
        <template v-else-if="activeTab === 'update'">
          <update-card />
        </template>
        </template>
      </v-container>
    </v-main>

    <v-snackbar v-model="snack.show" :color="snack.color" timeout="2400">{{ snack.text }}</v-snackbar>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useDisplay } from 'vuetify'
import { getData, patchData, postData } from '@/lib/api'
import { navigate, type PageName } from '@/lib/nav'
import { markSettingsDirty } from '@/lib/settingsDirty'
import { isMobileUi } from '@/lib/deviceMode'
import { isDesktop } from '@/lib/platform'
import { ADMIN_PANEL_URL } from '@/lib/adminPanel'
import { useSessionStore } from '@/stores/session'
import { useBoardStore } from '@/stores/board'
import { ds } from '@/lib/dataSource'
import { SETTING_DEFS, getDefault } from '@/lib/settingDefs'
import { searchSettings, type SearchableSetting } from '@/lib/settingsSearch'
import { applyTheme, currentTheme, type ThemeMode } from '@/lib/theme'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import SettingItem from '@/components/settings/SettingItem.vue'
import DesktopWindowControls from '@/components/DesktopWindowControls.vue'
import ScheduleSettingsCard from '@/components/settings/ScheduleSettingsCard.vue'
import AboutCard from '@/components/settings/AboutCard.vue'
import HelpFeedbackCard from '@/components/settings/HelpFeedbackCard.vue'
import FeatureVoteCard from '@/components/settings/FeatureVoteCard.vue'
import StatusFooter from '@/components/settings/StatusFooter.vue'
import FullBackupCard from '@/components/settings/FullBackupCard.vue'
import TransferCard from '@/components/settings/TransferCard.vue'
import OpenSourceCard from '@/components/settings/OpenSourceCard.vue'
import AttributionCard from '@/components/settings/AttributionCard.vue'
import UpdateCard from '@/components/settings/UpdateCard.vue'
import DesktopAppCard from '@/components/settings/DesktopAppCard.vue'
import DataSourceCard from '@/components/settings/DataSourceCard.vue'
import DeviceBindingReset from '@/components/settings/DeviceBindingReset.vue'
import KvDataCard from '@/components/settings/KvDataCard.vue'
import SubjectManagementCard from '@/components/settings/SubjectManagementCard.vue'
import HomeworkTemplateCard from '@/components/settings/HomeworkTemplateCard.vue'
import StudentListCard from '@/components/settings/StudentListCard.vue'
import TeacherListCard from '@/components/settings/TeacherListCard.vue'
import SettingsLinkGenerator from '@/components/settings/SettingsLinkGenerator.vue'
import BackgroundSettingsCard from '@/components/settings/BackgroundSettingsCard.vue'
import CardThemeCard from '@/components/settings/CardThemeCard.vue'
import NotificationSoundCard from '@/components/settings/NotificationSoundCard.vue'
import DesktopNoticeCard from '@/components/settings/DesktopNoticeCard.vue'
import DesktopFloatingCard from '@/components/settings/DesktopFloatingCard.vue'
import HitokotoSettingsCard from '@/components/settings/HitokotoSettingsCard.vue'
import WeatherSettingsCard from '@/components/settings/WeatherSettingsCard.vue'
import WeatherOverviewCard from '@/components/settings/WeatherOverviewCard.vue'
import FormSkeleton from '@/components/skeleton/FormSkeleton.vue'
import { syncUpdateSchedule } from '@/lib/updateScheduleSync'
import { requestAdvancedTutorialMenu, requestBasicTutorial } from '@/lib/tutorial'
import { isLocalSettingKey, localSettings, writeLocalSetting } from '@/lib/localSettings'
import { settingsCloudSyncEnabled } from '@/lib/settingsScope'
import { migrateLegacySettings } from '@/lib/settingsCompat'
import { applyStoredCardTheme } from '@/lib/cardTheme'

const session = useSessionStore()
const board = useBoardStore()

/** 设置页请求重新观看教程：写一次性标记，返回看板时直接开始 */
function replayTutorial(): void {
  requestBasicTutorial()
  void go('board')
}

/** 设置页打开进阶教程选择弹窗（回到看板后弹出） */
function replayAdvanced(): void {
  requestAdvancedTutorialMenu()
  void go('board')
}

/** 首页教程卡片被关掉后，在这里可以重新显示 */
function restoreTutorialCard(): void {
  try {
    localStorage.removeItem('sf.tutorialCardDismissed')
  } catch {
    // 隐私模式下忽略
  }
  notify('已重新显示首页教程卡片')
}

async function go(page: PageName): Promise<void> {
  // 有未同步的改动时先落盘，避免刚出设置页看板读到的还是旧设置
  if (dirty.value && !saving.value) {
    saving.value = true
    await flushSettings()
    saving.value = false
  }
  navigate(page)
}

const { mdAndUp } = useDisplay()
const compactNav = computed(() => isMobileUi.value || !mdAndUp.value)
const drawer = ref(!compactNav.value)
const content = ref<HTMLElement | null>(null)
watch(compactNav, (narrow) => { drawer.value = !narrow })
const activeTab = ref('index')

const dirty = ref(false)
const saving = ref(false)
/** 首屏设置加载中：显示微光骨架屏，避免表单闪现断值 */
const settingsLoading = ref(true)
const themeMode = ref('dark')
const studentCount = ref(0)
const snack = reactive({ show: false, text: '', color: 'success' })

const tabGroups = [
  { label: '常用', note: '', items: [
    { title: '设置首页', icon: 'mdi-home', value: 'index', hint: '保存、教程与设备绑定' },
    { title: '主题', icon: 'mdi-image', value: 'theme', hint: '卡片主题、磨砂玻璃与壁纸' },
    { title: '显示', icon: 'mdi-eye', value: 'display', hint: '深浅模式与看板显示项目' },
    { title: '编辑', icon: 'mdi-pencil', value: 'edit', hint: '作业保存与编辑行为' },
  ] },
  { label: '班级与看板', note: '', items: [
    { title: '科目', icon: 'mdi-book-edit', value: 'subject', hint: '科目管理与作业模板' },
    { title: '花名册', icon: 'mdi-account-group', value: 'student', hint: '学生和教师名单' },
    { title: '作息时间', icon: 'mdi-school', value: 'schedule', hint: '每周上放学时间、课程节次与时间偏移' },
    { title: '随机点名', icon: 'mdi-dice-multiple', value: 'randomPicker', hint: '抽取方式、人数与排除规则' },
    { title: '通知', icon: 'mdi-bell-ring', value: 'notification', hint: '提示音、显示方式与朗读' },
    { title: '一言', icon: 'mdi-comment-quote', value: 'hitokoto', hint: '一言来源与刷新频率' },
    { title: '天气', icon: 'mdi-weather-partly-cloudy', value: 'weather', hint: '看板天气的自动定位与地区选择' },
  ] },
  { label: '数据与设备', note: '', items: [
    { title: '服务器', icon: 'mdi-server', value: 'server', hint: '数据来源与本地数据' },
    { title: '时间同步', icon: 'mdi-timer-sync-outline', value: 'timeSync', hint: '校时来源与同步频率' },
    { title: '预配链接', icon: 'mdi-share', value: 'share', hint: '生成可复用的配置链接' },
    { title: '备份迁移', icon: 'mdi-cloud-sync-outline', value: 'transfer', hint: '导入导出与备份' },
    { title: '功能投票', icon: 'mdi-vote', value: 'votes', hint: '给想用的新功能投票，票多优先开发' },
    { title: '更新', icon: 'mdi-update', value: 'update', hint: '版本信息、检查更新与更新日志' },
    { title: '帮助与反馈', icon: 'mdi-lifebuoy', value: 'help', hint: '常见问题、用法答疑与问题反馈' },
    { title: '关于', icon: 'mdi-information', value: 'about', hint: '版本、授权与服务状态' },
  ] },
  { label: '实验室', note: '以下功能尚未完全开发完毕，可能不稳定，请谨慎按需开启使用。', items: [
    { title: '悬浮球', icon: 'mdi-dots-horizontal-circle-outline', value: 'floating', hint: '桌面端常驻浮球：总开关、菜单项与计时器停靠位置' },
  ] },
]
const tabs = tabGroups.flatMap((section) => section.items)
const currentTab = computed(() => tabs.find((tab) => tab.value === activeTab.value) ?? tabs[0]!)
const tabQuery = ref('')
const queryMode = computed(() => tabQuery.value.trim().length > 0)
/** tab 值 → 分类标题，用于结果里的归属提示与按分类名匹配 */
function tabTitleOf(value: string): string {
  return tabs.find((tab) => tab.value === value)?.title ?? value
}
/** 搜索命中的设置项（标题 / 说明 / 键名任一命中） */
const settingResults = computed(() => {
  if (!queryMode.value) return []
  return searchSettings(tabQuery.value, tabTitleOf).filter(
    (item) =>
      !(item.tab === 'notification' && noticeUnsupported.value) &&
      !(item.tab === 'floating' && !isDesktop),
  )
})
/** 搜索命中的分类：新分类即使暂未登记设置项，也能通过标题/说明/分组名搜到 */
const categoryResults = computed(() => {
  const query = tabQuery.value.trim().toLowerCase()
  if (!query) return []
  return tabGroups
    .flatMap((section) => section.items)
    .filter(
      (tab) =>
        (tab.title + ' ' + tab.hint).toLowerCase().includes(query) &&
        !(noticeUnsupported.value && tab.value === 'notification') &&
        !(tab.value === 'floating' && !isDesktop),
    )
})
const visibleGroups = computed(() => {
  const query = tabQuery.value.trim().toLowerCase()
  return tabGroups.map((section) => ({
    ...section,
    items: section.items.filter(
      (tab) =>
        (tab.title + ' ' + tab.hint + ' ' + section.label).toLowerCase().includes(query) &&
        // 本地数据模式不连服务器：收发通知都不可用，直接不显示这一分类
        !(noticeUnsupported.value && tab.value === 'notification') &&
        // 悬浮球是桌面端 Electron 的能力，网页端没有可配置的东西
        !(tab.value === 'floating' && !isDesktop),
    ),
  })).filter((section) => section.items.length > 0)
})

/**
 * 跳到命中的设置项：切到它的分类并把那一行滚到视野中央、短暂高亮。
 * 少数设置项写在卡片里（没有 data-setting-key），此时只打开分类并提示。
 */
function jumpToSetting(item: SearchableSetting): void {
  selectTab(item.tab)
  void nextTick(() => {
    // 分类切换后卡片是重新渲染的，留一帧给它把 DOM 挂上
    window.setTimeout(() => {
      const selector = `[data-setting-key="${CSS.escape(item.key)}"]`
      const el = document.querySelector<HTMLElement>(selector)
      if (!el) {
        notify(`已打开「${tabTitleOf(item.tab)}」`, 'info')
        return
      }
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      el.classList.add('is-search-hit')
      window.setTimeout(() => el.classList.remove('is-search-hit'), 2200)
    }, 120)
  })
}

function selectTab(value: string): void {
  if (value === 'notification' && noticeUnsupported.value) {
    notify('本地数据模式不支持通知功能', 'warning')
    return
  }
  if (value === 'floating' && !isDesktop) {
    notify('悬浮球只在桌面端可用', 'warning')
    return
  }
  activeTab.value = value
  if (compactNav.value) drawer.value = false
}

watch(activeTab, () => {
  content.value?.closest('.v-main')?.scrollTo(0, 0)
}, { flush: 'post' })

// 支持从首页「导入导出」等入口带 ?tab= 直接定位（必须放在 tabs 之后，避免 TDZ）
const wantedTab = new URLSearchParams(window.location.search).get('tab')
// 旧链接兼容：?tab=background 已并入「主题」页
const resolvedTab = wantedTab === 'background' ? 'theme' : wantedTab
if (resolvedTab && tabs.some((item) => item.value === resolvedTab)) activeTab.value = resolvedTab

// 严格对齐原项目各卡片引用的设置项
const group = {
  edit: [
    'edit.autoSave', 'edit.blockNonTodayAutoSave', 'edit.confirmNonTodaySave',
    'edit.refreshBeforeEdit', 'edit.blockPastDataEdit',
    'edit.autoSavePromptText', 'edit.manualSavePromptText',
  ],
  display: [
    'timeCard.enabled', 'display.emptySubjectDisplay', 'display.dynamicSort',
    'display.showRandomButton', 'display.showFullscreenButton', 'display.cardHoverEffect',
    'display.enhancedTouchMode', 'display.showQuickTools', 'display.showCPButtons',
    'display.showExamScheduleButton',
    'display.showListCard', 'display.showAttendance', 'display.forceDesktopMode',
    'display.lateStudentsArePresent', 'display.showThemeIntroCard', 'pwa.hideInstallCard',
    'font.size',
  ],
  timeSync: ['timeSync.source', 'timeSync.customHost', 'timeSync.intervalMin'],
  notification: ['notification.singleSound', 'notification.urgentSound'],
  hitokoto: ['hitokoto.enabled', 'hitokoto.sources', 'hitokoto.categories', 'hitokoto.customUrl', 'hitokoto.jinrishiciToken', 'hitokoto.sensitiveWords', 'hitokoto.refreshInterval'],
  randomPicker: [
    'randomPicker.enabled', 'randomPicker.mode', 'randomPicker.minNumber',
    'randomPicker.maxNumber', 'randomPicker.defaultCount', 'randomPicker.animation',
    'randomPicker.excludeAbsent', 'randomPicker.excludeLate', 'randomPicker.excludeExcluded',
  ],
}

const settings = reactive<Record<string, unknown>>({})

/** 自定义时间源的前端即时校验提示 */
const timeSyncHintType = computed<'warning' | 'error' | 'info'>(() => {
  if (settings['timeSync.source'] !== 'custom') return 'info'
  const host = String(settings['timeSync.customHost'] ?? '').trim()
  if (!host) return 'warning'
  if (host.length > 100 || !/^[A-Za-z0-9.-]+$/.test(host)) return 'error'
  return 'info'
})

const timeSyncHintText = computed(() => {
  if (settings['timeSync.source'] !== 'custom') return ''
  const host = String(settings['timeSync.customHost'] ?? '').trim()
  if (!host) return '请填写自定义 NTP 主机名；留空时服务端会自动回退到阿里云 NTP。'
  if (host.length > 100 || !/^[A-Za-z0-9.-]+$/.test(host)) return '只能填写 NTP 主机名（字母、数字、点、短横线，长度不超过 100）。'
  return '服务端会校验该主机是否为公网地址；解析失败或不可用时自动回退到阿里云 NTP。'
})

/** 快速开始创建的云端班级：负责人还没绑定后台账号时，在服务器页持续提示 */
const showOwnerBindingHint = computed(
  () => String(settings['server.provider'] ?? 'starflame-api') === 'starflame-api' && session.classInfo?.ownerBound === false,
)

function openAdminPanelForBinding(): void {
  window.open(ADMIN_PANEL_URL, '_blank', 'noopener')
}

function notify(text: string, color = 'success'): void {
  snack.text = text
  snack.color = color
  snack.show = true
}

// ---------- 自动同步云端 ----------
type SyncState = 'idle' | 'pending' | 'saving' | 'saved' | 'error'

const syncState = ref<SyncState>('idle')
let syncTimer: number | undefined

/** 本地缓存 / 本地数据模式：设置先落本机，联网后再统一推上去 */
const localView = computed(() => ds.mode === 'local' || ds.offline)
/** 本地数据模式不连服务器：收发通知都走不通，相关入口一律隐藏 */
const noticeUnsupported = computed(() => ds.mode === 'local')
const pendingCount = computed(() => ds.pending)

const syncText = computed(() => {
  // 本地缓存 / 本地数据模式：设置以本机为准
  if (localView.value) return pendingCount.value > 0 ? `待同步 ${pendingCount.value} 项` : '本机设置'
  // 非一体机：设置只保存在本机，不参与云端同步
  if (!settingsCloudSyncEnabled.value) return '本机设置'
  switch (syncState.value) {
    case 'pending': return '待同步'
    case 'saving': return '同步中…'
    case 'saved': return '已同步云端'
    case 'error': return '同步失败'
    default: return '云端已是最新'
  }
})

const syncColor = computed(() => {
  if (localView.value) return pendingCount.value > 0 ? 'warning' : 'default'
  if (!settingsCloudSyncEnabled.value) return 'default'
  switch (syncState.value) {
    case 'pending': return 'warning'
    case 'saving': return 'info'
    case 'saved': return 'success'
    case 'error': return 'error'
    default: return 'default'
  }
})

const syncIcon = computed(() => {
  if (localView.value) return pendingCount.value > 0 ? 'mdi-cloud-clock-outline' : 'mdi-harddisk'
  if (!settingsCloudSyncEnabled.value) return 'mdi-cloud-off-outline'
  switch (syncState.value) {
    case 'pending': return 'mdi-cloud-clock-outline'
    case 'saving': return 'mdi-cloud-sync-outline'
    case 'saved': return 'mdi-cloud-check'
    case 'error': return 'mdi-cloud-alert'
    default: return 'mdi-cloud-check-outline'
  }
})

/** 任何设置项变更都会走这里：立即更新本地 + 防抖同步云端 */
/** 切换主题：只写本机（不同步云端、不进待同步队列） */
function onThemeChange(value: unknown): void {
  const mode: ThemeMode = value === 'light' ? 'light' : 'dark'
  themeMode.value = mode
  applyTheme(mode)
}

function onSettingUpdate(key: string, value: unknown): void {
  settings[key] = value
  // 本机设置（卡片主题、背景图等），以及手机 / 平板 / 老师电脑上的所有设置：
  // 只存 localStorage，不上云、不触发同步
  if (isLocalSettingKey(key)) {
    writeLocalSetting(key, value)
    applyStoredCardTheme()
    return
  }
  dirty.value = true
  syncState.value = 'pending'
  // 作息/课程节次改动要立刻同步给桌面主进程，上课时段闸门才能马上生效
  if (key.startsWith('schedule.') || key === 'update.pauseDuringClass') syncUpdateSchedule(settings)
  scheduleSync()
}

/** 防抖 600ms，避免拖动滑块时疯狂发请求 */
function scheduleSync(): void {
  if (syncTimer) window.clearTimeout(syncTimer)
  syncTimer = window.setTimeout(() => {
    void flushSettings()
  }, 600)
}

/** 真正把设置推到云端 */
async function flushSettings(): Promise<boolean> {
  if (syncTimer) {
    window.clearTimeout(syncTimer)
    syncTimer = undefined
  }
  // 非一体机不参与云端同步：改动在 onSettingUpdate 里已经写进本机（localStorage）
  if (!settingsCloudSyncEnabled.value) {
    dirty.value = false
    syncState.value = 'idle'
    return true
  }
  if (!dirty.value) {
    syncState.value = 'saved'
    return true
  }

  syncState.value = 'saving'
  saving.value = true
  try {
    const payload: Record<string, unknown> = {}
    for (const key of Object.keys(settings)) {
      if (key === 'homeworkTemplate') continue
      // 本机设置（如主题）不上云、不入待同步队列
      if (key === 'theme.mode' || isLocalSettingKey(key)) continue
      payload[key] = settings[key]
    }
    // 合并写入，避免只传部分字段时覆盖掉其他端刚改的值
    await patchData('/board/settings', { settings: payload })
    dirty.value = false
    // 记录「云端设置刚被改过」，看板回到前台时强制刷新一次
    markSettingsDirty()
    syncState.value = 'saved'
    // 顺带同步给 board store，返回看板时能立即生效
    if (board.data) {
      board.data.settings = { ...(board.data.settings ?? {}), ...payload }
    }
    return true
  } catch (e) {
    syncState.value = 'error'
    notify(e instanceof Error ? e.message : '同步失败，请稍后重试', 'error')
    return false
  } finally {
    saving.value = false
  }
}

function previewSound(): void {
  try {
    const ctx = new AudioContext()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.value = 880
    gain.gain.value = 0.2
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + 0.25)
    notify('已试听提示音')
  } catch {
    notify('当前浏览器不支持音频播放', 'warning')
  }
}

async function loadSubjects(): Promise<void> {
  try {
    const board = await getData<{ subjects: unknown[]; students?: unknown[] }>('/board/bootstrap')
    studentCount.value = Array.isArray(board.students) ? board.students.length : 0
  } catch {
    // 忽略
  }
}

async function loadAll(): Promise<void> {
  try {
    const [me, board] = await Promise.all([
      getData<{ settings: Record<string, unknown> }>('/device/me'),
      getData<{ students?: unknown[] }>('/board/bootstrap'),
    ])
    for (const def of SETTING_DEFS) settings[def.key] = getDefault(def.key)
    const remote = { ...(me.settings ?? {}) }
    // 旧键（如 display.showPasteButtons）的值先搬到新键，否则会被下面填的默认值盖住
    migrateLegacySettings(remote)
    for (const [key, value] of Object.entries(remote)) {
      if (key === 'homeworkTemplate') continue
      settings[key] = value
    }
    // 主题是本机设置：永远以 localStorage 为准，忽略云端残留的 theme.mode
    delete settings['theme.mode']
    // 卡片主题同样是本机设置，用本地存储覆盖云端旧值
    for (const [key, value] of Object.entries(localSettings.value)) {
      if (isLocalSettingKey(key)) settings[key] = value
    }
    dirty.value = false
    syncState.value = 'idle'
  } catch (e) {
    notify(e instanceof Error ? e.message : '加载失败', 'error')
  } finally {
    settingsLoading.value = false
  }
}

async function saveAll(): Promise<void> {
  if (saving.value) return
  // 非一体机：改动在改动当时就写进本机了，这里只给个反馈，不写云端
  if (!settingsCloudSyncEnabled.value) {
    notify('设置已保存在本机（只有一体机会同步到班级云端）')
    return
  }
  dirty.value = true
  const ok = await flushSettings()
  if (ok) notify('设置已同步到云端')
}

// 离开或隐藏页面时，把还没同步的改动立即推上云端
function flushOnLeave(): void {
  if (dirty.value) void flushSettings()
}

/** 页面隐藏时提交未同步改动；具名以便卸载时移除监听 */
function onVisibilityChange(): void {
  if (document.visibilityState === 'hidden') flushOnLeave()
}

onBeforeUnmount(() => {
  if (syncTimer) window.clearTimeout(syncTimer)
  window.removeEventListener('pagehide', flushOnLeave)
  document.removeEventListener('visibilitychange', onVisibilityChange)
  flushOnLeave()
})

onMounted(async () => {
  window.addEventListener('pagehide', flushOnLeave)
  document.addEventListener('visibilitychange', onVisibilityChange)
  // 本地模式（未登录）没有 /device/me 可读，直接跳过，避免 401
  if (!session.classInfo && session.token) {
    try {
      await session.loadMe()
    } catch {
      // 拦截器跳转
    }
  }
  await loadAll()
})
</script>

<style scoped>
/*
 * 整页固定一屏高，由 v-main 自己滚动。
 * 不能写成「根 min-height:100vh + v-main height:100vh」：
 * 一旦 v-app-bar 参与布局，总高就是 100vh + 顶栏高度，滚动区域底部被裁掉，
 * 表现就是「设置页最底下显示不全」。这里用 flex 让 v-main 吃满剩余高度，
 * 两种 app-bar 布局（in-flow / fixed）下都不会溢出。
 */
.settings-root {
  display: flex;
  flex-direction: column;
  /* 用 100% 而不是 100vh：桌面端 html{zoom:1.15} 时 100vh 不随缩放，会多出约 114px */
  height: 100%;
  overflow: hidden;
}

.settings-root .v-main {
  flex: 1 1 auto;
  height: auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
}

.settings-bar { border-bottom: 1px solid var(--border); }
.settings-bar-title { color: var(--text-1); font-weight: 700; }
.settings-drawer { background: var(--bg-card); }
.settings-search { padding: 18px 14px 8px; }
.settings-nav { padding: 4px 10px; }
.settings-nav :deep(.v-list-subheader) { color: var(--text-2); font-weight: 700; font-size: var(--fs-xs); }
.settings-nav :deep(.v-list-item) { min-height: 44px; border-radius: var(--r-xs); }
.settings-nav :deep(.v-list-item__prepend > .v-icon) { margin-inline-end: 14px; }
.settings-nav-note {
  margin: -6px 14px 8px;
  color: var(--text-2);
  font-size: var(--fs-2xs);
  line-height: 1.55;
  opacity: .85;
}
.settings-no-results { padding: 12px 18px; color: var(--text-2); font-size: var(--fs-md); line-height: 1.55; }
/* 搜索结果行：标题 + 键名/所属分类两行，键名用等宽字体，方便照着抄 */
.settings-result :deep(.v-list-item-subtitle) { opacity: 1; }
.settings-result-sub { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 2px; font-size: var(--fs-2xs); }
.settings-result-key {
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  padding: 1px 6px;
  border-radius: 5px;
  background: rgba(var(--v-theme-on-surface), .07);
  color: var(--text-2);
  /* 键名不一定能完整放下：单行省略，完整值放 title，避免在单词中间断开 */
  display: inline-block;
  max-width: 100%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  vertical-align: bottom;
}
.settings-result-tab { color: var(--text-2); }
/* 跳转后的短暂高亮（覆盖 SettingItem 以及卡片内的行） */
:deep(.is-search-hit) {
  background-color: rgba(var(--v-theme-primary), .14);
  box-shadow: inset 0 0 0 1px rgba(var(--v-theme-primary), .55);
  border-radius: 10px;
}
.settings-device { display: grid; gap: 3px; margin: 0 14px; padding: 12px; border: 1px solid var(--border); border-radius: var(--r-xs); color: var(--text-2); font-size: var(--fs-sm); overflow-wrap: anywhere; }
.settings-content { padding: clamp(14px, 3vw, 36px); }
/* 与 FeaturePage 的 .feature-heading / BindPage 的 .bind-header 统一成同一套「头卡」：
   圆角卡 + 右上角品牌柔光 + 渐变图标块 + clamp 标题。原来这里是下划线分隔，
   和其它两页的头样式明显不同，切换页面时标题区会跳。 */
.settings-heading {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: clamp(16px, 3vw, 24px);
  margin-bottom: 18px;
  border: 1px solid var(--border-strong);
  border-radius: var(--r-xl);
  background: radial-gradient(ellipse at 100% 0%, var(--brand-soft), transparent 75%), var(--bg-card);
}
.settings-heading-icon { flex: 0 0 auto; display: grid; place-items: center; width: 44px; height: 44px; border-radius: var(--r-sm); color: white; background: var(--grad-brand-btn); }
.settings-heading-text { min-width: 0; flex: 1; }
.settings-heading h1 { margin: 0; color: var(--text-1); font-size: clamp(1.45rem, 3vw, 2rem); line-height: 1.2; font-weight: 750; }
.settings-heading p, .settings-scope { color: var(--text-2); font-size: var(--fs-md); line-height: 1.5; margin: 5px 0 0; }
.settings-scope { margin: 0 0 15px; display: flex; align-items: center; gap: 6px; }
.settings-category { min-height: 44px; }
.settings-content :deep(.v-card-actions) { flex-wrap: wrap; gap: 6px; }
.settings-content :deep(.v-card-actions > .v-btn) { margin-inline-start: 0 !important; }
@media (max-width: 450px) {
  /*
   * 窄屏标题区改成两行网格：第一行「图标 / 标题 / 分类按钮」，
   * 第二行让副标题横跨整行 —— 否则副标题会被分类按钮挤成两行窄条。
   */
  .settings-heading {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    grid-template-rows: auto auto;
    column-gap: 10px;
    row-gap: 4px;
    align-items: center;
  }
  .settings-heading { padding: 14px; }
  .settings-heading-icon { grid-column: 1; grid-row: 1; width: 38px; height: 38px; border-radius: var(--r-xs); }
  .settings-heading-text { display: contents; }
  .settings-heading h1 { grid-column: 2; grid-row: 1; min-width: 0; font-size: var(--fs-2xl); overflow-wrap: anywhere; }
  .settings-heading p { grid-column: 1 / -1; grid-row: 2; margin: 2px 0 0; font-size: var(--fs-sm); }
  .settings-category { grid-column: 3; grid-row: 1; padding-inline: 10px; }
  .settings-scope { margin-top: 2px; }
}

/* 滚动到底时给左下角常驻版本号留位置，避免最后一行被徽标压住 */
.settings-root .v-main > .v-container {
  padding-bottom: calc(56px + env(safe-area-inset-bottom));
}

/* 侧边导航独立滚动，避免长列表被截断 */
.settings-root .v-navigation-drawer .v-navigation-drawer__content {
  overflow-y: auto;
  overscroll-behavior: contain;
}

/*
 * 移动端：卡片副标题与列表行说明允许换行；带右侧控件的列表行改为
 * 「标题 → 说明 → 控件」三行堆叠，避免标题被压成单字竖排或被省略号截断。
 */
@media (max-width: 700px) {
  .settings-root :deep(.v-card-subtitle) {
    white-space: normal !important;
    overflow: visible !important;
    text-overflow: clip !important;
    height: auto !important;
    padding-bottom: 6px;
    line-height: 1.4;
  }

  /* 已经有 #append 控件、但不是自带三行结构的行（.flex-column 的除外） */
  .settings-root :deep(.v-list-item:not(.setting-item):not(.flex-column):has(.v-list-item__append .v-text-field, .v-list-item__append .v-select, .v-list-item__append .v-btn-toggle, .v-list-item__append .v-btn-group, .v-list-item__append .v-btn)) {
    display: grid !important;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: start;
    column-gap: 10px;
    row-gap: 8px;
    padding: 10px 12px !important;
    min-height: 0 !important;
  }

  .settings-root :deep(.v-list-item:not(.setting-item):not(.flex-column) > .v-list-item__prepend) {
    grid-area: 1 / 1 / 2 / 2;
    margin-inline-end: 0 !important;
    align-self: start;
    padding-top: 2px;
  }

  .settings-root :deep(.v-list-item:not(.setting-item):not(.flex-column) > .v-list-item__content) {
    grid-area: 1 / 2 / 2 / 3;
    min-width: 0 !important;
    overflow: visible !important;
  }

  .settings-root :deep(.v-list-item:not(.setting-item):not(.flex-column) > .v-list-item__append) {
    grid-area: 2 / 1 / 3 / 3;
    width: 100%;
    max-width: 100%;
    justify-content: flex-start;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }

  .settings-root :deep(.v-list-item:not(.setting-item) .v-list-item-title) {
    white-space: normal;
    overflow: visible;
    text-overflow: clip;
  }

  .settings-root :deep(.v-list-item:not(.setting-item) .v-list-item-subtitle) {
    white-space: normal;
    overflow: visible;
    text-overflow: clip;
    line-height: 1.35;
  }

  /* 右侧控件自身的固定宽度在窄屏上收窄 */
  .settings-root :deep(.v-list-item__append .v-text-field),
  .settings-root :deep(.v-list-item__append .v-select) {
    min-width: 0 !important;
    flex: 1 1 auto;
    width: auto !important;
    max-width: 100%;
  }
}
/* 左下角版本徽标会压住抽屉底部的「班级 · 设备」说明，往上让出位置 */
.settings-root :deep(.v-navigation-drawer__append) {
  padding-bottom: calc(44px + env(safe-area-inset-bottom));
}
</style>
