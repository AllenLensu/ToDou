import type { ParentCompletionStrategy, Task, TaskStatus } from '../taskModel'
import type { ReminderSettings, TaskReminderSettings } from '../../reminders/reminderModel'
import { DEFAULT_REMINDER_SETTINGS } from '../../reminders/reminderSettings'

export type Draft = {
  title: string
  notes: string
  priority: Task['priority']
  status: TaskStatus
  planDay: string
  dueAt: string
  remindAt: string
  parentTaskId: string
  recurrenceRule: string
  recurrenceSeriesId: string
  completionStrategy: ParentCompletionStrategy | ''
  tagIds: string[]
  reminderSettings: TaskReminderSettings
}

/** 每次返回独立草稿与提醒设置副本，避免新建时直接修改全局默认设置。 */
export function emptyDraft(reminderDefaults: ReminderSettings = DEFAULT_REMINDER_SETTINGS): Draft {
  return {
    title: '',
    notes: '',
    priority: 'none',
    status: 'todo',
    planDay: '',
    dueAt: '',
    remindAt: '',
    parentTaskId: '',
    recurrenceRule: '',
    recurrenceSeriesId: '',
    completionStrategy: '',
    tagIds: [],
    reminderSettings: { ...reminderDefaults, followUpMinutes: null },
  }
}
