<template>
  <v-main class="bind-wrap">
    <div class="bind-layout">
      <v-btn class="bind-back" prepend-icon="mdi-arrow-left" variant="text" @click="goWelcome">返回欢迎页</v-btn>
      <section class="bind-card" aria-labelledby="bind-title">
        <header class="bind-header">
          <div class="bind-brand"><img alt="" class="brand-logo" :src="logoUrl" /> 星焰作业板</div>
          <h1 id="bind-title">登录班级</h1>
          <p>输入老师提供的班级码，将这台设备连接到作业看板。</p>
        </header>

        <v-form class="bind-form" @submit.prevent="submit">
          <v-text-field
            v-model="classCode"
            autocomplete="off"
            autocapitalize="off"
            density="comfortable"
            hint="由班主任或管理员提供"
            label="班级码"
            persistent-hint
            placeholder="例如 xingyan-2026"
            prepend-inner-icon="mdi-key-variant"
            :rules="[codeRule(classCode, '班级码')]"
            :spellcheck="false"
            variant="outlined"
          />
          <v-text-field
            v-model="accessCode"
            autocomplete="off"
            autocapitalize="off"
            density="comfortable"
            hint="由班主任或管理员提供；留空为游客只读"
            label="授权码（可选）"
            persistent-hint
            prepend-inner-icon="mdi-key-chain-variant"
            :rules="[accessCodeRule(accessCode)]"
            :spellcheck="false"
            variant="outlined"
          />
          <v-text-field
            v-model="deviceName"
            autocomplete="off"
            counter="64"
            density="comfortable"
            hint="留空会按设备类型自动命名"
            label="设备名称（可选）"
            maxlength="64"
            persistent-hint
            placeholder="例如 高二(18)班一体机"
            prepend-inner-icon="mdi-monitor"
            variant="outlined"
          />
          <div v-if="!accessCode.trim() || autoLoginLink" class="bind-status" role="status">
            <div v-if="autoLoginLink"><v-icon aria-hidden="true" icon="mdi-link-variant" size="18" /> 正在通过预配链接自动登录</div>
            <div v-if="!accessCode.trim()"><v-icon aria-hidden="true" icon="mdi-account-outline" size="18" /> 游客只能查看作业，不能修改。</div>
          </div>
          <v-alert v-if="error" density="compact" type="error" variant="tonal">{{ error }}</v-alert>
          <v-btn block color="primary" :disabled="!canSubmit" :loading="loading" size="large" type="submit" variant="flat">
            登录并进入
          </v-btn>
        </v-form>
      </section>
    </div>
  </v-main>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import logoUrl from '@/assets/logo.svg'
import { navigate } from '@/lib/nav'
import { applyProvisionSettings } from '@/lib/provisionApply'
import { parseProvisionLink, type ProvisionLink } from '@/lib/provisionLink'
import { useSessionStore } from '@/stores/session'
import { randomUuid } from '@/lib/uuid'

const session = useSessionStore()

const classCode = ref('')
const accessCode = ref('')
/** 设备名称可选：留空由服务端按授权码身份自动命名 */
const deviceName = ref('')
const loading = ref(false)
const error = ref('')
/** 预配链接要求自动登录时显示提示条 */
const autoLoginLink = ref(false)
/** 预配链接携带的班级设置快照，登录成功后写回云端 */
const pendingSettings = ref<Record<string, unknown> | null>(null)

const UUID_KEY = 'sf.deviceUuid'
/** 记住上次的设备名称，下次打开自动填好（可随时改） */
const NAME_KEY = 'sf.deviceName'

const canSubmit = computed(() => Boolean(classCode.value.trim()) && !loading.value)

function codeRule(value: string, label: string): true | string {
  const text = value ?? ''
  if (!text.trim()) return '请填写' + label
  if (text.trim().length < 4) return label + '至少 4 位'
  if (!/^[\x21-\x7E]+$/.test(text.trim())) return label + '只能使用字母、数字与符号（不含空格）'
  return true
}

/** 授权码可留空（游客只读），填了才校验 */
function accessCodeRule(value: string): true | string {
  const text = (value ?? '').trim()
  if (!text) return true
  if (text.length < 6) return '授权码至少 6 位'
  if (!/^[\x21-\x7E]+$/.test(text)) return '授权码只能使用字母、数字与符号（不含空格）'
  return true
}

function ensureUuid(): string {
  let uuid = localStorage.getItem(UUID_KEY)
  if (!uuid) {
    uuid = randomUuid()
    localStorage.setItem(UUID_KEY, uuid)
  }
  return uuid
}

onMounted(() => {
  ensureUuid()
  const remembered = localStorage.getItem(NAME_KEY)
  if (remembered && !deviceName.value) deviceName.value = remembered

  // 预配链接：班级码 / 授权码 / 设备名称直接填好；带 autoAuth 时无需用户操作，直接登录进看板
  const link = parseProvisionLink(window.location.search)
  if (!link.isProvision) return
  classCode.value = link.classCode
  accessCode.value = link.accessCode
  if (link.deviceName) deviceName.value = link.deviceName
  if (Object.keys(link.settings).length > 0) pendingSettings.value = link.settings
  if (!link.autoLogin) return
  autoLoginLink.value = true
  void autoLogin(link)
})

/** 预配链接自动登录：先让表单渲染出来，再走正常登录流程 */
async function autoLogin(link: ProvisionLink): Promise<void> {
  // 等一帧，避免用户看到空白或未填好的表单
  await nextTick()
  const ok = await submit()
  if (ok) return
  // 自动登录失败（例如班级未开启游客登录 / 授权码过期）时退回手动模式，把原因留在页面上
  autoLoginLink.value = false
  if (!link.accessCode) {
    error.value = error.value || '预配链接未带授权码，且该班级未开启游客登录，请向老师索取授权码后手动登录'
  }
}

function goWelcome(): void {
  window.location.href = '/welcome'
}

async function submit(): Promise<boolean> {
  if (loading.value) return false
  // 保留原样大小写：班级码与授权码区分由服务端比较规则决定
  const classCodeValue = classCode.value.trim()
  const accessCodeValue = accessCode.value.trim()
  loading.value = true
  error.value = ''
  try {
    const result = await session.login(classCodeValue, accessCodeValue, ensureUuid(), deviceName.value.trim())
    // 服务端按授权码身份自动命名时，把最终名称回写进输入框并记住，下次打开即自动填好
    const finalName = result?.device?.name ?? ''
    if (finalName) {
      deviceName.value = finalName
      try {
        localStorage.setItem(NAME_KEY, finalName)
      } catch {
        /* 隐私模式下忽略 */
      }
    }
    // 预配链接带了设置快照：趁 token 已就绪写回云端；只读设备会被服务端拒绝，忽略即可
    const snapshot = pendingSettings.value
    if (snapshot && Object.keys(snapshot).length > 0) {
      pendingSettings.value = null
      try {
        await applyProvisionSettings(snapshot)
      } catch {
        /* 游客 / 家长 / 学生等只读设备不允许改班级设置，静默跳过 */
      }
    }
    // 教师码登录的设备先落到教师端首页；其它角色（一体机 / 学生 / 家长 / 游客）直接进看板
    navigate(result?.role === 'teacher' ? 'home' : 'board')
    return true
  } catch (e) {
    error.value = e instanceof Error ? e.message : '登录失败，请检查班级码与授权码'
    return false
  } finally {
    loading.value = false
  }
}
</script>

<style scoped>
.bind-wrap {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  background: var(--bg-page-accent), var(--bg-page);
  color: var(--text-1);
}

.bind-layout {
  max-width: 540px;
  margin-inline: auto;
  padding: clamp(10px, 4vw, 32px) clamp(14px, 4vw, 24px) calc(66px + env(safe-area-inset-bottom));
}

.bind-back { min-height: 44px; margin-bottom: 8px; }

.bind-card {
  overflow: hidden;
  border: 1px solid var(--border-strong);
  border-radius: var(--r-xl);
  background: var(--bg-card);
  box-shadow: var(--shadow-sm);
}

.bind-header,
.bind-form { padding: clamp(16px, 5vw, 30px); }

.bind-header {
  border-bottom: 1px solid var(--border);
  background: radial-gradient(ellipse at 100% 0%, var(--brand-soft), transparent 76%), var(--bg-card-sub);
}

.bind-brand { display: flex; align-items: center; gap: 10px; font-size: var(--fs-md); font-weight: 750; }
.brand-logo { width: 36px; height: 36px; border-radius: var(--r-xs); }
.bind-header h1 { margin: 12px 0 5px; font-size: clamp(1.65rem, 6vw, 2.1rem); line-height: 1.2; }
.bind-header p { color: var(--text-2); font-size: var(--fs-md); line-height: 1.55; }
.bind-form { display: grid; gap: 13px; }

.bind-status {
  display: grid;
  gap: 5px;
  padding: 9px 11px;
  border: 1px solid var(--border);
  border-radius: var(--r-xs);
  background: var(--bg-card-sub);
  color: var(--text-2);
  font-size: var(--fs-sm);
}

.bind-status > div { display: flex; align-items: center; gap: 7px; }
</style>
