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
import { getData } from '@/lib/api'
import { mergeExamLinkageSettings } from '@/lib/examLinkage'
import {
  EXAM_BOARD_ORIGIN,
  MSG_BOARD_EXIT,
  MSG_BOARD_REENTER,
  buildExamBoardUrl,
  examItemToBoardConfig,
} from '@/lib/examBoard'
import {
  examLinkage,
  markExamBoardClosed,
  markExamBoardOpen,
  startExamLinkageMonitor,
  type ExamSession,
} from '@/lib/examLinkage'
import { useBoardStore } from '@/stores/board'

const board = useBoardStore()
const open = ref(false)
const frameRef = ref<HTMLIFrameElement | null>(null)
let frameFullscreen = false

/** 班级设置：优先用首页已加载的看板快照，其次补拉 bootstrap，最后统一叠加本机覆盖 */
async function loadSettings(): Promise<Record<string, unknown>> {
  const remote = (board.data?.settings ?? {}) as Record<string, unknown>
  if (Object.keys(remote).length > 0) return mergeExamLinkageSettings(remote)
  try {
    const boot = await getData<{ settings?: Record<string, unknown> }>('/board/bootstrap')
    return mergeExamLinkageSettings(boot?.settings ?? {})
  } catch {
    return mergeExamLinkageSettings({})
  }
}

function closeOverlay(): void {
  open.value = false
  markExamBoardClosed()
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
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
    void nextTick(() => {
      const frame = frameRef.value
      if (frame && !document.fullscreenElement) {
        void frame.requestFullscreen({ navigationUI: 'hide' }).catch(() => undefined)
      }
    })
  }
}

/** 真正显示看板：自动打开时没有用户手势，全屏请求可能被浏览器拒绝，此时退化为窗口内覆盖层 */
function showBoard(session: ExamSession): void {
  if (open.value || examLinkage.boardOpen) return
  open.value = true
  markExamBoardOpen()
  void nextTick(() => {
    const frame = frameRef.value
    if (!frame) return
    void loadSettings().then((settings) => {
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
  startExamLinkageMonitor({
    loadSettings,
    onAutoOpen: (session) => showBoard(session),
  })
})

onBeforeUnmount(() => {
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
