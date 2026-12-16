/**
 * 朗读通知时临时压低系统音量。
 *
 * 桌面端（Windows）在朗读通知前把系统主音量调到设定值 —— 上课时段 40%、
 * 下课后 70% —— 读完自动恢复成朗读之前的音量，老师和学生不用手动调。
 *
 * - 只在桌面端且主进程提供 volume 能力时生效，网页端整个模块是空操作。
 * - 第一次压低时记下「原音量」，队列里多条通知连着播时只在最后恢复一次。
 * - 原本音量就等于目标值时不做任何改动，避免多写一次系统设置。
 */
import { desktopBridge } from './platform/desktop'

/** 上课时段的朗读音量（百分比） */
export const DUCK_IN_CLASS = 40
/** 非上课时段（课间/放学后）的朗读音量（百分比） */
export const DUCK_AFTER_CLASS = 70

/** 朗读前的原音量；null 表示当前没有压低过 */
let savedVolume: number | null = null
/** 当前已经设成的目标音量，用于避免重复写系统设置 */
let currentTarget: number | null = null
/** 进入考试看板前的系统音量；null 表示当前没有看板在接管音量 */
let boardSavedVolume: number | null = null
/** 考试看板当前的目标音量（看板打开期间重设时更新） */
let boardTarget: number | null = null

function bridgeVolume(): NonNullable<NonNullable<typeof desktopBridge>['volume']> | null {
  return desktopBridge?.volume ?? null
}

/** 当前设备是否支持压低系统音量（桌面端 + 新版主进程） */
export function canDuckSystemVolume(): boolean {
  return Boolean(bridgeVolume())
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)))
}

/** 把系统音量压到指定百分比；不支持或读取失败时静默跳过 */
export async function duckSystemVolume(percent: number): Promise<void> {
  const volume = bridgeVolume()
  if (!volume) return
  const target = clampPercent(percent)
  if (currentTarget === target) return
  try {
    if (savedVolume === null) {
      const original = await volume.get()
      // 读不到原音量就不动它：否则读完没法恢复，比不调更糟
      if (original === null) return
      savedVolume = clampPercent(original)
    }
    if (savedVolume === target) {
      currentTarget = target
      return
    }
    currentTarget = target
    await volume.set(target)
  } catch {
    // 主进程调音量失败：当作没压过，朗读继续
    if (currentTarget === target) currentTarget = null
  }
}

/** 恢复到朗读之前的系统音量；没有压低过时什么都不做 */
export async function restoreSystemVolume(): Promise<void> {
  const volume = bridgeVolume()
  const original = savedVolume
  savedVolume = null
  currentTarget = null
  if (!volume || original === null) return
  try {
    // 看板打开期间朗读结束：回到看板音量，而不是朗读前的音量
    await volume.set(boardSavedVolume !== null && boardTarget !== null ? boardTarget : original)
  } catch {
    // 恢复失败也没别的补救手段，静默忽略
  }
}

/** 进入考试看板：把系统音量调到设定百分比并记住原音量；重复调用不会覆盖已记住的原值 */
export async function applyBoardVolume(percent: number): Promise<void> {
  const volume = bridgeVolume()
  if (!volume) return
  const target = clampPercent(percent)
  try {
    if (boardSavedVolume === null) {
      // 若朗读压低正在进行，朗读记录的原音量才是真正的原音量
      const original = savedVolume !== null ? savedVolume : await volume.get()
      if (original === null) return
      boardSavedVolume = clampPercent(original)
    }
    boardTarget = target
    await volume.set(target)
  } catch {
    // 调音量失败不影响看板打开
  }
}

/** 看板打开期间调整目标音量（不重新记录原音量） */
export async function setBoardVolume(percent: number): Promise<void> {
  const volume = bridgeVolume()
  const target = clampPercent(percent)
  boardTarget = target
  if (!volume || boardSavedVolume === null) return
  try {
    await volume.set(target)
  } catch {
    // 静默忽略
  }
}

/** 退出考试看板：恢复到进入看板前的系统音量 */
export async function restoreBoardVolume(): Promise<void> {
  const volume = bridgeVolume()
  const original = boardSavedVolume
  boardSavedVolume = null
  boardTarget = null
  if (!volume || original === null) return
  try {
    await volume.set(original)
  } catch {
    // 静默忽略
  }
}
