<template>
  <div>
    <div class="d-flex align-center ga-2 mb-4">
      <div class="text-subtitle-2">共 {{ exams.length }} 场考试</div>
      <v-spacer />
      <v-btn size="small" variant="tonal" prepend-icon="mdi-refresh" :loading="loading" @click="load">刷新</v-btn>
      <v-btn size="small" variant="tonal" prepend-icon="mdi-import" @click="openImport">导入 JSON</v-btn>
      <v-btn size="small" color="primary" variant="flat" prepend-icon="mdi-plus" @click="openCreate">新建考试</v-btn>
    </div>

    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = ''">{{ error }}</v-alert>

    <!-- 骨架：考试列表本身是表格形态，用表格骨架 -->
    <div v-if="loading" class="sf-skel-surface" style="padding: 6px 8px">
      <SfTableSkeleton :cols="6" :rows="6" />
    </div>

    <v-card v-else-if="!exams.length" variant="outlined" class="pa-8 text-center">
      <v-icon size="40" color="medium-emphasis">mdi-calendar-blank-outline</v-icon>
      <div class="text-body-2 text-medium-emphasis mt-2">还没有考试安排，点击右上角「新建考试」。</div>
    </v-card>

    <v-card v-else variant="outlined">
      <v-table density="comfortable">
        <thead>
          <tr>
            <th>名称</th>
            <th class="col-hide-sm" style="width: 110px">状态</th>
            <th class="col-hide-sm" style="width: 90px">科目数</th>
            <th class="col-hide-sm" style="width: 110px">前端看板</th>
            <th style="width: 210px">首场时间</th>
            <th style="width: 200px">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="exam in exams" :key="exam.id">
            <td>
              <div class="font-weight-medium text-no-wrap">{{ exam.title }}</div>
              <div v-if="mobile" class="cell-sub">
                {{ exam.status === 'finished' ? '已结束' : '待进行' }} · {{ exam.subjects.length }} 个科目 · {{ exam.showOnBoard === false ? '不在前端展示' : '前端展示中' }}
              </div>
              <div v-if="exam.note" class="text-caption text-medium-emphasis">{{ exam.note }}</div>
            </td>
            <td class="col-hide-sm">
              <v-chip size="x-small" variant="tonal" :color="exam.status === 'finished' ? 'success' : 'info'">
                {{ exam.status === 'finished' ? '已结束' : '待进行' }}
              </v-chip>
            </td>
            <td class="col-hide-sm">{{ exam.subjects.length }}</td>
            <td class="col-hide-sm">
              <v-switch
                :model-value="exam.showOnBoard !== false"
                color="primary"
                density="compact"
                hide-details
                inset
                :loading="visibilitySaving === exam.id"
                :aria-label="'切换「' + exam.title + '」是否展示在前端看板'"
                @update:model-value="(value) => toggleShowOnBoard(exam, Boolean(value))"
              />
            </td>
            <td class="text-caption">{{ formatTime(firstTime(exam)) }}</td>
            <td>
              <div class="row-actions">
                <v-btn size="x-small" variant="text" @click="openEdit(exam)">编辑</v-btn>
                <v-btn size="x-small" variant="text" @click="toggleStatus(exam)">{{ exam.status === 'finished' ? '标记待进行' : '标记已结束' }}</v-btn>
                <v-btn size="x-small" variant="text" color="error" @click="requestDelete(exam)">删除</v-btn>
              </div>
            </td>
          </tr>
        </tbody>
      </v-table>
    </v-card>

    <v-dialog v-model="dialog" max-width="760" persistent scrollable>
      <v-card>
        <v-card-title class="text-subtitle-1">{{ form.id ? '编辑考试' : '新建考试' }}</v-card-title>
        <v-card-text>
          <v-alert v-if="formError" type="error" variant="tonal" density="compact" class="mb-3">{{ formError }}</v-alert>
          <v-row dense>
            <v-col cols="12" md="8">
              <v-text-field v-model="form.title" label="考试名称" density="compact" variant="outlined" maxlength="64" counter />
            </v-col>
            <v-col cols="12" md="4">
              <v-text-field v-model="form.room" label="总考场（可选）" density="compact" variant="outlined" maxlength="64" />
            </v-col>
            <v-col cols="12">
              <v-text-field v-model="form.note" label="备注（可选）" density="compact" variant="outlined" maxlength="255" />
            </v-col>
            <v-col cols="12">
              <v-switch v-model="form.showOnBoard" color="primary" density="compact" hide-details inset label="展示在前端看板上" />
              <div class="text-caption text-medium-emphasis mt-1">关闭后仍保留在后台管理中，但不会出现在前端作业板和考试卡片选择里。</div>
            </v-col>
          </v-row>

          <div class="d-flex align-center mt-3 mb-1">
            <div class="text-subtitle-2">考试科目</div>
            <v-spacer />
            <v-btn size="x-small" variant="text" prepend-icon="mdi-plus" @click="addRow">添加科目</v-btn>
          </div>

          <v-card v-for="(row, index) in form.subjects" :key="index" variant="tonal" class="pa-3 mb-2">
            <v-row dense>
              <v-col cols="12" md="4">
                <v-select v-model="row.subjectId" :items="subjectOptions" label="关联科目" density="compact" variant="outlined" hide-details clearable />
              </v-col>
              <v-col cols="12" md="4">
                <v-text-field v-model="row.name" label="显示名称" density="compact" variant="outlined" hide-details maxlength="32" :disabled="!!row.subjectId" />
              </v-col>
              <v-col cols="12" md="4">
                <v-text-field v-model="row.room" label="考场（可选）" density="compact" variant="outlined" hide-details maxlength="64" />
              </v-col>
              <v-col cols="12" md="5">
                <v-text-field v-model="row.startAt" type="datetime-local" label="开始" density="compact" variant="outlined" hide-details />
              </v-col>
              <v-col cols="12" md="5">
                <v-text-field v-model="row.endAt" type="datetime-local" label="结束" density="compact" variant="outlined" hide-details />
              </v-col>
              <v-col cols="12" md="2" class="d-flex align-center justify-end">
                <v-btn size="x-small" variant="text" color="error" icon="mdi-delete-outline" @click="form.subjects.splice(index, 1)" />
              </v-col>
            </v-row>
          </v-card>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="dialog = false">取消</v-btn>
          <v-btn color="primary" variant="flat" :loading="saving" @click="submit">保存</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog :model-value="!!deleting" max-width="380">
      <v-card>
        <v-card-title class="text-subtitle-1">删除考试</v-card-title>
        <v-card-text>确定删除「{{ deleting?.title }}」？该操作不可撤销。</v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="deleting = null">取消</v-btn>
          <v-btn color="error" variant="flat" :loading="saving" @click="confirmDelete">删除</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="importDialog" max-width="820" persistent scrollable>
      <v-card>
        <v-card-title class="text-subtitle-1">导入考试配置（JSON）</v-card-title>
        <v-card-text>
          <v-alert v-if="importError" type="error" variant="tonal" density="compact" class="mb-3">{{ importError }}</v-alert>
          <input ref="importFileInput" accept=".json,application/json" class="d-none" type="file" @change="onImportFileChange" />
          <div class="d-flex align-center ga-2 mb-2">
            <v-btn size="small" variant="outlined" prepend-icon="mdi-file-upload-outline" @click="importFileInput?.click()">选择 .json 文件</v-btn>
            <span class="text-caption text-medium-emphasis">或直接把 .json 文本粘贴到下方</span>
          </div>
          <v-textarea v-model="importJson" label="JSON 文本" :placeholder="importPlaceholder" density="comfortable" variant="outlined" rows="10" />
          <v-switch v-model="importShowOnBoard" color="primary" density="compact" hide-details inset label="导入后展示在前端看板上（JSON 内 showOnBoard 未指定时生效）" />
          <v-alert border="start" class="mt-3" density="compact" type="info" variant="tonal">
            支持考试配置 JSON：examName（考试名称）、message（备注）、room（总考场）、examInfos（name / start / end），也支持管理端格式 title / note / room / showOnBoard / subjects。
            时间支持 2025/12/20 09:00 或 ISO 格式；科目名称会匹配本班科目，匹配不到时按该名称直接显示。
          </v-alert>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="importDialog = false">取消</v-btn>
          <v-btn color="primary" variant="flat" :loading="importing" prepend-icon="mdi-check" @click="submitImport">开始导入</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <ToastBar :toast="toast" />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useDisplay } from 'vuetify'
import { ApiError } from '../../lib/api'
import { createExam, deleteExam, getExams, getBootstrap, updateExam, type Exam, type Subject } from '../../lib/boardApi'
import { useToast } from '../../composables/useToast'
import SfTableSkeleton from '../skeleton/SfTableSkeleton.vue'
import ToastBar from './ToastBar.vue'

const props = defineProps<{ classId: string }>()

const { mobile } = useDisplay()

interface Row {
  subjectId: string | null
  name: string
  startAt: string
  endAt: string
  room: string
}
interface FormState {
  id: string
  title: string
  note: string
  room: string
  showOnBoard: boolean
  subjects: Row[]
}

const { toast, notify } = useToast()
const exams = ref<Exam[]>([])
const subjects = ref<Subject[]>([])
const loading = ref(true)
const saving = ref(false)
const error = ref('')
const formError = ref('')
const dialog = ref(false)
const deleting = ref<Exam | null>(null)
const form = reactive<FormState>({ id: '', title: '', note: '', room: '', showOnBoard: true, subjects: [] })
const visibilitySaving = ref('')
const importDialog = ref(false)
const importJson = ref('')
const importError = ref('')
const importing = ref(false)
const importShowOnBoard = ref(true)
const importFileInput = ref<HTMLInputElement | null>(null)
const importPlaceholder = `{
  "examName": "2025 学年第一学期期末考试",
  "message": "请提前 10 分钟到考场",
  "room": "教学楼一楼",
  "examInfos": [
    { "name": "语文", "start": "2025/12/20 09:00", "end": "2025/12/20 11:00" }
  ]
}`

const subjectOptions = computed(() => subjects.value.map((s) => ({ title: s.name, value: s.id })))

function toLocalInput(value: string): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const offset = date.getTimezoneOffset() * 60000
  return new Date(date.getTime() - offset).toISOString().slice(0, 16)
}

function toIso(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toISOString()
}

function formatTime(value: string): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  const pad = (n: number) => String(n).padStart(2, '0')
  return date.getFullYear() + '/' + pad(date.getMonth() + 1) + '/' + pad(date.getDate()) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
}

function firstTime(exam: Exam): string {
  const times = exam.subjects.map((s) => s.startAt).filter(Boolean).sort()
  return times[0] ?? ''
}

function emptyRow(): Row {
  const now = new Date()
  now.setMinutes(0, 0, 0)
  const later = new Date(now.getTime() + 90 * 60000)
  return { subjectId: null, name: '', startAt: toLocalInput(now.toISOString()), endAt: toLocalInput(later.toISOString()), room: '' }
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    exams.value = await getExams(props.classId)
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : '加载考试失败'
  } finally {
    loading.value = false
  }
}

function openCreate() {
  form.id = ''
  form.title = ''
  form.note = ''
  form.room = ''
  form.showOnBoard = true
  form.subjects = [emptyRow()]
  formError.value = ''
  dialog.value = true
}

function openEdit(exam: Exam) {
  form.id = exam.id
  form.title = exam.title
  form.note = exam.note ?? ''
  form.room = exam.room ?? ''
  form.showOnBoard = exam.showOnBoard !== false
  form.subjects = exam.subjects.map((s) => ({
    subjectId: s.subjectId ?? null,
    name: s.name ?? '',
    startAt: toLocalInput(s.startAt),
    endAt: toLocalInput(s.endAt),
    room: s.room ?? '',
  }))
  formError.value = ''
  dialog.value = true
}

function addRow() {
  form.subjects.push(emptyRow())
}

function validate(): string {
  if (!form.title.trim()) return '请填写考试名称'
  if (!form.subjects.length) return '至少需要一个考试科目'
  for (const row of form.subjects) {
    if (!row.subjectId && !row.name.trim()) return '每个科目需要选择关联科目或填写名称'
    if (!row.startAt || !row.endAt) return '每个科目都需要开始与结束时间'
    const start = new Date(row.startAt).getTime()
    const end = new Date(row.endAt).getTime()
    if (end <= start) return '结束时间必须晚于开始时间'
  }
  return ''
}

async function submit() {
  const message = validate()
  if (message) {
    formError.value = message
    return
  }
  saving.value = true
  formError.value = ''
  const payload = {
    title: form.title.trim(),
    note: form.note.trim() || null,
    room: form.room.trim() || null,
    showOnBoard: form.showOnBoard,
    subjects: form.subjects.map((row) => {
      return {
        subjectId: row.subjectId || null,
        name: row.subjectId ? null : row.name.trim() || null,
        startAt: toIso(row.startAt),
        endAt: toIso(row.endAt),
        room: row.room.trim() || null,
      }
    }),
  }
  try {
    if (form.id) {
      await updateExam(props.classId, form.id, payload)
      notify('考试已更新')
    } else {
      await createExam(props.classId, payload)
      notify('考试已创建')
    }
    dialog.value = false
    await load()
  } catch (e) {
    formError.value = e instanceof ApiError ? e.message : '保存失败'
  } finally {
    saving.value = false
  }
}

async function toggleStatus(exam: Exam) {
  try {
    await updateExam(props.classId, exam.id, { status: exam.status === 'finished' ? 'planned' : 'finished' })
    notify('状态已更新')
    await load()
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : '更新失败'
  }
}

async function toggleShowOnBoard(exam: Exam, value: boolean) {
  if (visibilitySaving.value) return
  visibilitySaving.value = exam.id
  try {
    await updateExam(props.classId, exam.id, { showOnBoard: value })
    notify(value ? '已展示在前端看板' : '已从前端看板隐藏')
    await load()
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : '更新展示状态失败'
  } finally {
    visibilitySaving.value = ''
  }
}

function requestDelete(exam: Exam) {
  deleting.value = exam
}

function openImport() {
  importJson.value = ''
  importError.value = ''
  importShowOnBoard.value = true
  importDialog.value = true
}

async function onImportFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    importJson.value = await file.text()
    importError.value = ''
  } catch {
    importError.value = '读取文件失败，请重试'
  } finally {
    input.value = ''
  }
}

function parseTimeValue(value: unknown): Date | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? null : date
  }
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (!text) return null
  const matched = text.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/)
  if (matched) {
    const date = new Date(
      Number(matched[1]),
      Number(matched[2]) - 1,
      Number(matched[3]),
      Number(matched[4] ?? 0),
      Number(matched[5] ?? 0),
      Number(matched[6] ?? 0),
    )
    return Number.isNaN(date.getTime()) ? null : date
  }
  const date = new Date(text)
  return Number.isNaN(date.getTime()) ? null : date
}

function firstString(source: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = source[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return ''
}

interface ImportSubject {
  subjectId: string | null
  name: string | null
  startAt: string
  endAt: string
  room: string | null
  note: string | null
}
interface ImportExam {
  title: string
  note: string | null
  room: string | null
  showOnBoard: boolean
  subjects: ImportSubject[]
}

function parseImportText(raw: string): ImportExam[] {
  const text = raw.replace(/^\uFEFF/, '').trim()
  if (!text) throw new Error('请输入 JSON 文本')
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('JSON 格式错误，请检查后重试')
  }
  const list = Array.isArray(parsed) ? parsed : [parsed]
  if (list.length === 0) throw new Error('JSON 中没有可导入的考试配置')
  return list.map((entry, index) => {
    const prefix = list.length > 1 ? `第 ${index + 1} 条：` : ''
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`${prefix}每条考试配置必须是一个 JSON 对象`)
    }
    const item = entry as Record<string, unknown>
    const title = firstString(item, ['examName', 'title', 'examTitle', 'name'])
    if (!title) throw new Error(`${prefix}缺少考试名称（examName 或 title）`)
    if (title.length > 64) throw new Error(`${prefix}考试名称不能超过 64 个字符`)
    const note = firstString(item, ['message', 'note', 'description']) || null
    if (note && note.length > 255) throw new Error(`${prefix}备注不能超过 255 个字符`)
    const room = firstString(item, ['room', 'examRoom']) || null
    if (room && room.length > 64) throw new Error(`${prefix}考场不能超过 64 个字符`)

    const rawSubjects = Array.isArray(item.examInfos)
      ? item.examInfos
      : Array.isArray(item.subjects)
        ? item.subjects
        : Array.isArray(item.examSubjects)
          ? item.examSubjects
          : []
    if (rawSubjects.length === 0) throw new Error(`${prefix}缺少考试科目（examInfos 或 subjects）`)

    const subjectsParsed = rawSubjects.map((rawRow, rowIndex) => {
      const rowLabel = `${prefix}第 ${rowIndex + 1} 个科目：`
      if (!rawRow || typeof rawRow !== 'object' || Array.isArray(rawRow)) {
        throw new Error(`${rowLabel}内容必须是一个 JSON 对象`)
      }
      const row = rawRow as Record<string, unknown>
      const subjectIdRaw = firstString(row, ['subjectId'])
      const nameRaw = firstString(row, ['name', 'subjectName', 'subject', 'title'])
      if (nameRaw.length > 32) throw new Error(`${rowLabel}科目名称不能超过 32 个字符`)
      const matchedSubject =
        (subjectIdRaw ? subjects.value.find((subject) => subject.id === subjectIdRaw) : undefined) ??
        (nameRaw ? subjects.value.find((subject) => subject.name === nameRaw) : undefined)
      if (!matchedSubject && !nameRaw) throw new Error(`${rowLabel}缺少科目名称`)
      const start = parseTimeValue(row.startAt ?? row.start ?? row.startTime)
      if (!start) throw new Error(`${rowLabel}缺少有效的开始时间`)
      const end = parseTimeValue(row.endAt ?? row.end ?? row.endTime)
      if (!end) throw new Error(`${rowLabel}缺少有效的结束时间`)
      if (end.getTime() <= start.getTime()) throw new Error(`${rowLabel}结束时间必须晚于开始时间`)
      const rowRoom = firstString(row, ['room', 'examRoom']) || null
      if (rowRoom && rowRoom.length > 64) throw new Error(`${rowLabel}考场不能超过 64 个字符`)
      const rowNote = firstString(row, ['note']) || null
      if (rowNote && rowNote.length > 255) throw new Error(`${rowLabel}备注不能超过 255 个字符`)
      return {
        subjectId: matchedSubject?.id ?? null,
        name: matchedSubject ? null : nameRaw,
        startAt: start.toISOString(),
        endAt: end.toISOString(),
        room: rowRoom,
        note: rowNote,
      }
    })

    let showOnBoard = importShowOnBoard.value
    if (typeof item.showOnBoard === 'boolean') showOnBoard = item.showOnBoard
    else if (typeof item.visibleOnBoard === 'boolean') showOnBoard = item.visibleOnBoard

    return { title, note, room, showOnBoard, subjects: subjectsParsed }
  })
}

async function submitImport() {
  if (importing.value) return
  importError.value = ''
  let items: ImportExam[]
  try {
    items = parseImportText(importJson.value)
  } catch (e) {
    importError.value = e instanceof Error ? e.message : 'JSON 内容无法解析'
    return
  }
  importing.value = true
  let imported = 0
  try {
    for (const [index, item] of items.entries()) {
      try {
        await createExam(props.classId, item)
        imported += 1
      } catch (e) {
        const message = e instanceof ApiError ? e.message : '保存失败'
        throw new Error(items.length > 1 ? `第 ${index + 1} 条导入失败：${message}` : message)
      }
    }
    importDialog.value = false
    notify('导入成功，共 ' + imported + ' 场考试')
    await load()
  } catch (e) {
    importError.value = e instanceof Error ? e.message : '导入失败'
    if (imported > 0) await load()
  } finally {
    importing.value = false
  }
}

async function confirmDelete() {
  if (!deleting.value) return
  saving.value = true
  try {
    await deleteExam(props.classId, deleting.value.id)
    notify('考试已删除')
    deleting.value = null
    await load()
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : '删除失败'
  } finally {
    saving.value = false
  }
}

onMounted(async () => {
  await load()
  try {
    const data = await getBootstrap(props.classId)
    subjects.value = data.subjects
  } catch {
    subjects.value = []
  }
})
</script>
