<template>
  <div>
    <v-card class="mb-4" variant="outlined">
      <v-card-text class="d-flex flex-wrap align-center ga-3">
        <v-select
          v-model="deviceId"
          class="device-select"
          density="compact"
          hide-details
          item-title="title"
          item-value="value"
          :items="deviceOptions"
          :no-data-text="'本班还没有绑定一体机设备'"
          label="本班一体机设备"
          variant="outlined"
          @update:model-value="onDeviceChange"
        />
        <v-chip v-if="deviceInfo" :color="deviceInfo.online ? 'success' : 'grey'" size="small" variant="tonal">
          {{ deviceInfo.online ? '在线' : '离线' }}
        </v-chip>
        <v-chip v-if="deviceInfo" size="small" variant="tonal">{{ deviceInfo.name }}</v-chip>
        <v-spacer />
        <v-btn size="small" variant="tonal" prepend-icon="mdi-refresh" :loading="loading" @click="reload">重新加载</v-btn>
        <v-btn
          color="primary"
          size="small"
          variant="flat"
          prepend-icon="mdi-content-save"
          :loading="saving"
          :disabled="!deviceId || !dirtyCount"
          @click="save"
        >
          保存{{ dirtyCount ? '（' + dirtyCount + '）' : '' }}
        </v-btn>
      </v-card-text>
    </v-card>

    <v-alert v-if="error" class="mb-4" closable density="compact" type="error" variant="tonal" @click:close="error = ''">{{ error }}</v-alert>
    <v-alert v-if="!loading && !deviceOptions.length" class="mb-4" density="compact" type="warning" variant="tonal">
      本班还没有 role=terminal 的一体机设备。请先在一体机上用授权码登录，设备创建后即可在这里配置。
    </v-alert>
    <v-alert v-else class="mb-4" density="compact" type="info" variant="tonal">
      这里修改的是本班所选「一体机设备」的基础设置（按设备同步），保存后该设备会在数秒内自动刷新；作息安排请到「作息安排」分类统一设置。每个分类右上角的 JSON 按钮可整组粘贴或导出。
    </v-alert>

    <v-row v-if="loading" dense>
      <v-col v-for="n in 4" :key="'set-skel-' + n" cols="12" lg="6">
        <div class="sf-skel-surface sf-skel-tile">
          <div class="sf-skel-tile__head">
            <SfSkeleton circle :w="18" />
            <SfSkeleton w="34%" h="13px" radius="6px" />
          </div>
          <div v-for="f in 4" :key="f" class="sf-skel-field">
            <div class="sf-skel-field__label">
              <SfSkeleton w="72%" h="12px" radius="6px" />
              <SfSkeleton w="48%" h="9px" radius="5px" />
            </div>
            <div class="sf-skel-field__control">
              <SfSkeleton w="100%" h="34px" radius="10px" />
            </div>
          </div>
        </div>
      </v-col>
    </v-row>

    <v-row v-else dense>
      <v-col v-for="group in groups" :key="group.key" cols="12" lg="6">
        <v-card class="h-100" variant="outlined">
          <v-card-title class="text-subtitle-2 d-flex align-center ga-2">
            <v-icon size="18">{{ group.icon }}</v-icon>
            {{ group.title }}
            <v-spacer />
            <v-btn
              density="comfortable"
              icon="mdi-code-json"
              size="small"
              title="以 JSON 编辑该分类"
              variant="text"
              @click="openGroupJson(group)"
            />
          </v-card-title>
          <v-divider />
          <v-card-text>
            <div v-for="field in group.fields" :key="field.key" class="field-row">
              <div class="field-label">
                <div class="text-body-2">{{ field.title }}</div>
                <div class="text-caption text-medium-emphasis">
                  {{ field.key }}
                  <span v-if="isDefaultValue(field.key)" class="text-disabled">· 默认值</span>
                </div>
                <div v-if="field.hint" class="text-caption text-disabled">{{ field.hint }}</div>
              </div>
              <div class="field-control">
                <v-switch
                  v-if="field.type === 'bool'"
                  :model-value="form[field.key] === true"
                  color="primary"
                  density="compact"
                  hide-details
                  inset
                  @update:model-value="(v: unknown) => setField(field, v === true)"
                />
                <v-text-field
                  v-else-if="field.type === 'number'"
                  :model-value="form[field.key]"
                  density="compact"
                  hide-details
                  :max="field.max"
                  :min="field.min"
                  :step="field.step ?? 1"
                  style="max-width: 150px"
                  type="number"
                  variant="outlined"
                  @update:model-value="(v: unknown) => setField(field, Number(v))"
                />
                <v-select
                  v-else-if="field.type === 'select'"
                  :items="field.options"
                  :model-value="form[field.key]"
                  density="compact"
                  hide-details
                  style="max-width: 230px"
                  variant="outlined"
                  @update:model-value="(v: unknown) => setField(field, v)"
                />
                <v-textarea
                  v-else-if="field.type === 'json'"
                  :model-value="stringify(form[field.key])"
                  auto-grow
                  density="compact"
                  hide-details
                  rows="2"
                  spellcheck="false"
                  variant="outlined"
                  @update:model-value="(v: unknown) => setJsonField(field, String(v ?? ''))"
                />
                <v-text-field
                  v-else
                  :model-value="form[field.key]"
                  density="compact"
                  hide-details
                  style="max-width: 240px"
                  variant="outlined"
                  @update:model-value="(v: unknown) => setField(field, v)"
                />
              </div>
            </div>
          </v-card-text>
        </v-card>
      </v-col>
    </v-row>

    <v-dialog v-model="jsonOpen" max-width="720" scrollable>
      <v-card>
        <v-card-item>
          <template #prepend>
            <v-icon class="mr-2" icon="mdi-code-json" size="large" />
          </template>
          <v-card-title class="text-h6">{{ jsonGroupTitle }} · JSON</v-card-title>
          <v-card-subtitle>只包含该分类的字段；保存后立即写回表单，点「保存」才会提交到设备。</v-card-subtitle>
        </v-card-item>
        <v-divider />
        <v-card-text>
          <v-alert v-if="jsonError" class="mb-3" density="compact" type="error" variant="tonal">{{ jsonError }}</v-alert>
          <v-textarea
            v-model="jsonGroupText"
            class="json-box"
            density="compact"
            hide-details
            rows="18"
            spellcheck="false"
            variant="outlined"
          />
        </v-card-text>
        <v-divider />
        <v-card-actions class="pa-4">
          <v-btn variant="text" @click="jsonOpen = false">取消</v-btn>
          <v-spacer />
          <v-btn color="primary" prepend-icon="mdi-check" variant="elevated" @click="applyGroupJson">写回表单</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <ToastBar :toast="toast" />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { ApiError, getData, putData } from '../../lib/api'
import { MIRROR_FIELDS, SETTING_GROUPS, readMirrorValue, type MirrorField } from '../../lib/settingMirror'
import { useToast } from '../../composables/useToast'
import SfSkeleton from '../skeleton/SfSkeleton.vue'
import ToastBar from './ToastBar.vue'

interface DeviceRow {
  id: string
  name: string
  role?: string
  online?: boolean
}

type SettingGroup = (typeof SETTING_GROUPS)[number]

const props = defineProps<{ classId: string }>()

const { toast, notify } = useToast()
const loading = ref(true)
const saving = ref(false)
const error = ref('')
const devices = ref<DeviceRow[]>([])
const deviceId = ref('')
const deviceInfo = ref<{ name: string; online: boolean } | null>(null)
const original = ref<Record<string, unknown>>({})
const form = reactive<Record<string, unknown>>({})
const touched = ref<Set<string>>(new Set())

const jsonOpen = ref(false)
const jsonGroup = ref<SettingGroup | null>(null)
const jsonGroupText = ref('')
const jsonError = ref('')

const groups = computed(() => SETTING_GROUPS)
const jsonGroupTitle = computed(() => jsonGroup.value?.title ?? '')

const deviceOptions = computed(() =>
  devices.value.map((row) => ({
    value: row.id,
    title: row.name + (row.online ? ' · 在线' : ' · 离线'),
  })),
)

const dirtyCount = computed(() => touched.value.size)

function stringify(value: unknown): string {
  if (value === undefined) return ''
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value)
  } catch {
    return ''
  }
}

function setField(field: MirrorField, value: unknown) {
  let next = value
  if (field.type === 'number') {
    const number = Number(value)
    if (!Number.isFinite(number)) return
    const min = field.min ?? Number.NEGATIVE_INFINITY
    const max = field.max ?? Number.POSITIVE_INFINITY
    next = Math.min(max, Math.max(min, number))
  }
  form[field.key] = next
  if (next === original.value[field.key]) {
    touched.value.delete(field.key)
  } else {
    touched.value.add(field.key)
  }
}

function setJsonField(field: MirrorField, raw: string) {
  try {
    const parsed = raw.trim() ? JSON.parse(raw) : null
    form[field.key] = parsed
    if (JSON.stringify(parsed) === JSON.stringify(original.value[field.key])) {
      touched.value.delete(field.key)
    } else {
      touched.value.add(field.key)
    }
  } catch {
    error.value = field.title + ' 不是合法的 JSON，已忽略本次修改'
  }
}

function hydrate(settings: Record<string, unknown>) {
  original.value = { ...settings }
  for (const key of Object.keys(form)) delete form[key]
  for (const field of MIRROR_FIELDS) {
    form[field.key] = readMirrorValue(settings, field)
  }
  for (const [key, value] of Object.entries(settings)) form[key] = value
  touched.value = new Set()
}

function isDefaultValue(key: string): boolean {
  return original.value[key] === undefined
}

function openGroupJson(group: SettingGroup) {
  jsonGroup.value = group
  jsonError.value = ''
  const payload: Record<string, unknown> = {}
  for (const field of group.fields) {
    payload[field.key] = form[field.key] === undefined ? field.default : form[field.key]
  }
  jsonGroupText.value = JSON.stringify(payload, null, 2)
  jsonOpen.value = true
}

function applyGroupJson() {
  const group = jsonGroup.value
  if (!group) return
  let parsed: unknown
  try {
    parsed = JSON.parse(jsonGroupText.value || '{}')
  } catch {
    jsonError.value = 'JSON 格式不正确'
    return
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    jsonError.value = '该分类必须是一个 JSON 对象'
    return
  }
  const allowed = new Set(group.fields.map((field) => field.key))
  let applied = 0
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!allowed.has(key)) continue
    form[key] = value
    if (JSON.stringify(value) === JSON.stringify(original.value[key])) touched.value.delete(key)
    else touched.value.add(key)
    applied += 1
  }
  jsonOpen.value = false
  notify('已写回 ' + applied + ' 个字段，记得点「保存」')
}

async function loadDevices() {
  const data = await getData<{ rows?: DeviceRow[]; items?: DeviceRow[]; total?: number }>('/admin/devices', {
    classId: props.classId,
    role: 'terminal',
    pageSize: 200,
  })
  const list = data?.rows ?? data?.items ?? (Array.isArray(data) ? (data as DeviceRow[]) : [])
  devices.value = (list as DeviceRow[]).filter((row) => row.role === 'terminal')
  if (!devices.value.some((row) => row.id === deviceId.value)) {
    deviceId.value = devices.value[0]?.id ?? ''
  }
}

async function loadDeviceSettings() {
  if (!deviceId.value) {
    hydrate({})
    deviceInfo.value = null
    return
  }
  loading.value = true
  error.value = ''
  try {
    const data = await getData<{ device?: DeviceRow; settings?: Record<string, unknown> }>(`/admin/devices/${deviceId.value}/settings`)
    const row = devices.value.find((item) => item.id === deviceId.value)
    deviceInfo.value = {
      name: data.device?.name ?? row?.name ?? '一体机',
      online: row?.online === true,
    }
    hydrate(data.settings ?? {})
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : '加载设备设置失败'
  } finally {
    loading.value = false
  }
}

async function reload(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    await loadDevices()
    await loadDeviceSettings()
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : '加载设备列表失败'
    loading.value = false
  }
}

function onDeviceChange(): void {
  void loadDeviceSettings()
}

async function save(): Promise<void> {
  if (!deviceId.value || !touched.value.size) return
  saving.value = true
  error.value = ''
  try {
    const payload: Record<string, unknown> = { ...original.value }
    for (const key of touched.value) payload[key] = form[key]
    const data = await putData<{ settings?: Record<string, unknown> }>(`/admin/devices/${deviceId.value}/settings`, { settings: payload })
    hydrate(data.settings ?? payload)
    notify('设备设置已保存')
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : '保存失败'
  } finally {
    saving.value = false
  }
}

onMounted(reload)
</script>

<style scoped>
.device-select {
  max-width: 380px;
}
.field-row {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 6px 0;
}
.field-label {
  flex: 1 1 auto;
  min-width: 0;
}
.field-control {
  flex: 0 0 auto;
  display: flex;
  justify-content: flex-end;
  min-width: 200px;
  max-width: 260px;
}
.field-control :deep(.v-input) {
  flex: 1 1 auto;
}
.json-box :deep(textarea) {
  font-family: 'JetBrains Mono', Consolas, monospace;
  font-size: 12px;
  line-height: 1.5;
}
@media (max-width: 700px) {
  .field-row {
    flex-direction: column;
    align-items: stretch;
    gap: 4px;
    padding: 8px 0;
  }
  .field-control {
    min-width: 0;
    max-width: 100%;
    justify-content: flex-start;
  }
}
</style>
