import { t } from '../../shared/i18n'
import { optionalDateInput, repairLegacyCalendarDay } from '../../shared/time/persistedDate'
import { optionalPlanDay } from '../../shared/time/planDay'
import type { Database } from '@sqlite.org/sqlite-wasm'
import {
  PARENT_COMPLETION_STRATEGIES,
  TASK_PRIORITIES,
  TASK_STATUSES,
  type Task,
  type TaskInput,
} from './taskModel'
import { type SqlRow } from '../../shared/database/types'
import { enumReader, textValue } from '../../shared/database/transform'
import { normalizeTaskReminderSettings, reminderSettingsValue } from '../reminders/reminderSettings'

// 普通行读取对未知枚举使用兼容默认值，不等同于允许新输入写入这些未知值。
export const priorityValue = enumReader(TASK_PRIORITIES, 'none')
export const statusValue = enumReader(TASK_STATUSES, 'todo')
export const strategyValue = enumReader(PARENT_COMPLETION_STRATEGIES, null)

export const taskFromRow = (row: SqlRow, tagIds: string[] = []): Task => ({
  id: textValue(row.id) ?? '',
  title: textValue(row.title) ?? '',
  notes: textValue(row.notes),
  url: textValue(row.url),
  priority: priorityValue(row.priority),
  status: statusValue(row.status),
  planDay: textValue(row.plan_day),
  dueAt: repairLegacyCalendarDay(textValue(row.due_at)),
  remindAt: repairLegacyCalendarDay(textValue(row.remind_at)),
  categoryId: textValue(row.category_id),
  tagIds,
  parentTaskId: textValue(row.parent_task_id),
  recurrenceRule: textValue(row.recurrence_rule),
  recurrenceSeriesId: textValue(row.recurrence_series_id),
  occurrenceAt: repairLegacyCalendarDay(textValue(row.occurrence_at)),
  completionStrategy: strategyValue(row.completion_strategy),
  reminderSettings: reminderSettingsValue(row.reminder_settings),
  createdAt: repairLegacyCalendarDay(textValue(row.created_at)) ?? '',
  updatedAt: repairLegacyCalendarDay(textValue(row.updated_at)) ?? '',
  deletedAt: repairLegacyCalendarDay(textValue(row.deleted_at)),
})

// 写入入口拒绝空标题及未知状态／优先级／完成策略，同时规范空值与标签；
// 这不是完整导入校验，引用关系由存储用例检查，备份结构与日期等由导入层检查。
export const normalizeTaskInput = (input: Partial<TaskInput> & { title?: string }): Required<TaskInput> => {
  const title = input.title?.trim() ?? ''
  if (!title) throw new Error(t('任务标题不能为空'))

  const status = input.status ?? 'todo'
  if (!TASK_STATUSES.includes(status)) throw new Error(t('未知任务状态: {0}', status))
  const priority = input.priority ?? 'none'
  if (!TASK_PRIORITIES.includes(priority)) throw new Error(t('未知任务优先级: {0}', priority))
  const completionStrategy = input.completionStrategy ?? null
  if (completionStrategy !== null && !PARENT_COMPLETION_STRATEGIES.includes(completionStrategy)) {
    throw new Error(t('未知父任务完成策略: {0}', completionStrategy))
  }

  return {
    title,
    notes: input.notes?.trim() || null,
    url: input.url?.trim() || null,
    priority,
    status,
    planDay: optionalPlanDay(input.planDay),
    dueAt: optionalDateInput(input.dueAt),
    remindAt: optionalDateInput(input.remindAt),
    categoryId: input.categoryId || null,
    tagIds: [...new Set((input.tagIds ?? []).map((id) => id.trim()).filter(Boolean))],
    parentTaskId: input.parentTaskId || null,
    recurrenceRule: input.recurrenceRule?.trim() ? input.recurrenceRule : null,
    recurrenceSeriesId: input.recurrenceSeriesId || null,
    occurrenceAt: optionalDateInput(input.occurrenceAt),
    completionStrategy,
    reminderSettings: input.reminderSettings ? normalizeTaskReminderSettings(input.reminderSettings) : null,
  }
}

// 普通编辑、恢复和同步共用的列。创建时间与删除标记由各写入入口单独决定。
const taskFields = [
  'title', 'notes', 'url', 'priority', 'status', 'planDay', 'dueAt', 'remindAt', 'categoryId', 'parentTaskId',
  'recurrenceRule', 'recurrenceSeriesId', 'occurrenceAt', 'completionStrategy', 'reminderSettings', 'updatedAt',
] as const satisfies readonly (keyof Task)[]
const taskColumns = taskFields.map(field => field.replace(/[A-Z]/g, letter => '_' + letter.toLowerCase())).join(', ')
const taskParameters = taskFields.map(field => '$' + field).join(', ')
export const taskUpdateAssignments = `(${taskColumns}) = (${taskParameters})`
export const insertTaskSql = `INSERT INTO tasks (id, created_at, deleted_at, ${taskColumns})
  VALUES ($id, $createdAt, $deletedAt, ${taskParameters})`

// Shared scalar bindings. Sync preserves its historical dates and normalizes incoming reminder settings.
export const scalarTaskBindings = (task: TaskInput) => ({
  '$title': task.title, '$notes': task.notes, '$url': task.url,
  '$priority': task.priority, '$status': task.status, '$planDay': task.planDay ?? null, '$categoryId': task.categoryId,
  '$parentTaskId': task.parentTaskId ?? null, '$recurrenceRule': task.recurrenceRule ?? null,
  '$recurrenceSeriesId': task.recurrenceSeriesId ?? null, '$completionStrategy': task.completionStrategy ?? null,
})

export const bindForTask = (task: TaskInput) => ({
  ...scalarTaskBindings(task),
  '$dueAt': optionalDateInput(task.dueAt),
  '$remindAt': optionalDateInput(task.remindAt),
  '$occurrenceAt': optionalDateInput(task.occurrenceAt),
  '$reminderSettings': task.reminderSettings ? JSON.stringify(task.reminderSettings) : null,
})

export function insertTaskRow(db: Database, task: Task) {
  db.exec({
    sql: insertTaskSql,
    bind: { ...bindForTask(task), '$id': task.id, '$createdAt': task.createdAt, '$updatedAt': task.updatedAt, '$deletedAt': task.deletedAt },
  })
}
