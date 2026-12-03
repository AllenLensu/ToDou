

/** How the local reminder is delivered when a task reaches its reminder time. */
export const REMINDER_MODES = ['notification', 'none'] as const

export type ReminderMode = (typeof REMINDER_MODES)[number]

/** Notification strength. Alarm mode keeps the notification visible until dismissed where supported. */
export const REMINDER_STRENGTHS = ['normal', 'alarm'] as const

export type ReminderStrength = (typeof REMINDER_STRENGTHS)[number]

export interface ReminderSettings {
  mode: ReminderMode
  followUpMinutes: number
  strength: ReminderStrength
  quietHoursEnabled: boolean
  quietStart: string
  quietEnd: string
  notifyAfterQuietHours: boolean
}

export type TaskReminderSettings = Omit<ReminderSettings, 'followUpMinutes'> & { followUpMinutes: number | null }

export interface ReminderRuntimeState {
  snoozedUntil: number | null
  lastNotifiedAt: number | null
  /** A consumed quiet window; separate from actual deliveries and manual snoozes. */
  quietConsumed?: {
    windowStart: number
    windowEnd: number
    remindAt: string
    settingsKey: string
  }
}

export type ReminderRuntimeStateMap = Record<string, ReminderRuntimeState>
