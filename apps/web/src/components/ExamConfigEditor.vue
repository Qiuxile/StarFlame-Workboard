<template>
  <div>
    <v-alert v-if="error" border="start" class="mb-4" closable type="error" variant="tonal" @click:close="error = ''">
      <div class="d-flex align-center">
        <v-icon class="mr-2">mdi-alert-circle</v-icon>
        {{ error }}
      </div>
    </v-alert>
    <v-alert v-if="success" border="start" class="mb-4" closable type="success" variant="tonal" @click:close="success = ''">
      <div class="d-flex align-center">
        <v-icon class="mr-2">mdi-check-circle</v-icon>
        {{ success }}
      </div>
    </v-alert>

    <v-alert v-if="isEditMode && validationErrors.length > 0" border="start" class="mb-4" type="warning" variant="tonal">
      <div class="font-weight-bold">配置验证失败，请检查以下问题：</div>
      <v-list class="bg-transparent" density="compact">
        <v-list-item v-for="(item, index) in validationErrors" :key="index" class="px-0 py-0">
          <template #prepend>
            <v-icon color="warning" size="small">mdi-circle-small</v-icon>
          </template>
          <v-list-item-title class="text-body-2">{{ item }}</v-list-item-title>
        </v-list-item>
      </v-list>
    </v-alert>

    <!-- 操作按钮行 -->
    <div class="d-flex flex-wrap align-center mb-4" style="gap: 8px">
      <v-btn
        :disabled="!isValidConfig"
        color="success"
        prepend-icon="mdi-open-in-new"
        size="small"
        variant="elevated"
        @click="openExamBoard"
      >
        打开星焰考试看板
      </v-btn>
      <v-btn
        :disabled="!isValidConfig"
        color="success"
        prepend-icon="mdi-open-in-new"
        size="small"
        variant="elevated"
        @click="openConfig"
      >
        打开 ExamSchedule
      </v-btn>
      <v-btn :disabled="!isValidConfig" color="primary" prepend-icon="mdi-link-variant" size="small" variant="elevated" @click="copyConfigUrl">
        复制远程链接
      </v-btn>
      <v-btn :disabled="!isValidConfig" color="primary" prepend-icon="mdi-download" size="small" variant="elevated" @click="downloadAsJson">
        JSON 文件
      </v-btn>
      <v-btn :disabled="!isValidConfig" color="primary" prepend-icon="mdi-download" size="small" variant="elevated" @click="downloadAsEa2">
        .ea2 文件
      </v-btn>
      <v-btn :disabled="!isValidConfig" color="secondary" prepend-icon="mdi-play-circle" size="small" variant="elevated" @click="openInEa2Player">
        拉起EA2播放器
      </v-btn>
      <v-spacer />
      <v-btn-toggle v-model="isEditMode" color="primary" divided variant="outlined">
        <v-btn :value="false" prepend-icon="mdi-eye" size="small">查看</v-btn>
        <v-btn :value="true" prepend-icon="mdi-pencil" size="small">编辑</v-btn>
      </v-btn-toggle>
    </div>

    <!-- 查看模式 -->
    <div v-if="!isEditMode">
      <div class="mb-2">
        <div class="text-h4 font-weight-bold" style="line-height: 1.35">{{ draft.examName || '未命名考试' }}</div>
        <div class="text-body-1 text-medium-emphasis mt-2">{{ draft.message }}</div>
        <v-chip v-if="draft.room" class="mt-3" prepend-icon="mdi-home-city" size="small" variant="tonal">
          考场: {{ draft.room }}
        </v-chip>
      </div>

      <v-row class="mt-2">
        <v-col v-for="(info, index) in draft.examInfos" :key="index" cols="12" md="6">
          <v-card border class="h-100" variant="flat">
            <v-card-title class="d-flex align-center py-3">
              <v-icon class="mr-2" color="primary" size="small">mdi-book-open-page-variant</v-icon>
              <span class="text-h6 font-weight-bold">{{ subjectName(info.subjectId, info.name) }}</span>
            </v-card-title>
            <v-card-text>
              <div class="d-flex align-center mb-2">
                <v-icon class="mr-2" color="success" size="small">mdi-clock-start</v-icon>
                <div>
                  <div class="text-caption text-medium-emphasis">开始时间</div>
                  <div class="text-body-1 font-weight-medium text-success">{{ formatDisplay(info.start) }}</div>
                </div>
              </div>
              <div class="d-flex align-center">
                <v-icon class="mr-2" color="error" size="small">mdi-clock-end</v-icon>
                <div>
                  <div class="text-caption text-medium-emphasis">结束时间</div>
                  <div class="text-body-1 font-weight-medium text-error">{{ formatDisplay(info.end) }}</div>
                </div>
              </div>
            </v-card-text>
          </v-card>
        </v-col>
      </v-row>

      <v-card class="mt-4" variant="outlined">
        <v-card-title class="d-flex align-center py-2 px-4">
          <v-icon class="mr-2" size="small">mdi-code-json</v-icon>
          <span class="text-body-2">配置预览</span>
          <v-spacer />
          <v-btn prepend-icon="mdi-content-copy" size="small" variant="text" @click="copyStorageJson">复制</v-btn>
          <v-btn :icon="showPreview ? 'mdi-chevron-up' : 'mdi-chevron-down'" size="small" variant="text" @click="showPreview = !showPreview" />
        </v-card-title>
        <v-expand-transition>
          <div v-if="showPreview">
            <v-divider />
            <v-card-text>
              <pre class="json-preview">{{ storageJson }}</pre>
            </v-card-text>
          </div>
        </v-expand-transition>
      </v-card>
    </div>

    <!-- 编辑模式 -->
    <div v-else>
      <v-row dense>
        <v-col cols="12" md="5">
          <v-text-field v-model="draft.examName" label="考试名称" prepend-inner-icon="mdi-calendar-text" variant="outlined" />
        </v-col>
        <v-col cols="12" md="5">
          <v-text-field v-model="draft.message" label="描述" prepend-inner-icon="mdi-information-outline" variant="outlined" />
        </v-col>
        <v-col cols="12" md="2">
          <v-text-field v-model="draft.room" label="考场" prepend-inner-icon="mdi-home-city" variant="outlined" />
        </v-col>
      </v-row>

      <div class="d-flex align-center mb-3">
        <div class="text-subtitle-1 font-weight-bold">
          <v-icon class="mr-1" size="small">mdi-book-multiple</v-icon>
          考试安排（{{ draft.examInfos.length }} 堂）
        </div>
        <v-spacer />
        <v-btn color="primary" prepend-icon="mdi-plus" size="small" variant="tonal" @click="addRow">添加科目</v-btn>
      </div>

      <v-card border variant="flat">
        <v-table density="comfortable">
          <thead>
            <tr>
              <th style="width: 180px">科目</th>
              <th>开始时间</th>
              <th>结束时间</th>
              <th style="width: 64px"></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(info, index) in draft.examInfos" :key="index">
              <td>
                <v-combobox
                  :model-value="subjectLabel(info)"
                  autocomplete="off"
                  density="compact"
                  hide-details
                  item-title="name"
                  item-value="id"
                  :items="subjectOptions"
                  placeholder="选择或直接输入科目名称"
                  variant="outlined"
                  @update:model-value="(value: unknown) => onSubjectInput(info, value)"
                />
              </td>
              <td><v-text-field v-model="info.start" density="compact" hide-details type="datetime-local" variant="outlined" /></td>
              <td><v-text-field v-model="info.end" density="compact" hide-details type="datetime-local" variant="outlined" /></td>
              <td><v-btn color="error" icon="mdi-delete" size="small" variant="text" @click="removeRow(index)" /></td>
            </tr>
            <tr v-if="draft.examInfos.length === 0">
              <td class="text-center text-medium-emphasis py-6" colspan="4">还没有考试安排，点击「添加科目」开始</td>
            </tr>
          </tbody>
        </v-table>
      </v-card>
    </div>

    <div class="d-flex justify-space-between align-center mt-4">
      <v-btn color="error" prepend-icon="mdi-delete" variant="outlined" @click="$emit('delete')">删除配置</v-btn>
      <v-btn :disabled="validationErrors.length > 0" :loading="saving" color="success" prepend-icon="mdi-content-save" variant="elevated" @click="save">
        保存配置
      </v-btn>
    </div>

    <!-- 考试看板全屏覆盖层：点击按钮时请求浏览器原生全屏，ESC 退出后关闭覆盖层 -->
    <Teleport to="body">
      <div v-show="boardOverlayOpen" class="exam-board-overlay" aria-label="星焰考试看板">
        <iframe
          ref="boardFrameRef"
          allow="fullscreen; autoplay"
          allowfullscreen
          class="exam-board-frame"
          title="星焰考试看板"
        />
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import type { SubjectInfo } from '@starflame/shared'
import { apiBase, getData } from '@/lib/api'
import { useBoardStore } from '@/stores/board'
import { mergeLocalSettings } from '@/lib/settingsWrite'
import { readBellAutoOffsetConfig, readBellOffsetConfig } from '@/lib/bellOffset'

export interface ExamInfoRow {
  subjectId: string
  /** 服务端返回的科目名快照：科目被删除或跨班级时用它在界面上兜底显示 */
  name?: string
  start: string
  end: string
}

export interface ExamConfigDraft {
  examName: string
  message: string
  room: string
  examInfos: ExamInfoRow[]
}

const props = withDefaults(
  defineProps<{
    modelValue: ExamConfigDraft
    subjects: SubjectInfo[]
    saving?: boolean
    examId?: string
  }>(),
  { saving: false, examId: '' },
)

const emit = defineEmits<{
  'update:modelValue': [value: ExamConfigDraft]
  save: [value: ExamConfigDraft]
  delete: []
}>()

const error = ref('')
const success = ref('')
const isEditMode = ref(false)
const showPreview = ref(false)

const board = useBoardStore()
/**
 * 当前班级设置（云端 + 本机覆盖），用于把课铃偏移与每日自动偏移同步给考试看板。
 * 考试配置页只拉考试数据、不加载看板快照，此时 board.data 为空，
 * 需要单独补拉一次 bootstrap，否则会把 0 偏移、未开启自动偏移带给考试看板。
 */
const fallbackSettings = ref<Record<string, unknown> | null>(null)
const boardSettings = computed(() =>
  mergeLocalSettings((board.data?.settings ?? fallbackSettings.value ?? {}) as Record<string, unknown>),
)

const EXAM_BOARD_ORIGIN = 'https://eb.yanhuoyiyou.cn'
const EXAM_BOARD_URL = EXAM_BOARD_ORIGIN + '/'
const MSG_BOARD_EXIT = 'starflame-exam-board:exit'
const MSG_BOARD_REENTER = 'starflame-exam-board:reenter'

const boardOverlayOpen = ref(false)
const boardFrameRef = ref<HTMLIFrameElement | null>(null)
let boardFrameFullscreen = false

function closeExamBoardOverlay(): void {
  boardOverlayOpen.value = false
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
}

function onBoardFullscreenChange(): void {
  if (document.fullscreenElement === boardFrameRef.value) {
    boardFrameFullscreen = true
    return
  }
  // 从 iframe 全屏退出（ESC 或退出按钮）：关闭覆盖层，回到作业板
  if (boardFrameFullscreen) {
    boardFrameFullscreen = false
    if (boardOverlayOpen.value) closeExamBoardOverlay()
  }
}

function onBoardMessage(event: MessageEvent): void {
  if (event.origin !== EXAM_BOARD_ORIGIN) return
  const data = event.data as { type?: unknown } | null
  if (!data || typeof data !== 'object') return
  if (data.type === MSG_BOARD_EXIT) {
    closeExamBoardOverlay()
  } else if (data.type === MSG_BOARD_REENTER) {
    boardOverlayOpen.value = true
    void nextTick(() => {
      const frame = boardFrameRef.value
      if (frame && !document.fullscreenElement) {
        void frame.requestFullscreen({ navigationUI: 'hide' }).catch(() => undefined)
      }
    })
  }
}

onMounted(() => {
  document.addEventListener('fullscreenchange', onBoardFullscreenChange)
  window.addEventListener('message', onBoardMessage)
  // 预热：考试配置页没有加载看板快照，先补拉一次班级设置，点开考试看板时才能带上真实课铃偏移
  void ensureBoardSettings()
})

onBeforeUnmount(() => {
  document.removeEventListener('fullscreenchange', onBoardFullscreenChange)
  window.removeEventListener('message', onBoardMessage)
  if (document.fullscreenElement === boardFrameRef.value) {
    void document.exitFullscreen().catch(() => undefined)
  }
})

function encodeBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

const draft = reactive<ExamConfigDraft>({
  examName: props.modelValue.examName,
  message: props.modelValue.message,
  room: props.modelValue.room ?? '',
  examInfos: props.modelValue.examInfos.map((item) => ({ ...item })),
})

/** 服务器 ULID 形状：只有这种「历史科目 id」才允许进候选；自由填写的名字不算科目 */
const UID_PATTERN = /^[0-9A-HJKMNP-TV-Z]{20,}$/i

/** 下拉选项：本班科目 + 历史数据里出现但已不在科目表中的条目（用记录住的名字兜底，绝不显示 ID） */
const subjectOptions = computed(() => {
  const options = props.subjects.map((item) => ({ id: item.id, name: item.name }))
  const known = new Set(options.map((item) => item.id))
  for (const row of draft.examInfos) {
    if (!row.subjectId || known.has(row.subjectId)) continue
    // 自由填写的科目名只留在这一行上，不变成下拉候选，也不创建科目
    if (!UID_PATTERN.test(row.subjectId)) continue
    known.add(row.subjectId)
    options.push({ id: row.subjectId, name: row.name?.trim() || '未知科目' })
  }
  return options
})

/** 手输科目名：匹配本班科目就用它的 id；否则按自由名称保存，保存时 subjectId 置空（不创建科目） */
function onSubjectInput(info: ExamInfoRow, value: unknown): void {
  // VCombobox 默认 returnObject: true：选中下拉项时吐出的是 { id, name } 对象，手输时是字符串
  const picked = typeof value === 'object' && value !== null
    ? (value as { id?: unknown; name?: unknown })
    : null
  const pickedId = picked && typeof picked.id === 'string' ? picked.id : ''
  const raw = picked ? String(picked.name ?? '').trim() : typeof value === 'string' ? value.trim() : ''
  if (!raw && !pickedId) {
    info.subjectId = ''
    info.name = ''
    return
  }
  const hit = props.subjects.find((item) => item.id === (pickedId || raw) || item.name === raw)
  if (hit) {
    info.subjectId = hit.id
    info.name = hit.name
    return
  }
  // 历史/跨班的科目 id（下拉里带出名字的候选）：按 id 保存并沿用显示名
  if (pickedId) {
    info.subjectId = pickedId
    info.name = raw || info.name?.trim() || '未知科目'
    return
  }
  info.subjectId = raw
  info.name = raw
}

/** 编辑器里显示的文字：ULID 走 subjectName 映射成科目名，自由填写的名称原样显示 */
function subjectLabel(info: ExamInfoRow): string {
  if (!info.subjectId) return ''
  return subjectName(info.subjectId, info.name)
}

watch(
  () => props.modelValue,
  (value) => {
    draft.examName = value.examName
    draft.message = value.message
    draft.room = value.room ?? ''
    draft.examInfos = value.examInfos.map((item) => ({ ...item }))
  },
  { deep: true },
)

function subjectName(id: string, fallback = ''): string {
  if (!id) return '未命名科目'
  const hit = props.subjects.find((item) => item.id === id || item.name === id)
  if (hit) return hit.name
  // id 查不到时优先用服务端返回的科目名；再不行给可读文案，避免直接暴露 ULID
  if (fallback && fallback.trim()) return fallback.trim()
  return UID_PATTERN.test(id) ? '未知科目' : id
}

// 原项目展示格式 YYYY/MM/DD HH:mm
function formatDisplay(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value || '—'
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    date.getFullYear() + '/' + pad(date.getMonth() + 1) + '/' + pad(date.getDate()) +
    ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
  )
}

// 存储格式（与 .json / .ea2 / 公开接口一致）
const storageObject = computed(() => ({
  examName: draft.examName,
  message: draft.message,
  room: draft.room,
  examInfos: draft.examInfos.map((info) => ({
    name: subjectName(info.subjectId, info.name),
    start: formatDisplay(info.start),
    end: formatDisplay(info.end),
    alertTime: 15,
  })),
}))

const storageJson = computed(() => JSON.stringify(storageObject.value, null, 2))

const configUrl = computed(() => (props.examId ? apiBase + '/public/exams/' + props.examId : ''))

const isValidConfig = computed(
  () =>
    Boolean(draft.examName?.trim()) &&
    draft.examInfos.length > 0 &&
    draft.examInfos.every((info) => info.subjectId && info.start && info.end),
)

const validationErrors = computed(() => {
  const errors: string[] = []
  if (!draft.examName.trim()) errors.push('考试名称不能为空')
  if (draft.examInfos.length === 0) errors.push('至少需要安排一堂考试')
  draft.examInfos.forEach((info, index) => {
    if (!info.subjectId) errors.push('第 ' + (index + 1) + ' 行未选择科目')
    if (!info.start) errors.push('第 ' + (index + 1) + ' 行缺少开始时间')
    if (!info.end) errors.push('第 ' + (index + 1) + ' 行缺少结束时间')
    if (info.start && info.end && new Date(info.start) >= new Date(info.end)) {
      errors.push('第 ' + (index + 1) + ' 行结束时间必须晚于开始时间')
    }
  })
  return errors
})

function addRow(): void {
  draft.examInfos.push({ subjectId: props.subjects[0]?.id ?? '', start: '', end: '' })
}

function removeRow(index: number): void {
  draft.examInfos.splice(index, 1)
}

async function openConfig(): Promise<void> {
  if (!configUrl.value) {
    error.value = '请先保存配置再打开'
    return
  }
  const url = 'https://es.examaware.cn/exam/?configUrl=' + encodeURIComponent(configUrl.value)
  window.open(url, '_blank')
  success.value = '已在新窗口打开 ExamSchedule'
}

/** 确保读到班级设置：优先用已加载的看板快照，其次补拉 bootstrap，最后用本机覆盖值兜底 */
async function ensureBoardSettings(): Promise<Record<string, unknown>> {
  // 判据用云端快照本身：mergeLocalSettings 在本地模式下会混入本机设置，
  // 若拿合并结果判断会误以为已加载，从而漏掉 schedule.bellOffset
  const remote = (board.data?.settings ?? {}) as Record<string, unknown>
  if (Object.keys(remote).length > 0) return boardSettings.value
  if (fallbackSettings.value === null) {
    try {
      const boot = await getData<{ settings?: Record<string, unknown> }>('/board/bootstrap')
      fallbackSettings.value = boot?.settings ?? {}
    } catch {
      fallbackSettings.value = {}
    }
  }
  return boardSettings.value
}

/** 打开星焰考试看板：把当前考试配置与作息课铃偏移一起带过去，以浏览器原生全屏进入看板 */
function openExamBoard(): void {
  if (!isValidConfig.value) {
    error.value = '请先填写完整的考试配置'
    return
  }
  try {
    const params = new URLSearchParams()
    params.set('cfg', encodeBase64Url(JSON.stringify(storageObject.value)))
    // 作业板的课铃偏移值是服务端已经按天累加后的当前值，考试看板会从起算日再按天累加；
    // 因此起算日固定为今天，保证打开当天两边显示的偏移量一致（之后两边各自按天累加）。
    const now = new Date()
    const pad = (n: number) => String(n).padStart(2, '0')
    const today = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate())
    params.set('base', today)
    boardOverlayOpen.value = true
    void nextTick(() => {
      const frame = boardFrameRef.value
      if (!frame) return
      // 与点击同一个手势内请求全屏；被浏览器拒绝时仍以窗口内覆盖层展示
      if (!document.fullscreenElement) {
        void frame.requestFullscreen({ navigationUI: 'hide' }).catch(() => undefined)
      }
      // 设置可能在异步补拉中，取到后再拼地址，避免先带 0 偏移加载一次看板
      void ensureBoardSettings().then((settings) => {
        const offset = readBellOffsetConfig(settings)
        const auto = readBellAutoOffsetConfig(settings)
        params.set('off', String(offset.seconds))
        params.set('aon', auto.enabled ? '1' : '0')
        params.set('aoff', String(auto.step))
        frame.src = EXAM_BOARD_URL + '?' + params.toString() + '#/screen'
        success.value = '已打开星焰考试看板'
      })
    })
  } catch {
    error.value = '打开星焰考试看板失败'
  }
}

async function copyConfigUrl(): Promise<void> {
  if (!configUrl.value) {
    error.value = '请先保存配置再复制链接'
    return
  }
  try {
    await navigator.clipboard.writeText(configUrl.value)
    success.value = '云端地址已复制到剪贴板'
  } catch {
    error.value = '复制失败，请手动复制：' + configUrl.value
  }
}

async function copyStorageJson(): Promise<void> {
  try {
    await navigator.clipboard.writeText(storageJson.value)
    success.value = '配置已复制到剪贴板'
  } catch {
    error.value = '复制失败'
  }
}

function download(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

function downloadAsJson(): void {
  download((draft.examName || 'exam-config') + '.json', storageJson.value)
  success.value = '已下载 JSON 文件'
}

function downloadAsEa2(): void {
  download((draft.examName || 'exam-config') + '.ea2', storageJson.value)
  success.value = '已下载 ExamAware2 知试（.ea2）文件'
}

function openInEa2Player(): void {
  try {
    const base64Data = btoa(unescape(encodeURIComponent(JSON.stringify(storageObject.value))))
    window.location.href = 'examaware://player?data=' + encodeURIComponent(base64Data)
    success.value = '正在拉起 EA2 播放器'
  } catch {
    error.value = '拉起 EA2 播放器失败'
  }
}

function save(): void {
  if (validationErrors.value.length > 0) return
  emit('save', {
    examName: draft.examName.trim(),
    message: draft.message.trim(),
    room: draft.room.trim(),
    examInfos: draft.examInfos.map((item) => ({ ...item })),
  })
}

function setError(message: string): void {
  error.value = message
}

function setSuccess(message: string): void {
  success.value = message
}

defineExpose({ setError, setSuccess })
</script>

<style scoped>
.json-preview {
  max-height: 320px;
  overflow: auto;
  font-size: var(--fs-xs);
  line-height: 1.6;
  margin: 0;
  white-space: pre-wrap;
  word-break: break-all;
}

.h-100 {
  height: 100%;
}

.exam-board-overlay {
  position: fixed;
  inset: 0;
  z-index: 3000;
  background: #16130f;
}

.exam-board-frame {
  display: block;
  width: 100%;
  height: 100%;
  border: 0;
}
</style>
