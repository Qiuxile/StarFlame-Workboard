<template>
  <v-app-bar
    v-if="visible"
    class="sf-desktop-titlebar no-select"
    :height="TITLEBAR_HEIGHT"
    :order="-1"
    elevation="0"
    flat
    @dblclick="onTitlebarDoubleClick"
  >
    <div class="sf-titlebar-brand">
      <img class="sf-titlebar-logo" :src="logoUrl" alt="" draggable="false" />
      <span class="sf-titlebar-name">星焰作业板</span>
      <template v-if="pageTitle">
        <span class="sf-titlebar-sep" aria-hidden="true">·</span>
        <span class="sf-titlebar-page">{{ pageTitle }}</span>
      </template>
    </div>

    <div class="sf-titlebar-spacer" />

    <DesktopWindowControls />
  </v-app-bar>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import logoUrl from '@/assets/logo.svg'
import DesktopWindowControls from '@/components/DesktopWindowControls.vue'
import { useDesktopWindowChrome } from '@/lib/desktopWindow'

/** 没有自带顶栏的页面（欢迎 / 登录 / 教师首页 / 名单 / 考试 / 模板 / 工具窗）使用的桌面标题栏；高度与作业板顶栏一致 */
const TITLEBAR_HEIGHT = 64
const TOOL_TITLES: Record<string, string> = {
  random: '随机点名',
  homework: '布置作业',
  timer: '计时器',
  stopwatch: '秒表',
}

function readPageTitle(): string {
  const tool = new URLSearchParams(window.location.search).get('floatingTool')
  if (tool) return TOOL_TITLES[tool] ?? ''
  const title = document.title.trim()
  const suffix = ' · 星焰作业板'
  if (title.endsWith(suffix)) {
    const prefix = title.slice(0, -suffix.length).trim()
    return prefix === '星焰作业板' ? '' : prefix
  }
  return title === '星焰作业板' ? '' : title
}

const pageTitle = readPageTitle()
const { available, state, onTitlebarDoubleClick } = useDesktopWindowChrome()
const visible = computed(() => available && !state.value.fullscreen)
</script>

<style scoped>
.sf-desktop-titlebar {
  /* 高于 Vuetify 弹窗遮罩（2000 / 2400），弹窗打开时仍能拖动与最小化 / 关闭窗口 */
  z-index: 3000 !important;
  padding-inline-end: 0 !important;
  border-bottom: 1px solid var(--border);
  background: var(--bg-card) !important;
  color: var(--text-1);
  -webkit-app-region: drag;
  app-region: drag;
  user-select: none;
  -webkit-user-select: none;
}

.sf-desktop-titlebar :deep(.v-toolbar__content) {
  height: 100% !important;
  padding-inline: 14px 0 !important;
}

.sf-titlebar-brand {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  pointer-events: none;
}

.sf-titlebar-logo {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  flex: 0 0 auto;
}

.sf-titlebar-name {
  color: var(--text-1);
  font-size: var(--fs-base);
  font-weight: 750;
  letter-spacing: 0.04em;
  white-space: nowrap;
}

.sf-titlebar-sep {
  color: var(--text-3);
  font-size: var(--fs-sm);
}

.sf-titlebar-page {
  overflow: hidden;
  color: var(--text-2);
  font-size: var(--fs-sm);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sf-titlebar-spacer {
  flex: 1 1 auto;
  min-width: 8px;
}
</style>
