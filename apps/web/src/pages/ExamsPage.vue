<template>
  <FeaturePage
    title="考试看板"
    description="管理考试安排，也可以将配置用于 ExamSchedule 或 EA2 播放器。"
    icon="mdi-calendar-check"
    @back="go('board')"
  >
    <template #actions>
      <v-btn color="primary" prepend-icon="mdi-plus" variant="flat" @click="createNewConfig">新建配置</v-btn>
      <v-btn prepend-icon="mdi-import" variant="outlined" @click="showImportDialog">导入配置</v-btn>
      <v-btn :loading="loading" prepend-icon="mdi-refresh" variant="text" @click="loadConfigs">刷新</v-btn>
    </template>

    <v-alert v-if="error" closable density="comfortable" type="error" variant="tonal" @click:close="error = ''">{{ error }}</v-alert>
    <v-alert v-if="success" closable density="comfortable" type="success" variant="tonal" @click:close="success = ''">{{ success }}</v-alert>

    <exam-linkage-card :model="linkageSettings" @update="onLinkageUpdate" />

    <section class="exam-panel" aria-labelledby="exam-config-title" :aria-busy="loading">
      <header class="panel-heading">
        <h2 id="exam-config-title">考试配置</h2>
        <span v-if="!loading">{{ configs.length }} 个配置</span>
      </header>
      <list-skeleton v-if="loading" :rows="3" two-line />
      <ul v-else-if="configs.length" class="exam-list">
        <li v-for="config in configs" :key="config.id">
          <span class="exam-row-icon" aria-hidden="true"><v-icon icon="mdi-calendar-text" size="21" /></span>
          <div class="exam-details">
            <h3 class="panel-subheading">{{ config.examName || '配置 ' + config.id }}</h3>
            <p v-if="config.message">{{ config.message }}</p>
            <span>{{ config.examInfos.length }} 堂考试<span v-if="config.room"> · {{ config.room }}</span></span>
          </div>
          <v-btn
            class="exam-open"
            :aria-label="'查看或编辑' + (config.examName || '配置 ' + config.id)"
            append-icon="mdi-chevron-right"
            variant="text"
            @click="showEditDialog(config)"
          >
            查看 / 编辑
          </v-btn>
        </li>
      </ul>
      <div v-else-if="!error" class="exam-empty">
        <v-icon aria-hidden="true" icon="mdi-calendar-blank" size="32" />
        <h3 class="panel-subheading">还没有考试配置</h3>
        <p>新建一份配置，或导入已有的 JSON 配置。</p>
      </div>
      <div v-else class="exam-empty">
        <h3 class="panel-subheading">暂时无法加载考试配置</h3>
        <v-btn prepend-icon="mdi-refresh" variant="text" @click="loadConfigs">重新加载</v-btn>
      </div>
    </section>

    <v-dialog v-model="editDialog" max-width="1200" persistent>
      <v-card>
        <v-card-title class="d-flex align-center py-3 px-4">
          <v-icon class="mr-2">mdi-pencil</v-icon>
          <span>{{ editingId ? '考试配置详情' : '新建考试配置' }}</span>
          <v-spacer />
          <v-btn aria-label="关闭考试配置" icon="mdi-close" variant="text" @click="closeEditDialog" />
        </v-card-title>
        <v-card-text class="exam-dialog-body">
          <exam-config-editor
            ref="editorRef"
            v-model="editingDraft"
            :exam-id="editingId"
            :saving="saving"
            :subjects="subjects"
            @delete="confirmDelete"
            @save="saveConfig"
          />
        </v-card-text>
        <v-card-actions class="pa-4">
          <v-btn color="grey" prepend-icon="mdi-close" variant="outlined" @click="closeEditDialog">关闭</v-btn>
          <v-spacer />
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="importDialog" max-width="800" persistent>
      <v-card>
        <v-card-title class="d-flex align-center py-3 px-4">
          <v-icon class="mr-2">mdi-import</v-icon>
          导入考试配置
          <v-spacer />
          <v-btn aria-label="关闭导入窗口" icon="mdi-close" variant="text" @click="closeImportDialog" />
        </v-card-title>
        <v-card-text class="pa-4">
          <v-alert v-if="importError" border="start" class="mb-4" closable type="error" variant="tonal" @click:close="importError = ''">
            {{ importError }}
          </v-alert>
          <v-textarea
            v-model="importJson"
            label="请输入 JSON 配置"
            :placeholder="importPlaceholder"
            prepend-inner-icon="mdi-code-json"
            rows="9"
            variant="outlined"
          />
          <v-alert border="start" class="mt-2" density="compact" type="info" variant="tonal">
            支持字段：examName（考试名称）、message（描述）、examInfos（科目 / 开始 / 结束）。
            科目名称需与班级科目一致（语文、数学……），否则会自动归到「其他」。
          </v-alert>
        </v-card-text>
        <v-card-actions class="pa-4">
          <v-btn color="grey" prepend-icon="mdi-close" variant="outlined" @click="closeImportDialog">取消</v-btn>
          <v-spacer />
          <v-btn :loading="importing" color="primary" prepend-icon="mdi-check" variant="flat" @click="doImport">开始导入</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="deleteDialog" max-width="420">
      <v-card>
        <v-card-title>确认删除</v-card-title>
        <v-card-text>确定要删除「{{ editingDraft.examName || '该配置' }}」吗？删除后无法恢复。</v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="deleteDialog = false">取消</v-btn>
          <v-btn :loading="deleting" color="error" variant="elevated" @click="doDelete">删除</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </FeaturePage>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import type { ExamItem, SubjectInfo } from '@starflame/shared'
import { deleteData, getData, patchData, postData } from '@/lib/api'
import { navigate, type PageName } from '@/lib/nav'
import {
  EXAM_LINKAGE_REFRESH_EVENT,
  examLinkage,
  mergeExamLinkageSettings,
  saveExamLinkageSetting,
} from '@/lib/examLinkage'

function go(page: PageName): void {
  navigate(page)
}
import ExamConfigEditor, { type ExamConfigDraft } from '@/components/ExamConfigEditor.vue'
import ExamLinkageCard from '@/components/settings/ExamLinkageCard.vue'
import ListSkeleton from '@/components/skeleton/ListSkeleton.vue'
import FeaturePage from '@/components/FeaturePage.vue'

interface ExamConfig {
  id: string
  examName: string
  message: string
  room: string
  examInfos: Array<{ subjectId: string; name?: string; start: string; end: string }>
}

const configs = ref<ExamConfig[]>([])
const subjects = ref<SubjectInfo[]>([])
/** 联动设置（云端 + 本机覆盖）：自动打开看板、考试中收起一言 */
const linkageSettings = ref<Record<string, unknown>>({})
const loading = ref(false)
const saving = ref(false)
const deleting = ref(false)
const importing = ref(false)
const error = ref('')
const success = ref('')
const editDialog = ref(false)
const importDialog = ref(false)
const deleteDialog = ref(false)
const importError = ref('')
const importJson = ref('')
const editingId = ref('')
const editorRef = ref<InstanceType<typeof ExamConfigEditor> | null>(null)

const importPlaceholder = '{\n  "examName": "期末考试",\n  "message": "考试信息",\n  "examInfos": [\n    { "name": "语文", "start": "2025/12/14 09:00", "end": "2025/12/14 11:00" }\n  ]\n}'

const emptyDraft = (): ExamConfigDraft => ({ examName: '', message: '', room: '', examInfos: [] })
const editingDraft = ref<ExamConfigDraft>(emptyDraft())

function toLocalInput(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
    'T' + pad(date.getHours()) + ':' + pad(date.getMinutes())
  )
}

function toIso(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toISOString()
}

function subjectName(id: string): string {
  return subjects.value.find((item) => item.id === id)?.name ?? '其他'
}

function toConfig(exam: ExamItem): ExamConfig {
  return {
    id: exam.id,
    examName: exam.title,
    message: exam.note ?? '',
    room: (exam as unknown as { room?: string }).room ?? '',
    examInfos: (exam.subjects ?? []).map((item) => ({
      subjectId: item.subjectId ?? (item as unknown as { name?: string }).name ?? '',
      name: item.name ?? undefined,
      start: toLocalInput(String(item.startAt)),
      end: toLocalInput(String(item.endAt)),
    })),
  }
}

async function loadConfigs(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    const needBootstrap = subjects.value.length === 0 || Object.keys(linkageSettings.value).length === 0
    const [examResult, boardResult] = await Promise.all([
      getData<{ items: ExamItem[] }>('/board/exams'),
      needBootstrap
        ? getData<{ subjects: SubjectInfo[]; settings?: Record<string, unknown> }>('/board/bootstrap')
        : Promise.resolve({ subjects: subjects.value, settings: undefined }),
    ])
    if (subjects.value.length === 0) subjects.value = boardResult.subjects
    if (boardResult.settings) {
      const merged = mergeExamLinkageSettings(boardResult.settings)
      linkageSettings.value = merged
      examLinkage.settings = merged
    }
    configs.value = (examResult.items ?? []).map(toConfig)
  } catch (e) {
    error.value = e instanceof Error ? e.message : '加载失败'
  } finally {
    loading.value = false
  }
}

// 后台或别的设备改了设置后，ExamBoardHost 会刷新 examLinkage.settings，这里跟着回填卡片
watch(
  () => examLinkage.settings,
  (settings) => {
    linkageSettings.value = { ...(settings ?? {}) }
  },
)

/** 联动设置改动：立即写回设置（一体机进云端，其他设备只存本机），并同步给时间轴监视器 */
function onLinkageUpdate(key: string, value: unknown): void {
  linkageSettings.value = { ...linkageSettings.value, [key]: value }
  examLinkage.settings = { ...examLinkage.settings, [key]: value }
  void saveExamLinkageSetting(key, value)
}

function createNewConfig(): void {
  editingId.value = ''
  editingDraft.value = emptyDraft()
  editDialog.value = true
}

function showEditDialog(config: ExamConfig): void {
  editingId.value = config.id
  editingDraft.value = {
    examName: config.examName,
    message: config.message,
    room: config.room ?? '',
    examInfos: config.examInfos.map((item) => ({ ...item })),
  }
  editDialog.value = true
}

function closeEditDialog(): void {
  editDialog.value = false
}

async function saveConfig(value: ExamConfigDraft): Promise<void> {
  if (saving.value) return
  saving.value = true
  error.value = ''
  try {
    const payload = {
      title: value.examName,
      note: value.message || null,
      room: value.room || null,
      subjects: value.examInfos.map((item) => {
        const matched = subjects.value.find((s) => s.id === item.subjectId || s.name === item.subjectId)
        return {
          subjectId: matched ? matched.id : null,
          name: matched ? matched.name : item.name?.trim() || item.subjectId.trim() || '其他',
          startAt: toIso(item.start),
          endAt: toIso(item.end),
        }
      }),
    }
    if (editingId.value) {
      await patchData('/board/exams/' + editingId.value, payload)
      success.value = '配置已更新'
    } else {
      await postData('/board/exams', payload)
      success.value = '配置已创建'
    }
    editDialog.value = false
    await loadConfigs()
    window.dispatchEvent(new Event(EXAM_LINKAGE_REFRESH_EVENT))
  } catch (e) {
    editorRef.value?.setError(e instanceof Error ? e.message : '保存失败')
  } finally {
    saving.value = false
  }
}

function confirmDelete(): void {
  deleteDialog.value = true
}

async function doDelete(): Promise<void> {
  if (deleting.value || !editingId.value) return
  deleting.value = true
  try {
    await deleteData('/board/exams/' + editingId.value)
    deleteDialog.value = false
    editDialog.value = false
    success.value = '配置已删除'
    await loadConfigs()
    window.dispatchEvent(new Event(EXAM_LINKAGE_REFRESH_EVENT))
  } catch (e) {
    error.value = e instanceof Error ? e.message : '删除失败'
  } finally {
    deleting.value = false
  }
}

function showImportDialog(): void {
  importJson.value = ''
  importError.value = ''
  importDialog.value = true
}

function closeImportDialog(): void {
  importDialog.value = false
}

function matchSubjectId(name: string): string {
  const hit = subjects.value.find((item) => item.name === name)
  if (hit) return hit.id
  const other = subjects.value.find((item) => item.code === 'other')
  return other?.id ?? subjects.value[0]?.id ?? ''
}

async function doImport(): Promise<void> {
  if (importing.value) return
  importError.value = ''
  let parsed: unknown
  try {
    parsed = JSON.parse(importJson.value)
  } catch {
    importError.value = 'JSON 格式错误，请检查后重试'
    return
  }
  const data = parsed as { examName?: string; message?: string; examInfos?: Array<{ name?: string; start?: string; end?: string }> }
  if (!data.examName || !Array.isArray(data.examInfos) || data.examInfos.length === 0) {
    importError.value = '缺少 examName 或 examInfos 为空'
    return
  }
  const infos = data.examInfos
    .map((item) => {
      const start = new Date(String(item.start).replace(/\//g, '-'))
      const end = new Date(String(item.end).replace(/\//g, '-'))
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null
      return { subjectId: matchSubjectId(item.name ?? ''), startAt: start.toISOString(), endAt: end.toISOString() }
    })
    .filter((item): item is { subjectId: string; startAt: string; endAt: string } => item !== null)

  if (infos.length === 0) {
    importError.value = '所有时间格式都无法解析，请使用 2025/12/14 09:00 格式'
    return
  }

  importing.value = true
  try {
    await postData('/board/exams', { title: data.examName, note: data.message ?? null, subjects: infos })
    importDialog.value = false
    success.value = '导入成功，共 ' + infos.length + ' 堂考试'
    await loadConfigs()
    window.dispatchEvent(new Event(EXAM_LINKAGE_REFRESH_EVENT))
  } catch (e) {
    importError.value = e instanceof Error ? e.message : '导入失败'
  } finally {
    importing.value = false
  }
}

onMounted(loadConfigs)
</script>

<style scoped>
.exam-panel { min-width: 0; padding: clamp(14px, 3vw, 22px); border: 1px solid var(--border-strong); border-radius: var(--r-lg); background: var(--bg-card); }
.exam-details span, .exam-empty p { color: var(--text-2); font-size: var(--fs-md); }
.exam-list { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
.exam-list li { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 12px; align-items: center; padding: 12px; border: 1px solid var(--border); border-radius: var(--r-sm); background: var(--bg-card-sub); }
.exam-row-icon { display: grid; place-items: center; width: 38px; height: 38px; border-radius: var(--r-xs); background: var(--brand-soft); color: var(--text-2); }
.exam-details { min-width: 0; overflow-wrap: anywhere; }
.exam-details p { margin: 2px 0; color: var(--text-2); font-size: var(--fs-md); }
.exam-open { min-height: 44px; }
.exam-empty { display: grid; justify-items: center; gap: 7px; padding: 26px 14px; border: 1px dashed var(--border-strong); border-radius: var(--r-sm); background: var(--bg-card-sub); text-align: center; }
.exam-empty .v-icon { color: var(--text-2); }
.exam-dialog-body { max-height: 70vh; overflow-y: auto; padding: clamp(12px, 4vw, 22px) !important; }
@media (max-width: 480px) {
  .exam-list li { grid-template-columns: auto minmax(0, 1fr); align-items: start; }
  .exam-open { grid-column: 2; justify-self: start; margin-inline-start: -8px; }
}
</style>
