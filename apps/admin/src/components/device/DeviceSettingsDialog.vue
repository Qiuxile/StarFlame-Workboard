<template>
  <v-dialog :model-value="modelValue" max-width="980" scrollable @update:model-value="(v: unknown) => emit('update:modelValue', v === true)">
    <v-card>
      <v-card-item>
        <template #prepend>
          <v-icon class="mr-2" icon="mdi-tune-variant" size="large" />
        </template>
        <v-card-title class="text-h6">设备设置 · {{ device?.name ?? '' }}</v-card-title>
        <v-card-subtitle>
          {{ device?.className || '未绑定班级' }} · {{ device?.roleLabel || '' }}
          <span v-if="device && !device.synced" class="text-warning">（非一体机，设置不会同步到云端）</span>
        </v-card-subtitle>
        <template #append>
          <v-btn icon="mdi-close" variant="text" @click="emit('update:modelValue', false)" />
        </template>
      </v-card-item>
      <v-divider />

      <v-card-text>
        <v-alert v-if="error" class="mb-4" closable density="compact" type="error" variant="tonal" @click:close="error = ''">{{ error }}</v-alert>
        <v-alert class="mb-4" density="compact" type="info" variant="tonal">
          这里按设备修改基础设置；保存后该设备会在数秒内自动刷新。作息安排请在左侧「作息安排」页统一管理。
        </v-alert>

        <div v-if="loading" class="py-10 text-center text-medium-emphasis">加载中…</div>

        <v-row v-else dense>
          <v-col v-for="group in groups" :key="group.key" cols="12" md="6">
            <v-card class="h-100" variant="outlined">
              <v-card-title class="text-subtitle-2 d-flex align-center ga-2">
                <v-icon size="18">{{ group.icon }}</v-icon>
                {{ group.title }}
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
                    <v-switch v-if="field.type === 'bool'" :model-value="form[field.key] === true" color="primary" density="compact" hide-details inset @update:model-value="(v: unknown) => setField(field, v === true)" />
                    <v-text-field v-else-if="field.type === 'number'" :model-value="form[field.key]" type="number" density="compact" variant="outlined" hide-details :min="field.min" :max="field.max" :step="field.step ?? 1" style="max-width: 150px" @update:model-value="(v: unknown) => setField(field, Number(v))" />
                    <v-select v-else-if="field.type === 'select'" :model-value="form[field.key]" :items="field.options" density="compact" variant="outlined" hide-details style="max-width: 230px" @update:model-value="(v: unknown) => setField(field, v)" />
                    <v-textarea v-else-if="field.type === 'json'" :model-value="stringify(form[field.key])" rows="2" auto-grow density="compact" variant="outlined" hide-details spellcheck="false" @update:model-value="(v: unknown) => setJsonField(field, String(v ?? ''))" />
                    <v-text-field v-else :model-value="form[field.key]" density="compact" variant="outlined" hide-details style="max-width: 240px" @update:model-value="(v: unknown) => setField(field, v)" />
                  </div>
                </div>
              </v-card-text>
            </v-card>
          </v-col>
        </v-row>
      </v-card-text>

      <v-divider />
      <v-card-actions class="pa-4">
        <v-btn variant="text" @click="emit('update:modelValue', false)">关闭</v-btn>
        <v-spacer />
        <v-btn color="primary" prepend-icon="mdi-content-save" variant="elevated" :loading="saving" :disabled="loading || !dirtyCount" @click="save">
          保存{{ dirtyCount ? '（' + dirtyCount + '）' : '' }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ApiError, getData, putData } from '@/lib/api'
import { MIRROR_FIELDS, SETTING_GROUPS, readMirrorValue, type MirrorField } from '@/lib/settingMirror'

interface DeviceInfo {
  id: string
  name: string
  role: string
  roleLabel: string
  classId: string
  className: string | null
  synced: boolean
}

const props = defineProps<{ modelValue: boolean; deviceId: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; saved: [] }>()

// 设备级基础设置：排除本机专属的「背景与壁纸」分组（背景是设备本地设置，不同步）
const LOCAL_GROUP_KEYS = new Set(['background'])
const groups = computed(() => SETTING_GROUPS.filter((group) => !LOCAL_GROUP_KEYS.has(group.key)))
const fields = computed<MirrorField[]>(() => groups.value.flatMap((group) => group.fields))

const loading = ref(false)
const saving = ref(false)
const error = ref('')
const device = ref<DeviceInfo | null>(null)
const original = ref<Record<string, unknown>>({})
const form = reactive<Record<string, unknown>>({})
const touched = ref<Set<string>>(new Set())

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

function setField(field: MirrorField, value: unknown): void {
  let next = value
  if (field.type === 'number') {
    const number = Number(value)
    if (!Number.isFinite(number)) return
    const min = field.min ?? Number.NEGATIVE_INFINITY
    const max = field.max ?? Number.POSITIVE_INFINITY
    next = Math.min(max, Math.max(min, number))
  }
  form[field.key] = next
  if (next === original.value[field.key]) touched.value.delete(field.key)
  else touched.value.add(field.key)
}

function setJsonField(field: MirrorField, raw: string): void {
  try {
    const parsed = raw.trim() ? JSON.parse(raw) : null
    form[field.key] = parsed
    if (JSON.stringify(parsed) === JSON.stringify(original.value[field.key])) touched.value.delete(field.key)
    else touched.value.add(field.key)
  } catch {
    error.value = field.title + ' 不是合法的 JSON，已忽略本次修改'
  }
}

function isDefaultValue(key: string): boolean {
  return original.value[key] === undefined
}

function hydrate(settings: Record<string, unknown>): void {
  original.value = { ...settings }
  for (const key of Object.keys(form)) delete form[key]
  for (const field of fields.value) {
    // 背景分组不在设备设置里；只回填属于本对话框的键及未知键
    if ('key' in field) form[field.key] = readMirrorValue(settings, field)
  }
  for (const [key, value] of Object.entries(settings)) form[key] = value
  touched.value = new Set()
}

async function load(): Promise<void> {
  if (!props.deviceId) return
  loading.value = true
  error.value = ''
  try {
    const data = await getData<{ device: DeviceInfo; settings: Record<string, unknown> }>(`/admin/devices/${props.deviceId}/settings`)
    device.value = data.device
    hydrate(data.settings ?? {})
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : '加载设备设置失败'
  } finally {
    loading.value = false
  }
}

async function save(): Promise<void> {
  if (!touched.value.size) return
  saving.value = true
  error.value = ''
  try {
    const payload: Record<string, unknown> = { ...original.value }
    for (const key of touched.value) payload[key] = form[key]
    const data = await putData<{ settings: Record<string, unknown> }>(`/admin/devices/${props.deviceId}/settings`, { settings: payload })
    hydrate(data.settings ?? {})
    emit('saved')
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : '保存失败'
  } finally {
    saving.value = false
  }
}

watch(
  () => [props.modelValue, props.deviceId] as const,
  ([open, id]) => {
    if (open && id) void load()
  },
)
</script>

<style scoped>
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
