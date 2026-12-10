import type { TaskReminderSettings } from '../reminders/reminderModel'

export const TASK_STATUSES = [
  'todo',
  'in_progress',
  'waiting',
  'paused',
  'completed',
  'cancelled',
] as const

export type TaskStatus = (typeof TASK_STATUSES)[number]

export const TASK_PRIORITIES = ['none', 'low', 'medium', 'high'] as const

export type TaskPriority = (typeof TASK_PRIORITIES)[number]

/** Behaviour when a parent task is completed while child items remain open. */
export const PARENT_COMPLETION_STRATEGIES = [
  'require_children',
  'complete_parent_only',
  'complete_all_children',
] as const

export type ParentCompletionStrategy = (typeof PARENT_COMPLETION_STRATEGIES)[number]

export interface Task {
  id: string
  title: string
  notes: string | null
  url: string | null
  priority: TaskPriority
  status: TaskStatus
  planDay: string | null
  dueAt: string | null
  remindAt: string | null
  categoryId: string | null
  tagIds: string[]
  parentTaskId: string | null
  recurrenceRule: string | null
  recurrenceSeriesId: string | null
  occurrenceAt: string | null
  /** null 表示继承分类，再继承全局完成策略；并非显式选择“只完成父任务”。 */
  completionStrategy: ParentCompletionStrategy | null
  /** null 使用已保存的默认提醒配置；检查项沿用所属任务的有效配置，不另存一套。 */
  reminderSettings: TaskReminderSettings | null
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

export type TaskInput = Pick<
  Task,
  | 'title' | 'notes' | 'url' | 'priority' | 'status' | 'dueAt' | 'remindAt' | 'categoryId' | 'tagIds'
> & Partial<Pick<
  Task,
  'planDay' | 'parentTaskId' | 'recurrenceRule' | 'recurrenceSeriesId' | 'occurrenceAt' | 'completionStrategy' | 'reminderSettings'
>>
