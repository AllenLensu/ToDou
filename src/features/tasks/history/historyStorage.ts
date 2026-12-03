import { t } from '../../../shared/i18n'
import { rowsFor } from '../../../shared/database/database'
import type { createStoreHelpers } from '../../../shared/database/helpers'
import { isHistoryTextField } from './historyModel'
import { type Task } from '../taskModel'
import { type TaskStore } from '../../../shared/database/types'
import { bindForTask, taskUpdateAssignments } from '../taskRows'
import { historyFromRow, snapshotFromJson } from './historyRows'
import { nowIso, textValue } from '../../../shared/database/transform'
import type { createReminderStorage } from '../../reminders/reminderStorage'

interface HistoryStorageOptions {
  helpers: Pick<ReturnType<typeof createStoreHelpers>, 'db' | 'getById' | 'recordHistory' | 'setTags' | 'validateParent'>
  withTransaction: <T>(work: () => T) => T
  clearChangedReminderCycle: ReturnType<typeof createReminderStorage>['clearChangedReminderCycle']
  applyCompletionStrategy: (task: Task) => void
}

export function createHistoryStorage({
  helpers,
  withTransaction,
  clearChangedReminderCycle,
  applyCompletionStrategy,
}: HistoryStorageOptions): Pick<TaskStore, 'listHistory' | 'restoreHistory'> {
  const { db: storeDb, getById, recordHistory, setTags, validateParent } = helpers
  return {
    async listHistory(taskId) {
      return rowsFor(
        storeDb,
        `SELECT id, task_id, operation, snapshot_json, created_at
           FROM task_history WHERE task_id = $taskId ORDER BY created_at DESC`,
        { '$taskId': taskId },
      ).map(historyFromRow)
    },

    async restoreHistory(taskId, historyId, field) {
      const history = rowsFor(
        storeDb,
        'SELECT snapshot_json FROM task_history WHERE id = $id AND task_id = $taskId',
        { '$id': historyId, '$taskId': taskId },
      )[0]
      const raw = textValue(history?.snapshot_json)
      if (!raw) throw new Error(t('历史记录没有可恢复内容'))
      const snapshot = snapshotFromJson(raw)
      const current = getById(taskId)
      const restoredAt = nowIso()
      if (field !== undefined) {
        if (!isHistoryTextField(field) || (snapshot.id && snapshot.id !== taskId)) throw new Error(t('历史记录没有可恢复内容'))
        if (current.deletedAt) throw new Error(t('任务已删除，无法取回字段。'))
        const value = snapshot[field]
        if (value !== null && typeof value !== 'string') throw new Error(t('历史记录内容损坏'))
        if (field === 'title' && !value?.trim()) throw new Error(t('任务标题不能为空'))
        if (value === current[field]) return current
        recordHistory(current, 'updated')
        storeDb.exec({
          sql: `UPDATE tasks SET ${field} = $value, updated_at = $updatedAt WHERE id = $id`,
          bind: { '$value': value, '$updatedAt': restoredAt, '$id': taskId },
        })
        return getById(taskId)
      }
      withTransaction(() => {
        validateParent(taskId, snapshot.parentTaskId)
        recordHistory(current, 'history_restored')
        storeDb.exec({
          sql: `UPDATE tasks SET ${taskUpdateAssignments}, deleted_at = $deletedAt WHERE id = $id`,
          bind: { '$id': taskId, ...bindForTask(snapshot), '$updatedAt': restoredAt, '$deletedAt': snapshot.deletedAt },
        })
        setTags(taskId, snapshot.tagIds)
        clearChangedReminderCycle('task', taskId, current.remindAt, snapshot.remindAt)
        if (snapshot.status === 'completed' && current.status !== 'completed') applyCompletionStrategy({ ...snapshot, updatedAt: restoredAt })
      })
      return getById(taskId)
    },
  }
}
