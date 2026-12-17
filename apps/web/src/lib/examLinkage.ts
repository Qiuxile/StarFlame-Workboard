/**
 * 星焰考试看板联动。
 *
 * 两项能力都由这里的时间轴驱动：
 * 1. 开考前自动打开考试看板：每场（每科目）考试开始前 N 分钟进入看板，
 *    考试进行中、或看板已经打开时都不再触发；每场考试只自动打开一次。
 * 2. 考试期间自动收起首页「一言」卡片：考试结束后自动恢复（只是隐藏，不改设置）。
 *
 * 时间轴要跟「当前正在看哪一天的看板」解耦：用户可能翻到别的日期，
 * 但开考提醒仍要按真实时间判断，所以这里单独拉 /board/exams（全部考试），
 * 而不是读 board.data.exams（那是所选日期的数据）。
 */
import { reactive } from 'vue'
import { DEVICE_TOKEN_STORAGE_KEY, type ExamItem } from '@starflame/shared'
import { getData } from './api'
import { boolSetting, numberSetting } from './settingsCompat'
import { localSettings, writeLocalSetting } from './localSettings'
import { saveSettingsPatch } from './settingsWrite'
import { settingsCloudSyncEnabled } from './settingsScope'

/** 本机/班级设置里的联动开关 */
export const EXAM_AUTO_OPEN_KEY = 'exam.autoOpen'
export const EXAM_AUTO_OPEN_LEAD_KEY = 'exam.autoOpenLeadMinutes'
/** 开考前自动打开谁：星焰考试看板 / ExamSchedule / EA2 播放器 */
export const EXAM_AUTO_OPEN_TARGET_KEY = 'exam.autoOpenTarget'
export type ExamAutoOpenTarget = 'board' | 'examschedule' | 'ea2'
export const EXAM_AUTO_OPEN_TARGET_DEFAULT: ExamAutoOpenTarget = 'board'
export const EXAM_HIDE_HITOKOTO_KEY = 'exam.hideHitokotoDuringExam'
/** 进入考试看板时自动调整系统音量（默认开启） */
export const EXAM_BOARD_VOLUME_ENABLED_KEY = 'exam.boardVolumeEnabled'
export const EXAM_BOARD_VOLUME_PERCENT_KEY = 'exam.boardVolumePercent'
export const EXAM_BOARD_VOLUME_DEFAULT = 50

/** 提前量范围：3–60 分钟（自由设置，不做固定档位） */
export const EXAM_LEAD_MIN = 3
export const EXAM_LEAD_MAX = 60
export const EXAM_LEAD_DEFAULT = 10

/** 考试配置被新建/导入/删除后广播，监视器立刻重拉考试列表，不用等下一轮定时刷新 */
export const EXAM_LINKAGE_REFRESH_EVENT = 'sf:exam-linkage-refresh'

/** 这台设备是否真的能写云端设置：绑定了一体机授权码（role=terminal）且带着设备令牌 */
export function cloudSettingsDevice(): boolean {
  try {
    return settingsCloudSyncEnabled.value && Boolean(localStorage.getItem(DEVICE_TOKEN_STORAGE_KEY))
  } catch {
    return false
  }
}

/** 联动设置的读法：云端设置打底，本机设备（本地模式 / 手机 / 未绑定）用本机值覆盖 */
export function mergeExamLinkageSettings(remote: Record<string, unknown> | null | undefined): Record<string, unknown> {
  const base = { ...(remote ?? {}) }
  if (cloudSettingsDevice()) return base
  const local: Record<string, unknown> = {}
  for (const key of [
    EXAM_AUTO_OPEN_KEY,
    EXAM_AUTO_OPEN_LEAD_KEY,
    EXAM_AUTO_OPEN_TARGET_KEY,
    EXAM_HIDE_HITOKOTO_KEY,
    EXAM_BOARD_VOLUME_ENABLED_KEY,
    EXAM_BOARD_VOLUME_PERCENT_KEY,
  ]) {
    if (localSettings.value[key] !== undefined) local[key] = localSettings.value[key]
  }
  return { ...base, ...local }
}

/**
 * 保存一项联动设置：本机先落盘（离线 / 本地模式也能记住），
 * 只有真正的一体机才继续写云端，云端失败也不丢本机值。
 */
export async function saveExamLinkageSetting(key: string, value: unknown): Promise<void> {
  writeLocalSetting(key, value)
  if (!cloudSettingsDevice()) return
  try {
    await saveSettingsPatch({ [key]: value })
  } catch {
    // 云端暂时不可达时保持本机值，下次修改会再试
  }
}

const SESSION_REFRESH_MS = 5 * 60 * 1000
const TICK_MS = 10 * 1000

export interface ExamSession {
  examId: string
  examTitle: string
  exam: ExamItem
  subjectId: string
  subjectName: string
  start: Date
  end: Date
}

interface ExamLinkageState {
  /** 当前是否处于某场考试中（用于隐藏一言等） */
  examInProgress: boolean
  currentSubject: string
  currentExamTitle: string
  /** 考试看板覆盖层当前是否打开（手动或自动打开都算） */
  boardOpen: boolean
  /** 当前班级设置（云端 + 本机覆盖），由监视器与设置卡共同维护 */
  settings: Record<string, unknown>
}

export const examLinkage = reactive<ExamLinkageState>({
  examInProgress: false,
  currentSubject: '',
  currentExamTitle: '',
  boardOpen: false,
  settings: {},
})

export function autoOpenEnabled(settings = examLinkage.settings): boolean {
  return boolSetting(settings, EXAM_AUTO_OPEN_KEY, false)
}

export function autoOpenTarget(settings = examLinkage.settings): ExamAutoOpenTarget {
  const raw = settings?.[EXAM_AUTO_OPEN_TARGET_KEY]
  return raw === 'examschedule' || raw === 'ea2' || raw === 'board' ? raw : EXAM_AUTO_OPEN_TARGET_DEFAULT
}

export function autoOpenLeadMinutes(settings = examLinkage.settings): number {
  const raw = numberSetting(settings, EXAM_AUTO_OPEN_LEAD_KEY, EXAM_LEAD_DEFAULT)
  if (!Number.isFinite(raw)) return EXAM_LEAD_DEFAULT
  return Math.min(EXAM_LEAD_MAX, Math.max(EXAM_LEAD_MIN, Math.round(raw)))
}

export function hideHitokotoDuringExam(settings = examLinkage.settings): boolean {
  return boolSetting(settings, EXAM_HIDE_HITOKOTO_KEY, false)
}

/** 进入考试看板时是否自动调整系统音量（默认开启） */
export function boardVolumeEnabled(settings = examLinkage.settings): boolean {
  return boolSetting(settings, EXAM_BOARD_VOLUME_ENABLED_KEY, true)
}

/** 进入考试看板时的系统音量百分比（0–100，默认 50） */
export function boardVolumePercent(settings = examLinkage.settings): number {
  const raw = numberSetting(settings, EXAM_BOARD_VOLUME_PERCENT_KEY, EXAM_BOARD_VOLUME_DEFAULT)
  if (!Number.isFinite(raw)) return EXAM_BOARD_VOLUME_DEFAULT
  return Math.min(100, Math.max(0, Math.round(raw)))
}

/** 考试期间是否应隐藏首页一言卡片（设置未开或不在考试中都不隐藏） */
export function shouldHideHitokoto(settings = examLinkage.settings): boolean {
  return examLinkage.examInProgress && hideHitokotoDuringExam(settings)
}

export function markExamBoardOpen(): void {
  examLinkage.boardOpen = true
}

export function markExamBoardClosed(): void {
  examLinkage.boardOpen = false
}

/** 设置被后台/其他设备改掉后立刻写入联动状态（不等 5 分钟轮询） */
export function applyExamLinkageSettings(settings: Record<string, unknown>): void {
  examLinkage.settings = settings
}

let tickNow: (() => void) | null = null

/** 立刻按最新设置判定一次「是否考试中 / 是否该自动打开」，供 settings 广播后调用 */
export function requestExamLinkageTick(): void {
  tickNow?.()
}

/** 把考试列表展开成「每科目一场」的时间段，已结束的丢弃 */
export function collectExamSessions(items: ExamItem[], now = new Date()): ExamSession[] {
  const sessions: ExamSession[] = []
  for (const exam of items) {
    if (exam.status === 'finished') continue
    for (const subject of exam.subjects ?? []) {
      const start = new Date(subject.startAt)
      const end = new Date(subject.endAt)
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) continue
      if (end.getTime() <= now.getTime()) continue
      sessions.push({
        examId: exam.id,
        examTitle: exam.title,
        exam,
        subjectId: subject.subjectId,
        subjectName: subject.name || subject.subjectId,
        start,
        end,
      })
    }
  }
  return sessions.sort((a, b) => a.start.getTime() - b.start.getTime())
}

/** 当前正在进行的考试（start ≤ now < end） */
export function findSessionInProgress(sessions: ExamSession[], now = new Date()): ExamSession | null {
  const t = now.getTime()
  return sessions.find((item) => item.start.getTime() <= t && t < item.end.getTime()) ?? null
}

/**
 * 处于「开考前提前量窗口」的下一场考试（start − lead ≤ now < start）。
 * 若下一场考试已开始，则不算。
 */
export function findSessionToRemind(
  sessions: ExamSession[],
  leadMinutes: number,
  now = new Date(),
): ExamSession | null {
  const t = now.getTime()
  for (const item of sessions) {
    const startMs = item.start.getTime()
    if (startMs <= t) continue
    const windowStart = startMs - leadMinutes * 60 * 1000
    if (t >= windowStart) return item
    return null
  }
  return null
}

function sessionKey(item: ExamSession): string {
  return item.examId + '|' + item.subjectId + '|' + item.start.toISOString()
}

export interface ExamLinkageMonitorOptions {
  /** 到点后由宿主组件真正打开覆盖层 */
  onAutoOpen: (session: ExamSession) => void
  /** 加载班级设置（宿主组件注入，带本机覆盖） */
  loadSettings?: () => Promise<Record<string, unknown>>
}

let monitorStarted = false

/**
 * 启动考试时间轴监视（整页只有一个实例，由 ExamBoardHost 挂载时调用）。
 * 每 10 秒判断一次当前该做什么：刷新「是否考试中」，并在命中提前量窗口时通知宿主打开看板。
 */
export function startExamLinkageMonitor(options: ExamLinkageMonitorOptions): void {
  if (monitorStarted) return
  monitorStarted = true

  let sessions: ExamSession[] = []
  let sessionsLoadedAt = 0
  let sessionsLoading: Promise<void> | null = null
  /** 已经自动打开过的场次，避免退出看板后又被重新拉起 */
  const triggered = new Set<string>()

  const loadSessions = (): Promise<void> => {
    if (sessionsLoading) return sessionsLoading
    sessionsLoading = getData<{ items: ExamItem[] }>('/board/exams')
      .then((result) => {
        sessions = collectExamSessions(result.items ?? [])
        sessionsLoadedAt = Date.now()
      })
      .catch((err) => {
        // 离线/本地模式取不到考试时静默降级：不提醒，也不影响看板本身
        console.debug('[exam-linkage] 加载考试安排失败：', err)
      })
      .finally(() => {
        sessionsLoading = null
      })
    return sessionsLoading
  }

  const loadSettings = async (): Promise<Record<string, unknown>> => {
    if (options.loadSettings) {
      try {
        const settings = await options.loadSettings()
        examLinkage.settings = settings
        return settings
      } catch (err) {
        console.debug('[exam-linkage] 加载设置失败：', err)
      }
    }
    return examLinkage.settings
  }

  const tick = (): void => {
    const now = new Date()
    const inProgress = findSessionInProgress(sessions, now)
    examLinkage.examInProgress = inProgress !== null
    examLinkage.currentSubject = inProgress?.subjectName ?? ''
    examLinkage.currentExamTitle = inProgress?.examTitle ?? ''
    if (Date.now() - sessionsLoadedAt > SESSION_REFRESH_MS) void loadSessions()
    if (examLinkage.boardOpen) return
    if (!autoOpenEnabled()) return
    if (inProgress) return
    const target = findSessionToRemind(sessions, autoOpenLeadMinutes(), now)
    if (!target) return
    const key = sessionKey(target)
    if (triggered.has(key)) return
    triggered.add(key)
    options.onAutoOpen(target)
  }

  const onRefresh = (): void => {
    void loadSessions().then(() => tick())
  }
  tickNow = tick
  window.addEventListener(EXAM_LINKAGE_REFRESH_EVENT, onRefresh)
  void loadSessions()
  void loadSettings()
  window.setInterval(tick, TICK_MS)
  // 息屏/切回前台后立刻校一次，避免整点开考前的最后一分钟被节流
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return
    void loadSessions()
    tick()
  })
  window.setInterval(() => {
    void loadSettings()
    void loadSessions()
  }, SESSION_REFRESH_MS)
  window.setTimeout(tick, 2000)
}
