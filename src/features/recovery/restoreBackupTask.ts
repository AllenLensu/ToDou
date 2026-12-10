import { newId, nowIso } from '../../shared/database/transform'
import type { createStoreHelpers } from '../../shared/database/helpers'
import { t } from '../../shared/i18n'
import { checklistInsertTarget, checklistValues } from '../checklists/checklistRows'
import { normalizeTaskReminderSettings } from '../reminders/reminderSettings'
import type { SyncSnapshot } from '../sync/syncSnapshot'
import type { Task } from '../tasks/taskModel'
import { insertTaskRow } from '../tasks/taskRows'

/** 从已校验的快照复制。TaskStore 在同一写事务中记录这些新行的字段同步变更。 */
export async function restoreBackupTask(
  helpers: ReturnType<typeof createStoreHelpers>, snapshot: SyncSnapshot, taskId: string,
): Promise<Task> {
  const source = snapshot.tasks.find(task => task.id === taskId)
  if (!source) throw new Error(t('任务不存在'))
  const visibleTags = new Set((await helpers.listTags()).map(tag => tag.id))
  const timestamp = nowIso()
  const copy: Task = {
    id: newId(), title: source.title, notes: source.notes, url: source.url,
    priority: source.priority, status: source.status, planDay: source.planDay, dueAt: source.dueAt,
    categoryId: null, tagIds: source.tagIds.filter(id => visibleTags.has(id)),
    completionStrategy: source.completionStrategy, parentTaskId: null,
    recurrenceRule: null, recurrenceSeriesId: null, occurrenceAt: null,
    remindAt: null, reminderSettings: normalizeTaskReminderSettings({ mode: 'none' }),
    createdAt: timestamp, updatedAt: timestamp, deletedAt: null,
  }
  await insertTaskRow(helpers.db, copy)
  await helpers.setTags(copy.id, copy.tagIds)
  await helpers.recordHistory(copy, 'created')
  for (const item of snapshot.checklistItems) {
    if (item.taskId !== taskId || item.deletedAt !== null) continue
    const values = checklistValues({
      id: newId(), taskId: copy.id, title: item.title, notes: item.notes, completed: item.completed,
      remindAt: null, recurrenceRule: null, recurrenceMode: 'independent',
      createdAt: timestamp, updatedAt: timestamp, deletedAt: null,
    })
    await helpers.db.exec({ sql: `INSERT INTO ${checklistInsertTarget}`, bind: values })
  }
  return copy
}
