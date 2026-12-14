<template>
  <div class="tool-popup">
    <RandomPicker v-if="kind === 'random'" v-model="open" :students="students" />

    <HomeworkDialog
      v-else-if="kind === 'homework'"
      ref="homeworkRef"
      v-model="open"
      :subject-name="homeworkTitle"
      :content="homeworkContent"
      :version="homeworkVersion"
      @save="saveHomework"
    />

    <TimeCardFullscreen
      v-else
      v-model="open"
      compact
      :initial-mode="kind === 'stopwatch' ? 'stopwatch' : 'timer'"
      @minimize="closeWindow"
    />
  </div>
</template>

<script setup lang="ts">
/**
 * 悬浮球工具弹窗（独立窗口）：随机点名 / 布置作业 / 计时器 / 秒表。
 *
 * 由主进程 toolWindow.ts 以 `index.html?floatingTool=<kind>` 打开，
 * 窗口在屏幕正中；这里只挂载一个对话框，不渲染看板本身。
 * 关闭对话框即关闭窗口，主窗口保持在托盘里不被打断。
 */
import { computed, onMounted, ref, watch } from 'vue'
import HomeworkDialog from '@/components/HomeworkDialog.vue'
import RandomPicker from '@/components/RandomPicker.vue'
import TimeCardFullscreen from '@/components/TimeCardFullscreen.vue'
import { useBoardStore } from '@/stores/board'
import { getDesktopBridge } from '@/lib/platform/desktop'

type ToolKind = 'random' | 'homework' | 'timer' | 'stopwatch'

const props = defineProps<{ kind: ToolKind; subjectId?: string }>()

const board = useBoardStore()
const open = ref(true)
const homeworkRef = ref<InstanceType<typeof HomeworkDialog> | null>(null)

const students = computed(() => board.students)

const subject = computed(() => board.subjects.find((item) => item.id === props.subjectId) ?? null)
const homeworkTitle = computed(() => subject.value?.name ?? '布置作业')
const homeworkContent = computed(() =>
  props.subjectId ? (board.homeworkMap[props.subjectId]?.content ?? '') : '',
)
const homeworkVersion = computed(() =>
  props.subjectId ? board.homeworkMap[props.subjectId]?.version : undefined,
)

onMounted(() => {
  // 独立窗口没有主窗口的内存态，先从数据源（云端或本地缓存）拉一次
  if (!board.loaded && !board.loading) void board.refresh()
})

// 对话框一关就收窗口：工具窗只服务于这一次操作
watch(open, (value) => {
  if (!value) closeWindow()
})

function closeWindow(): void {
  // Chromium 忽略非脚本打开窗口的 window.close()，桌面端必须让主进程关掉自己
  const bridge = getDesktopBridge()
  if (bridge?.tool?.close) {
    void bridge.tool.close().catch(() => window.close())
    return
  }
  window.close()
}

async function saveHomework(content: string): Promise<void> {
  if (!props.subjectId) return
  const next = content.trim()
  try {
    homeworkRef.value?.setSaving(true)
    await board.saveHomework(props.subjectId, next)
    homeworkRef.value?.setSaving(false)
    open.value = false
  } catch (error) {
    homeworkRef.value?.setSaving(false)
    homeworkRef.value?.setError(error instanceof Error ? error.message : '保存失败')
  }
}
</script>

<style scoped>
.tool-popup {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 100vh;
  background: rgb(var(--v-theme-background));
}
</style>
