<template>
  <template v-if="bg.enabled && wallpaperUrl && wallpaperDisplayUrl">
    <div class="bg-image" :style="bgImageStyle" />
    <div class="bg-overlay" :style="bgOverlayStyle" />
    <!-- 共享 WebGL 需要一张真实 <img> 当纹理源；只参与采样，肉眼不可见 -->
    <img
      v-if="backdropReady"
      ref="glassBackdropEl"
      alt=""
      aria-hidden="true"
      class="bg-image bg-image--source"
      :src="wallpaperBlobUrl"
      @error="onBackdropImageError"
    />
  </template>

  <!-- 液态玻璃的共享折射画布：整块看板一个 WebGL 上下文。
       必须常驻且放在背景条件块之外，块内 v-if 变化会卸载重建 → 上下文丢失。 -->
  <GlassSceneLayer />

  <v-app-bar
    class="board-bar no-select"
    :class="{ 'sf-window-drag-bar': isDesktop }"
    elevation="0"
    :height="isMobile ? 56 : 64"
  >
    <v-app-bar-title class="board-title">
      <span class="board-brand">
        <img class="board-logo" :src="logoUrl" alt="星焰作业板" />
      </span>
      <span class="board-headings">
        <span class="board-overline" :title="className || '星焰作业板'">{{ className || '星焰作业板' }}</span>
        <span class="board-heading" :title="titleText">{{ compact && !isToday ? '历史作业' : titleText }}</span>
      </span>
    </v-app-bar-title>

    <v-spacer />

    <template #append>
      <v-chip v-if="session.isGuest" class="mx-2" color="warning" prepend-icon="mdi-account-outline" variant="tonal">
        游客只读
      </v-chip>
      <v-chip v-else-if="isReadOnly" class="mx-2" color="warning" prepend-icon="mdi-lock-alert" variant="tonal">
        只读
      </v-chip>

      <v-chip
        v-if="!compact && offlineUi.status === 'offline'"
        class="mx-2"
        color="warning"
        prepend-icon="mdi-cloud-off-outline"
        variant="tonal"
        @click="onOfflineChip"
      >
        离线缓存<span v-if="ds.pending > 0"> · {{ ds.pending }} 条待同步</span>
      </v-chip>

      <v-chip
        v-else-if="!compact && offlineUi.status === 'syncing'"
        class="mx-2"
        color="info"
        prepend-icon="mdi-cloud-sync-outline"
        variant="tonal"
      >
        同步中…<span v-if="ds.pending > 0"> （剩 {{ ds.pending }} 条）</span>
      </v-chip>

      <v-chip
        v-else-if="!compact && offlineUi.status === 'synced'"
        class="mx-2"
        color="success"
        prepend-icon="mdi-cloud-check-outline"
        variant="tonal"
      >
        已同步 {{ offlineUi.syncedCount }} 项
      </v-chip>

      <v-chip
        v-else-if="!compact && ds.mode === 'local'"
        class="mx-2"
        color="warning"
        prepend-icon="mdi-harddisk"
        variant="tonal"
        @click="localDialog = true"
      >
        本地模式<span v-if="ds.pending > 0"> · {{ ds.pending }} 条待同步</span>
      </v-chip>

      <v-chip
        v-if="compact && (offlineUi.status === 'offline' || ds.mode === 'local')"
        class="mx-1"
        color="warning"
        prepend-icon="mdi-cloud-off-outline"
        size="small"
        variant="tonal"
        @click="onOfflineChip"
      >
        {{ offlineUi.status === 'offline' ? '离线' : '本地' }}
      </v-chip>

      <template v-if="!compact && ds.mode !== 'local' && !ds.offline">
        <v-tooltip :text="realtimeTooltip" location="bottom">
          <template #activator="{ props }">
            <v-icon v-bind="props" class="realtime-icon" :color="statusTone" size="small">
              {{ realtimeOnline ? 'mdi-access-point' : 'mdi-access-point-off' }}
            </v-icon>
          </template>
        </v-tooltip>
        <span v-if="!compact" class="latency-text mr-2" :class="latencyClass">{{ latencyText }}</span>
      </template>

      <v-tooltip v-if="!compact" :text="isDark ? '切换到亮色模式' : '切换到暗色模式'" location="bottom">
        <template #activator="{ props }">
          <v-btn
            v-bind="props"
            aria-label="切换深色/浅色模式"
            class="theme-toggle mr-1"
            title="切换深色/浅色模式"
            :icon="isDark ? 'mdi-weather-night' : 'mdi-weather-sunny'"
            variant="text"
            @click="onToggleTheme"
          />
        </template>
      </v-tooltip>

      <v-tooltip v-if="!compact" :text="layoutMode === 'wall' ? '切换为经典布局' : '切换为作业墙布局'" location="bottom">
        <template #activator="{ props }">
          <v-btn
            v-bind="props"
            aria-label="切换作业墙/经典布局"
            class="mr-1"
            title="切换布局"
            :icon="layoutMode === 'wall' ? 'mdi-view-grid-outline' : 'mdi-view-dashboard-variant-outline'"
            variant="text"
            @click="toggleLayout"
          />
        </template>
      </v-tooltip>

      <v-menu v-if="compact" location="bottom end">
        <template #activator="{ props }">
          <v-btn v-bind="props" class="mr-1" aria-label="更多操作" title="更多操作" icon="mdi-dots-vertical" variant="text" />
        </template>
        <v-list density="compact">
          <v-list-item :prepend-icon="isDark ? 'mdi-weather-sunny' : 'mdi-weather-night'" :title="isDark ? '切换到亮色模式' : '切换到暗色模式'" @click="onToggleTheme" />
          <v-list-item :prepend-icon="layoutMode === 'wall' ? 'mdi-view-grid-outline' : 'mdi-view-dashboard-variant-outline'" :title="layoutMode === 'wall' ? '切换为经典布局' : '切换为作业墙布局'" @click="toggleLayout" />
          <v-list-item v-if="noticeSupported" prepend-icon="mdi-bullhorn-outline" title="发送通知" @click="openNoticeDialog" />
        </v-list>
      </v-menu>
      <v-btn v-if="compact && noticeSupported" aria-label="发送通知" class="act-notify mr-1" data-tutorial-anchor="notice-entry" icon="mdi-bullhorn-outline" title="发送通知" variant="tonal" @click="openNoticeDialog" />
      <v-btn v-else-if="noticeSupported" class="act-notify mr-2" data-tutorial-anchor="notice-entry" prepend-icon="mdi-chat" variant="tonal" @click="openNoticeDialog">发送通知</v-btn>
      <weather-chip v-if="!compact" class="mx-1" />
      <v-btn v-if="noticeSupported" aria-label="通知" icon="mdi-bell" title="通知" variant="text" @click="noticeDrawer = true" />
      <v-btn aria-label="设置" icon="mdi-cog" title="设置" variant="text" @click="go('settings')" />
      <!-- 教师端回首页：放在最右，比其它图标按钮更显眼（tonal 底 + 文字） -->
      <v-tooltip v-if="isTeacherDevice" text="返回教师端首页" location="bottom">
        <template #activator="{ props }">
          <v-btn
            v-if="compact"
            v-bind="props"
            aria-label="返回首页"
            class="act-home ml-1"
            data-tutorial-anchor="home-entry"
            icon="mdi-home"
            title="返回首页"
            variant="tonal"
            @click="go('home')"
          />
          <v-btn
            v-else
            v-bind="props"
            aria-label="返回首页"
            class="act-home ml-2"
            data-tutorial-anchor="home-entry"
            prepend-icon="mdi-home"
            title="返回首页"
            variant="tonal"
            @click="go('home')"
          >
            返回首页
          </v-btn>
        </template>
      </v-tooltip>
      <desktop-window-controls />
    </template>
  </v-app-bar>

  <v-main v-if="skeletonMounted" class="board-skeleton">
    <v-card v-if="board.error" class="mx-auto load-fail mt-6" max-width="460" variant="tonal">
      <v-card-title class="text-subtitle-1">看板加载失败</v-card-title>
      <v-card-text class="sf-body">
        网络有点慢或者服务器暂时不可达，已自动重试过几次仍没成功。
        <div class="load-fail-detail">{{ board.error }}</div>
      </v-card-text>
      <v-card-actions>
        <v-btn :loading="board.loading" color="primary" variant="elevated" @click="retryLoad">重新加载</v-btn>
      </v-card-actions>
    </v-card>
    <board-skeleton v-else />
  </v-main>

  <v-main v-if="dataReady" class="board-content" :class="{ 'board-hidden': skeletonMounted }">
    <div v-if="!isToday" class="board-date-context">
      <div class="board-date-label">
        <v-icon icon="mdi-calendar-today" size="20" />
        <span>正在查看 <time :datetime="board.date">{{ board.date }}</time> 的作业</span>
      </div>
      <v-btn :disabled="board.loading" color="primary" size="small" variant="tonal" @click="handleDateSelect(new Date())">回到今天</v-btn>
    </div>
  <template v-if="layoutMode === 'wall'">
    <v-container class="wall-window no-select" fluid>
      <div class="wall">
        <aside class="wall-rail">
          <time-card
            v-if="showTime"
            class="wall-rail-time"
            :bell="bellOffsetConfig"
            :use12h="clock12h"
            :weekly="weeklySchedule"
          />

          <div
            v-if="!isMobile && showAttendance && board.students.length > 0"
            class="wall-att"
            @click="attDialogOpen = true"
          >
            <LiquidGlass />
            <div class="wall-att-head">
              <v-icon color="primary" size="small">mdi-account-group</v-icon>
              <span>出勤统计</span>
            </div>
            <div class="wall-att-num">
              <strong>{{ wallPresent }}</strong>
              <span>/ {{ board.students.length }}</span>
            </div>
            <div class="wall-att-meta">
              <span v-if="attendance.absent > 0" class="text-error">请假 {{ attendance.absent }}</span>
              <span v-if="attendance.lateCount > 0" class="text-warning">迟到 {{ attendance.lateCount }}</span>
              <span v-if="attendance.absent === 0 && attendance.lateCount === 0" class="text-success">全勤</span>
            </div>
          </div>

          <div v-if="visibleExams.length > 0" class="wall-rail-exams">
            <concise-exam-card
              v-for="exam in visibleExams"
              :key="'wall-exam-' + exam.id"
              class="wall-rail-exam"
              :content-style="contentStyle"
              :exam="exam"
              :subjects="board.subjects"
              @open="openExamDetail"
            />
          </div>

          <hitokoto-card v-if="showHitokoto" class="wall-rail-hitokoto" />
        </aside>

        <section class="wall-main">
          <div v-if="wallNotices.length > 0" class="wall-notices">
            <v-card
              v-for="notification in wallNotices"
              :key="notification.id"
              class="wall-notice"
              :class="{ 'notice-urgent': notification.level === 'urgent' }"
              :color="notification.level === 'urgent' ? 'error' : 'primary'"
              variant="tonal"
              @click="openNotice(notification)"
            >
              <LiquidGlass />
              <v-card-text class="d-flex align-center py-1">
                <v-icon class="mr-2" size="small">
                  {{ notification.level === 'urgent' ? 'mdi-alert' : 'mdi-bullhorn-outline' }}
                </v-icon>
                <marquee-text class="wall-notice-line">
                  <span class="wall-notice-title">{{ notification.title || '通知' }}</span>
                  <span class="wall-notice-text">{{ notification.content }}</span>
                </marquee-text>
                <v-icon class="ml-1" size="small">mdi-chevron-right</v-icon>
              </v-card-text>
            </v-card>
          </div>

          <div class="wall-grid">
            <article
              v-for="card in wallCards"
              :key="card.key"
              class="wall-card"
              :class="{ 'is-empty': !card.content }"
              @click="openEditorById(card.key)"
            >
              <LiquidGlass />
              <header class="wall-card-head">
                <span class="wall-dot" :style="{ background: card.color }" />
                <span class="wall-name">{{ card.name }}</span>
                <v-spacer />
                <v-icon v-if="!isReadOnly" class="wall-edit" size="small">{{ card.content ? 'mdi-pencil-outline' : 'mdi-plus' }}</v-icon>
              </header>
              <div class="wall-body" :style="contentStyle">
                <template v-if="card.content">
                  <div v-for="(line, i) in card.lines" :key="i" class="wall-line">{{ line }}</div>
                </template>
                <span v-else class="wall-placeholder">今日暂无作业</span>
              </div>
            </article>
          </div>

          <div v-if="emptyCustomCards.length > 0 && !isReadOnly" class="wall-foot">
            <span class="wall-foot-label">自定义卡片</span>
            <LiquidGlassPill v-for="card in emptyCustomCards" :key="card.id">
              <v-chip color="primary" size="small" variant="tonal" @click="openEditorById('custom-' + card.id)">
                <v-icon start size="small">mdi-plus</v-icon>{{ card.title }}
              </v-chip>
            </LiquidGlassPill>
          </div>
        </section>
      </div>

      <home-actions
        :is-fullscreen="isFullscreen"
        :show-exam-schedule-button="showExamButtonSetting"
        :show-fullscreen-button="showFullscreenButtonSetting"
        :show-list-card-button="showListCardSetting"
        :show-random-picker-button="randomPickerEnabled"
        :show-transfer-button="true"
        :synced="!board.loading"
        @open-exam-picker="openExamPicker"
        @open-list="go('list')"
        @open-random-picker="openRandomPicker"
        @open-transfer="openTransfer"
        @toggle-fullscreen="toggleFullscreen"
      />

      <!-- 与上方通知条 / 作业卡同一条左右基线：统一收进 8px 内边距容器 -->
      <div class="board-aux">
        <theme-intro-card
          v-if="showThemeIntroCard"
          class="mt-4"
          @close="closeThemeIntroCard"
          @open-settings="openThemeSettings"
        />

        <tutorial-card
          class="mt-4"
          @advanced="openAdvancedChooser"
          @basic="startTutorial"
          @teacher-login="teacherLoginOpen = true"
        />

        <pwa-install-card v-if="!isDesktop && !hidePwaCardSetting" />
      </div>
    </v-container>
  </template>

  <div v-else class="board-classic d-flex">
    <v-container class="main-window flex-grow-1 no-select bloom-container" fluid>
      <!-- 与下方 homework-grid 同一条左/右基线，故不使用 v-row/v-col（负 margin 会外扩 12px） -->
      <div v-if="wallNotices.length > 0" class="notice-grid">
        <v-card
          v-for="notification in wallNotices"
          :key="notification.id"
          :class="{ 'notice-urgent': notification.level === 'urgent' }"
          :color="notification.level === 'urgent' ? 'error' : 'primary'"
          class="notice-card cursor-pointer"
          variant="tonal"
          @click="openNotice(notification)"
        >
          <LiquidGlass />
          <v-card-text class="d-flex align-center py-3 notice-card-body">
            <v-icon class="mr-2" size="small">
              {{ notification.level === 'urgent' ? 'mdi-alert' : 'mdi-bullhorn-outline' }}
            </v-icon>
            <marquee-text class="notice-line">
              <span class="text-h6 font-weight-bold">{{ notification.title || '通知' }}</span>
              <span class="ml-4 text-body-2">{{ notification.content }}</span>
            </marquee-text>
            <v-btn class="ml-1" icon="mdi-chevron-right" variant="text" />
          </v-card-text>
        </v-card>
      </div>

      <homework-grid
        :bell="bellOffsetConfig"
        :card-hover-effect="cardHoverSetting"
        :clock12h="clock12h"
        :content-style="contentStyle"
        :countdown-detached="hasExtra('countdown')"
        :dynamic-sort="dynamicSortSetting"
        :edit-mode="layoutEditing"
        :empty-subject-display="emptySubjectDisplay"
        :enhanced-touch="enhancedTouchSetting"
        :exams="allExams"
        :font-scale="fontScale / 28"
        :highlighted-cards="highlightedCards"
        :is-editing-disabled="!board.loaded || isReadOnly"
        :is-mobile="isMobile"
        :is-read-only="isReadOnly"
        :sorted-items="sortedItems"
        :subjects="board.subjects"
        :weekly="weeklySchedule"
        :unused-custom="emptyCustomCards.map((item) => ({ id: item.id, title: item.title }))"
        :unused-subjects="unusedSubjects"
        @enter-edit="enterLayoutEdit"
        @open-attendance="attDialogOpen = true"
        @open-dialog="openEditorById"
        @open-exam="openExamDetail"
      />

      <home-actions
        :is-fullscreen="isFullscreen"
        :show-exam-schedule-button="showExamButtonSetting"
        :show-fullscreen-button="showFullscreenButtonSetting"
        :show-list-card-button="showListCardSetting"
        :show-random-picker-button="randomPickerEnabled"
        :show-transfer-button="true"
        :synced="!board.loading"
        @open-exam-picker="openExamPicker"
        @open-list="go('list')"
        @open-random-picker="openRandomPicker"
        @open-transfer="openTransfer"
        @toggle-fullscreen="toggleFullscreen"
      />

      <!-- 与上方通知条 / 作业卡同一条左右基线：统一收进 8px 内边距容器 -->
      <div class="board-aux">
        <theme-intro-card
          v-if="showThemeIntroCard"
          class="mt-4"
          @close="closeThemeIntroCard"
          @open-settings="openThemeSettings"
        />

        <tutorial-card
          class="mt-4"
          @advanced="openAdvancedChooser"
          @basic="startTutorial"
          @teacher-login="teacherLoginOpen = true"
        />

        <pwa-install-card v-if="!isDesktop && !hidePwaCardSetting" />
      </div>
    </v-container>

    <attendance-sidebar
      v-if="!isMobile && showAttendance"
      :attendance="attendance"
      :is-editing-disabled="board.loading"
      :late-is-present="lateIsPresentSetting"
      :student-list="board.students"
      @click="attDialogOpen = true"
    />
  </div>
  </v-main>

  <!-- ===== 布局编辑模式：底部居中的「编辑布局」按钮 / 组件库面板 ===== -->
  <div v-if="dataReady && layoutMode === 'classic'" class="layout-edit-dock">
    <v-expand-transition>
      <v-card v-if="layoutEditing" border class="layout-lib" elevation="6" rounded="xl">
        <LiquidGlass />
        <div class="layout-lib-head">
          <v-icon class="mr-1" color="primary" size="small">mdi-view-grid-outline</v-icon>
          <span>组件库</span>
          <span class="layout-lib-tip">拖到卡片上放置，或点一下加到末尾</span>
          <v-spacer />
          <v-btn icon="mdi-restore" size="x-small" title="恢复默认布局" variant="text" @click="confirmResetLayout" />
          <v-btn icon="mdi-close" size="x-small" title="完成编辑" variant="text" @click="exitLayoutEdit" />
        </div>
        <div class="layout-lib-list">
          <div
            v-for="entry in libraryEntries"
            :key="entry.key"
            class="layout-lib-item"
            :class="{ 'is-added': entry.added }"
            :title="entry.added ? '已在看板上' : '拖到卡片上放置'"
            @pointerdown="startLibraryDrag($event, entry)"
            @click="tapLibraryEntry(entry)"
          >
            <v-icon class="mr-1" size="18">{{ entry.icon }}</v-icon>
            <span>{{ entry.label }}</span>
          </div>
        </div>
      </v-card>
    </v-expand-transition>

    <div class="board-action-row">
      <LiquidGlassPill force-fallback>
        <v-btn
          class="act act-layout"
          :prepend-icon="layoutEditing ? 'mdi-check' : 'mdi-view-dashboard-edit-outline'"
          @click="toggleLayoutEdit"
        >
          {{ layoutEditing ? '完成编辑' : '编辑布局' }}
        </v-btn>
      </LiquidGlassPill>

      <!-- 复制到今天：仅非当天出现。从当天切到非当天时用 0fr→1fr 展宽 + 淡入滑入，
           整排保持居中，编辑布局按钮随行宽变化平滑让位。 -->
      <div class="copy-slot" :class="{ 'is-open': !isToday }" :aria-hidden="isToday">
        <div class="copy-slot-inner">
          <v-btn
            :disabled="copyLoading"
            :loading="copyLoading"
            class="side-action-btn"
            color="primary"
            elevation="4"
            prepend-icon="mdi-content-copy"
            rounded="xl"
            @click="copyToToday"
          >
            复制到今天
          </v-btn>
        </div>
      </div>
    </div>
  </div>

  <!-- 拖拽中的幽灵卡片：固定在指针下，不拦截事件 -->
  <div v-if="boardDrag.active && boardDrag.moved" class="layout-drag-ghost" :style="ghostStyle">
    {{ boardDrag.label }}
  </div>

  <homework-edit-dialog
    ref="editorRef"
    v-model="editorOpen"
    :auto-save="autoSaveSetting"
    :auto-save-prompt-text="autoSavePromptText"
    :block-past-auto-save="blockNonTodayAutoSaveSetting"
    :initial-content="editorContent"
    :is-editing-past-data="!isToday"
    :current-date-string="board.date"
    :is-mobile="isMobile"
    :manual-save-prompt-text="manualSavePromptText"
    :show-c-p-buttons="showCPButtonsSetting"
    :show-quick-tools="showQuickToolsSetting"
    :template-data="homeworkTemplate"
    :title="editorTitle"
    @save="saveHomework"
  />

  <attendance-management-dialog
    v-model="attDialogOpen"
    :date="board.date"
    :students="board.students"
    @saved="refreshAttendance"
  />

  <floating-toolbar
    :is-today="isToday"
    :loading="board.loading"
    :selected-date="selectedDateObj"
    @date-select="handleDateSelect"
    @next-day="shiftDay(1)"
    @prev-day="shiftDay(-1)"
    @refresh="board.refresh()"
    @zoom="zoom"
  />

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
    :students="pickerStudents"
    @picked="onRandomPicked"
  />

  <urgent-notification-dialog
    v-model="notifyOpen"
    :edit-notice-id="noticeEditId"
    @content-filled="signalTutorial('notice-filled')"
    @sent="onNoticeSent"
  />

  <tutorial-prompt-dialog v-model="tutorialAskOpen" @dismiss="dismissTutorial" @start="startTutorial" />
  <advanced-tutorial-prompt-dialog
    v-model="advancedAskOpen"
    @dismiss="dismissAdvancedAsk"
    @start="openAdvancedChooser"
  />
  <advanced-tutorial-dialog
    v-model="advancedChooserOpen"
    :notice-unsupported="ds.mode === 'local'"
    @start="startAdvancedTutorial"
  />
  <teacher-login-dialog v-model="teacherLoginOpen" />
  <tutorial-overlay ref="tutorialRef" v-model="tutorialOpen" :steps="activeTutorialSteps" @finish="onTutorialFinish" />

  <homework-transfer-dialog v-model="transferOpen" />

  <notice-read-dialog
    :marking="markingNoticeRead"
    :notice="readingNotice"
    :queue-total="noticeReadQueue.length"
    @read="confirmNoticeRead"
    @replied="onNoticeReplied"
  />

  <exam-board-picker
    v-model="examPickerOpen"
    :checked-ids="examCardIds"
    :demo-exam-id="tutorialDemoExams[0]?.id ?? null"
    :exams="allExams"
    @update:checked-ids="onExamCheckedChange"
    @open-full-page="go('exams')"
  />

  <exam-config-dialog
    :model-value="examDetailOpen"
    :exam="examDetail"
    :subjects="board.subjects"
    @update:model-value="closeExamDetail"
    @saved="onExamSaved"
    @deleted="onExamDeleted"
  />

  <v-navigation-drawer v-if="noticeSupported" v-model="noticeDrawer" location="right" temporary width="420">
    <v-list-item subtitle="开启「弹窗提醒」的新通知会自动弹窗，需点击「我已阅读」才会关闭" title="通知" />
    <v-divider />
    <v-list v-if="board.notices.length">
      <v-list-item v-for="item in board.notices" :key="item.id" @click="openNotice(item)">
        <template #prepend>
          <v-icon :color="item.level === 'urgent' ? 'error' : 'primary'">
            {{ item.level === 'urgent' ? 'mdi-alert' : 'mdi-bullhorn-outline' }}
          </v-icon>
        </template>
        <v-list-item-title class="d-flex align-center">
          <span class="text-truncate">{{ item.title || '通知' }}</span>
          <v-chip v-if="!item.readAt" class="ml-2" color="error" size="x-small" variant="flat">未读</v-chip>
          <v-chip v-if="item.popup === false" class="ml-2" size="x-small" variant="tonal">不弹窗</v-chip>
        </v-list-item-title>
        <v-list-item-subtitle class="text-truncate">{{ item.content || '（无正文）' }}</v-list-item-subtitle>
        <template #append>
          <v-chip size="x-small" variant="tonal">已读 {{ item.readCount ?? 0 }}</v-chip>
        </template>
      </v-list-item>
    </v-list>
    <div v-else class="pa-6 text-medium-emphasis">暂无通知</div>
  </v-navigation-drawer>

  <v-dialog v-model="detailOpen" max-width="700" scrollable>
    <v-card v-if="activeNotice" class="rounded-xl">
      <v-card-title class="d-flex align-center pa-4 text-h5">
        <span :class="activeNotice.level === 'urgent' ? 'text-error' : ''" class="font-weight-bold">
          {{ activeNotice.level === 'urgent' ? '强调通知' : '通知详情' }}
        </span>
        <v-spacer />
        <v-btn icon="mdi-close" variant="text" @click="detailOpen = false" />
      </v-card-title>
      <v-divider />
      <v-card-text class="pa-6">
        <div class="text-h4 font-weight-medium mb-4" style="line-height: 1.5">{{ activeNotice.title || '通知' }}</div>
        <div v-if="activeNotice.popup === false" class="text-caption text-medium-emphasis mb-2">该通知未开启弹窗提醒，仅在此处与首页通知区展示</div>
        <div class="text-subtitle-1 text-grey">{{ activeNotice.content }}</div>
        <notice-reply-form
          :notice-id="activeNotice.id"
          :replies="activeNotice.myReplies"
          @replied="onNoticeReplied"
        />
      </v-card-text>
      <v-divider />
      <v-card-actions class="pa-4">
        <v-btn
          v-if="canEditNotice"
          prepend-icon="mdi-pencil-outline"
          variant="tonal"
          @click="editNoticeFromDetail"
        >
          修改这条通知
        </v-btn>
        <v-spacer />
        <v-btn color="primary" size="x-large" variant="elevated" class="px-8" @click="detailOpen = false">关闭</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>

  <v-dialog v-model="localDialog" max-width="480">
    <v-card>
      <v-card-title class="text-h6">本地数据模式</v-card-title>
      <v-card-text class="text-body-2">
        <div>当前看板只读取本机缓存数据，不会联网刷新。</div>
        <div class="mt-2">待同步改动：<strong>{{ ds.pending }}</strong> 条</div>
      </v-card-text>
      <v-card-actions>
        <v-btn variant="text" @click="localDialog = false">关闭</v-btn>
        <v-btn v-if="ds.needsOnlineLoad" prepend-icon="mdi-cloud-download-outline" variant="tonal" @click="loadOnline">立即在线加载</v-btn>
        <v-btn v-else-if="ds.pending > 0" variant="text" @click="discardLocal">丢弃改动</v-btn>
        <v-spacer />
        <v-btn :disabled="ds.pending === 0" :loading="localSyncing" color="primary" variant="elevated" @click="syncLocal">
          立即同步
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>

  <v-snackbar v-model="snack.show" :color="snack.color" :timeout="2400">{{ snack.text }}</v-snackbar>
  <a
    class="icp-beian board-corner-badge"
    href="https://beian.miit.gov.cn/"
    rel="noopener noreferrer"
    target="_blank"
    title="工业和信息化部政务服务平台 ICP/IP地址/域名信息备案管理系统"
  >
    <span class="board-corner-badge__label">粤ICP备2026147155号-2</span>
  </a>

  <!-- 桌面悬浮球「计时器 / 秒表」：弹窗形态，最小化后变成角落浮标 -->
  <TimeCardFullscreen
    v-model="showTimeTools"
    compact
    :initial-mode="timeToolsMode"
    @minimize="onToolsMinimize"
  />
  <TimeToolsBadge @restore="restoreTools" />
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch, watchEffect } from 'vue'
import { useDisplay } from 'vuetify'
import type { ExamItem, ExamSubjectItem, NoticeItem, NoticeReplyItem, StudentItem, SubjectInfo } from '@starflame/shared'
import { getData, patchData, postData } from '@/lib/api'
import { playTone, unlockAudioOnFirstGesture } from '@/lib/soundPresets'
import { ensureNoticePermission, sendSystemNotice } from '@/lib/systemNotify'
import {
  NOTICE_DISPLAY_MODES_KEY,
  NOTICE_POPUP_POSITION_KEY,
  normalizeNoticeDisplayModes,
  normalizeNoticePopupPosition,
  resolveNoticePopupPosition,
} from '@/lib/noticeDisplay'
import { onBoardChange, onLatency, onRealtimeStatus } from '@/lib/realtime'
import { setSystemVolumePolicy, speakNotice } from '@/lib/noticeSpeech'
import { DUCK_AFTER_CLASS, DUCK_IN_CLASS, canDuckSystemVolume } from '@/lib/systemVolume'
import { isClassTimeNow } from '@/lib/classTime'
import { DEFAULT_SPEAK_VOICE } from '@/lib/ttsVoices'
import { captureSnapshot, discardPending, ds, flushPending } from '@/lib/dataSource'
import { initOffline, offlineUi, retryNow, setOfflineNotify, setOfflineReloadHandler } from '@/lib/offline'
import { applyTheme, currentTheme, toggleTheme, type ThemeMode } from '@/lib/theme'
import { applyCardTheme, cardThemeMode, cardThemeSetting } from '@/lib/cardTheme'
import { localSettings, writeLocalSetting } from '@/lib/localSettings'
import { isSmallDeviceMode, settingsCloudSyncEnabled } from '@/lib/settingsScope'
import { applyLiquidGlassSettings } from '@/lib/liquidGlassSettings'

import { ROUTES, navigate, navigateWithQuery, teacherHomeVisited, type PageName } from '@/lib/nav'
import { useSessionStore } from '@/stores/session'
import { useBoardStore } from '@/stores/board'
import { shouldHideHitokoto } from '@/lib/examLinkage'
import HomeworkGrid from '@/components/home/HomeworkGrid.vue'
import LiquidGlass from '@/components/ui/LiquidGlass.vue'
import LiquidGlassPill from '@/components/ui/LiquidGlassPill.vue'
import GlassSceneLayer from '@/components/ui/GlassSceneLayer.vue'
import DesktopWindowControls from '@/components/DesktopWindowControls.vue'
import { glassBackdrop, glassBackdropBlur, glassBackdropTint, liquidGlassConfig, liquidGlassRenderer } from '@/lib/liquidGlassSettings'
import { failScene, requestRedraw } from '@/lib/glassScene'
import logoUrl from '@/assets/logo.svg'
import MarqueeText from '@/components/home/MarqueeText.vue'
import TimeCard from '@/components/TimeCard.vue'
import HitokotoCard from '@/components/HitokotoCard.vue'
import WeatherChip from '@/components/home/WeatherChip.vue'
import ConciseExamCard from '@/components/home/ConciseExamCard.vue'
import type { GridItem } from '@/types/board'
import { boardDrag, beginBoardDrag, cancelBoardDrag, draggedRecently } from '@/lib/boardDrag'
import {
  EXTRA_KEYS,
  ATTENDANCE_CARD_KEY,
  HITOKOTO_CARD_KEY,
  TIME_CARD_KEY,
  addCardToLayout,
  addExtra,
  boardLayout,
  cardVisible,
  hasExtra,
  removeCardFromLayout,
  resetBoardLayout,
  sortByLayout,
  type ExtraKind,
} from '@/lib/boardLayout'
import HomeActions from '@/components/home/HomeActions.vue'
import ThemeIntroCard from '@/components/home/ThemeIntroCard.vue'
import AttendanceSidebar from '@/components/attendance/AttendanceSidebar.vue'
import AttendanceManagementDialog from '@/components/attendance/AttendanceManagementDialog.vue'
import HomeworkEditDialog from '@/components/HomeworkEditDialog.vue'
import FloatingToolbar from '@/components/FloatingToolbar.vue'
import RandomPicker from '@/components/RandomPicker.vue'
import TimeCardFullscreen from '@/components/TimeCardFullscreen.vue'
import TimeToolsBadge from '@/components/TimeToolsBadge.vue'
import { timeTools } from '@/lib/timeTools'
import { minimizeToBadge, restoreFromBadge } from '@/lib/timeToolsBadge'
import { pushFloatingSubjects, setFloatingActionHandler, type FloatingAction } from '@/lib/desktopFloating'
import PwaInstallCard from '@/components/PwaInstallCard.vue'
import UrgentNotificationDialog from '@/components/UrgentNotificationDialog.vue'
import TutorialPromptDialog from '@/components/tutorial/TutorialPromptDialog.vue'
import TutorialOverlay from '@/components/tutorial/TutorialOverlay.vue'
import AdvancedTutorialDialog from '@/components/tutorial/AdvancedTutorialDialog.vue'
import AdvancedTutorialPromptDialog from '@/components/tutorial/AdvancedTutorialPromptDialog.vue'
import TutorialCard from '@/components/tutorial/TutorialCard.vue'
import TeacherLoginDialog from '@/components/tutorial/TeacherLoginDialog.vue'
import HomeworkTransferDialog from '@/components/home/HomeworkTransferDialog.vue'
import NoticeReadDialog from '@/components/NoticeReadDialog.vue'
import NoticeReplyForm from '@/components/NoticeReplyForm.vue'
import ExamBoardPicker from '@/components/ExamBoardPicker.vue'
import BoardSkeleton from '@/components/skeleton/BoardSkeleton.vue'
import ExamConfigDialog from '@/components/home/ExamConfigDialog.vue'
import { consumeSettingsDirty } from '@/lib/settingsDirty'
import {
  ADVANCED_TUTORIAL_STEPS,
  BASIC_TUTORIAL_STEPS,
  consumeAdvancedTutorialMenu,
  consumeTutorialRequest,
  isBasicTutorialSeen,
  markAdvancedTutorialAsked,
  markBasicTutorialSeen,
  shouldAskAdvancedTutorial,
  snoozeBasicTutorial,
  type AdvancedTutorialId,
  type TutorialActionId,
  type TutorialStep,
} from '@/lib/tutorial'
import { syncUpdateSchedule } from '@/lib/updateScheduleSync'
import { resolveAutoBoardDate, type AutoDateResult } from '@/lib/boardAutoDate'
import { isMobileUi } from '@/lib/deviceMode'
import { isDesktop, setFullscreen as platformSetFullscreen, showNoticePopup, toggleFullscreen as platformToggleFullscreen, windowState as platformWindowState } from '@/lib/platform'
import { readBellOffsetConfig } from '@/lib/bellOffset'
import { useWallpaperDay } from '@/lib/useWallpaperDay'
import { ensureWallpaperSources, resolveGalleryWallpaper, resolveWallpaperSource } from '@/lib/wallpaperSources'
import {
  backgroundSetting,
  boolSetting,
  fontSizeSetting,
  intSetting,
  randomExcludeAbsentSetting as readRandomExcludeAbsent,
  randomModeSetting as readRandomMode,
  stringSetting,
} from '@/lib/settingsCompat'

const session = useSessionStore()

function go(page: PageName): void {
  navigate(page)
}

/** 首页主题介绍卡片 → 设置页「主题」分页 */
function openThemeSettings(): void {
  navigateWithQuery('settings', { tab: 'theme' })
}
const board = useBoardStore()

const editorOpen = ref(false)
/**
 * 教程第二步（布置作业）等的是「编辑窗口关掉」这个信号，但窗口并不只有保存成功才会关：
 * 「内容没改动直接点保存」会静默关闭（编辑窗口此时不发 save 事件），点空白处 / 关闭按钮 / Esc 也会关。
 * 这些情况以前永远等不到 close-homework-editor，教程就卡在第二步不动了。
 * 这里统一兜底：编辑窗口从打开变成关闭，就认为这一步做完（浮层只在当前步骤是这个动作时才推进）。
 */
watch(editorOpen, (open, wasOpen) => {
  if (wasOpen && !open) signalTutorial('close-homework-editor')
})
const attDialogOpen = ref(false)
const randomOpen = ref(false)
const notifyOpen = ref(false)
/** 前端「修改通知」入口：把通知 id 交给发送弹窗，弹窗加载列表后直接进入编辑 */
const noticeEditId = ref('')
const canEditNotice = computed(() => noticeSupported.value && !!activeNotice.value && !session.readOnly)
function editNoticeFromDetail(): void {
  if (!activeNotice.value) return
  noticeEditId.value = activeNotice.value.id
  detailOpen.value = false
  notifyOpen.value = true
}
watch(notifyOpen, (open) => {
  if (!open) noticeEditId.value = ''
})
// ---------- 引导式教程（基础版 + 进阶） ----------
const tutorialAskOpen = ref(false)
const tutorialOpen = ref(false)
const tutorialRef = ref<InstanceType<typeof TutorialOverlay> | null>(null)
/** 当前跑的是基础教程还是某段进阶教程 */
const tutorialKind = ref<'basic' | 'advanced'>('basic')
const advancedId = ref<AdvancedTutorialId | null>(null)
/** 基础教程结束后追问「要不要看进阶教程」 */
const advancedAskOpen = ref(false)
/** 进阶教程选择弹窗 */
const advancedChooserOpen = ref(false)
/** 教程卡片里的「教师端登录」弹窗（只有一体机看得到这个入口） */
const teacherLoginOpen = ref(false)
/**
 * 进阶教程临时生成的演示数据。
 * 只放在内存里、不写接口：本地模式下写接口会进待同步队列，教程结束还得清队列太脆弱。
 */
const tutorialDemoExams = ref<ExamItem[]>([])
const tutorialDemoStudents = ref<StudentItem[]>([])
const tutorialDemoPickedExamIds = ref<string[]>([])
const examPickerOpen = ref(false)
// 点击首页考试卡片 → 打开该考试的详情浏览弹窗
const examDetailOpen = ref(false)
const examDetailId = ref<string | null>(null)
/** 看板上的全部考试 = 真正的考试 + 进阶教程临时生成的模拟考试 */
// 后台关闭了「展示在前端看板」的考试不在看板上出现（缺省视为展示，兼容旧缓存）
const allExams = computed<ExamItem[]>(() => [...tutorialDemoExams.value, ...board.exams.filter((exam) => exam.showOnBoard !== false)])
/** 随机点名的学生池 = 真正的花名册 + 进阶教程的演示名单 */
const pickerStudents = computed<StudentItem[]>(() => [...board.students, ...tutorialDemoStudents.value])
const examDetail = computed<ExamItem | null>(
  () => allExams.value.find((exam) => exam.id === examDetailId.value) ?? null,
)
const noticeDrawer = ref(false)
const editorKind = ref<'subject' | 'custom'>('subject')
const detailOpen = ref(false)
const activeNotice = ref<NoticeItem | null>(null)
const editorTitle = ref('编辑作业')
const editorContent = ref('')
const editorSubjectId = ref('')
const editorRef = ref<InstanceType<typeof HomeworkEditDialog> | null>(null)

// ---------- 看板正文字号（本地记忆，刷新/重开后保持上次调整值） ----------
const FONT_SIZE_KEY = 'sf.fontSize'
const FONT_SIZE_MIN = 14
const FONT_SIZE_MAX = 96
const FONT_SIZE_DEFAULT = 28

function clampFontSize(value: number): number {
  if (!Number.isFinite(value)) return FONT_SIZE_DEFAULT
  return Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, Math.round(value)))
}

function readStoredFontSize(): number {
  try {
    const raw = localStorage.getItem(FONT_SIZE_KEY)
    if (!raw) return FONT_SIZE_DEFAULT
    return clampFontSize(Number(raw))
  } catch {
    return FONT_SIZE_DEFAULT
  }
}

const fontSize = ref<number>(readStoredFontSize())

watch(fontSize, (value) => {
  try {
    localStorage.setItem(FONT_SIZE_KEY, String(value))
  } catch {
    /* 隐私模式等写入失败时忽略，不影响当前显示 */
  }
})
const copyLoading = ref(false)

const selectedDateObj = computed(() => new Date(board.date + 'T00:00:00'))
const isFullscreen = ref(false)
const isMobile = ref(false)
// 浏览器窗口变窄时 isMobile（设备模式判定）不一定为 true，头部另按 Vuetify 断点收敛
const { smAndDown } = useDisplay()
const compact = computed(() => isMobile.value || smAndDown.value)

const pwaPrompt = ref<{ prompt: () => Promise<void> } | null>(null)
const highlightedCards = ref<Record<string, boolean>>({})
const snack = reactive({ show: false, text: '', color: 'success' })

const attendance = ref({
  absent: 0,
  excluded: 0,
  lateCount: 0,
  absentNames: [] as string[],
  lateNames: [] as string[],
})

const attendanceStatus = ref<Record<string, string>>({})
const knownNoticeIds = new Set<string>()
let noticeBaselineReady = false

/** 待确认已读的通知队列：新通知依次弹出，必须点「我已阅读」才会关闭 */
const noticeReadQueue = ref<NoticeItem[]>([])
const markingNoticeRead = ref(false)
const readingNotice = computed<NoticeItem | null>(() => noticeReadQueue.value[0] ?? null)

function enqueueUnreadNotices(items: NoticeItem[]): void {
  // 已读弹窗只在「一体机」授权码的设备上弹出；老师 / 学生 / 家长设备只收系统通知
  if (session.role !== 'terminal') return
  for (const item of items) {
    if (item.readAt) continue
    // 关闭「弹窗提醒」的通知只在首页通知区/抽屉里展示；开启「整屏展示」的通知仍需入队后才全屏
    if (item.popup === false && item.fullscreen !== true) continue
    if (noticeReadQueue.value.some((queued) => queued.id === item.id)) continue
    noticeReadQueue.value.push(item)
  }
}

/** 写回服务端「已读」，同时同步本地读状态 */
async function markNoticeRead(item: NoticeItem): Promise<void> {
  const result = await postData<{ id: string; readAt: string | null; readCount: number }>(
    '/board/notices/' + item.id + '/read',
    {},
  )
  const readAt = result.readAt ?? new Date().toISOString()
  const target = board.data?.notices?.find((row) => row.id === item.id)
  if (target) {
    target.readAt = readAt
    target.readCount = result.readCount ?? (target.readCount ?? 0) + 1
  }
  item.readAt = readAt
  item.readCount = result.readCount ?? (item.readCount ?? 0) + 1
}

/** 一体机回复通知后：同步本地缓存的回复数与回复列表 */
function onNoticeReplied(item: NoticeReplyItem, replyCount: number): void {
  const targets = [activeNotice.value, readingNotice.value, ...(board.data?.notices ?? [])]
  for (const target of targets) {
    if (!target || target.id !== item.noticeId) continue
    if (!target.myReplies?.some((row) => row.id === item.id)) {
      target.myReplies = [...(target.myReplies ?? []), item]
    }
    target.replyCount = replyCount
  }
}

/**
 * 通知被前端/后台修改后：首页列表、详情抽屉与「待确认已读」弹窗里保存的
 * 都是旧快照，刷新数据后要把这些快照一并换成最新内容，避免大屏上还显示旧文案。
 */
function syncNoticeSnapshots(): void {
  if (!activeNotice.value && noticeReadQueue.value.length === 0) return
  const byId = new Map((board.notices ?? []).map((item) => [item.id, item]))
  const current = activeNotice.value
  if (current) {
    const next = byId.get(current.id)
    if (next) activeNotice.value = { ...next, myReplies: current.myReplies ?? next.myReplies }
  }
  if (noticeReadQueue.value.length > 0) {
    noticeReadQueue.value = noticeReadQueue.value.map((queued) => {
      const next = byId.get(queued.id)
      return next ? { ...next, myReplies: queued.myReplies ?? next.myReplies } : queued
    })
  }
}

/** 弹窗里的「我已阅读」 */
async function confirmNoticeRead(): Promise<void> {
  const item = readingNotice.value
  if (!item || markingNoticeRead.value) return
  markingNoticeRead.value = true
  try {
    await markNoticeRead(item)
  } catch {
    // 离线或写失败也允许关闭弹窗，避免卡住大屏
  } finally {
    markingNoticeRead.value = false
    noticeReadQueue.value = noticeReadQueue.value.filter((queued) => queued.id !== item.id)
  }
}

/**
 * 整屏通知：一体机收到「整屏展示」通知时把整块屏幕切成系统全屏，
 * 让通知覆盖整个大屏（而不是只铺满应用窗口），读完再恢复原窗口状态。
 */
let noticeFullscreenPrev = false
let noticeFullscreenActive = false
let noticeFullscreenWaitingGesture = false

/** 浏览器要求用户手势才能进入全屏：先撤掉等待手势的监听 */
function clearNoticeFullscreenGesture(): void {
  if (!noticeFullscreenWaitingGesture) return
  noticeFullscreenWaitingGesture = false
  window.removeEventListener('pointerdown', retryNoticeFullscreen)
  window.removeEventListener('keydown', retryNoticeFullscreen)
}

/** 进入整屏展示：先记录原状态，老师原本就全屏时不重复进入、也不会被误退出 */
async function enterNoticeFullscreen(): Promise<void> {
  if (noticeFullscreenActive || readingNotice.value?.fullscreen !== true) return
  try {
    noticeFullscreenPrev = Boolean((await platformWindowState())?.fullscreen)
  } catch {
    noticeFullscreenPrev = Boolean(typeof document !== 'undefined' && document.fullscreenElement)
  }
  if (noticeFullscreenPrev) {
    clearNoticeFullscreenGesture()
    return
  }
  let entered = false
  try {
    entered = await platformSetFullscreen(true)
  } catch {
    entered = false
  }
  if (entered) {
    noticeFullscreenActive = true
    clearNoticeFullscreenGesture()
    return
  }
  if (!noticeFullscreenWaitingGesture) {
    // 浏览器在无手势时拒绝全屏：等这一屏上的第一次触摸/按键再重试
    noticeFullscreenWaitingGesture = true
    window.addEventListener('pointerdown', retryNoticeFullscreen)
    window.addEventListener('keydown', retryNoticeFullscreen)
  }
}

/** 手势到达后重试进入全屏 */
function retryNoticeFullscreen(): void {
  clearNoticeFullscreenGesture()
  void enterNoticeFullscreen()
}

/** 退出整屏展示：只退出我们自己进入的全屏，老师原本的全屏保持不动 */
async function exitNoticeFullscreen(): Promise<void> {
  clearNoticeFullscreenGesture()
  if (!noticeFullscreenActive) return
  noticeFullscreenActive = false
  if (noticeFullscreenPrev) return
  try {
    await platformSetFullscreen(false)
  } catch {
    // 退出全屏失败忽略
  }
}

watch(
  () => readingNotice.value?.fullscreen === true,
  (want: boolean) => {
    if (session.role !== 'terminal') return
    if (want) void enterNoticeFullscreen()
    else void exitNoticeFullscreen()
  },
)

// 朗读通知时的系统音量：上课压到 40%、下课后 70%，读完恢复原音量（仅 Windows 桌面端）
if (canDuckSystemVolume()) {
  setSystemVolumePolicy(() => {
    if (settings.value['notification.speakDuckVolume'] === false) return null
    return { level: isClassTimeNow(settings.value) ? DUCK_IN_CLASS : DUCK_AFTER_CLASS }
  })
}

/** 轮询/实时收到新通知时：自动弹窗 + 系统通知 + 提示音 */
function handleFreshNotices(): void {
  const notices = board.notices ?? []
  if (!noticeBaselineReady) {
    for (const item of notices) knownNoticeIds.add(item.id)
    noticeBaselineReady = true
    return
  }

  const fresh = notices.filter((item) => !knownNoticeIds.has(item.id))
  if (fresh.length === 0) return

  for (const item of fresh) knownNoticeIds.add(item.id)

  // 只有授权码为「一体机」（terminal）的设备才弹窗 / 全屏 / 朗读； 其他设备（老师、学生、家长、游客）只在首页看置顶通知，或在右上角通知页看历史。
  if (!isTerminalDevice.value) return

  enqueueUnreadNotices(fresh)
  // 朗读通知：老师勾选「朗读」的通知在一体机收到时自动播报标题+正文
  if (settings.value['notification.speakEnabled'] !== false) {
    const voice = String(settings.value['notification.speakVoice'] ?? DEFAULT_SPEAK_VOICE)
    const speakVolume = Number(
      settings.value['notification.speakVolume'] ?? settings.value['notification.volume'] ?? 80,
    ) / 100
    for (const item of fresh) {
      if (item.speak !== true) continue
      const text = [item.title, item.content].filter(Boolean).join('。')
      if (text.trim()) speakNotice({ text, voice, volume: speakVolume })
    }
  }
  // 只有开启「弹窗提醒」的通知才走系统通知与提示音
  const popupFresh = fresh.filter((item) => item.popup !== false)
  // 桌面端按「通知显示设置」分流：内置悬浮窗 / 系统通知（可多选，只存本机）；网页端没有悬浮窗，始终走系统通知
  const displayModes = normalizeNoticeDisplayModes(localSettings.value[NOTICE_DISPLAY_MODES_KEY])
  const wantsPopup = isDesktop && displayModes.includes('popup')
  const wantsSystem = !isDesktop || displayModes.includes('system')
  const popupPosition = resolveNoticePopupPosition(
    displayModes,
    normalizeNoticePopupPosition(localSettings.value[NOTICE_POPUP_POSITION_KEY]),
  )
  for (const item of popupFresh) {
    const systemTitle = item.level === 'urgent' ? '加急通知 · ' + item.title : '班级通知 · ' + item.title
    const systemBody = item.content || '点击查看通知详情'
    const urgent = item.level === 'urgent'
    if (wantsPopup) {
      void showNoticePopup({
        title: item.title,
        content: item.content || '点击查看通知详情',
        urgent,
        position: popupPosition,
        theme: currentTheme() === 'dark' ? 'dark' : 'light',
      }).then((shown) => {
        // 悬浮窗被系统拒绝（如显卡驱动/窗口创建失败）时兜底，至少别漏掉这条通知
        if (!shown && !wantsSystem) sendSystemNotice(systemTitle, systemBody, urgent)
      })
    }
    if (wantsSystem) sendSystemNotice(systemTitle, systemBody, urgent)
  }

  if (popupFresh.length === 0) return
  if (settings.value['notification.enabled'] === false) return
  if (isReadOnly.value) return

  const volume = Number(settings.value['notification.volume'] ?? 70) / 100
  const hasUrgent = popupFresh.some((item) => item.level === 'urgent')
  const soundId = String(
    hasUrgent
      ? settings.value['notification.urgentSound'] ?? 'alert'
      : settings.value['notification.singleSound'] ?? 'ding',
  )

  try {
    playTone(soundId, volume, hasUrgent)
  } catch {
    // 浏览器可能拦截自动播放
  }
}

let refreshTimer: number | undefined
let stopRealtime: (() => void) | undefined
let stopStatus: (() => void) | undefined
let stopFloatingWatch: (() => void) | undefined
const realtimeOnline = ref(false)
const latency = ref<number | null>(null)
let stopLatency: (() => void) | undefined

/** 通道延迟文案：未连接显示离线，探测失败显示破折号 */
const latencyText = computed(() => {
  if (!realtimeOnline.value) return '离线'
  if (latency.value === null) return '—'
  return latency.value + ' ms'
})

/** 同步状态与延迟共用的颜色档位：正常绿 / 偏慢黄 / 过慢红 */
const statusTone = computed<'success' | 'warning' | 'error'>(() => {
  if (!realtimeOnline.value || latency.value === null) return 'warning'
  if (latency.value < 150) return 'success'
  if (latency.value < 400) return 'warning'
  return 'error'
})

const latencyClass = computed(() => 'text-' + statusTone.value)

const realtimeTooltip = computed(() => {
  if (!realtimeOnline.value) return '实时同步已断开，正在重连'
  return latency.value === null ? '已连接实时同步' : '已连接实时同步 · 延迟 ' + latency.value + ' ms'
})

const localDialog = ref(false)
const localSyncing = ref(false)

/** 本地模式待同步操作 */
async function syncLocal(): Promise<void> {
  if (localSyncing.value) return
  localSyncing.value = true
  try {
    const result = await flushPending()
    snack.text = result.remaining > 0 ? '仍有 ' + result.remaining + ' 条未能同步' : '已同步 ' + result.synced + ' 条本地改动'
    snack.color = result.remaining > 0 ? 'warning' : 'success'
    snack.show = true
    if (result.remaining === 0) {
      localDialog.value = false
      await board.refresh()
    }
  } catch {
    snack.text = '同步失败，请检查网络'
    snack.color = 'error'
    snack.show = true
  } finally {
    localSyncing.value = false
  }
}

/** 离线 chip：有网络时立即重试同步，否则解释当前状态 */
async function onOfflineChip(): Promise<void> {
  // 先主动探测一次：网络其实正常时点一下就立刻回到在线
  await retryNow()
  if (offlineUi.status === 'offline' || offlineUi.needsManualRetry) {
    if (offlineUi.needsManualRetry || ds.pending > 0) return
    snack.text = '当前处于离线缓存模式，网络恢复后会自动同步'
    snack.color = 'warning'
    snack.show = true
  }
}

function discardLocal(): void {
  discardPending()
  snack.text = '已丢弃本地改动'
  snack.color = 'success'
  snack.show = true
  localDialog.value = false
}

/** 本地模式缺少快照时，在线抓一次再刷新 */
async function loadOnline(): Promise<void> {
  const snapshot = await captureSnapshot()
  if (!snapshot) {
    snack.text = '抓取失败，请检查网络'
    snack.color = 'error'
    snack.show = true
    return
  }
  await board.refresh()
}

// 兜底轮询：即使 socket 断了也不会长期不更新（5 分钟一次，仅用作保险）
const FALLBACK_INTERVAL = 5 * 60 * 1000

const dataReady = computed(() => board.loaded)

/** 骨架屏是否还挂在 DOM 上（淡出结束后才移除） */
const skeletonMounted = ref(true)

/** 首屏加载失败时的手动重试（自动重试已在 dataSource 内做了两轮） */
async function retryLoad(): Promise<void> {
  await board.refresh()
  if (board.loaded) void refreshAttendance()
}

/** 看板布局：wall = 作业墙（新），classic = 经典网格 */
type LayoutMode = 'wall' | 'classic'
const LAYOUT_KEY = 'sf.boardLayout'
/** 窄屏判定与 Vuetify 的 md 断点对齐：手机/小屏平板进作业板默认用作业墙 */
const NARROW_SCREEN_QUERY = '(max-width: 960px)'
// 默认布局：用户手动切换过就按记忆；没切换过时，移动端用作业墙、宽屏用经典
const layoutMode = ref<LayoutMode>((() => {
  const stored = localStorage.getItem(LAYOUT_KEY)
  if (stored === 'wall' || stored === 'classic') return stored
  try {
    return window.matchMedia(NARROW_SCREEN_QUERY).matches ? 'wall' : 'classic'
  } catch {
    return 'classic'
  }
})())

function toggleLayout(): void {
  layoutMode.value = layoutMode.value === 'wall' ? 'classic' : 'wall'
  localStorage.setItem(LAYOUT_KEY, layoutMode.value)
}
/** 首页通知只展示「置顶」通知（未置顶的仅在发布时弹窗提醒）；
 *  桌面端一行两条（最多 4 条），移动端单列（最多 2 条） */
const wallNotices = computed(() =>
  (board.notices ?? []).filter((item) => item.pinned).slice(0, isMobile.value ? 2 : 4),
)

const className = computed(() => session.classInfo?.name ?? '')
const isReadOnly = computed(() => Boolean(session.device?.isReadOnly))
/** 能否收发通知：只读设备不行，本地数据模式（不连服务器）也不行 */
const noticeSupported = computed(() => !isReadOnly.value && ds.mode !== 'local')
// 是否为「一体机」授权设备：只有它才享受弹窗、整屏展示与语音朗读
const isTerminalDevice = computed(() => session.role === 'terminal')
// 教师码登录的设备：顶栏多一个回教师端首页的入口
const isTeacherDevice = computed(() => session.role === 'teacher')
// 学生 / 家长 / 游客只看看板：不显示「随机点名」和「列表」入口（一体机与老师保持原样）
const isViewerRole = computed(
  () => session.role === 'student' || session.role === 'parent' || session.role === 'guest',
)
// 随机点名入口常显：只有班级设置里明确关闭时才隐藏（花名册为空时由弹窗内部提示）
const randomPickerFeature = computed(() => boolSetting(settings.value, 'randomPicker.enabled', true))
const randomPickerEnabled = computed(
  () =>
    !isViewerRole.value &&
    randomPickerFeature.value &&
    boolSetting(settings.value, 'display.showRandomButton', true),
)
const studentNames = computed(() => board.students.map((item) => item.name))

// 云端设置 + 本机设置合并：一体机直接以云端为准（本机只覆盖主题/背景等 local 项）； 手机 / 平板 / 老师电脑不参与云端同步，本机改过的项优先，云端值只作初始底稿。
const settings = computed(() => {
  const base = (board.data?.settings ?? {}) as Record<string, unknown>
  if (settingsCloudSyncEnabled.value) return base
  return { ...base, ...localSettings.value }
})

// ---------- 自动日期切换（状态） ---------- 规则见 lib/boardAutoDate.ts：第一节课开始前 / 当天不上课时显示最近有作业的一天， 第一节课开始后切回当天。
const homeworkDates = ref<string[]>([])
const autoDateSuspended = ref(false)
let autoDateTarget = ''
let autoDateTimer: number | undefined
let autoDateFetchedAt = 0
const AUTO_DATE_INTERVAL = 30 * 1000
const HOMEWORK_DATES_TTL = 10 * 60 * 1000

// 卡片主题（默认 / 玻璃 / 液态玻璃）：只往 <html> 挂类名，材质全部由 styles/*.scss 承担。
// 液态玻璃还额外把 liquid.* 那组参数翻译成 CSS 变量（皮肤）+ 折射层 props。
watchEffect(() => {
  // 卡片主题是本机设置（localSettings），不随云端设置走
  const mode = cardThemeSetting(localSettings.value)
  applyCardTheme(mode)
  applyLiquidGlassSettings(localSettings.value)
})

/**
 * 壁纸是否已经预加载完成 / 已经确认失败。
 * 骨架屏要等它：只差壁纸就切内容，会先露出没有壁纸的浅色底（视觉上就是一次白闪）。
 */
const backdropBroken = ref(false)
const backdropReady = ref(false)

/**
 * 壁纸只取一次：fetch → blob → objectURL，页面背景与 WebGL 采样共用同一份字节。
 * 以前有多个加载入口，随机壁纸服务按请求随机时，卡片里会显示和背景不同的图。
 * 取不到（CORS / 超时）时背景退回原 URL，采样层放弃并回退逐卡 SVG。
 */
const wallpaperBlobUrl = ref('')
const wallpaperSamplingBlocked = ref(false)
/** 等待释放的旧 blob：用定时器而不是 rAF —— 后台标签页 rAF 会暂停，卸载后也会漏掉 */
const pendingRevoke = new Set<string>()

function scheduleRevoke(url: string): void {
  pendingRevoke.add(url)
  window.setTimeout(() => {
    if (!pendingRevoke.delete(url)) return
    URL.revokeObjectURL(url)
  }, 0)
}
/** 请求序号：晚到的旧响应不能覆盖新壁纸 */
let wallpaperSeq = 0

async function prepareWallpaperBlob(url: string): Promise<void> {
  const seq = ++wallpaperSeq
  wallpaperSamplingBlocked.value = false
  // 只有 WebGL 需要把壁纸当纹理采样；SVG 用 backdrop-filter，不需要读字节
  if (liquidGlassRenderer.value !== 'webgl' || !url) {
    backdropReady.value = false
    return
  }
  // 上限 5 秒：地址卡住时不能把背景和采样一起拖死
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 5000)
  try {
    const res = await fetch(url, { signal: controller.signal })
    if (!res.ok) throw new Error('HTTP ' + res.status)
    const blob = await res.blob()
    if (seq !== wallpaperSeq) return
    const previous = wallpaperBlobUrl.value
    wallpaperBlobUrl.value = URL.createObjectURL(blob)
    backdropReady.value = true
    backdropBroken.value = false
    if (previous) scheduleRevoke(previous)
  } catch {
    if (seq !== wallpaperSeq) return
    wallpaperSamplingBlocked.value = true
    backdropReady.value = false
    backdropBroken.value = true
  } finally {
    window.clearTimeout(timer)
  }
}

/**
 * 背景地址：正常只用 blob（与采样同源）；取不到且无旧 blob 时才退回原 URL。
 * SVG 渲染不需要采样，直接用原图，不参与 blob 流程。
 */
const wallpaperDisplayUrl = computed(() => {
  // SVG 渲染不需要采样，直接用原图：不走 fetch，也不会因为等 blob 拖慢首屏
  if (liquidGlassRenderer.value !== 'webgl') return wallpaperUrl.value
  if (wallpaperBlobUrl.value) return wallpaperBlobUrl.value
  return wallpaperSamplingBlocked.value ? wallpaperUrl.value : ''
})

// 作息时间表 -> 桌面主进程：上课时段暂停静默更新（网页端为空操作）
watch(
  settings,
  (value) => {
    syncUpdateSchedule(value)
    // 作息 / 课节改动会改变「第一节课」的时间点，自动日期要立刻重算
    void evaluateAutoDate()
  },
  { deep: true, immediate: true },
)

/**
 * 同步「手机布局」开关：
 * - 一体机模式（含手动覆盖）永远用桌面布局；
 * - 班级设置里勾了「强制使用一体机UI模式」时，小屏也用桌面布局；
 * - 其他情况按视口宽度（已考虑桌面端 15% 缩放）判断。
 */
function syncIsMobile(): void {
  // 手机 / 平板模式下一律强制关闭一体机模式（包括班级设置里的「强制一体机 UI」）
  const forced = settings.value['display.forceDesktopMode'] === true && !isSmallDeviceMode.value
  isMobile.value = isMobileUi.value && !forced
}

watch(
  [isMobileUi, isSmallDeviceMode, () => settings.value['display.forceDesktopMode']],
  syncIsMobile,
  { immediate: true },
)
const clock12h = computed(() => Boolean(settings.value.clock12h))
const emptySubjectDisplay = computed(() =>
  stringSetting(settings.value, 'display.emptySubjectDisplay', 'button'),
)
// 正文字号：设置页的 font.size 优先，旧键 fontScale（相对 28px 的倍数）兜底
const settingFontSize = computed(() => fontSizeSetting(settings.value))
const fontScale = computed(() => settingFontSize.value)

/** 云端字号只在首次拿到班级设置时套用一次，之后用户用浮动工具栏缩放的结果（本机）优先 */
const fontSizeAppliedFromSettings = ref(false)
watch(
  settingFontSize,
  (value) => {
    if (fontSizeAppliedFromSettings.value || !board.data) return
    fontSizeAppliedFromSettings.value = true
    // 只有班级明确配置了非默认字号时才覆盖本机缩放记忆
    if (value === FONT_SIZE_DEFAULT) return
    const next = clampFontSize(value)
    if (next !== fontSize.value) fontSize.value = next
  },
  { immediate: true },
)

// ---------- 显示类设置 ----------
const showTimeCardSetting = computed(() => boolSetting(settings.value, 'timeCard.enabled', true))
const showHitokotoSetting = computed(() => boolSetting(settings.value, 'hitokoto.enabled', true))
const showRandomButtonSetting = computed(() =>
  boolSetting(settings.value, 'display.showRandomButton', true),
)
const showFullscreenButtonSetting = computed(() =>
  boolSetting(settings.value, 'display.showFullscreenButton', true),
)
const showExamButtonSetting = computed(() =>
  boolSetting(settings.value, 'display.showExamScheduleButton', true),
)
const showListCardSetting = computed(
  () => !isViewerRole.value && boolSetting(settings.value, 'display.showListCard', true),
)
const showQuickToolsSetting = computed(() =>
  boolSetting(settings.value, 'display.showQuickTools', true),
)
const showCPButtonsSetting = computed(() =>
  boolSetting(settings.value, 'display.showCPButtons', true),
)
const dynamicSortSetting = computed(() => boolSetting(settings.value, 'display.dynamicSort', true))
const cardHoverSetting = computed(() =>
  boolSetting(settings.value, 'display.cardHoverEffect', true),
)
const enhancedTouchSetting = computed(() =>
  boolSetting(settings.value, 'display.enhancedTouchMode', true),
)
const hidePwaCardSetting = computed(() => boolSetting(settings.value, 'pwa.hideInstallCard', false))
/**
 * 首页「卡片主题」介绍卡片：本机偏好，关掉后不再显示。
 * 一体机的 settings 只取云端值、不合并 localSettings，所以这里直接读本机存储；
 * 设置 → 显示 里重新打开后，回到看板即恢复（同一份 localSettings）。
 */
const showThemeIntroCard = computed(() => localSettings.value['display.showThemeIntroCard'] !== false)
function closeThemeIntroCard(): void {
  writeLocalSetting('display.showThemeIntroCard', false)
}
/** 迟到学生是否计入「实到」 */
const lateIsPresentSetting = computed(() =>
  boolSetting(settings.value, 'display.lateStudentsArePresent', false),
)

// ---------- 随机点名设置 ----------
const randomPickerModeSetting = computed(() => readRandomMode(settings.value))
const randomExcludeAbsentDefault = computed(() => readRandomExcludeAbsent(settings.value))
const randomExcludeExcludedSetting = computed(() =>
  boolSetting(settings.value, 'randomPicker.excludeExcluded', true),
)
const randomDefaultCountSetting = computed(() =>
  intSetting(settings.value, 'randomPicker.defaultCount', 1, 1, 20),
)
const randomMinNumberSetting = computed(() =>
  intSetting(settings.value, 'randomPicker.minNumber', 1, 1, 99),
)
const randomMaxNumberSetting = computed(() =>
  intSetting(settings.value, 'randomPicker.maxNumber', 60, 1, 200),
)
const randomExcludeLateSetting = computed(() =>
  boolSetting(settings.value, 'randomPicker.excludeLate', false),
)
const randomAnimationSetting = computed(() =>
  boolSetting(settings.value, 'randomPicker.animation', true),
)

// 手机屏幕窄，按比例缩小作业字号（桌面/大屏保持用户设定值）
const mobileFontScale = 0.62
const contentStyle = computed(() => ({
  fontSize: (isMobile.value ? Math.round(fontSize.value * mobileFontScale) : fontSize.value) + 'px',
}))

// 每周作息（用于时间卡的放学倒计时） ---------- 亮暗主题 ----------。
const themeMode = ref<ThemeMode>(currentTheme())
const isDark = computed(() => themeMode.value === 'dark')

/** 用户点击切换：带圆形扩散动画（只写本机，不同步云端） */
function onToggleTheme(event: MouseEvent | KeyboardEvent): void {
  const point = 'clientX' in event ? { x: event.clientX, y: event.clientY } : undefined
  const next = toggleTheme(point)
  themeMode.value = next
}

// 课铃偏移：时间卡的时钟与作息文字不变，只有放学倒计时跟随课铃提前/延后
const bellOffsetConfig = computed(() => readBellOffsetConfig(settings.value))

const weeklySchedule = computed<
  Record<string, { start: string; end: string; endBoarding?: string | null } | null>
>(() => {
  const raw = settings.value['schedule.weekly']
  return raw && typeof raw === 'object'
    ? (raw as Record<string, { start: string; end: string; endBoarding?: string | null } | null>)
    : {}
})

// 背景设置（图片 + 模糊 + 遮罩） background.* 是本机设置：以 localSettings 为准，云端旧值只做兜底（换设备时还能看到原背景）。
const bg = computed(() => backgroundSetting({ ...settings.value, ...localSettings.value }))

const wallpaperDay = useWallpaperDay()
/** 采样图加载失败：撤掉元素，避免浏览器显示破图标 */
function onBackdropImageError(): void {
  glassBackdrop.value = null
}

const wallpaperSourceEpoch = ref(0)
void ensureWallpaperSources().then(() => {
  // 图源目录来自后台，异步到达后触发一次背景重算（新增图源的 token 才能解析）
  wallpaperSourceEpoch.value += 1
})

// 后台改动图源后，桌面端切回前台时不必重启也要生效
function refreshWallpaperSources(): void {
  void ensureWallpaperSources(true).then(() => {
    wallpaperSourceEpoch.value += 1
  })
}
function onWallpaperSourcesVisible(): void {
  if (!document.hidden) refreshWallpaperSources()
}
window.addEventListener('focus', refreshWallpaperSources)
document.addEventListener('visibilitychange', onWallpaperSourcesVisible)

const wallpaperUrl = computed(() => {
  void wallpaperSourceEpoch.value
  const fromGallery = resolveGalleryWallpaper(bg.value.gallery, wallpaperDay.value)
  if (fromGallery) return fromGallery.url
  return resolveWallpaperSource(bg.value.url, wallpaperDay.value).url
})

const bgImageStyle = computed(() => ({
  backgroundImage: 'url(' + wallpaperDisplayUrl.value + ')',
  filter: 'blur(' + bg.value.blur + 'px)',
}))

const bgOverlayStyle = computed(() => ({
  backgroundColor: 'rgba(0,0,0,' + bg.value.opacity / 100 + ')',
}))

// 液态玻璃参数变化（设置页拖动滑块）后必须主动重绘一次：
// 共享画布只在滚动/缩放/卡片注册时重画，否则要滚一下才看到效果
watch(
  liquidGlassConfig,
  () => {
    requestRedraw()
  },
  { deep: true },
)

// 共享 WebGL 的纹理源：壁纸 <img> 挂载/卸载时同步给渲染器
// 设置页拖动液态玻璃参数后必须主动重绘：共享画布只在滚动/缩放/卡片注册时重画，
// 否则要滚一下才看得到效果（「背景模糊」看起来就像没生效）
watch(
  liquidGlassConfig,
  () => {
    requestRedraw()
  },
  { deep: true },
)

const glassBackdropEl = ref<HTMLImageElement | null>(null)
watch(
  glassBackdropEl,
  (el) => {
    glassBackdrop.value = el
    if (el) requestRedraw()
  },
  { immediate: true, flush: 'post' },
)

// 遮罩暗度与壁纸模糊：WebGL 只采到纯壁纸，要按同样的暗度和模糊才能和页面一致
watch(
  () => (bg.value.enabled ? bg.value.opacity / 100 : 0),
  (alpha) => {
    glassBackdropTint.value = Math.min(1, Math.max(0, alpha))
  },
  { immediate: true },
)
watch(
  () => (bg.value.enabled ? Math.max(0, bg.value.blur) : 0),
  (blur) => {
    glassBackdropBlur.value = blur
  },
  { immediate: true },
)

// 换壁纸/换日期时重新预加载，避免一次失败就永久不再尝试
// 切换渲染方式时重新决定是否需要 blob（webgl → 取一次；svg → 释放）
watch(liquidGlassRenderer, () => {
  void prepareWallpaperBlob(wallpaperUrl.value)
})

watch(
  wallpaperUrl,
  (url) => {
    void prepareWallpaperBlob(url)
    // 液态玻璃 WebGL 折射需要的背景纹理（SVG 模式不读它）
  },
  { immediate: true },
)

// CORS 拿不到字节时，采样层无法保证「和背景是同一张图」→ 直接永久失败、回退 SVG
watch(wallpaperSamplingBlocked, (blocked) => {
  if (blocked) failScene('wallpaper-cors')
})

/**
 * 性能：没有背景图时给 <html> 挂 .sf-glass-flat。
 *
 * 液态玻璃的位移滤镜采样的是卡片背后的画面；背后只有纯色/渐变时，把画面推开看到的
 * 还是同一个颜色 —— 位移在视觉上等于不存在，但每张卡仍要付一次 CPU 光栅化的钱。
 * 挂上这个类之后，liquid-glass.scss 会把 `url(#位移滤镜)` 换成同参数的 saturate+blur，
 * 观感几乎一致（皮肤、模糊、饱和度全部保留），一屏十几张卡却不用再跑位移。
 */
watchEffect(() => {
  if (typeof document === 'undefined') return
  const flat = cardThemeMode.value === 'liquid' && !(bg.value.enabled && wallpaperUrl.value)
  document.documentElement.classList.toggle('sf-glass-flat', flat)
})

/**
 * 骨架屏撤掉的条件：数据就绪 **且** 壁纸已经加载完成（或确认失败）。
 *
 * 只差壁纸就切内容，会先露出没有壁纸的浅色底——就是那 0.1 秒白闪。
 * 壁纸失败或超时也照常出内容，不会把看板挡死。
 */
const wallpaperSettled = computed(
  () => !bg.value.enabled || !wallpaperUrl.value || Boolean(wallpaperDisplayUrl.value),
)

function revealBoard(): void {
  if (!skeletonMounted.value) return
  // 数据没就绪（超时兜底触发、或加载失败）时绝不能撤骨架屏： 看板主体是 v-if="dataReady"，撤掉后只剩壁纸，错误提示和重试按钮也一起消失。
  if (!board.loaded) return
  // 同一帧内撤掉骨架屏并显示看板：壁纸早已就绪，不会露出空白帧
  skeletonMounted.value = false
}

watch(
  [() => board.loaded, wallpaperSettled],
  ([loaded, wallpaper]) => {
    if (!loaded || !wallpaper) return
    window.setTimeout(revealBoard, 200)
  },
  { immediate: true },
)

// 兜底：任何一环卡住都不能把看板永远挡在骨架屏后面
const revealFallbackTimer = window.setTimeout(revealBoard, 3000)

// 作业模板（课本 / 页码 / 快捷操作），存在班级 settings 里
const homeworkTemplate = computed(() => {
  const raw = settings.value.homeworkTemplate
  return raw && typeof raw === 'object' ? (raw as Record<string, never>) : null
})

// ---------- 作业编辑相关设置 ----------
const autoSaveSetting = computed(() => boolSetting(settings.value, 'edit.autoSave', false))
const blockNonTodayAutoSaveSetting = computed(() =>
  boolSetting(settings.value, 'edit.blockNonTodayAutoSave', true),
)
const confirmNonTodaySaveSetting = computed(() =>
  boolSetting(settings.value, 'edit.confirmNonTodaySave', true),
)
const blockPastDataEditSetting = computed(() =>
  boolSetting(settings.value, 'edit.blockPastDataEdit', false),
)
// 修改历史作业前先重新拉取，避免覆盖其他设备刚保存的内容
const refreshBeforeEditSetting = computed(() =>
  boolSetting(settings.value, 'edit.refreshBeforeEdit', true),
)

const autoSavePromptText = computed(() =>
  stringSetting(settings.value, 'edit.autoSavePromptText', '内容会自动保存，关闭对话框即生效'),
)
const manualSavePromptText = computed(() =>
  stringSetting(settings.value, 'edit.manualSavePromptText', '修改后请点击保存'),
)

function formatDate(d: Date): string {
  const yyyy = d.getFullYear()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return yyyy + mm + dd
}

/**
 * 把 Date 转成本机日历日期字符串 yyyy-mm-dd。
 * 不能用 toISOString()：那是 UTC 日期，东八区 00:00 会被算成前一天，
 * 跨时区/夏令时切换时会让「上一天/下一天」跳到错误日期甚至原地不动。
 */
function toDateString(d: Date): string {
  const raw = formatDate(d)
  return raw.slice(0, 4) + '-' + raw.slice(4, 6) + '-' + raw.slice(6, 8)
}

/** 解析 yyyy-mm-dd（按本机日历零点），非法时回退到今天 */
function parseDateString(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return new Date()
}

const isToday = computed(() => board.date.replace(/-/g, '') === formatDate(new Date()))

const titleText = computed(() => {
  // 上方副标题显示班级，这一行只显示当前作业日期。
  const current = board.date ? board.date.replace(/-/g, '') : ''
  if (!current) return '今天的作业'
  const today = new Date()
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)
  if (current === formatDate(today)) return '今天的作业'
  if (current === formatDate(yesterday)) return '昨天的作业'
  return board.date + ' 的作业'
})

const homeworkBySubject = computed(() => {
  const map: Record<string, { content: string; version: number }> = {}
  for (const item of board.data?.homework ?? []) {
    if (item.content && item.content.trim()) {
      map[item.subjectId] = { content: item.content, version: item.version }
    }
  }
  return map
})

const sortedItems = computed<GridItem[]>(() => {
  const items: GridItem[] = []

  if (isMobile.value && board.students.length > 0 && cardVisible(ATTENDANCE_CARD_KEY, true)) {
    items.push({
      key: 'attendance-card',
      name: '出勤统计',
      type: 'attendance',
      order: -1,
      data: {
        total: board.students.length,
        present: board.students.length - attendance.value.absent - attendance.value.excluded,
        absent: attendance.value.absent,
        late: attendance.value.lateCount,
      },
    })
  }

  if (settings.value.showExam !== false) {
    for (const exam of visibleExams.value) {
      if (!exam.subjects || exam.subjects.length === 0) continue
      items.push({
        key: 'exam-' + exam.id,
        name: exam.title,
        type: 'exam',
        examId: exam.id,
        order: -100,
      })
    }
  }

  for (const subject of board.subjects) {
    if (!cardVisible(subject.id, true)) continue
    const record = homeworkBySubject.value[subject.id]
    if (!record) continue
    const lineCount = record.content.split('\n').filter((line) => line.trim()).length
    items.push({
      key: subject.id,
      name: subject.name,
      type: 'homework',
      content: record.content,
      order: subject.sortIndex,
      rowSpan: 100 + lineCount * 24,
    })
  }

  for (const card of filledCustomCards.value) {
    if (!cardVisible('custom-' + card.id, true)) continue
    const lineCount = card.content.split('\n').filter((line) => line.trim()).length
    items.push({
      key: 'custom-' + card.id,
      name: card.title,
      type: 'homework',
      content: card.content,
      order: 100 + card.sortIndex,
      rowSpan: 100 + lineCount * 24,
    })
  }

  if (cardVisible(TIME_CARD_KEY, showTimeCardSetting.value)) {
    items.push({ key: 'time-card', name: '时间', type: 'time', order: 9997 })
  }
  // 考试期间（开启「考试中收起一言」时）网格里的一言卡片也一并隐藏，考试结束后自动恢复
  if (showHitokoto.value) {
    items.push({ key: 'hitokoto-card', name: '一言', type: 'hitokoto', order: 9998 })
  }

  // 组件库功能卡：计时器 / 秒表 / 放学倒计时
  if (hasExtra('timer')) {
    items.push({ key: EXTRA_KEYS.timer, name: '计时器', type: 'timer', order: 9990 })
  }
  if (hasExtra('stopwatch')) {
    items.push({ key: EXTRA_KEYS.stopwatch, name: '秒表', type: 'stopwatch', order: 9991 })
  }
  if (hasExtra('countdown')) {
    items.push({ key: EXTRA_KEYS.countdown, name: '放学倒计时', type: 'countdown', order: 9992 })
  }
  if (hasExtra('weather-daily')) {
    items.push({ key: EXTRA_KEYS['weather-daily'], name: '多日天气', type: 'weather-daily', order: 9993 })
  }
  if (hasExtra('weather-realtime')) {
    items.push({ key: EXTRA_KEYS['weather-realtime'], name: '实时天气', type: 'weather-realtime', order: 9994 })
  }
  if (hasExtra('whiteboard')) {
    items.push({ key: EXTRA_KEYS.whiteboard, name: '手写板', type: 'whiteboard', order: 9995, rowSpan: 260 })
  }

  // 本机布局优先：用户拖过的顺序按 layout.order 排，没拖过的保持上面的自然顺序
  return sortByLayout(items.sort((a, b) => a.order - b.order))
})

/** 当前看板上所有卡片的 key（拖拽排序 / 组件库放置时需要完整名单） */
const layoutKeys = computed<string[]>(() => sortedItems.value.map((item) => item.key))

const unusedSubjects = computed<SubjectInfo[]>(() =>
  board.subjects.filter((subject) => !homeworkBySubject.value[subject.id] && cardVisible(subject.id, true)),
)

interface CustomCard {
  id: string
  title: string
  content: string
  sortIndex: number
}

const customCards = computed<CustomCard[]>(() => {
  const raw = (board.data as unknown as { customCards?: CustomCard[] } | null)?.customCards
  return Array.isArray(raw) ? raw : []
})

// 手动选择要展示在看板上的考试配置
const examCardIds = computed<string[]>(() => {
  const raw = settings.value.examCardIds
  const saved = Array.isArray(raw) ? (raw as string[]) : []
  // 进阶教程里勾选的模拟考试只存在于内存，不写进班级设置
  return [...saved, ...tutorialDemoPickedExamIds.value]
})

const visibleExams = computed(() => {
  const ids = examCardIds.value
  if (ids.length === 0) return []
  return allExams.value.filter((exam) => ids.includes(exam.id))
})

function openExamDetail(id: string): void {
  if (!id) return
  examDetailId.value = id
  examDetailOpen.value = true
}

function closeExamDetail(open: boolean): void {
  examDetailOpen.value = open
  if (!open) examDetailId.value = null
}

async function onExamSaved(): Promise<void> {
  await board.refresh()
  snack.text = '考试配置已保存'
  snack.color = 'success'
  snack.show = true
}

async function onExamDeleted(): Promise<void> {
  examDetailId.value = null
  await board.refresh()
  snack.text = '考试配置已删除'
  snack.color = 'success'
  snack.show = true
}

async function saveExamCardIds(ids: string[]): Promise<void> {
  try {
    // 考试卡选择是看板显示设置：非一体机只存本机，不覆盖班级大屏
    if (!settingsCloudSyncEnabled.value) {
      writeLocalSetting('examCardIds', ids)
      if (board.data) {
        board.data.settings = { ...(board.data.settings ?? {}), examCardIds: ids }
      }
      return
    }
    await patchData('/board/settings', { settings: { examCardIds: ids } })
    if (board.data) {
      board.data.settings = { ...(board.data.settings ?? {}), examCardIds: ids }
    }
  } catch (error) {
    notify(error instanceof Error ? error.message : '保存失败', 'error')
  }
}

// 布局里被移除的卡片不再出现在底部「空科目 / 自定义卡片」区域（可从组件库加回）
const filledCustomCards = computed(() =>
  customCards.value.filter((item) => item.content.trim() && cardVisible('custom-' + item.id, true)),
)
const emptyCustomCards = computed(() =>
  customCards.value.filter((item) => !item.content.trim() && cardVisible('custom-' + item.id, true)),
)

/** 作业墙：所有启用科目 + 有内容的自定义卡片，按排序拼接 */
const SUBJECT_FALLBACK_COLORS = [
  '#f4511e',
  '#ff8a1f',
  '#2e9e63',
  '#2f7fd1',
  '#8e5cf7',
  '#e5484d',
  '#0ea5a5',
  '#c29a19',
]

const wallCards = computed(() => {
  const cards: Array<{ key: string; name: string; color: string; content: string; lines: string[]; order: number }> = []
  board.subjects.forEach((subject, index) => {
    if (!cardVisible(subject.id, true)) return
    const record = homeworkBySubject.value[subject.id]
    const content = record?.content?.trim() ?? ''
    cards.push({
      key: subject.id,
      name: subject.name,
      color: subject.color || SUBJECT_FALLBACK_COLORS[index % SUBJECT_FALLBACK_COLORS.length]!,
      content,
      lines: content ? content.split('\n') : [],
      order: subject.sortIndex,
    })
  })
  for (const card of filledCustomCards.value) {
    const content = card.content.trim()
    cards.push({
      key: 'custom-' + card.id,
      name: card.title,
      color: 'var(--brand-2, #f4511e)',
      content,
      lines: content ? content.split('\n') : [],
      order: 100 + card.sortIndex,
    })
  }
  return cards.sort((a, b) => a.order - b.order)
})

const showTime = computed(() => cardVisible(TIME_CARD_KEY, showTimeCardSetting.value))
const showAttendance = computed(() => cardVisible(ATTENDANCE_CARD_KEY, boolSetting(settings.value, 'display.showAttendance', false)))
// 考试期间（「考试看板联动」里开了「考试中收起一言」）自动隐藏一言卡片，考试结束后自动恢复
const showHitokoto = computed(
  () => cardVisible(HITOKOTO_CARD_KEY, showHitokotoSetting.value) && !shouldHideHitokoto(),
)

// ---------- 布局编辑模式 ----------
/** 编辑模式开关（点底部按钮，或长按任意卡片 3 秒进入） */
const layoutEditing = ref(false)

function enterLayoutEdit(): void {
  if (layoutMode.value !== 'classic') return
  layoutEditing.value = true
}

function exitLayoutEdit(): void {
  cancelBoardDrag()
  layoutEditing.value = false
}

function toggleLayoutEdit(): void {
  if (layoutEditing.value) exitLayoutEdit()
  else enterLayoutEdit()
}

/** 切换到作业墙布局时编辑模式不适用（侧栏结构不同），直接退出 */
watch(layoutMode, (mode) => {
  if (mode !== 'classic') exitLayoutEdit()
})

const ghostStyle = computed(() => ({
  transform: 'translate(' + (boardDrag.x + 12) + 'px, ' + (boardDrag.y + 12) + 'px)',
}))

interface LibraryEntry {
  key: string
  label: string
  icon: string
  /** 这张卡片现在是否已经在看板上 */
  added: boolean
  /** 点一下时调用（拖拽走 onDrop） */
  onTap?: () => void
  /** 拖到某张卡片上时调用 */
  onDrop?: (toKey: string | null) => void
}

const EXTRA_LIBRARY: Array<{ kind: ExtraKind; label: string; icon: string }> = [
  { kind: 'timer', label: '计时器', icon: 'mdi-timer-outline' },
  { kind: 'stopwatch', label: '秒表', icon: 'mdi-timer-sand' },
  { kind: 'countdown', label: '放学倒计时', icon: 'mdi-school' },
  { kind: 'weather-daily', label: '多日天气', icon: 'mdi-weather-partly-cloudy' },
  { kind: 'weather-realtime', label: '实时天气', icon: 'mdi-weather-sunny' },
  { kind: 'whiteboard', label: '手写板', icon: 'mdi-pencil-outline' },
]

const libraryEntries = computed<LibraryEntry[]>(() => {
  const state = boardLayout.value
  const entries: LibraryEntry[] = [
    {
      key: 'lib-time',
      label: '时间卡片',
      icon: 'mdi-clock-outline',
      added: cardVisible(TIME_CARD_KEY, showTimeCardSetting.value),
      onTap: () => {
        addCardToLayout(TIME_CARD_KEY, null, layoutKeys.value, !showTimeCardSetting.value)
        notify('已添加「时间卡片」')
      },
      onDrop: (toKey) => {
        addCardToLayout(TIME_CARD_KEY, toKey, layoutKeys.value, !showTimeCardSetting.value)
        notify('已添加「时间卡片」')
      },
    },
    {
      key: 'lib-hitokoto',
      label: '一言卡片',
      icon: 'mdi-comment-quote-outline',
      added: cardVisible(HITOKOTO_CARD_KEY, showHitokotoSetting.value),
      onTap: () => {
        addCardToLayout(HITOKOTO_CARD_KEY, null, layoutKeys.value, !showHitokotoSetting.value)
        notify('已添加「一言卡片」')
      },
      onDrop: (toKey) => {
        addCardToLayout(HITOKOTO_CARD_KEY, toKey, layoutKeys.value, !showHitokotoSetting.value)
        notify('已添加「一言卡片」')
      },
    },
  ]
  for (const item of EXTRA_LIBRARY) {
    entries.push({
      key: EXTRA_KEYS[item.kind],
      label: item.label,
      icon: item.icon,
      added: state.extras.includes(item.kind),
      onTap: () => {
        addExtra(item.kind)
        addCardToLayout(EXTRA_KEYS[item.kind], null, layoutKeys.value)
        notify('已添加「' + item.label + '」')
      },
      onDrop: (toKey) => {
        addExtra(item.kind)
        addCardToLayout(EXTRA_KEYS[item.kind], toKey, layoutKeys.value)
        notify('已添加「' + item.label + '」')
      },
    })
  }
  return entries
})

function startLibraryDrag(event: PointerEvent, entry: LibraryEntry): void {
  if (!layoutEditing.value) return
  beginBoardDrag(event, {
    kind: 'library',
    key: entry.key,
    label: entry.label,
    onDrop: (toKey) => entry.onDrop?.(toKey),
  })
}

function tapLibraryEntry(entry: LibraryEntry): void {
  // 拖动结束时浏览器会在条目上补一次 click，直接吞掉
  if (draggedRecently()) return
  entry.onTap?.()
}

function confirmResetLayout(): void {
  if (!window.confirm('恢复默认布局？卡片顺序、隐藏的卡片、字号和功能卡都会清空。')) return
  resetBoardLayout()
  notify('已恢复默认布局')
}
const wallPresent = computed(() => {
  const late = lateIsPresentSetting.value ? 0 : attendance.value.lateCount
  return Math.max(0, board.students.length - attendance.value.absent - attendance.value.excluded - late)
})

async function openEditorById(key: string): Promise<void> {
  if (isReadOnly.value) {
    notify('当前设备为只读模式', 'warning')
    return
  }
  // 「修改前先刷新」：先拉一次最新数据，避免用过期的版本覆盖其他设备的修改
  if (refreshBeforeEditSetting.value && board.loaded && !board.loading) {
    await board.refresh()
  }
  // 「只能修改当天的作业」：历史日期直接拒绝
  if (!isToday.value && blockPastDataEditSetting.value) {
    notify('班级设置只允许修改当天的作业，历史数据不可编辑', 'warning')
    return
  }

  if (key.startsWith('custom-')) {
    const cardId = key.slice(7)
    const card = customCards.value.find((item) => item.id === cardId)
    if (!card) return
    editorKind.value = 'custom'
    editorSubjectId.value = card.id
    editorTitle.value = card.title
    editorContent.value = card.content
    editorOpen.value = true
    setTimeout(() => editorRef.value?.focus(), 150)
    signalTutorial('open-homework-editor')
    return
  }

  const subject = board.subjects.find((item) => item.id === key)
  if (!subject) return
  editorKind.value = 'subject'
  editorSubjectId.value = subject.id
  editorTitle.value = subject.name
  editorContent.value = homeworkBySubject.value[key]?.content ?? ''
  editorOpen.value = true
  setTimeout(() => editorRef.value?.focus(), 150)
  signalTutorial('open-homework-editor')
}

// 首页已不再提供「新建自定义卡片」入口（改由设置/后台的自定义卡片管理） eslint-disable-next-line @typescript-eslint/no-unused-vars。
async function addCustomCard(): Promise<void> {
  if (isReadOnly.value) {
    notify('当前设备为只读模式', 'warning')
    return
  }
  const title = window.prompt('自定义卡片名称（例如：通知事项、值日表）')
  if (!title || !title.trim()) return
  try {
    await postData('/board/custom-cards', { title: title.trim() })
    await board.refresh()
    notify('已添加「' + title.trim() + '」')
  } catch (error) {
    notify(error instanceof Error ? error.message : '添加失败', 'error')
  }
}

async function saveHomework(content: string): Promise<void> {
  if (!editorSubjectId.value) return
  const next = content.trim()

  // 修改历史作业时二次确认（班级设置「修改历史作业时弹确认框」）
  if (
    !isToday.value &&
    confirmNonTodaySaveSetting.value &&
    next !== editorContent.value.trim() &&
    !window.confirm('即将修改 ' + board.date + ' 的历史作业，确定要保存吗？')
  ) {
    return
  }

  // 空内容且原本也空：直接关闭，不发请求
  if (!next && !editorContent.value.trim()) {
    editorOpen.value = false
    signalTutorial('close-homework-editor')
    return
  }

  try {
    editorRef.value?.setSaving(true)
    if (editorKind.value === 'custom') {
      await patchData('/board/custom-cards/' + editorSubjectId.value, { content: next })
      await board.refresh()
    } else if (next) {
      await board.saveHomework(editorSubjectId.value, next)
    } else {
      // 清空作业
      await board.saveHomework(editorSubjectId.value, '')
    }
    editorRef.value?.setSaving(false)
    editorOpen.value = false
    notify(next ? '已保存' : '已清空')
    signalTutorial('close-homework-editor')
    // 作业日期集合可能变了（今天刚布置 / 清空），自动日期要跟着重算
    void refreshHomeworkDates(true).then(() => evaluateAutoDate())
  } catch (error) {
    const message = error instanceof Error ? error.message : '保存失败'
    editorRef.value?.setError(message)
  }
}

function onNoticeSent(): void {
  notify('通知已发送')
  signalTutorial('notice-sent')
  void board.refresh()
}

async function refreshAttendance(): Promise<void> {
  try {
    const result = await getData<{ records: Array<{ studentId: string; status: string }> }>('/board/attendance', {
      date: board.date,
    })
    const map: Record<string, string> = {}
    for (const record of result.records) map[record.studentId] = record.status
    attendanceStatus.value = map
    const nameOf = new Map(board.students.map((item) => [item.id, item.name]))
    const absentNames: string[] = []
    const lateNames: string[] = []
    let excluded = 0
    for (const record of result.records) {
      const name = nameOf.get(record.studentId)
      if (!name) continue
      if (record.status === 'absent') absentNames.push(name)
      if (record.status === 'late') lateNames.push(name)
      if (record.status === 'excluded') excluded += 1
    }
    attendance.value = {
      absent: absentNames.length,
      excluded,
      lateCount: lateNames.length,
      absentNames,
      lateNames,
    }
  } catch {
    attendance.value = { absent: 0, excluded: 0, lateCount: 0, absentNames: [], lateNames: [] }
  }
}

async function switchDate(target: string, quiet = false): Promise<void> {
  // 同一天重复点击不必再发请求，避免离线模式下来回空转
  if (!target || target === board.date) return
  await board.refresh(target)
  if (board.error) {
    // 自动切换（quiet）失败时不打扰大屏，切不回去就保持现状
    if (!quiet) notify('切换到 ' + target + ' 失败：' + board.error, 'error')
    return
  }
  // 出勤数据是按日期取的，切日期后必须重新拉一次，否则统计还停在上一天
  await refreshAttendance()
  if (board.date !== target && !quiet) {
    // 数据层已尽力保证日期，这里再兜一层，避免界面停在旧日期
    notify('无法切换到 ' + target, 'warning')
  }
}

/** 拉一份「最近有作业的日期」（只到今天，倒序）；旧服务端 / 离线时静默失败 */
async function refreshHomeworkDates(force = false): Promise<void> {
  if (!force && Date.now() - autoDateFetchedAt < HOMEWORK_DATES_TTL) return
  autoDateFetchedAt = Date.now()
  try {
    const result = await getData<{ dates?: unknown }>('/board/homework-dates')
    const list = Array.isArray(result?.dates) ? result.dates : []
    homeworkDates.value = list.filter((item): item is string => typeof item === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item))
  } catch {
    // 离线快照模式 / 服务端还没更新到这一版：保持已有列表，自动逻辑退回「今天」
  }
}

function resolveAutoDate(): AutoDateResult {
  return resolveAutoBoardDate({ settings: settings.value, homeworkDates: homeworkDates.value })
}

/** 手动翻过日期：暂停自动切换，等自动目标变化（如第一节课开始）后再接管 */
function suspendAutoDate(): void {
  autoDateSuspended.value = true
  autoDateTarget = resolveAutoDate().date
}

/** 按当前时间判定该显示哪一天；与看板日期不同就自动切过去 */
async function evaluateAutoDate(): Promise<void> {
  if (board.loading || !board.data) return
  // 教程、作业编辑过程中不要动日期，否则正在编辑的内容会落到别的日期上
  if (tutorialOpen.value || editorOpen.value) return
  const target = resolveAutoDate()
  if (autoDateSuspended.value && target.date === autoDateTarget) return
  autoDateSuspended.value = false
  autoDateTarget = target.date
  if (target.date === board.date) return
  await switchDate(target.date, true)
}

function shiftDay(delta: number): void {
  suspendAutoDate()
  const base = parseDateString(board.date)
  base.setDate(base.getDate() + delta)
  void switchDate(toDateString(base)).then(() => signalTutorial('date-change'))
}

function handleDateSelect(value: unknown): void {
  if (value === null || value === undefined) return
  suspendAutoDate()
  const raw = value instanceof Date ? value : parseDateString(String(value).slice(0, 10))
  if (Number.isNaN(raw.getTime())) return
  void switchDate(toDateString(raw)).then(() => signalTutorial('date-change'))
}

async function copyToToday(): Promise<void> {
  if (copyLoading.value) return
  suspendAutoDate()
  copyLoading.value = true
  const target = toDateString(new Date())
  try {
    await switchDate(target)
    if (!board.error) notify('已切换到今天')
  } finally {
    copyLoading.value = false
  }
}

function zoom(direction: 'up' | 'out'): void {
  const step = 2
  const next = direction === 'up' ? fontSize.value + step : fontSize.value - step
  const clamped = clampFontSize(next)
  if (clamped !== fontSize.value) fontSize.value = clamped
  signalTutorial('font-size')
}

async function toggleFullscreen(): Promise<void> {
  try {
    // 桌面端交给 Electron 原生窗口全屏，网页端仍是 Fullscreen API（由平台层分流）
    isFullscreen.value = await platformToggleFullscreen()
  } catch {
    notify('当前环境不支持全屏', 'warning')
  }
}

async function installPwa(): Promise<void> {
  try {
    await pwaPrompt.value?.prompt()
    pwaPrompt.value = null
  } catch {
    notify('安装失败', 'error')
  }
}

function openNotice(item: NoticeItem): void {
  activeNotice.value = item
  detailOpen.value = true
  if (!item.readAt) void markNoticeRead(item).catch(() => undefined)
}

/** 首页功能按钮「导入导出」→ 设置页的作业导入导出 */
/** 首页「导入导出」按钮：直接弹出导入 / 导出对话框 */
const transferOpen = ref(false)
function openTransfer(): void {
  transferOpen.value = true
}

/** 教程浮层当前要展示的步骤：基础教程或某段进阶教程 */
const activeTutorialSteps = computed<TutorialStep[]>(() =>
  advancedId.value ? ADVANCED_TUTORIAL_STEPS[advancedId.value] : BASIC_TUTORIAL_STEPS,
)

/** 首次进入作业板时询问是否查看教程；设置页点过「重新观看」则直接开始 */
function maybeAskTutorial(): void {
  // 设置页点过「进阶教程」：回到看板直接弹出进阶选择弹窗
  if (consumeAdvancedTutorialMenu()) {
    advancedChooserOpen.value = true
    return
  }
  if (consumeTutorialRequest()) {
    tutorialKind.value = 'basic'
    advancedId.value = null
    tutorialOpen.value = true
    return
  }
  if (isBasicTutorialSeen()) return
  // 首次进入只在一体机、教师设备上询问：学生/家长/游客设备不弹教程，避免打扰
  if (session.role !== 'terminal' && session.role !== 'teacher') return
  tutorialAskOpen.value = true
}

function startTutorial(): void {
  tutorialAskOpen.value = false
  tutorialKind.value = 'basic'
  advancedId.value = null
  tutorialOpen.value = true
  markBasicTutorialSeen()
}

/** 「以后再说」：暂缓几天再问，不算已看过 */
function dismissTutorial(): void {
  tutorialAskOpen.value = false
  snoozeBasicTutorial()
}

/** 把用户在看板上完成的真实操作转给教程浮层，让它自动进入下一步 */
function signalTutorial(action: TutorialActionId): void {
  if (!tutorialOpen.value) return
  tutorialRef.value?.notifyAction(action)
}

/** 打开考试看板选择弹窗（教程里的「点一下考试看板按钮」） */
function openExamPicker(): void {
  signalTutorial('open-exam-picker')
  examPickerOpen.value = true
}

/** 打开随机点名（教程里的「点一下随机点名按钮」） */
function openRandomPicker(): void {
  signalTutorial('open-random-picker')
  randomOpen.value = true
}

// ---------- 桌面端常驻悬浮球 ----------
const showTimeTools = ref(false)
const timeToolsMode = ref<'timer' | 'stopwatch'>('timer')

function handleFloatingAction(action: FloatingAction): void {
  if (action.kind === 'homework' && action.subjectId) {
    void openEditorById(action.subjectId)
    return
  }
  if (action.kind === 'random') {
    openRandomPicker()
    return
  }
  if (action.kind === 'timer' || action.kind === 'stopwatch') {
    timeToolsMode.value = action.kind
    showTimeTools.value = true
  }
}

function syncFloatingSubjects(): void {
  pushFloatingSubjects(board.subjects.map((subject) => ({ id: subject.id, name: subject.name })))
}

/** 悬浮球菜单打开的计时器/秒表弹窗：最小化到角落（位置在设置里选） */
function onToolsMinimize(payload: { kind: 'timer'; timerId: string } | { kind: 'stopwatch' }): void {
  showTimeTools.value = false
  if (payload.kind === 'stopwatch') {
    minimizeToBadge({ kind: 'stopwatch' })
    return
  }
  const timer =
    payload.timerId === 'primary'
      ? timeTools.timer
      : timeTools.extraTimers.find((entry) => entry.id === payload.timerId)
  if (timer) minimizeToBadge({ kind: 'timer', timer })
}

function restoreTools(): void {
  restoreFromBadge()
  showTimeTools.value = true
}

/** 打开发送通知（教程里的「点一下发送通知」；三个入口共用） */
function openNoticeDialog(): void {
  if (!noticeSupported.value) {
    notify('本地数据模式不支持发送通知，切换到服务器数据后即可使用', 'warning')
    return
  }
  signalTutorial('open-notice-dialog')
  notifyOpen.value = true
}

function onRandomPicked(): void {
  signalTutorial('random-picked')
}

/** 考试勾选变化：模拟考试只记在内存里，真正的考试 id 才写回班级设置 */
async function onExamCheckedChange(ids: string[]): Promise<void> {
  const demoIds = new Set(tutorialDemoExams.value.map((exam) => exam.id))
  const demoPicked = ids.filter((id) => demoIds.has(id))
  const realIds = ids.filter((id) => !demoIds.has(id))
  const demoChanged = demoPicked.length !== tutorialDemoPickedExamIds.value.length
  tutorialDemoPickedExamIds.value = demoPicked
  if (demoChanged) {
    signalTutorial('toggle-exam-card')
    // 勾上模拟考试后把弹窗收起来，教程下一步才能看到看板上的考试卡
    if (tutorialKind.value === 'advanced' && demoPicked.length > 0) examPickerOpen.value = false
  }
  // 只改了模拟考试时不写班级设置，避免一次没意义的 PATCH
  const saved = Array.isArray(settings.value.examCardIds) ? (settings.value.examCardIds as string[]) : []
  const savedSet = new Set(saved)
  const realChanged = realIds.length !== savedSet.size || realIds.some((id) => !savedSet.has(id))
  if (realChanged) await saveExamCardIds(realIds)
}

// ---------- 进阶教程的演示数据（只放在内存里，教程结束即清理） ----------

function buildDemoExam(): ExamItem {
  const subjects = board.subjects.slice(0, 2)
  const today = toDateString(new Date())
  const at = (time: string): string => new Date(today + 'T' + time + ':00').toISOString()
  const examSubjects: ExamSubjectItem[] = subjects.map((subject, index) => ({
    id: 'demo-subject-' + index,
    subjectId: subject.id,
    startAt: at(index === 0 ? '08:30' : '10:20'),
    endAt: at(index === 0 ? '10:00' : '11:50'),
    room: null,
    note: null,
  }))
  return {
    id: 'demo-exam-' + Date.now().toString(36),
    title: '模拟考试（教程演示）',
    note: null,
    status: 'planned',
    subjects: examSubjects,
  }
}

const DEMO_STUDENT_NAMES = ['演示·小明', '演示·小红', '演示·小刚', '演示·小丽', '演示·小强', '演示·小美']

function buildDemoStudents(): StudentItem[] {
  return DEMO_STUDENT_NAMES.map((name, index) => ({
    id: 'demo-student-' + index,
    name,
    studentNo: String(index + 1),
    status: 'active' as const,
    sortIndex: index,
  }))
}

/** 清掉进阶教程的临时数据，并把教程期间打开的弹窗关掉 */
function cleanupTutorialDemo(): void {
  tutorialDemoExams.value = []
  tutorialDemoStudents.value = []
  tutorialDemoPickedExamIds.value = []
  examPickerOpen.value = false
  randomOpen.value = false
  notifyOpen.value = false
}

/** 开始一段进阶教程：先备好演示数据，再打开浮层 */
function startAdvancedTutorial(id: AdvancedTutorialId): void {
  if (id === 'notice' && !noticeSupported.value) {
    notify('本地数据模式不支持通知功能', 'warning')
    return
  }
  cleanupTutorialDemo()
  if (id === 'exam') {
    if (board.subjects.length === 0) {
      notify('这个班级还没有科目，无法演示考试看板', 'warning')
      return
    }
    tutorialDemoExams.value = [buildDemoExam()]
  } else if (id === 'random') {
    // 已有花名册就用真的；没有才临时建一份演示名单
    if (board.students.length === 0) tutorialDemoStudents.value = buildDemoStudents()
  }
  advancedChooserOpen.value = false
  tutorialKind.value = 'advanced'
  advancedId.value = id
  tutorialOpen.value = true
}

/** 基础教程结束后追问进阶教程；以后再说就不再追问 */
function dismissAdvancedAsk(): void {
  advancedAskOpen.value = false
  markAdvancedTutorialAsked()
}

function openAdvancedChooser(): void {
  advancedAskOpen.value = false
  markAdvancedTutorialAsked()
  advancedChooserOpen.value = true
}

function onTutorialFinish(): void {
  if (tutorialKind.value === 'advanced') {
    cleanupTutorialDemo()
    tutorialKind.value = 'basic'
    advancedId.value = null
    return
  }
  markBasicTutorialSeen()
  // 教程里翻过日期，结束后切回今天，避免用户停在历史某一天继续用
  if (!isToday.value) void switchDate(toDateString(new Date()))
  // 基础教程刚看完：问一次要不要继续看进阶教程
  if (shouldAskAdvancedTutorial()) advancedAskOpen.value = true
  else markAdvancedTutorialAsked()
}

function notify(text: string, color = 'success'): void {
  snack.text = text
  snack.color = color
  snack.show = true
}

/** 设置页刚改过云端设置时，进看板强制刷新一次，确保全部生效 */
async function applyPendingSettingsRefresh(): Promise<void> {
  if (!consumeSettingsDirty()) return
  await board.refresh()
  await refreshAttendance()
  handleFreshNotices()
  snack.text = '设置已更新'
  snack.color = 'success'
  snack.show = true
}

function onPageShow(event: PageTransitionEvent): void {
  // 浏览器后退恢复页面（bfcache）时不会重新挂载，这里补一次刷新
  if (event.persisted) void applyPendingSettingsRefresh()
}

function onBeforeInstall(event: Event): void {
  event.preventDefault()
  pwaPrompt.value = event as unknown as { prompt: () => Promise<void> }
}

onMounted(async () => {
  // 教师码登录的设备：本次会话还没逛过教师端首页时，先把根地址送到 /home。
  // 从首页点「查看 / 布置作业」进来后已标记，不会再被弹回去。
  if (session.role === 'teacher' && !teacherHomeVisited()) {
    window.location.replace(ROUTES.home)
    return
  }
  syncIsMobile()
  unlockAudioOnFirstGesture()
  window.addEventListener('resize', syncIsMobile)
  window.addEventListener('beforeinstallprompt', onBeforeInstall)
  window.addEventListener('pageshow', onPageShow)

  // ---------- 断网自动离线 ----------
  setOfflineNotify((text, color) => {
    snack.text = text
    snack.color = color ?? 'warning'
    snack.show = true
  })
  setOfflineReloadHandler(() => {
    void board.refresh()
    void refreshAttendance()
  })
  initOffline()

  if (!session.classInfo) {
    try {
      await session.loadMe()
    } catch {
      // 拦截器会跳转绑定页
    }
  }
  await board.refresh()
  await refreshAttendance()
  handleFreshNotices()
  // 自动日期切换：先拿到「最近有作业的日期」，再按当前时间落到对应的一天
  await refreshHomeworkDates(true)
  await evaluateAutoDate()
  autoDateTimer = window.setInterval(() => {
    void (async () => {
      await refreshHomeworkDates()
      await evaluateAutoDate()
    })()
  }, AUTO_DATE_INTERVAL)
  await applyPendingSettingsRefresh()
  // 桌面端常驻悬浮球：接住菜单动作，并把科目清单同步给它
  setFloatingActionHandler(handleFloatingAction)
  syncFloatingSubjects()
  stopFloatingWatch = watch(
    () => board.subjects.map((subject) => subject.id + subject.name).join('|'),
    syncFloatingSubjects,
  )
  // 教程等看板数据到位后再问，避免弹窗压着骨架屏
  maybeAskTutorial()
  // 心跳由全局 presence 模块统一维持（页面可见期间每 45 秒一次），这里不再单独发送
  void ensureNoticePermission()
  window.addEventListener('pointerdown', () => { void ensureNoticePermission() }, { once: true })

  // ---------- 实时同步 ---------- 实时连接由 bootstrap 统一建立（后台远程指令也要靠它下发），这里只挂监听。
  stopLatency = onLatency((ms) => {
    latency.value = ms
  })
  stopStatus = onRealtimeStatus((online) => {
    realtimeOnline.value = online
  })

  // 收到服务端广播立即刷新对应数据，做到「改完即变」
  stopRealtime = onBoardChange(async (event) => {
    if (event.actor && event.actor === session.device?.id) {
      // 自己刚写的，本地已更新，无需重复拉取
    }
    if (event.scope === 'homework' || event.scope === 'notice' || event.scope === 'exam' || event.scope === 'students' || event.scope === 'settings') {
      await board.refresh()
      syncNoticeSnapshots()
      handleFreshNotices()
      // 作业或作息变了，重新判定自动日期（例如刚布置完今天的作业）
      void refreshHomeworkDates(true).then(() => evaluateAutoDate())
    }
    if (event.scope === 'attendance' || event.scope === 'students') {
      await refreshAttendance()
    }
  })

  // 兜底轮询：socket 断开或不支持时，5 分钟同步一次
  refreshTimer = window.setInterval(async () => {
    if (realtimeOnline.value) return
    await board.refresh()
    syncNoticeSnapshots()
    handleFreshNotices()
    void refreshAttendance()
  }, FALLBACK_INTERVAL)
})

onBeforeUnmount(() => {
  // 让仍在飞行中的壁纸请求作废：它 resolve 后会比对 seq 直接退出，
  // 否则会在组件卸载后创建出一个永远没人释放的 blob
  wallpaperSeq += 1
  // 释放当前与所有待释放的 blob，避免反复进出页面累积
  if (wallpaperBlobUrl.value) URL.revokeObjectURL(wallpaperBlobUrl.value)
  for (const url of pendingRevoke) URL.revokeObjectURL(url)
  pendingRevoke.clear()
  window.clearTimeout(revealFallbackTimer)
  if (refreshTimer) window.clearInterval(refreshTimer)
  if (autoDateTimer) window.clearInterval(autoDateTimer)
  stopRealtime?.()
  stopStatus?.()
  stopLatency?.()
  stopFloatingWatch?.()
  setFloatingActionHandler(null)
  // 不断开实时连接：连接由全局持有，供其它页面与后台指令使用
  window.removeEventListener('resize', syncIsMobile)
  window.removeEventListener('beforeinstallprompt', onBeforeInstall)
  window.removeEventListener('focus', refreshWallpaperSources)
  document.removeEventListener('visibilitychange', onWallpaperSourcesVisible)
  window.removeEventListener('pageshow', onPageShow)
  setOfflineNotify(null)
  setOfflineReloadHandler(null)
  clearNoticeFullscreenGesture()
  void exitNoticeFullscreen()
  // 离开看板时把「无背景图」的快路径类摘掉，避免影响其它页面上的玻璃
  document.documentElement.classList.remove('sf-glass-flat')
})
</script>

<style scoped>
/* ===== 布局编辑模式：底部居中的「编辑布局」按钮与组件库面板 ===== */
.layout-edit-dock {
  position: fixed;
  left: 50%;
  /* 底部悬浮工具条停在 y≈24–72px（FloatingToolbar 的 card bottom:24px + 高约 48px），
     原 64px 会让「编辑布局」按钮压进工具条里；抬到工具条上方留 16px 间距。 */
  bottom: calc(88px + env(safe-area-inset-bottom));
  transform: translateX(-50%);
  z-index: 99;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  pointer-events: none;
}

.layout-edit-dock > * {
  pointer-events: auto;
}

/* 「编辑布局」与「复制到今天」同排居中，整体停在浮动工具栏上方 */
.board-action-row {
  display: flex;
  align-items: center;
  justify-content: center;
  max-width: calc(100vw - 24px);
}

.copy-slot {
  max-width: 0;
  margin-left: 0;
  overflow: hidden;
  opacity: 0;
  pointer-events: none;
  transform: translateX(8px);
  transition:
    max-width 320ms cubic-bezier(0.22, 1, 0.36, 1),
    margin-left 320ms cubic-bezier(0.22, 1, 0.36, 1),
    opacity 220ms ease,
    transform 320ms cubic-bezier(0.22, 1, 0.36, 1);
}

.copy-slot.is-open {
  max-width: 220px;
  margin-left: 10px;
  opacity: 1;
  pointer-events: auto;
  transform: translateX(0);
}

.copy-slot-inner {
  display: flex;
  /* 给按钮投影留一点空间，避免 overflow 裁掉圆角外阴影 */
  margin: -8px;
  padding: 8px;
}

.copy-slot .side-action-btn {
  flex: none;
  /* 与「编辑布局」按钮同尺寸（实测 113px × 38px，字号 14），
     多出来的一个字靠收窄内边距消化，避免两个按钮一宽一窄。 */
  width: 113.3px;
  min-width: 113.3px;
  height: 38px;
  min-height: 38px;
  padding-inline: 6px !important;
  font-size: 14px;
  white-space: nowrap;
}

.layout-lib {
  width: min(92vw, 560px);
  padding: 10px 12px 12px;
}

/* 液态玻璃主题下，面板里的 <LiquidGlass> 折射层（.lg-layer）是绝对定位，
   会盖在文档流里的标题与标签之上，把它们当背景一起糊掉（标签发虚）。
   .layout-lib 不在 liquid-glass.scss 的玻璃卡片清单里，没有那条统一的抬升规则，
   这里手动把内容提到折射层之上。 */
.layout-lib > :not(.lg-layer) {
  position: relative;
  z-index: 1;
}

.layout-lib-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: var(--fs-base);
  font-weight: 700;
}

.layout-lib-tip {
  font-size: var(--fs-xs);
  font-weight: 400;
  opacity: 0.6;
}

.layout-lib-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 10px;
}

.layout-lib-item {
  display: inline-flex;
  align-items: center;
  padding: 8px 14px;
  border-radius: 999px;
  border: 1px dashed rgba(var(--v-theme-primary), 0.5);
  background: rgba(var(--v-theme-primary), 0.08);
  font-size: var(--fs-sm);
  cursor: grab;
  user-select: none;
  -webkit-user-select: none;
  touch-action: none;
  transition: transform 0.15s ease, background-color 0.15s ease;
}

.layout-lib-item:hover {
  transform: translateY(-2px);
  background: rgba(var(--v-theme-primary), 0.16);
}

.layout-lib-item.is-added {
  opacity: 0.55;
  border-style: solid;
}

.layout-drag-ghost {
  position: fixed;
  left: 0;
  top: 0;
  z-index: 200;
  padding: 8px 14px;
  border-radius: 12px;
  background: rgb(var(--v-theme-primary));
  color: rgb(var(--v-theme-on-primary));
  font-size: var(--fs-sm);
  font-weight: 600;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
  pointer-events: none;
  white-space: nowrap;
}

@media (max-width: 600px) {
  /* 移动端工具条底边 32px + 高 54px → 顶边约 86px；按钮抬到工具条上方 10px。 */
  .layout-edit-dock {
    bottom: calc(96px + env(safe-area-inset-bottom));
  }
}

/* 骨架屏：透明覆盖层，加载期间只显示壁纸 + 骨架条，不显示看板内容 */
.board-skeleton {
  position: fixed;
  inset: 0;
  z-index: 2;
  overflow: hidden;
  background: transparent;
}

/* 骨架屏阶段隐藏看板内容（仍参与布局，但不绘制），保证背后是干净的壁纸 */
.board-hidden {
  visibility: hidden;
}

/* 右下角备案角标：与左下角版本号（VersionBadge.vue 的 .version-badge）同一水平线。
   两边都是 6px 底边 + 2px 8px 内边距，窄屏一起落到 2px 底边，改动时请同步对照。 */
.icp-beian {
  position: fixed;
  right: 10px;
  bottom: calc(6px + env(safe-area-inset-bottom, 0px));
  z-index: 4;
  padding: 2px 8px;
  border-radius: 8px;
  color: var(--text-3, rgba(0, 0, 0, .45));
  font-size: var(--fs-xs);
  line-height: 1.6;
  text-decoration: none;
  background: color-mix(in srgb,var(--bg-card, #fff) 72%,transparent);
  transition: color .15s ease,background .15s ease;
}

.icp-beian:hover {
  color: var(--brand-2, #f4511e);
  text-decoration: underline;
}

@media(max-width:600px) {
  .icp-beian {
    right: 6px;
    bottom: calc(2px + env(safe-area-inset-bottom, 0px));
    font-size: var(--fs-2xs);
  }
}

.load-fail {
  margin-top: 6vh;
}

.load-fail-detail {
  margin-top: 8px;
  color: var(--text-3, rgba(0, 0, 0, .45));
  font-size: var(--fs-sm);
  word-break: break-all;
}

/* 品牌区：logo 外包一层暖色光环，尺寸固定避免被 flex 拉伸 */
.board-brand {
  position: relative;
  box-sizing: border-box;
  flex: 0 0 auto;
  width: 34px;
  height: 34px;
  padding: 2px;
  margin-right: 11px;
  border-radius: 11px;
  display: inline-grid;
  place-items: center;
  background: radial-gradient(circle at 30% 20%, rgba(255, 165, 58, .3), rgba(244, 81, 30, .12));
  border: 1px solid rgba(255, 138, 61, .3);
  box-shadow: 0 4px 14px rgba(244, 81, 30, .22), inset 0 1px 0 rgba(255, 233, 220, .18);
  isolation: isolate;
  -webkit-backface-visibility: hidden;
}

.board-brand::after {
  content: '';
  position: absolute;
  inset: -3px;
  border-radius: 13px;
  background: radial-gradient(circle, rgba(255, 138, 61, .26), transparent 68%);
  opacity: .9;
  z-index: -1;
  pointer-events: none;
}

.board-logo {
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  border-radius: 8px;
  display: block;
  object-fit: contain;
}

.board-title {
  flex: 0 0 auto!important;
  min-width: 0!important;
  display: flex;
  align-items: center;
  /* 归到字号阶梯 --fs-xl(18px)，原 17px 是阶梯外的孤值 */
  font-size: var(--fs-xl)!important;
  font-weight: 700!important;
  letter-spacing: 0!important;
}

/* Vuetify 的标题占位层是块级 div，内部 inline 元素按基线对齐，
   logo 与两行文字会被整体压到下方，顶栏顶部因此留出一大块空白。
   改成 flex 居中后再让子元素垂直居中对齐。 */
.board-title :deep(.v-toolbar-title__placeholder) {
  display: flex;
  align-items: center;
  min-height: 100%;
}

.board-headings {
  min-width: 0;
  /* 必须是 inline-flex：display:flex 会变成块级元素把 logo 挤到上一行 */
  display: inline-flex;
  flex-direction: column;
  justify-content: center;
  line-height: 1.1;
}

/* 班级与日期分两行，给窄屏工具栏保留操作空间。 */
.board-overline {
  font-size: var(--fs-2xs);
  font-weight: 650;
  line-height: 1.25;
  color: var(--text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.board-heading {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  line-height: 1.2;
}

@media(max-width:600px) {
  .board-title {
    font-size: var(--fs-base)!important;
  }

  /* 窄屏也保留品牌标识，只是缩小一号，避免顶栏左侧空掉 */
  .board-brand {
    width: 28px;
    height: 28px;
    padding: 1.5px;
    margin-right: 8px;
    border-radius: 9px;
  }

  .board-brand::after {
    inset: -2px;
    border-radius: 11px;
  }

  .board-logo {
    border-radius: 7px;
  }

  .v-app-bar .v-toolbar__append {
    margin-inline-end: 4px;
  }
}

.bg-image,.bg-overlay {
  position: fixed;
  inset: 0;
  z-index: 0;
  pointer-events: none;
}

.bg-image {
  background-size: cover;
  background-position: center;
  transform: scale(1.05);
}

.bg-overlay {
  background: #000;
}

.board-bar {
  /* 底边不能再用 var(--border)：暗色下是近黑色，压在壁纸上就是一条黑缝；
     改成跟随主题的极淡描边，只用来分隔，不显形 */
  border-bottom: 1px solid rgba(var(--v-theme-on-surface), 0.08);
  /* 跟随主题的半透明底色：亮色取亮 surface、暗色取暗 surface，
     内容从下面滚过时用背景模糊柔化，避免半透明层里出现锐利文字 */
  background: rgba(var(--v-theme-surface), 0.45) !important;
  -webkit-backdrop-filter: blur(14px) saturate(140%);
  backdrop-filter: blur(14px) saturate(140%);
}

.board-bar :deep(.v-toolbar__append) { gap: 2px; margin-inline-end: 10px; }
.board-bar :deep(.v-toolbar__append .v-btn--icon) { width: 44px; height: 44px; }
.board-bar :deep(.v-chip) { max-width: 220px; }
.board-bar :deep(.v-chip__content) { overflow: hidden; text-overflow: ellipsis; display: block; }
.board-classic, .main-window { min-width: 0; }
.main-window, .wall-window { padding: 14px clamp(12px, 1.8vw, 26px) 42px; }

.board-date-context {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
  margin: 12px clamp(12px, 1.8vw, 26px) 0;
  padding: 8px 12px;
  border: 1px solid var(--border-strong);
  border-radius: var(--r-sm);
  background: var(--bg-card);
  color: var(--text-1);
}
.board-date-label { display: flex; align-items: center; gap: 8px; font-size: var(--fs-md); }
.board-date-label time { font-weight: 700; font-variant-numeric: tabular-nums; }
.board-date-context :deep(.v-btn) { min-height: 40px; }

@media (max-width: 599px) {
  .board-bar :deep(.v-toolbar__append) { margin-inline-end: 4px; gap: 0; }
  .board-bar :deep(.v-toolbar-title) { margin-inline-start: 10px; }
  .board-bar :deep(.v-chip) { margin-inline: 2px !important; }
  .board-bar :deep(.v-chip__prepend) { display: none; }
  .board-bar :deep(.act-notify) { margin-inline-end: 0 !important; }
  .main-window, .wall-window { padding-bottom: 70px; }
}

.wall {
  display: grid;
  grid-template-columns: minmax(220px, 22%) minmax(0, 1fr);
  gap: 14px;
  align-items: stretch;
  min-height: calc(100vh - 244px);
}

.wall-rail {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
}

.wall-rail-time {
  flex: 0 0 auto;
}

.wall-rail-exams {
  display: flex;
  flex: 0 1 auto;
  flex-direction: column;
  gap: 12px;
  max-height: 55%;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.wall-rail-exam {
  flex: 0 0 auto;
  height: auto!important;
}

.wall-rail-hitokoto {
  flex: 1 1 auto;
  height: auto!important;
  min-height: 96px;
  max-height: 240px;
  overflow: hidden;
}

.wall-att {
  flex: 0 0 auto;
  border: 1px solid var(--border, rgba(255, 255, 255, .08));
  border-radius: var(--r-lg, 22px);
  background: var(--bg-card, rgba(255, 255, 255, .04));
  padding: 12px 16px;
  cursor: pointer;
  transition: transform .2s var(--ease-spring, ease),box-shadow .2s ease;
}

.wall-att:hover {
  transform: translateY(-2px);
  box-shadow: var(--shadow-md, 0 8px 24px rgba(0, 0, 0, .18));
}

.wall-att-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: var(--fs-xs);
  font-weight: 600;
  color: var(--text-3, #8a8078);
  letter-spacing: .04em;
}

.wall-att-num {
  display: flex;
  align-items: baseline;
  gap: 4px;
  margin-top: 2px;
  font-variant-numeric: tabular-nums;
}

.wall-att-num strong {
  font-size: var(--fs-display);
  font-weight: 700;
  line-height: 1.1;
}

.wall-att-num span {
  font-size: var(--fs-sm);
  color: var(--text-3, #8a8078);
}

.wall-att-meta {
  display: flex;
  gap: 10px;
  margin-top: 2px;
  font-size: var(--fs-xs);
}

.wall-main {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
}

.wall-notices {
  display: grid;
  grid-template-columns: repeat(2,minmax(0,1fr));
  gap: 6px 12px;
  flex: 0 0 auto;
}

.wall-notice .v-card-text {
  padding: 9px 16px!important;
  min-height: 0!important;
}

.wall-notice .wall-notice-title {
  font-size: var(--fs-base);
}

@media(max-width:900px) {
  .wall-notices {
    grid-template-columns: minmax(0,1fr);
  }
}

.wall-notice-line,.notice-line {
  min-width: 0;
}

.notice-grid {
  display: grid;
  grid-template-columns: repeat(2,minmax(0,1fr));
  gap: 8px 16px;
  padding-inline: 8px;
  margin-bottom: 8px;
}

/* 首屏以下的三张大卡（卡片主题 / 使用教程 / 安装应用）原本没有左右内边距，
   比上方通知条与作业卡外扩约 9px，导致同一行栅格左右边缘参差。 */
.board-aux {
  padding-inline: 8px;
}

.notice-grid>.notice-card:only-child {
  grid-column: 1 / -1;
}

@media(max-width:900px) {
  .notice-grid {
    grid-template-columns: minmax(0,1fr);
  }
}

.notice-card .v-card-text {
  padding: 10px 16px!important;
  min-height: 0!important;
}

.notice-card .v-btn {
  width: 32px!important;
  height: 32px!important;
  min-width: 32px!important;
}

.notice-card-body {
  gap: 4px;
}

.wall-notice {
  cursor: pointer;
}

.wall-notice-title {
  font-weight: 700;
  white-space: nowrap;
}

.wall-notice-text {
  margin-left: 10px;
  opacity: .85;
  font-size: var(--fs-sm);
}

.wall-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 220px), 1fr));
  grid-auto-rows: minmax(120px, auto);
  gap: 12px;
  flex: 1 1 auto;
  min-height: 0;
  align-content: start;
}

.wall-card {
  display: flex;
  flex-direction: column;
  min-height: 120px;
  padding: 12px 14px;
  border: 1px solid var(--border, rgba(255, 255, 255, .08));
  border-radius: var(--r-lg, 22px);
  background: var(--bg-card, rgba(255, 255, 255, .04));
  box-shadow: var(--shadow-sm, 0 2px 8px rgba(0, 0, 0, .12));
  cursor: pointer;
  overflow: hidden;
  transition: transform .2s var(--ease-spring, ease),box-shadow .2s ease;
}

.wall-card.is-editable { cursor: pointer; }
.wall-card:not(.is-editable) { cursor: default; }
.wall-card.is-editable:focus-visible { outline: 2px solid var(--sf-accent-primary, var(--brand-1)); outline-offset: 2px; }
.wall-card.is-editable:hover {
  transform: translateY(-2px);
  box-shadow: var(--shadow-md, 0 8px 24px rgba(0, 0, 0, .2));
}

.wall-card.is-empty {
  border-style: dashed;
}

.wall-card-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.wall-dot {
  width: 9px;
  height: 9px;
  flex: none;
  border-radius: 50%;
}

.wall-name {
  font-size: var(--fs-base);
  font-weight: 700;
  letter-spacing: .02em;
}

.wall-edit {
  color: var(--text-2);
  opacity: .75;
  transition: opacity .2s ease;
}

.wall-card:hover .wall-edit,
.wall-card:focus-visible .wall-edit {
  opacity: 1;
}

.wall-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  line-height: 1.55;
  color: var(--text-2, rgba(255, 255, 255, .78));
  word-break: break-word;
}

.wall-line {
  white-space: pre-wrap;
}

.wall-placeholder {
  color: var(--text-2);
  font-size: var(--fs-sm);
}

.wall-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
}

.wall-foot-label {
  font-size: var(--fs-xs);
  color: var(--text-3, #8a8078);
  letter-spacing: .04em;
}

/* 自定义卡片按钮不再包一层胶囊宿主，这里补回「不被压缩」的旧行为 */
.wall-foot .v-chip {
  flex: none;
}

@media(max-width:900px) {
  .wall {
    grid-template-columns: minmax(0,1fr);
  }

  .wall-rail {
    order: 2;
  }

  .wall-main {
    order: 1;
  }

  .wall-grid {
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 160px), 1fr));
  }
}

.latency-text {
  min-width: 44px;
  font-size: var(--fs-xs);
  font-variant-numeric: tabular-nums;
  letter-spacing: .02em;
  text-align: left;
}
</style>

