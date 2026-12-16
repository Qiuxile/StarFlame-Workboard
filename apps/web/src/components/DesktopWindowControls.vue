<template>
  <div v-if="available" class="sf-window-controls">
    <v-btn
      class="sf-window-btn"
      aria-label="最小化"
      icon
      title="最小化"
      variant="text"
      @click="minimizeWindow"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path d="M5 12h14" />
      </svg>
    </v-btn>
    <v-btn
      class="sf-window-btn"
      :aria-label="state.maximized ? '还原窗口' : '最大化窗口'"
      icon
      :title="state.maximized ? '还原窗口' : '最大化窗口'"
      variant="text"
      @click="toggleMaximizeWindow"
    >
      <svg v-if="state.maximized" aria-hidden="true" viewBox="0 0 24 24">
        <rect height="10" rx="1.5" width="10" x="8" y="8" />
        <path d="M5 15V6.5A1.5 1.5 0 0 1 6.5 5H15" />
      </svg>
      <svg v-else aria-hidden="true" viewBox="0 0 24 24">
        <rect height="13" rx="1.5" width="13" x="5.5" y="5.5" />
      </svg>
    </v-btn>
    <v-btn
      class="sf-window-btn sf-window-btn--close"
      aria-label="关闭"
      icon
      title="关闭"
      variant="text"
      @click="closeWindow"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    </v-btn>
  </div>
</template>

<script setup lang="ts">
import { useDesktopWindowChrome } from '@/lib/desktopWindow'

const { available, state, minimizeWindow, toggleMaximizeWindow, closeWindow } = useDesktopWindowChrome()
</script>

<style scoped>
.sf-window-controls {
  display: flex;
  align-items: center;
  align-self: stretch;
  flex: 0 0 auto;
  height: 100%;
  gap: 2px;
  -webkit-app-region: no-drag;
  app-region: no-drag;
}

.sf-window-btn {
  -webkit-app-region: no-drag;
  app-region: no-drag;
}

/* 关闭按钮保留原来的红色悬浮反馈（盖掉 Vuetify 默认的 currentColor 遮罩） */
.sf-window-btn--close :deep(.v-btn__overlay) {
  opacity: 0 !important;
}

.sf-window-btn--close:hover {
  background: #e5484d !important;
  color: #fff !important;
}

.sf-window-btn--close:active {
  background: #c63a3f !important;
  color: #fff !important;
}

.sf-window-btn svg {
  width: 18px;
  height: 18px;
  display: block;
  fill: none;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 1.8;
}
</style>
