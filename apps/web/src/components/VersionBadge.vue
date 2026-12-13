<template>
  <!-- 左下角常驻版本号：点击打开版本信息弹窗；外观跟随卡片主题（见 styles/_board-corner-badges.scss） -->
  <button
    class="version-badge board-corner-badge"
    type="button"
    :title="'查看版本信息（当前 ' + versionText + '）'"
    @click="open"
  >
    <span class="board-corner-badge__label">{{ versionText }}</span>
  </button>

  <v-dialog v-model="dialog" max-width="600" scrollable>
    <v-card class="version-card">
      <v-card-item>
        <template #prepend>
          <img alt="星焰作业板" class="version-mark" :src="logoUrl" />
        </template>
        <v-card-title class="text-h6">版本信息</v-card-title>
        <v-card-subtitle>星焰作业板 · 焰火工作室</v-card-subtitle>
      </v-card-item>

      <v-card-text class="version-body">
        <!-- 当前版本 -->
        <div class="current-block">
          <div class="current-head">
            <span class="current-version">{{ versionText }}</span>
            <v-chip v-if="currentEntry" class="ml-2" color="primary" size="x-small" variant="tonal">
              {{ currentEntry.date }} 发布
            </v-chip>
            <v-chip v-if="isDesktop" class="ml-2" size="x-small" variant="tonal">
              {{ channelLabel }}
            </v-chip>
            <v-spacer />
            <v-btn
              v-if="isDesktop"
              :disabled="update.state === 'checking' || update.state === 'downloading'"
              :loading="update.state === 'checking'"
              density="comfortable"
              prepend-icon="mdi-cloud-download-outline"
              size="small"
              variant="tonal"
              @click="runCheck"
            >
              检查更新
            </v-btn>
          </div>

          <p v-if="currentEntry?.title" class="current-title">{{ currentEntry.title }}</p>
          <p v-if="currentEntry" class="current-summary">{{ currentEntry.summary }}</p>

          <v-progress-linear
            v-if="update.state === 'downloading'"
            class="mt-2"
            color="primary"
            height="6"
            rounded
            :model-value="update.percent ?? 0"
          />
          <p v-if="updateHint" class="update-hint">{{ updateHint }}</p>

          <ChangelogBody v-if="currentEntry" class="current-items" :entry="currentEntry" />

          <v-alert
            v-if="!isDesktop"
            class="mt-1"
            density="compact"
            type="info"
            variant="tonal"
          >
            网页端刷新页面即为最新版本；桌面端可在同一弹窗里检查更新与回退历史版本。
          </v-alert>
        </div>

        <v-divider class="my-4" />

        <!-- 历史版本 -->
        <div class="history-head">
          <span class="history-title">历史版本</span>
          <span class="history-count">共 {{ changelogEntries.length }} 个版本</span>
        </div>

        <v-expansion-panels class="history-panels" flat variant="accordion">
          <v-expansion-panel v-for="entry in changelogEntries" :key="entry.version" :value="entry.version">
            <v-expansion-panel-title>
              <div class="panel-title">
                <span class="panel-version">{{ entry.version }}</span>
                <v-chip v-if="entry.version === displayVersion" color="primary" size="x-small" variant="flat">
                  当前
                </v-chip>
                <span class="panel-date">{{ entry.date }}</span>
                <v-spacer />
                <v-btn
                  v-if="canRollback(entry)"
                  density="compact"
                  size="x-small"
                  variant="tonal"
                  :loading="rolling === entry.version"
                  prepend-icon="mdi-history"
                  @click.stop="doRollback(entry.version)"
                >
                  回退到此版本
                </v-btn>
              </div>
            </v-expansion-panel-title>
            <v-expansion-panel-text>
              <p v-if="entry.title" class="panel-title-text">{{ entry.title }}</p>
              <p class="panel-summary">{{ entry.summary }}</p>
              <ChangelogBody class="panel-items" compact :entry="entry" />
            </v-expansion-panel-text>
          </v-expansion-panel>
        </v-expansion-panels>
      </v-card-text>

      <v-card-actions class="pa-4">
        <span class="build-hint">版本号 {{ appVersionCode }}</span>
        <v-spacer />
        <v-btn variant="text" @click="dialog = false">关闭</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import ChangelogBody from '@/components/ChangelogBody.vue'
import { appVersion, appVersionCode, loadAppVersion } from '@/lib/appVersion'
import logoUrl from '@/assets/logo.svg'
import { compareVersion, type ChangelogEntry } from '@/lib/changelog'
import { changelogEntries, findChangelogEntry, isDownloadEnabled } from '@/lib/changelogStore'
import {
  appInfo,
  checkForUpdates,
  isDesktop,
  onUpdateStatus,
  type SfAppInfo,
  type SfUpdateStatus,
} from '@/lib/platform'

const dialog = ref(false)
const info = ref<SfAppInfo | null>(null)
const update = ref<SfUpdateStatus>({ state: 'idle' })
/** 回退中的版本号（空 = 没有回退任务） */
const rolling = ref('')
const rollbackText = ref('')

const CHANNEL_LABEL: Record<string, string> = {
  'win7-ia32': 'Win7/8 通用版',
  'win10-x64': 'Win10+ 64 位版',
  'win10-ia32': 'Win10+ 32 位版',
  dev: '开发版',
}

/** 桌面端用安装包真实版本，网页端用构建时注入的版本（裸版本号，用于比较） */
const displayVersion = computed(() => appVersion.value)
/** 展示用版本号，统一带 v 前缀（V1.1.0） */
const versionText = computed(() => 'v' + displayVersion.value)
const channelLabel = computed(() => CHANNEL_LABEL[info.value?.channel ?? 'dev'] ?? '桌面端')
const currentEntry = computed<ChangelogEntry | undefined>(() => findChangelogEntry(displayVersion.value))

const updateHint = computed(() => {
  const status = update.value
  switch (status.state) {
    case 'disabled':
      return '开发模式下不检查更新。'
    case 'checking':
      return '正在检查最新版本…'
    case 'available':
      return '发现新版本 ' + (status.version ?? '') + '，正在后台下载…'
    case 'not-available':
      return '已是最新版本' + (status.version ? '（远端 ' + status.version + '）' : '') + '。'
    case 'downloading':
      return '正在下载新版本 ' + (update.value.percent ?? 0) + '%…'
    case 'downloaded':
      return '新版本已下载完成，即将自动安装并重启。'
    case 'installing':
      return '正在静默安装并重启，无需任何操作…'
    case 'error':
      return '检查更新失败：' + (status.message ?? '未知错误')
    default:
      return rollbackText.value
  }
})

/** 只有桌面端、且该版本确实发布过桌面安装包、且比当前版本旧时才允许回退 */
function canRollback(entry: ChangelogEntry): boolean {
  if (!isDesktop) return false
  if (!isDownloadEnabled(entry)) return false
  if (entry.version === displayVersion.value) return false
  return compareVersion(entry.version, displayVersion.value) < 0
}

let stopStatus: (() => void) | null = null

onMounted(() => {
  stopStatus = onUpdateStatus((status) => {
    update.value = status
  })
  void loadAppVersion()
  if (isDesktop) {
    void appInfo().then((value) => {
      info.value = value
      void refreshStatus()
    })
  }
})

onBeforeUnmount(() => {
  if (stopStatus) stopStatus()
})

async function refreshStatus(): Promise<void> {
  const bridge = typeof window !== 'undefined' ? window.sfDesktop : undefined
  if (!bridge) return
  update.value = await bridge.update.status()
}

function open(): void {
  dialog.value = true
  if (isDesktop) void refreshStatus()
}

async function runCheck(): Promise<void> {
  update.value = { state: 'checking' }
  const next = await checkForUpdates()
  if (next) update.value = next
}

async function doRollback(version: string): Promise<void> {
  const bridge = typeof window !== 'undefined' ? window.sfDesktop : undefined
  if (!bridge) return
  rolling.value = version
  rollbackText.value = '正在准备安装包 ' + version + '…'
  const off = bridge.update.onRollback((progress) => {
    if (progress.version !== version) return
    if (progress.state === 'downloading') {
      rollbackText.value = '正在下载 ' + version + ' 安装包 ' + progress.percent + '%…'
    } else if (progress.message) {
      rollbackText.value = progress.message
    }
  })
  try {
    const result = await bridge.update.rollback(version)
    if (!result.ok) rollbackText.value = '回退失败：' + (result.message ?? '未知错误')
  } finally {
    rolling.value = ''
    off()
  }
}
</script>

<style scoped>
/* 左下角版本号：与右下角备案角标（BoardPage.vue 的 .icp-beian）保持同一水平线。
   两边都固定在 6px 底边、左右各留 10px 内边距，改动时请同步对照，避免又错位。 */
.version-badge {
  position: fixed;
  left: 10px;
  bottom: calc(6px + env(safe-area-inset-bottom, 0px));
  z-index: 60;
  padding: 2px 8px;
  border: 0;
  border-radius: 999px;
  background: color-mix(in srgb, var(--bg-card, #fff) 66%, transparent);
  color: var(--text-3, #8a8078);
  font-family: inherit;
  font-size: var(--fs-xs);
  font-weight: 600;
  letter-spacing: 0.04em;
  line-height: 1.6;
  cursor: pointer;
  opacity: 0.72;
  transition: color 0.15s ease, background 0.15s ease, opacity 0.15s ease;
}

.version-badge:hover {
  color: var(--brand-2, #f4511e);
  opacity: 1;
}

.version-badge:focus-visible {
  outline: 2px solid var(--brand-1, #ff8a1f);
  outline-offset: 2px;
}

.version-mark {
  display: block;
  width: 40px;
  height: 40px;
  margin-right: 12px;
  object-fit: contain;
  filter: drop-shadow(0 2px 6px rgba(244, 81, 30, 0.35));
}

.version-body {
  padding-top: 4px;
}

.current-block {
  padding: 14px 16px;
  border: 1px solid var(--border, #efeae4);
  border-radius: 14px;
  background: var(--bg-card-sub, #faf8f6);
}

.current-head {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

.current-version {
  font-size: var(--fs-2xl);
  font-weight: 700;
  letter-spacing: 0.02em;
}

.current-title {
  margin: 10px 0 0;
  color: var(--text-1, #211d19);
  font-size: var(--fs-base);
  font-weight: 700;
  line-height: 1.6;
}

.current-summary {
  margin: 8px 0 0;
  color: var(--text-2, #4a423c);
  font-size: var(--fs-sm);
  line-height: 1.7;
}

.current-items {
  margin-top: 10px;
}

.panel-items {
  margin-top: 8px;
}

.update-hint {
  margin: 8px 0 0;
  color: var(--text-3, #8a8078);
  font-size: var(--fs-xs);
  line-height: 1.6;
  word-break: break-all;
}

.history-head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin-bottom: 6px;
}

.history-title {
  font-size: var(--fs-md);
  font-weight: 700;
}

.history-count {
  color: var(--text-3, #8a8078);
  font-size: var(--fs-xs);
}

.history-panels {
  border-radius: 12px;
  overflow: hidden;
}

.panel-title {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
}

.panel-version {
  font-size: var(--fs-md);
  font-weight: 700;
}

.panel-date {
  color: var(--text-3, #8a8078);
  font-size: var(--fs-xs);
}

.panel-title-text {
  margin: 4px 0 0;
  color: var(--text-1, #211d19);
  font-size: var(--fs-md);
  font-weight: 700;
  line-height: 1.6;
}

.panel-summary {
  margin: 0;
  color: var(--text-3, #8a8078);
  font-size: var(--fs-xs);
  line-height: 1.7;
}

.build-hint {
  color: var(--text-3, #8a8078);
  font-size: var(--fs-xs);
}

/* 移动端：徽标固定在左下角（贴边、避让安全区）。
   底部居中浮动工具条从屏幕中间算起，左下角这一段是空的，因此不会互相遮挡 */
/* 窄屏与备案角标一起贴到 2px 底边（同样含安全区），字号与内边距保持一致 */
@media (max-width: 600px) {
  .version-badge {
    left: 6px;
    bottom: calc(2px + env(safe-area-inset-bottom, 0px));
    font-size: var(--fs-2xs);
    padding: 2px 8px;
    opacity: 0.55;
  }
}
</style>
