<template>
  <v-dialog v-model="visible" :fullscreen="isMobile" max-width="950" width="100%" @click:outside="handleClose">
    <v-card
      ref="cardRef"
      border
      data-tutorial-anchor="hw-dialog"
      tabindex="-1"
      class="hw-card"
      :class="{ 'hw-card--fullscreen': isMobile }"
    >
      <v-card-title
        class="d-flex align-center hw-drag-handle"
        @pointerdown="onDragStart"
        @pointermove="onDragMove"
        @pointerup="onDragEnd"
        @pointercancel="onDragEnd"
      >
        {{ title }}
        <v-spacer />
        <v-btn
          icon="mdi-close"
          variant="text"
          @pointerdown.stop
          @click="handleClose"
        />
      </v-card-title>
      <v-card-subtitle>{{ autoSave ? autoSavePromptText : manualSavePromptText }}</v-card-subtitle>

      <v-card-text class="hw-card-text">
        <!-- 左侧自适应，右侧固定 340px -->
        <div class="hw-columns" :class="{ 'hw-columns--single': isMobile || !showQuickTools }">
          <div class="hw-left" data-tutorial-anchor="hw-area">
            <v-textarea
              ref="inputRef"
              v-model="content"
              auto-grow
              placeholder="使用换行表示分条"
              rows="5"
              width="100%"
              @click="updateCurrentLine"
              @keyup="updateCurrentLine"
              @focus="userTouchedInput = true"
              @pointerdown="userTouchedInput = true"
            />

            <div v-if="showCPButtons" class="d-flex flex-wrap justify-start mt-2" style="gap: 8px">
              <v-btn size="small" variant="outlined" prepend-icon="mdi-content-copy" @click="copyFromClipboard">
                复制框选内容
              </v-btn>
              <v-btn size="small" variant="outlined" prepend-icon="mdi-content-paste" @click="pasteFromClipboard">
                粘贴
              </v-btn>
              <v-btn size="small" color="primary" variant="elevated" prepend-icon="mdi-content-paste" @click="pasteAndComplete">
                粘贴并完成
              </v-btn>
            </div>

            <div v-if="templateData" class="mt-4">
              <div v-if="hasTemplates">
                <template v-if="subjectBooks">
                  <div class="d-flex flex-wrap align-start book-list">
                    <div v-for="(pages, book) in subjectBooks" :key="'s-' + book" class="book-group">
                      <v-chip
                        :color="isBookSelected(book) ? 'success' : 'default'"
                        :variant="isBookSelected(book) ? 'elevated' : 'flat'"
                        size="small"
                        class="book-chip"
                        @click="handleBookClick(book)"
                      >
                        {{ book }}
                      </v-chip>
                      <div v-if="isBookSelected(book)" class="d-flex flex-wrap mt-1" style="gap: 4px">
                        <v-chip
                          v-for="page in pages"
                          :key="page"
                          :color="isPageSelected(book, page) ? 'info' : 'default'"
                          :variant="isPageSelected(book, page) ? 'elevated' : 'flat'"
                          size="small"
                          @click="handlePageClick(book, page)"
                        >
                          {{ page }}
                        </v-chip>
                      </div>
                    </div>
                  </div>
                </template>

                <template v-if="commonBooks">
                  <div class="d-flex flex-wrap align-start book-list mt-2">
                    <div v-for="(pages, book) in commonBooks" :key="'c-' + book" class="book-group">
                      <v-chip
                        :color="isBookSelected(book) ? 'success' : 'default'"
                        :variant="isBookSelected(book) ? 'elevated' : 'flat'"
                        size="small"
                        class="book-chip"
                        @click="handleBookClick(book)"
                      >
                        {{ book }}
                      </v-chip>
                      <div v-if="isBookSelected(book)" class="d-flex flex-wrap mt-1" style="gap: 4px">
                        <v-chip
                          v-for="page in pages"
                          :key="page"
                          :color="isPageSelected(book, page) ? 'info' : 'default'"
                          :variant="isPageSelected(book, page) ? 'elevated' : 'flat'"
                          size="small"
                          @click="handlePageClick(book, page)"
                        >
                          {{ page }}
                        </v-chip>
                      </div>
                    </div>
                  </div>
                </template>

                <div v-if="templateData.actions && templateData.actions.length" class="d-flex flex-wrap mt-3" style="gap: 4px">
                  <v-chip
                    v-for="action in templateData.actions"
                    :key="action"
                    color="primary"
                    size="small"
                    variant="flat"
                    @click="insertTemplate(action)"
                  >
                    {{ action }}
                  </v-chip>
                </div>
              </div>
              <div v-else class="text-center text-body-2 text-disabled mt-2">暂无可用的模板</div>
            </div>
          </div>

          <div v-if="showQuickTools && !isMobile" class="quick-tools">
            <!-- 右上：快捷编辑操作 -->
            <div class="quick-actions mb-5">
              <div class="action-grid">
                <v-btn
                  size="small"
                  variant="tonal"
                  prepend-icon="mdi-delete-outline"
                  @click="deleteCurrentLine"
                >
                  删除行
                </v-btn>
                <v-btn
                  size="small"
                  variant="tonal"
                  prepend-icon="mdi-eraser"
                  @click="clearCurrentLine"
                >
                  清空行
                </v-btn>
                <v-btn
                  size="small"
                  variant="tonal"
                  prepend-icon="mdi-format-line-spacing"
                  @click="removeEmptyLines"
                >
                  去空行
                </v-btn>
                <v-btn
                  :disabled="!content"
                  color="error"
                  size="small"
                  variant="tonal"
                  prepend-icon="mdi-delete-forever-outline"
                  @click="clearAll"
                >
                  全部删除
                </v-btn>
                <v-btn
                  :disabled="!canUndo"
                  size="small"
                  variant="tonal"
                  prepend-icon="mdi-undo"
                  @click="undo"
                >
                  撤销
                </v-btn>
                <v-btn
                  :disabled="!canRedo"
                  size="small"
                  variant="tonal"
                  prepend-icon="mdi-redo"
                  @click="redo"
                >
                  重做
                </v-btn>
              </div>
            </div>

            <!-- 快速候选词 -->
            <div class="d-flex flex-wrap quick-texts mb-1" style="gap: 4px">
              <v-btn v-for="text in quickTexts" :key="text" size="small" variant="flat" @click="insertAtCursor(text)">
                {{ text }}
              </v-btn>
            </div>

            <!-- 数字键盘 -->
            <div class="numeric-keypad">
              <div class="keypad-row">
                <v-btn v-for="n in 3" :key="'a' + n" class="keypad-btn" size="small" variant="tonal" @click="insertAtCursor(String(n))">{{ n }}</v-btn>
              </div>
              <div class="keypad-row">
                <v-btn v-for="n in 3" :key="'b' + n" class="keypad-btn" size="small" variant="tonal" @click="insertAtCursor(String(n + 3))">{{ n + 3 }}</v-btn>
              </div>
              <div class="keypad-row">
                <v-btn v-for="n in 3" :key="'c' + n" class="keypad-btn" size="small" variant="tonal" @click="insertAtCursor(String(n + 6))">{{ n + 6 }}</v-btn>
              </div>
              <div class="keypad-row">
                <v-btn class="keypad-btn" size="small" variant="tonal" @click="insertAtCursor('-')">-</v-btn>
                <v-btn class="keypad-btn" size="small" variant="tonal" @click="insertAtCursor('0')">0</v-btn>
                <v-btn class="keypad-btn" color="error" size="small" variant="tonal" @click="deleteLastChar">←</v-btn>
              </div>
              <div class="keypad-row">
                <v-btn class="keypad-btn space-btn" size="small" variant="tonal" @click="insertAtCursor(' ')">空格</v-btn>
                <v-btn class="keypad-btn space-btn" size="small" variant="tonal" @click="insertAtCursor('\n')">换行</v-btn>
              </div>
            </div>
          </div>
        </div>
      </v-card-text>

      <v-alert
        v-if="isEditingPastData"
        border="start"
        border-color="warning"
        class="mx-4 mb-4"
        prominent
        type="warning"
        variant="tonal"
      >
        <div class="text-h6 mb-1">你打算修改历史？</div>
        <div class="text-body-2">{{ pastDateText }} 的作业 · 请谨慎操作，确保不会覆盖重要数据</div>
      </v-alert>

      <div class="text-center text-body-2 text-disabled mb-5 hw-drag-handle" @pointerdown="onDragStart" @pointermove="onDragMove" @pointerup="onDragEnd" @pointercancel="onDragEnd">
        弹窗顶部与底部可拖拽 点击空白处完成编辑
      </div>

      <v-alert v-if="error" class="mx-4 mb-4" density="compact" type="error" variant="tonal">{{ error }}</v-alert>

      <v-card-actions
        class="px-4 pb-4 hw-drag-handle"
        @pointerdown="onDragStart"
        @pointermove="onDragMove"
        @pointerup="onDragEnd"
        @pointercancel="onDragEnd"
      >
        <v-btn variant="text" prepend-icon="mdi-close" @click="handleClose">关闭</v-btn>
        <v-spacer />
        <v-btn
          :loading="saving"
          color="primary"
          data-tutorial-anchor="hw-save"
          prepend-icon="mdi-content-save"
          variant="elevated"
          @click="handleSave"
        >
          保存
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

interface BookGroup {
  [book: string]: string[]
}

export interface HomeworkTemplate {
  subjects?: Record<string, { books?: BookGroup }>
  commonSubject?: { books?: BookGroup }
  actions?: string[]
}

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    title?: string
    initialContent?: string
    autoSave?: boolean
    isMobile?: boolean
    isEditingPastData?: boolean
    currentDateString?: string
    templateData?: HomeworkTemplate | null
    autoSavePromptText?: string
    manualSavePromptText?: string
    showQuickTools?: boolean
    showCPButtons?: boolean
    /** 修改历史作业时不自动保存（必须点「保存」） */
    blockPastAutoSave?: boolean
  }>(),
  {
    title: '编辑作业',
    initialContent: '',
    autoSave: false,
    isMobile: false,
    isEditingPastData: false,
    currentDateString: '',
    templateData: null,
    autoSavePromptText: '内容会自动保存，关闭对话框即生效',
    manualSavePromptText: '修改后请点击保存',
    showQuickTools: true,
    showCPButtons: false,
    blockPastAutoSave: true,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  save: [content: string]
}>()

const content = ref('')
const saving = ref(false)
const error = ref('')
const inputRef = ref<{ $el?: HTMLElement } | null>(null)
const cardRef = ref<{ $el?: HTMLElement } | null>(null)

let autoFocusTimer: number | null = null
const userTouchedInput = ref(false)

function stopAutoFocusGuard(): void {
  if (autoFocusTimer !== null) {
    window.clearInterval(autoFocusTimer)
    autoFocusTimer = null
  }
}

function startAutoFocusGuard(): void {
  stopAutoFocusGuard()
  userTouchedInput.value = false
  const startedAt = Date.now()
  autoFocusTimer = window.setInterval(() => {
    if (userTouchedInput.value || Date.now() - startedAt > 1200) {
      stopAutoFocusGuard()
      return
    }
    const cardEl = cardRef.value?.$el
    if (!(cardEl instanceof HTMLElement)) return
    const active = document.activeElement
    if (active instanceof HTMLTextAreaElement && cardEl.contains(active)) {
      active.blur()
      cardEl.focus({ preventScroll: true })
      stopAutoFocusGuard()
    }
  }, 60)
}

const currentLine = ref('')
const currentLineStart = ref(0)
const currentLineEnd = ref(0)

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

const quickTexts = ['课', '题', '例', '变', 'T', 'P']

const subjectBooks = computed<BookGroup | null>(
  () => props.templateData?.subjects?.[props.title]?.books ?? null,
)

const commonBooks = computed<BookGroup | null>(() => props.templateData?.commonSubject?.books ?? null)

const hasTemplates = computed(() =>
  Boolean(props.templateData?.actions?.length || subjectBooks.value || commonBooks.value),
)

const pastDateText = computed(() => {
  const raw = props.currentDateString
  if (/^\d{8}$/.test(raw)) {
    return new Date(Number(raw.slice(0, 4)), Number(raw.slice(4, 6)) - 1, Number(raw.slice(6, 8))).toLocaleDateString()
  }
  return raw
})

let cachedTextarea: HTMLTextAreaElement | null = null

function getTextarea(): HTMLTextAreaElement | null {
  if (cachedTextarea && document.contains(cachedTextarea)) return cachedTextarea
  const el = (inputRef.value as unknown as { $el?: HTMLElement })?.$el
  const area = el?.querySelector('textarea')
  cachedTextarea = area instanceof HTMLTextAreaElement ? area : null
  return cachedTextarea
}

const MAX_HISTORY = 50
const undoStack = ref<string[]>([])
const redoStack = ref<string[]>([])

let suppressHistory = false
let pendingOldContent: string | null = null
let historyTimer: number | null = null

const canUndo = computed(() => undoStack.value.length > 0)
const canRedo = computed(() => redoStack.value.length > 0)

function pushHistory(snapshot: string): void {
  const top = undoStack.value[undoStack.value.length - 1]
  if (top === snapshot) return
  undoStack.value.push(snapshot)
  if (undoStack.value.length > MAX_HISTORY) undoStack.value.shift()
  redoStack.value = []
}

function flushPendingHistory(): void {
  if (historyTimer !== null) {
    window.clearTimeout(historyTimer)
    historyTimer = null
  }
  if (pendingOldContent !== null) {
    pushHistory(pendingOldContent)
    pendingOldContent = null
  }
}

function mutateContent(next: string): void {
  if (next === content.value) return
  flushPendingHistory()
  pushHistory(content.value)
  suppressHistory = true
  content.value = next
  void nextTick(() => {
    suppressHistory = false
  })
}

watch(content, (_newVal, oldVal) => {
  if (suppressHistory) {
    suppressHistory = false
    return
  }
  if (!visible.value) return
  if (pendingOldContent === null) pendingOldContent = oldVal
  if (historyTimer !== null) window.clearTimeout(historyTimer)
  historyTimer = window.setTimeout(() => {
    flushPendingHistory()
  }, 400)
})

watch(
  () => props.modelValue,
  (open) => {
    if (!open) {
      stopAutoFocusGuard()
      flushPendingHistory()
      return
    }
    suppressHistory = true
    const initial = props.initialContent || ''
    content.value = initial === '' || initial.endsWith('\n') ? initial : initial + '\n'
    undoStack.value = []
    redoStack.value = []
    pendingOldContent = null
    if (historyTimer !== null) {
      window.clearTimeout(historyTimer)
      historyTimer = null
    }
    error.value = ''
    saving.value = false
    currentLine.value = ''
    currentLineStart.value = content.value.length
    currentLineEnd.value = content.value.length
    startAutoFocusGuard()
    dragOffset.x = 0
    dragOffset.y = 0
    void nextTick(() => {
      suppressHistory = false
      applyCardTransform()
    })
  },
)

onMounted(() => {
  window.addEventListener('resize', handleViewportResize)
})

onBeforeUnmount(() => {
  stopAutoFocusGuard()
  if (historyTimer !== null) {
    window.clearTimeout(historyTimer)
    historyTimer = null
  }
  if (rafId !== null) {
    window.cancelAnimationFrame(rafId)
    rafId = null
  }
  cachedTextarea = null
  window.removeEventListener('resize', handleViewportResize)
})

function updateCurrentLine(): void {
  const textarea = getTextarea()
  if (!textarea) return
  const text = content.value
  const cursor = Math.min(Math.max(textarea.selectionStart ?? 0, 0), text.length)
  const lineStart = cursor <= 0 ? 0 : text.lastIndexOf('\n', cursor - 1) + 1
  let lineEnd = text.indexOf('\n', lineStart)
  if (lineEnd < 0) lineEnd = text.length
  currentLine.value = text.slice(lineStart, lineEnd)
  currentLineStart.value = lineStart
  currentLineEnd.value = lineEnd
}

function bookKey(book: string | number): string {
  return String(book)
}

/** 避免 "1" 误匹配 "10" 等数字/字母串，中文书名仍走 includes */
function containsToken(text: string, token: string): boolean {
  if (!token) return false
  const isAsciiWord = /^[A-Za-z0-9-]+$/.test(token)
  if (!isAsciiWord) return text.includes(token)
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[^A-Za-z0-9])${escaped}(?=$|[^A-Za-z0-9])`).test(text)
}

function isBookSelected(rawBook: string | number): boolean {
  return containsToken(currentLine.value, bookKey(rawBook))
}

function isPageSelected(_book: string | number, page: string): boolean {
  return containsToken(currentLine.value, page)
}

function handleBookClick(rawBook: string | number): void {
  const book = bookKey(rawBook)
  if (isBookSelected(book)) {
    const lines = content.value.split('\n')
    const index = lines.findIndex((line) => containsToken(line, book))
    if (index !== -1) {
      lines.splice(index, 1)
      mutateContent(lines.join('\n'))
    }
  } else {
    const hasContent = content.value.trim().length > 0
    const base = hasContent ? content.value.replace(/\n+$/, '') + '\n' : ''
    mutateContent(base + book)
  }

  void nextTick(() => {
    const textarea = getTextarea()
    if (!textarea) return
    textarea.focus()
    if (!isBookSelected(book)) {
      const lines = content.value.split('\n')
      let position = 0
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i] ?? ''
        if (containsToken(line, book)) {
          position += line.length
          break
        }
        position += line.length + 1
      }
      textarea.setSelectionRange(position, position)
    }
    updateCurrentLine()
  })
}

function handlePageClick(book: string | number, page: string): void {
  updateCurrentLine()
  const start = currentLineStart.value
  const end = currentLineEnd.value
  const lineContent = content.value.slice(start, end)

  if (isPageSelected(book, page)) {
    const lastIndex = lineContent.lastIndexOf(page)
    if (lastIndex === -1) return
    const nextLine = (
      lineContent.slice(0, lastIndex) +
      lineContent.slice(lastIndex + page.length)
    ).trim()
    mutateContent(content.value.slice(0, start) + nextLine + content.value.slice(end))
    focusTextareaAt(start + nextLine.length)
    return
  }

  const trimmed = lineContent.trim()
  const nextLine = trimmed + (trimmed.length > 0 ? ' ' : '') + page
  mutateContent(content.value.slice(0, start) + nextLine + content.value.slice(end))
  focusTextareaAt(start + nextLine.length)
}

function insertTemplate(text: string): void {
  const textarea = getTextarea()
  if (!textarea) return
  const start = textarea.selectionStart ?? 0
  const end = textarea.selectionEnd ?? start
  const prev = start > 0 ? content.value[start - 1] : ''
  const needsSpace = start > 0 && prev !== ' ' && prev !== '\n'
  mutateContent(content.value.slice(0, start) + (needsSpace ? ' ' : '') + text + content.value.slice(end))
  void nextTick(() => {
    textarea.focus()
    const next = start + text.length + (needsSpace ? 1 : 0)
    textarea.setSelectionRange(next, next)
    updateCurrentLine()
  })
}

function insertAtCursor(text: string): void {
  if (!text) return
  const textarea = getTextarea()
  if (!textarea) return
  const start = textarea.selectionStart ?? 0
  const end = textarea.selectionEnd ?? start
  mutateContent(content.value.slice(0, start) + text + content.value.slice(end))
  void nextTick(() => {
    textarea.focus()
    const next = start + text.length
    textarea.setSelectionRange(next, next)
    updateCurrentLine()
  })
}

function deleteLastChar(): void {
  const textarea = getTextarea()
  if (!textarea) return
  const start = textarea.selectionStart ?? 0
  const end = textarea.selectionEnd ?? start
  if (start === end) {
    if (start > 0) {
      mutateContent(content.value.slice(0, start - 1) + content.value.slice(start))
      void nextTick(() => {
        textarea.focus()
        textarea.setSelectionRange(start - 1, start - 1)
        updateCurrentLine()
      })
    }
    return
  }
  mutateContent(content.value.slice(0, start) + content.value.slice(end))
  void nextTick(() => {
    textarea.focus()
    textarea.setSelectionRange(start, start)
    updateCurrentLine()
  })
}

function focusTextareaAt(pos: number): void {
  void nextTick(() => {
    const textarea = getTextarea()
    if (!textarea) return
    const safe = Math.min(Math.max(pos, 0), content.value.length)
    textarea.focus()
    textarea.setSelectionRange(safe, safe)
    updateCurrentLine()
  })
}

function deleteCurrentLine(): void {
  updateCurrentLine()
  const text = content.value
  if (!text) return
  const start = currentLineStart.value
  let end = currentLineEnd.value
  if (text[end] === '\n') {
    end += 1
  } else if (start > 0) {
    mutateContent(text.slice(0, start - 1))
    focusTextareaAt(start - 1)
    return
  }
  mutateContent(text.slice(0, start) + text.slice(end))
  focusTextareaAt(start)
}

function clearCurrentLine(): void {
  updateCurrentLine()
  const start = currentLineStart.value
  const end = currentLineEnd.value
  if (content.value.slice(start, end) === '') return
  mutateContent(content.value.slice(0, start) + content.value.slice(end))
  focusTextareaAt(start)
}

function removeEmptyLines(): void {
  const lines = content.value.split('\n').filter((line) => line.trim() !== '')
  const next = lines.join('\n')
  if (next === content.value) return
  mutateContent(next)
  focusTextareaAt(next.length)
}

function clearAll(): void {
  if (!content.value) return
  mutateContent('')
  focusTextareaAt(0)
}

function undo(): void {
  flushPendingHistory()
  const prev = undoStack.value.pop()
  if (prev === undefined) return
  redoStack.value.push(content.value)
  suppressHistory = true
  content.value = prev
  void nextTick(() => {
    suppressHistory = false
    updateCurrentLine()
  })
}

function redo(): void {
  flushPendingHistory()
  const next = redoStack.value.pop()
  if (next === undefined) return
  undoStack.value.push(content.value)
  suppressHistory = true
  content.value = next
  void nextTick(() => {
    suppressHistory = false
    updateCurrentLine()
  })
}

async function pasteFromClipboard(): Promise<boolean> {
  try {
    const text = await navigator.clipboard.readText()
    if (text) insertAtCursor(text)
    return true
  } catch {
    error.value = '无法读取剪贴板，请手动粘贴'
    return false
  }
}

async function copyFromClipboard(): Promise<void> {
  const textarea = getTextarea()
  if (!textarea) return
  const start = textarea.selectionStart ?? 0
  const end = textarea.selectionEnd ?? start
  if (start === end) {
    error.value = '请先选中要复制的内容'
    return
  }
  const selectedText = content.value.slice(start, end)
  try {
    await navigator.clipboard.writeText(selectedText)
  } catch {
    error.value = '无法写入剪贴板，请手动复制'
  }
}

async function pasteAndComplete(): Promise<void> {
  const ok = await pasteFromClipboard()
  if (ok) handleSave()
}

function trimmed(): string {
  return content.value.trim()
}

function handleSave(): void {
  if (saving.value) return
  const next = trimmed()
  if (next !== props.initialContent.trim()) {
    saving.value = true
    emit('save', next)
    return
  }
  visible.value = false
}

function handleClose(): void {
  if (saving.value) return
  const next = trimmed()
  const changed = next !== props.initialContent.trim()
  if (changed && props.autoSave && !(props.isEditingPastData && props.blockPastAutoSave)) {
    saving.value = true
    emit('save', next)
    visible.value = false
    return
  }
  visible.value = false
}

function setSaving(value: boolean): void {
  saving.value = value
}
function setError(message: string): void {
  saving.value = false
  error.value = message
}
function focus(): void {
  getTextarea()?.focus()
}

defineExpose({ setSaving, setError, focus })

// 拖拽弹窗（标题栏 + 底部操作栏 + 提示条）
const dragOffset = { x: 0, y: 0 }
let dragging = false
let dragStartX = 0
let dragStartY = 0

const dragBounds = {
  minX: 0,
  maxX: 0,
  minY: 0,
  maxY: 0,
  lockX: false,
  lockY: false,
}

let rafId: number | null = null
let latestPointerX = 0
let latestPointerY = 0

/** 直接操作 DOM style，避免拖拽期间触发整个 Vue 组件重新渲染 */
function applyCardTransform(): void {
  const el = cardRef.value?.$el
  if (el instanceof HTMLElement) {
    el.style.transform = `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0)`
  }
}

function measureDragBounds(): void {
  const el = cardRef.value?.$el
  if (!(el instanceof HTMLElement)) return

  const rect = el.getBoundingClientRect()
  const baseLeft = rect.left - dragOffset.x
  const baseTop = rect.top - dragOffset.y
  const baseRight = rect.right - dragOffset.x
  const baseBottom = rect.bottom - dragOffset.y

  const vw = document.documentElement.clientWidth
  const vh = document.documentElement.clientHeight
  const cardW = baseRight - baseLeft
  const cardH = baseBottom - baseTop

  if (cardW <= vw) {
    dragBounds.minX = -baseLeft
    dragBounds.maxX = vw - baseRight
    dragBounds.lockX = false
  } else {
    dragBounds.minX = 0
    dragBounds.maxX = 0
    dragBounds.lockX = true
  }

  if (cardH <= vh) {
    dragBounds.minY = -baseTop
    dragBounds.maxY = vh - baseBottom
    dragBounds.lockY = false
  } else {
    dragBounds.minY = 0
    dragBounds.maxY = 0
    dragBounds.lockY = true
  }
}

function clampWithBounds(x: number, y: number): { x: number; y: number } {
  if (dragBounds.lockX) {
    x = 0
  } else {
    x = Math.max(dragBounds.minX, Math.min(dragBounds.maxX, x))
  }
  if (dragBounds.lockY) {
    y = 0
  } else {
    y = Math.max(dragBounds.minY, Math.min(dragBounds.maxY, y))
  }
  return { x, y }
}

function applyRafMove(): void {
  rafId = null
  if (!dragging) return
  const rawX = latestPointerX - dragStartX
  const rawY = latestPointerY - dragStartY
  const clamped = clampWithBounds(rawX, rawY)
  dragOffset.x = clamped.x
  dragOffset.y = clamped.y
  applyCardTransform()
}

function onDragStart(e: PointerEvent): void {
  if (props.isMobile) return
  const target = e.target as HTMLElement | null
  if (target?.closest('.v-btn, .v-textarea, .v-chip, input, textarea')) return
  if (e.pointerType === 'mouse' && e.button !== 0) return

  measureDragBounds()

  dragging = true
  dragStartX = e.clientX - dragOffset.x
  dragStartY = e.clientY - dragOffset.y
  latestPointerX = e.clientX
  latestPointerY = e.clientY

  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}

function onDragMove(e: PointerEvent): void {
  if (!dragging) return
  latestPointerX = e.clientX
  latestPointerY = e.clientY

  if (rafId === null) {
    rafId = window.requestAnimationFrame(applyRafMove)
  }
}

function onDragEnd(e: PointerEvent): void {
  if (!dragging) return
  dragging = false

  if (rafId !== null) {
    window.cancelAnimationFrame(rafId)
    rafId = null
  }

  // 应用最后指针位置，避免快速松手时落后一帧
  latestPointerX = e.clientX
  latestPointerY = e.clientY
  const rawX = latestPointerX - dragStartX
  const rawY = latestPointerY - dragStartY
  const clamped = clampWithBounds(rawX, rawY)
  dragOffset.x = clamped.x
  dragOffset.y = clamped.y
  applyCardTransform()

  try {
    ;(e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId)
  } catch {
    // 指针已释放时忽略
  }
}

function handleViewportResize(): void {
  if (!visible.value) return
  measureDragBounds()
  const clamped = clampWithBounds(dragOffset.x, dragOffset.y)
  dragOffset.x = clamped.x
  dragOffset.y = clamped.y
  applyCardTransform()
}
</script>

<style scoped>
.hw-card {
  display: flex;
  flex-direction: column;
  max-height: calc(100vh - 48px);
  max-height: calc(100dvh - 48px);
  user-select: none;
  -webkit-user-select: none;
  will-change: transform;
}

.hw-card--fullscreen {
  max-height: 100vh;
  max-height: 100dvh;
}

/* 非内容区固定高度，内容区单独滚动 */
.hw-card > :deep(.v-card-title),
.hw-card > :deep(.v-card-subtitle),
.hw-card > :deep(.v-card-actions),
.hw-card > :deep(.v-alert),
.hw-card > .text-center {
  flex: 0 0 auto;
}

.hw-card-text {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
}

/* 左侧吃满剩余宽度，右侧固定 340px */
.hw-columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 340px;
  gap: 30px;
  align-items: start;
}

.hw-columns--single {
  grid-template-columns: minmax(0, 1fr);
}

.hw-left {
  min-width: 0;
}

.quick-tools {
  width: 100%;
  min-width: 0;
  padding-left: 0;
}

/* 右上快捷操作网格 */
.action-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.action-grid :deep(.v-btn) {
  justify-content: flex-start;
  font-size: 12px;
  letter-spacing: 0;
  padding: 0 12px;
  min-width: 0;
  height: 42px;
}

.action-grid :deep(.v-btn__content) {
  gap: 4px;
}

.action-grid :deep(.v-icon) {
  font-size: 18px;
}

.numeric-keypad {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px;
  border-radius: 6px;
}

.keypad-row {
  display: flex;
  gap: 6px;
}

.keypad-btn {
  flex: 1;
  min-width: 0 !important;
  height: 50px !important;
  font-size: var(--fs-display-sm) !important;
  font-weight: 600 !important;
}

.space-btn {
  width: 100% !important;
}

.book-list {
  gap: 6px;
}

.book-group {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  padding: 4px 4px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 16px;
}

.book-chip {
  cursor: pointer;
}

.quick-texts {
  border: 4px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 24px;
  padding: 3px 3px;
}

/* 标题栏、底部操作栏、提示条都作为拖拽手柄 */
.hw-drag-handle {
  cursor: move;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
}

.hw-card :deep(textarea),
.hw-card :deep(input) {
  user-select: text;
  -webkit-user-select: text;
}

@media (max-width: 600px) {
  .hw-columns {
    grid-template-columns: minmax(0, 1fr);
  }

  .quick-tools {
    width: 100%;
  }
}
</style>