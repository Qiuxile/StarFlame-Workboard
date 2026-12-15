/**
 * 星焰考试看板（eb.yanhuoyiyou.cn）的打开链接。
 *
 * 作业板这边有两处会打开它：
 * - 考试配置页里手动点「打开星焰考试看板」；
 * - 「星焰考试看板联动」到点自动打开（开考前 N 分钟）。
 *
 * 两处要带的东西完全一致：考试配置（cfg）、课铃偏移（off / aon / aoff）、
 * 以及偏移起算日（base）。起算日之所以固定为今天，是因为作业板上的偏移值
 * 已经是服务端按天累加后的当前值，考试看板会从起算日再按天累加；
 * 固定今天才能保证打开当天两边一致，之后两边各自按天累加。
 */
import type { ExamItem } from '@starflame/shared'
import { readBellAutoOffsetConfig, readBellOffsetConfig } from './bellOffset'

export const EXAM_BOARD_ORIGIN = 'https://eb.yanhuoyiyou.cn'
export const EXAM_BOARD_URL = EXAM_BOARD_ORIGIN + '/'

/** 考试看板里「退出看板」：作业板收到后关闭覆盖层 */
export const MSG_BOARD_EXIT = 'starflame-exam-board:exit'
/** 考试看板里「重新进入」：作业板收到后重新显示并全屏 */
export const MSG_BOARD_REENTER = 'starflame-exam-board:reenter'

/** 与 .json / .ea2 / 公开接口一致的存储格式 */
export interface ExamBoardConfig {
  examName: string
  message: string
  room: string
  examInfos: Array<{ name: string; start: string; end: string; alertTime: number }>
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

/** 原项目展示格式 YYYY/MM/DD HH:mm */
export function formatBoardTime(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return (
    date.getFullYear() + '/' + pad(date.getMonth() + 1) + '/' + pad(date.getDate()) +
    ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
  )
}

/** 当天日期 YYYY-MM-DD（本地时区） */
export function todayString(now = new Date()): string {
  return now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate())
}

export function encodeBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** 把一条考试（含全部科目）转成考试看板认识的配置对象 */
export function examItemToBoardConfig(exam: ExamItem): ExamBoardConfig {
  return {
    examName: exam.title,
    message: exam.note ?? '',
    room: '',
    examInfos: (exam.subjects ?? []).map((item) => ({
      name: item.name ?? item.subjectId,
      start: formatBoardTime(item.startAt),
      end: formatBoardTime(item.endAt),
      alertTime: 15,
    })),
  }
}

/**
 * 拼出考试看板的完整地址：配置 + 课铃偏移 + 自动偏移 + 起算日。
 * settings 传当前班级设置（云端 + 本机覆盖），保证与看板显示的一致。
 */
export function buildExamBoardUrl(
  config: ExamBoardConfig,
  settings: Record<string, unknown>,
  now = new Date(),
): string {
  const params = new URLSearchParams()
  params.set('cfg', encodeBase64Url(JSON.stringify(config)))
  params.set('base', todayString(now))
  const offset = readBellOffsetConfig(settings)
  const auto = readBellAutoOffsetConfig(settings)
  params.set('off', String(offset.seconds))
  params.set('aon', auto.enabled ? '1' : '0')
  params.set('aoff', String(auto.step))
  return EXAM_BOARD_URL + '?' + params.toString() + '#/screen'
}
