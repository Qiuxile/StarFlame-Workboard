<template>
  <!-- 星焰考试看板覆盖层：手动打开与开考前自动打开共用这一份；
       ESC 退出或看板内点「退出」都会关闭，回到作业板 -->
  <Teleport to="body">
    <div v-show="open" class="exam-board-overlay" aria-label="星焰考试看板">
      <iframe
        ref="frameRef"
        allow="fullscreen; autoplay"
        allowfullscreen
        class="exam-board-frame"
        title="星焰考试看板"
      />
      <!-- 自动打开时浏览器通常不给原生全屏（没有用户手势），这里留一个兜底退出入口 -->
      <v-btn
        v-if="open && !frameFullscreen"
        class="overlay-exit"
        color="white"
        prepend-icon="mdi-close"
        size="small"
        variant="text"
        @click="closeOverlay"
      >
        退出看板
      </v-btn>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { apiBase, getData } from '@/lib/api'
import { isDesktop } from '@/lib/platform'
import { onBoardChange } from '@/lib/realtime'
import { mergeExamLinkageSettings } from '@/lib/examLinkage'
import {
  EXAM_BOARD_ORIGIN,
  MSG_BOARD_EXIT,
  MSG_BOARD_REENTER,
  buildExamBoardUrl,
  examItemToBoardConfig,
} from '@/lib/examBoard'
import {
  applyExamLinkageSettings,
  autoOpenTarget,
  boardVolumeEnabled,
  boardVolumePercent,
  examLinkage,
  markExamBoardClosed,
  markExamBoardOpen,
  requestExamLinkageTick,
  startExamLinkageMonitor,
  type ExamSession,
} from '@/lib/examLinkage'
import { applyBoardVolume, restoreBoardVolume } from '@/lib/systemVolume'
import { useBoardStore } from '@/stores/board'

const board = useBoardStore()
const open = ref(false)
const frameRef = ref<HTMLIFrameElement | null>(null)
let frameFullscreen = false
let stopSettingsWatch: (() => void) | null = null

/** 班级设置：优先用首页已加载的看板快照，其次补拉 bootstrap，最后统一叠加本机覆盖。
 *  fresh=true 时强制重新拉 bootstrap（后台改完设备设置广播过来时，board.data 可能还是旧值） */
async function loadSettings(fresh = false): Promise<Record<string, unknown>> {
  const remote = (board.data?.settings ?? {}) as Record<string, unknown>
  if (!fresh && Object.keys(remote).length > 0) return mergeExamLinkageSettings(remote)
  try {
    const boot = await getData<{ settings?: Record<string, unknown> }>('/board/bootstrap')
    return mergeExamLinkageSettings(boot?.settings ?? remote)
  } catch {
    return mergeExamLinkageSettings(remote)
  }
}

function closeOverlay(): void {
  open.value = false
  markExamBoardClosed()
  void restoreBoardVolume()
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
}

/** 按联动设置调整系统音量：开启时调到设定值，关闭时恢复原音量 */
async function applyVolumeFor(settings: Record<string, unknown>): Promise<void> {
  if (boardVolumeEnabled(settings)) {
    await applyBoardVolume(boardVolumePercent(settings))
  } else {
    await restoreBoardVolume()
  }
}

function onFullscreenChange(): void {
  if (document.fullscreenElement === frameRef.value) {
    frameFullscreen = true
    return
  }
  if (frameFullscreen) {
    frameFullscreen = false
    if (open.value) closeOverlay()
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (!open.value) return
  // 没有原生全屏时 ESC 不会触发 fullscreenchange，这里兜底
  if (event.key === 'Escape' && !document.fullscreenElement) closeOverlay()
}

function onMessage(event: MessageEvent): void {
  if (event.origin !== EXAM_BOARD_ORIGIN) return
  const data = event.data as { type?: unknown } | null
  if (!data || typeof data !== 'object') return
  if (data.type === MSG_BOARD_EXIT) {
    closeOverlay()
  } else if (data.type === MSG_BOARD_REENTER) {
    open.value = true
    markExamBoardOpen()
    void loadSettings().then((settings) => {
      applyExamLinkageSettings(settings)
      void applyVolumeFor(settings)
    })
    void nextTick(() => {
      const frame = frameRef.value
      if (frame && !document.fullscreenElement) {
        void frame.requestFullscreen({ navigationUI: 'hide' }).catch(() => undefined)
      }
    })
  }
}

/** 真正显示看板：自动打开时没有用户手势，全屏请求可能被浏览器拒绝，此时退化为窗口内覆盖层 */
/** 打开 ExamSchedule（网页版）：把当前考试的公开配置地址传给 examaware 的排考页 */
function openExamSchedule(examId: string): void {
  const configUrl = apiBase + '/public/exams/' + examId
  const url = 'https://es.examaware.cn/exam/?configUrl=' + encodeURIComponent(configUrl)
  const opened = window.open(url, '_blank')
  if (opened) {
    try {
      opened.opener = null
    } catch {
      // ignore
    }
    return
  }
  // 网页端自动打开被弹窗拦截时退化为当前页跳转；桌面端由主进程交给系统浏览器
  if (!isDesktop) window.location.href = url
}

/** 拉起 EA2 播放器：与「拉起EA2播放器」按钮一致的 examaware:// 协议 */
function openEa2Player(exam: ExamSession['exam']): void {
  try {
    const base64Data = btoa(unescape(encodeURIComponent(JSON.stringify(examItemToBoardConfig(exam)))))
    window.location.href = 'examaware://player?data=' + encodeURIComponent(base64Data)
  } catch (err) {
    console.debug('[exam-linkage] 拉起 EA2 播放器失败：', err)
  }
}

function showBoard(session: ExamSession): void {
  if (open.value || examLinkage.boardOpen) return
  open.value = true
  markExamBoardOpen()
  void nextTick(() => {
    const frame = frameRef.value
    if (!frame) return
    void loadSettings().then((settings) => {
      applyExamLinkageSettings(settings)
      void applyVolumeFor(settings)
      frame.src = buildExamBoardUrl(examItemToBoardConfig(session.exam), settings)
    })
    if (!document.fullscreenElement) {
      void frame.requestFullscreen({ navigationUI: 'hide' }).catch(() => undefined)
    }
  })
}

onMounted(() => {
  document.addEventListener('fullscreenchange', onFullscreenChange)
  document.addEventListener('keydown', onKeydown)
  window.addEventListener('message', onMessage)
  // 后台或别的设备改了本设备设置：立刻重拉并让时间轴按新设置判定（不用等 5 分钟轮询）
  stopSettingsWatch = onBoardChange((event) => {
    if (event.scope !== 'settings') return
    void loadSettings(true).then((settings) => {
      applyExamLinkageSettings(settings)
      if (open.value) void applyVolumeFor(settings)
      requestExamLinkageTick()
    })
  })
  startExamLinkageMonitor({
    loadSettings,
    onAutoOpen: (session) => {
      const target = autoOpenTarget()
      if (target === 'examschedule') openExamSchedule(session.examId)
      else if (target === 'ea2') openEa2Player(session.exam)
      else showBoard(session)
    },
  })
})

onBeforeUnmount(() => {
  if (open.value) void restoreBoardVolume()
  stopSettingsWatch?.()
  document.removeEventListener('fullscreenchange', onFullscreenChange)
  document.removeEventListener('keydown', onKeydown)
  window.removeEventListener('message', onMessage)
  if (document.fullscreenElement === frameRef.value) {
    void document.exitFullscreen().catch(() => undefined)
  }
})
</script>

<style scoped>
.exam-board-overlay {
  position: fixed;
  inset: 0;
  z-index: 4000;
  background: #000;
}

.overlay-exit {
  position: fixed;
  top: 14px;
  right: 14px;
  z-index: 4001;
  background: rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(8px);
}

.exam-board-frame {
  width: 100%;
  height: 100%;
  border: 0;
  display: block;
  background: #000;
}
</style>
