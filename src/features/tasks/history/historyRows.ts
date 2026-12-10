import { t } from '../../../shared/i18n'
import { projectHistoryDates } from '../../../shared/time/persistedDate'
import { isPlanDay, optionalPlanDay } from '../../../shared/time/planDay'
import type { HistoryOperation, TaskHistoryEntry, TaskSnapshot } from './historyModel'
import type { Task } from '../taskModel'
import type { SqlRow } from '../../../shared/database/types'
import { textValue } from '../../../shared/database/transform'
import { normalizeTaskReminderSettings } from '../../reminders/reminderSettings'

export const snapshotOf = (task: Task): TaskSnapshot => ({ ...task, planDay: task.planDay ?? null, tagIds: [...task.tagIds] })

export function serializeHistorySnapshot(snapshot: TaskSnapshot | null) {
  return snapshot && JSON.stringify({ ...snapshot, planDay: optionalPlanDay(snapshot.planDay) })
}

// 历史快照只补缺省字段；JSON 解析失败会抛错，但这里不逐字段严格校验内容。
export const snapshotFromJson = (raw: string): TaskSnapshot => {
  let parsed: Partial<TaskSnapshot>
  try { parsed = projectHistoryDates(JSON.parse(raw) as Partial<TaskSnapshot>) } catch { throw new Error(t('历史记录内容损坏')) }
  if (parsed.planDay != null && !isPlanDay(parsed.planDay)) throw new Error(t('历史记录内容损坏'))
  return {
    ...parsed,
    id: parsed.id ?? '', title: parsed.title ?? '', notes: parsed.notes ?? null, url: parsed.url ?? null,
    priority: parsed.priority ?? 'none', status: parsed.status ?? 'todo', planDay: parsed.planDay ?? null, dueAt: parsed.dueAt ?? null,
    remindAt: parsed.remindAt ?? null, categoryId: parsed.categoryId ?? null,
    tagIds: Array.isArray(parsed.tagIds) ? parsed.tagIds : [], parentTaskId: parsed.parentTaskId ?? null,
    recurrenceRule: parsed.recurrenceRule ?? null, recurrenceSeriesId: parsed.recurrenceSeriesId ?? null,
    occurrenceAt: parsed.occurrenceAt ?? null, completionStrategy: parsed.completionStrategy ?? null,
    reminderSettings: parsed.reminderSettings ? normalizeTaskReminderSettings(parsed.reminderSettings) : null,
    createdAt: parsed.createdAt ?? '', updatedAt: parsed.updatedAt ?? '', deletedAt: parsed.deletedAt ?? null,
  } as TaskSnapshot
}

export const historyWithSnapshot = (row: SqlRow, snapshot: TaskSnapshot | null): TaskHistoryEntry => ({
  id: textValue(row.id) ?? '', taskId: textValue(row.task_id) ?? '',
  operation: (textValue(row.operation) ?? 'updated') as HistoryOperation,
  snapshot, createdAt: textValue(row.created_at) ?? '',
})

// 列表与同步快照共用同一转换：快照缺失或损坏时保留历史行，内容记为空。
export const historyFromRow = (row: SqlRow): TaskHistoryEntry => {
  const raw = textValue(row.snapshot_json)
  let snapshot: TaskSnapshot | null = null
  if (raw) {
    try { snapshot = snapshotFromJson(raw) } catch { snapshot = null }
  }
  return historyWithSnapshot(row, snapshot)
}
