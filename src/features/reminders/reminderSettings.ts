import type { SqlValue } from '@sqlite.org/sqlite-wasm'
import {
  REMINDER_MODES,
  REMINDER_STRENGTHS,
  type ReminderSettings,
  type TaskReminderSettings,
  type ReminderRuntimeStateMap,
  type ReminderRuntimeState,
} from './reminderModel'
import { textValue } from '../../shared/database/transform'

export const DEFAULT_REMINDER_SETTINGS: ReminderSettings = {
  mode: 'notification',
  followUpMinutes: 60,
  strength: 'normal',
  quietHoursEnabled: true,
  quietStart: '22:00',
  quietEnd: '08:00',
  notifyAfterQuietHours: true,
}

export const normalizeReminderSettings = (input: Partial<ReminderSettings> = {}): ReminderSettings => {
  const followUpMinutes = Number(input.followUpMinutes)
  const validClock = (value: unknown, fallback: string) =>
    typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : fallback
  return {
    mode: input.mode && REMINDER_MODES.includes(input.mode) ? input.mode : DEFAULT_REMINDER_SETTINGS.mode,
    followUpMinutes: Number.isFinite(followUpMinutes) ? Math.min(24 * 60, Math.max(5, Math.round(followUpMinutes))) : DEFAULT_REMINDER_SETTINGS.followUpMinutes,
    strength: input.strength && REMINDER_STRENGTHS.includes(input.strength) ? input.strength : DEFAULT_REMINDER_SETTINGS.strength,
    quietHoursEnabled: typeof input.quietHoursEnabled === 'boolean' ? input.quietHoursEnabled : DEFAULT_REMINDER_SETTINGS.quietHoursEnabled,
    quietStart: validClock(input.quietStart, DEFAULT_REMINDER_SETTINGS.quietStart),
    quietEnd: validClock(input.quietEnd, DEFAULT_REMINDER_SETTINGS.quietEnd),
    notifyAfterQuietHours: typeof input.notifyAfterQuietHours === 'boolean' ? input.notifyAfterQuietHours : DEFAULT_REMINDER_SETTINGS.notifyAfterQuietHours,
  }
}

/** 任务显式 null 继续继承间隔；旧数字保持其显式配置。 */
export const normalizeTaskReminderSettings = (input: Partial<TaskReminderSettings> = {}): TaskReminderSettings => ({
  ...normalizeReminderSettings({ ...input, followUpMinutes: input.followUpMinutes ?? undefined }),
  followUpMinutes: input.followUpMinutes == null ? null : normalizeReminderSettings({ followUpMinutes: input.followUpMinutes }).followUpMinutes,
})

export const followUpMinutesValue = (value: SqlValue | undefined): number | null =>
  typeof value === 'number' && Number.isInteger(value) && value >= 5 && value <= 1440 ? value : null

/** 无法读取任务专属提醒设置时返回 null，由调用方沿用全局默认设置。 */
export const reminderSettingsValue = (value: SqlValue | undefined): TaskReminderSettings | null => {
  const raw = textValue(value)
  if (!raw) return null
  try {
    return normalizeTaskReminderSettings(JSON.parse(raw) as Partial<TaskReminderSettings>)
  } catch {
    return null
  }
}

/** 旧提醒运行态可缺少静默时段标记；无效标记不保留，仍可保留有效的推迟／通知时间。 */
export const normalizeReminderRuntimeState = (input: unknown): ReminderRuntimeStateMap => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {}
  const positiveTime = (value: unknown) => Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : null
  return Object.fromEntries(Object.entries(input).flatMap(([key, raw]) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return []
    const value = raw as Record<string, unknown>
    const state: ReminderRuntimeState = { snoozedUntil: positiveTime(value.snoozedUntil), lastNotifiedAt: positiveTime(value.lastNotifiedAt) }
    const marker = value.quietConsumed as Partial<NonNullable<ReminderRuntimeState['quietConsumed']>> | undefined
    if (marker && typeof marker === 'object'
      && typeof marker.windowStart === 'number' && Number.isSafeInteger(marker.windowStart) && marker.windowStart > 0
      && typeof marker.windowEnd === 'number' && Number.isSafeInteger(marker.windowEnd) && marker.windowEnd > marker.windowStart
      && typeof marker.remindAt === 'string' && Number.isFinite(Date.parse(marker.remindAt))
      && typeof marker.settingsKey === 'string' && marker.settingsKey.length > 0) {
      state.quietConsumed = { windowStart: marker.windowStart, windowEnd: marker.windowEnd, remindAt: marker.remindAt, settingsKey: marker.settingsKey }
    }
    return state.snoozedUntil || state.lastNotifiedAt || state.quietConsumed ? [[key, state]] : []
  }))
}
