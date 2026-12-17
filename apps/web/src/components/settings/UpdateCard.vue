<template>
  <!-- 当前版本：版本号、构建号、渠道与检查更新入口 -->
  <settings-card icon="mdi-update" subtitle="网页端刷新即为最新；桌面端可在此检查更新或回退历史版本。" title="当前版本">
    <div class="ver-head">
      <div class="ver-main">
        <span class="ver-text">v{{ displayVersion }}</span>
        <v-chip v-if="currentEntry" class="ver-chip" color="primary" size="x-small" variant="tonal">
          {{ currentEntry.date }} 发布
        </v-chip>
        <v-chip v-if="isDesktop" class="ver-chip" size="x-small" variant="tonal">{{ channelLabel }}</v-chip>
        <v-chip class="ver-chip" size="x-small" variant="text">版本号 {{ appVersionCode }}</v-chip>
      </div>

      <div class="ver-actions">
        <v-btn
          v-if="isDesktop"
          :disabled="update.state === 'checking' || update.state === 'downloading' || update.state === 'installing'"
          :loading="update.state === 'checking'"
          prepend-icon="mdi-cloud-download-outline"
          size="small"
          variant="tonal"
          @click="runCheck"
        >
          检查更新
        </v-btn>
        <v-btn v-else prepend-icon="mdi-refresh" size="small" variant="tonal" @click="reloadPage">刷新页面</v-btn>
        <template v-if="isDesktop">
          <v-btn
            v-if="showDownload"
            color="primary"
            :loading="update.state === 'downloading'"
            prepend-icon="mdi-cloud-download-outline"
            size="small"
            variant="flat"
            @click="runDownload"
          >
            下载更新
          </v-btn>
          <v-btn v-if="showInstall" color="primary" prepend-icon="mdi-restart" size="small" variant="flat" @click="runInstall">
            立即安装
          </v-btn>
        </template>
      </div>
    </div>

    <p v-if="currentEntry?.title" class="ver-title">{{ currentEntry.title }}</p>
    <p v-if="currentEntry" class="ver-summary">{{ currentEntry.summary }}</p>

    <v-progress-linear
      v-if="update.state === 'downloading'"
      class="mt-3"
      color="primary"
      height="6"
      rounded
      :model-value="update.percent ?? 0"
    />
    <p v-if="updateHint" class="ver-hint">{{ updateHint }}</p>
  </settings-card>

  <!-- 更新方式说明 -->
  <settings-card icon="mdi-autorenew" title="更新方式">
    <div class="how-body">
      <template v-if="isDesktop">
        <div class="how-toggle">
          <div class="how-toggle-text">
            <span class="how-toggle-title">静默自动更新</span>
            <span class="how-toggle-desc">
              开启后后台自动下载并静默安装；关闭后只提示有新版本，由你决定什么时候下载和安装。
            </span>
          </div>
          <v-switch
            class="how-switch"
            color="primary"
            density="compact"
            hide-details
            inset
            :model-value="silentEnabled"
            @update:model-value="toggleSilent"
          />
        </div>
        <div class="how-row">
          <v-icon icon="mdi-check-circle-outline" size="16" />
          <span>{{ silentEnabled ? '启动时与每 5 分钟自动检查一次，发现新版本后台静默下载，下载完成自动安装并重启。' : '仍会每 5 分钟检查一次，但只在这里和托盘菜单里提示，不会自动下载或重启。' }}</span>
        </div>
        <div class="how-row">
          <v-icon icon="mdi-check-circle-outline" size="16" />
          <span>上课时段（下课后 5 分钟内也不动）会推迟下载与安装，不抢教室网络、不打断大屏。</span>
        </div>
      </template>
      <template v-else>
        <div class="how-row">
          <v-icon icon="mdi-check-circle-outline" size="16" />
          <span>网页端不显示版本更新提示：刷新页面（或重新打开）拿到的就是最新构建。</span>
        </div>
        <div class="how-row">
          <v-icon icon="mdi-check-circle-outline" size="16" />
          <span>已安装为应用（PWA）时，Service Worker 会在后台拉取新版本，下次打开自动生效。</span>
        </div>
      </template>
      <div class="how-row">
        <v-icon icon="mdi-check-circle-outline" size="16" />
        <span>更新不会动你的班级数据：作业、花名册、作息与设置都存在云端或本机，与版本无关。</span>
      </div>
    </div>
  </settings-card>

  <!-- 更新日志 -->
  <settings-card icon="mdi-history" :subtitle="'共 ' + changelogEntries.length + ' 个版本，点开查看每个版本改了什么。'" title="更新日志">
    <v-expansion-panels v-model="openVersion" class="log-panels" flat variant="accordion">
      <v-expansion-panel v-for="entry in changelogEntries" :key="entry.version" :value="entry.version">
        <v-expansion-panel-title>
          <div class="log-title">
            <span class="log-version">v{{ entry.version }}</span>
            <v-chip v-if="entry.version === displayVersion" color="primary" size="x-small" variant="flat">当前</v-chip>
            <span class="log-date">{{ entry.date }}</span>
            <v-spacer />
            <span class="log-count">{{ changelogItemCount(entry) }} 项</span>
            <v-btn
              v-if="canRollback(entry)"
              class="ml-2"
              density="compact"
              :loading="rolling === entry.version"
              prepend-icon="mdi-history"
              size="x-small"
              variant="tonal"
              @click.stop="doRollback(entry.version)"
            >
              回退
            </v-btn>
          </div>
        </v-expansion-panel-title>
        <v-expansion-panel-text>
          <p v-if="entry.title" class="log-title-text">{{ entry.title }}</p>
          <p class="log-summary">{{ entry.summary }}</p>
          <ChangelogBody class="log-items" compact :entry="entry" />
        </v-expansion-panel-text>
      </v-expansion-panel>
    </v-expansion-panels>
  </settings-card>
</template>

<script setup lang="ts">
/**
 * 设置页「更新」分类：当前版本、检查更新 / 回退、更新方式与完整更新日志。
 * 数据源与左下角版本号徽标一致（lib/changelog + lib/appVersion），避免两处信息打架。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import ChangelogBody from '@/components/ChangelogBody.vue'
import { appVersion, appVersionCode, loadAppVersion } from '@/lib/appVersion'
import { changelogItemCount, compareVersion, type ChangelogEntry } from '@/lib/changelog'
import { changelogEntries, findChangelogEntry, isDownloadEnabled } from '@/lib/changelogStore'
import { appInfo, checkForUpdates, downloadUpdate, installUpdate, isDesktop, onUpdateStatus, type SfAppInfo, type SfUpdateStatus } from '@/lib/platform'
import { setSilentUpdateEnabled, silentUpdateEnabled } from '@/lib/updatePreference'

const CHANNEL_LABEL: Record<string, string> = {
  'win7-ia32': 'Win7/8 通用版',
  'win10-x64': 'Win10+ 64 位版',
  'win10-ia32': 'Win10+ 32 位版',
  dev: '开发版',
}

const info = ref<SfAppInfo | null>(null)
const update = ref<SfUpdateStatus>({ state: 'idle' })
const rolling = ref('')
const silentEnabled = ref(silentUpdateEnabled())
/** 有更新但还没下载：给「下载更新」；下载完给「立即安装」。手动点的不受上课时段限制 */
const showDownload = computed(() => update.value.state === 'available')
const showInstall = computed(() => update.value.state === 'downloaded')
const rollbackText = ref('')
/** 默认展开当前版本，其余收起 */
const openVersion = ref<string | null>(null)

const displayVersion = computed(() => appVersion.value)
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
      if (!silentEnabled.value) {
        return '发现新版本 ' + (status.version ?? '') + '，静默更新已关闭，点「下载更新」现在开始（上课时段也立即下载）。'
      }
      return /推迟/.test(status.message ?? '')
        ? '发现新版本 ' + (status.version ?? '') + '，上课时段已推迟，也可以点「下载更新」立即下载。'
        : '发现新版本 ' + (status.version ?? '') + '，正在后台下载…'
    case 'not-available':
      return '已是最新版本' + (status.version ? '（远端 ' + status.version + '）' : '') + '。'
    case 'downloading':
      return '正在下载新版本 ' + (status.percent ?? 0) + '%…'
    case 'downloaded':
      return silentEnabled.value
        ? '新版本已下载完成，即将自动安装并重启。'
        : '新版本已下载完成，点「立即安装」重启完成更新。'
    case 'installing':
      return '正在静默安装并重启，无需任何操作…'
    case 'error':
      return '检查更新失败：' + (status.message ?? '未知错误')
    default:
      return rollbackText.value
  }
})

/** 只有桌面端、确实发布过桌面安装包、且比当前版本旧时才允许回退 */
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
    })
  }
  openVersion.value = (currentEntry.value ?? changelogEntries.value[0])?.version ?? null
})

onBeforeUnmount(() => {
  stopStatus?.()
  stopStatus = null
})

async function runCheck(): Promise<void> {
  try {
    const status = await checkForUpdates()
    if (status) update.value = status
  } catch (error) {
    update.value = { state: 'error', message: error instanceof Error ? error.message : '未知错误' }
  }
}

function toggleSilent(value: boolean | null): void {
  silentEnabled.value = value !== false
  setSilentUpdateEnabled(silentEnabled.value)
}

async function runDownload(): Promise<void> {
  try {
    const status = await downloadUpdate()
    if (status) update.value = status
  } catch (error) {
    update.value = { state: 'error', message: error instanceof Error ? error.message : '下载失败' }
  }
}

async function runInstall(): Promise<void> {
  await installUpdate()
}

function reloadPage(): void {
  window.location.reload()
}

/** 桌面端回退：主进程会下载对应安装包并静默安装，进度通过 onRollback 推送 */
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
.ver-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 14px;
}

.ver-main {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.ver-text {
  font-size: var(--fs-display);
  font-weight: 650;
  letter-spacing: 0.01em;
  line-height: 1.2;
}

.ver-chip {
  flex: 0 0 auto;
}

.ver-actions {
  display: flex;
  gap: 8px;
  margin-left: auto;
}

.ver-title {
  margin: 10px 0 0;
  color: var(--text-1);
  font-size: var(--fs-base);
  font-weight: 700;
  line-height: 1.6;
}

.ver-summary {
  margin: 10px 0 0;
  font-size: var(--fs-md);
  line-height: 1.6;
  color: rgba(var(--v-theme-on-surface), 0.82);
}

.ver-hint {
  margin: 8px 0 0;
  font-size: var(--fs-sm);
  line-height: 1.6;
  color: rgba(var(--v-theme-on-surface), 0.62);
}

.how-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: var(--fs-md);
  line-height: 1.6;
  color: rgba(var(--v-theme-on-surface), 0.78);
}

.how-toggle {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 0 12px;
  border-bottom: 1px dashed var(--border-strong, rgba(255, 255, 255, .12));
  margin-bottom: 10px;
}

.how-toggle-text {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.how-toggle-title {
  font-size: var(--fs-base);
  font-weight: 650;
}

.how-toggle-desc {
  color: var(--text-2);
  font-size: var(--fs-sm);
  line-height: 1.5;
}

.how-switch {
  flex: 0 0 auto;
}

.how-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

.how-row .v-icon {
  margin-top: 2px;
  flex: 0 0 auto;
  color: rgb(var(--v-theme-primary));
}

.log-panels {
  background: transparent;
}

.log-title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.log-version {
  font-size: var(--fs-base);
  font-weight: 600;
}

.log-date {
  font-size: var(--fs-xs);
  color: rgba(var(--v-theme-on-surface), 0.6);
}

.log-count {
  font-size: var(--fs-xs);
  color: rgba(var(--v-theme-on-surface), 0.5);
}

.log-title-text {
  margin: 4px 0 0;
  color: var(--text-1);
  font-size: var(--fs-md);
  font-weight: 700;
  line-height: 1.6;
}

.log-summary {
  margin: 0 0 8px;
  font-size: var(--fs-md);
  line-height: 1.6;
  color: rgba(var(--v-theme-on-surface), 0.82);
}

@media (max-width: 600px) {
  .ver-text {
    font-size: var(--fs-2xl);
  }

  .ver-actions {
    margin-left: 0;
    width: 100%;
  }
}
</style>
