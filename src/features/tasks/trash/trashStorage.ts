import { t } from '../../../shared/i18n'
import { readRecurrence } from '../recurrence/recurrence'
import type { createStoreHelpers } from '../../../shared/database/helpers'
import type { createFieldSyncStorage } from '../../sync/fieldSyncStore'
import { completionPurgeValue, taskPurgeKey } from '../../sync/taskPurge'
import type { TaskStore } from '../../../shared/database/types'
import { nowIso } from '../../../shared/database/transform'

export function createTrashStorage(
  helpers: Pick<ReturnType<typeof createStoreHelpers>, 'db' | 'getById' | 'recordHistory'>,
  withTransaction: <T>(work: () => T) => T,
  fields: ReturnType<typeof createFieldSyncStorage>,
): Pick<TaskStore, 'deleteTask' | 'permanentlyDeleteTask' | 'restoreTask'> {
  const { db: storeDb, getById, recordHistory } = helpers
  return {
    async deleteTask(id) {
      const current = getById(id)
      const deletedAt = nowIso()
      withTransaction(() => {
        recordHistory(current, 'deleted')
        storeDb.exec({
          sql: 'UPDATE tasks SET deleted_at = $deletedAt, updated_at = $deletedAt WHERE id = $id',
          bind: { '$id': id, '$deletedAt': deletedAt },
        })
      })
    },

    async permanentlyDeleteTask(id) {
      const task = getById(id)
      if (!task.deletedAt) throw new Error(t('只能永久删除回收站中的任务。'))
      const rule = readRecurrence(task.recurrenceRule)
      const value = rule?.mode === 'completion' && rule.basis ? await completionPurgeValue(rule.basis) : 'deleted'
      fields.reconcileTaskPurges({ key: taskPurgeKey(id), value, updatedAt: nowIso() })
    },

    async restoreTask(id) {
      const current = getById(id)
      if (!current.deletedAt) return current
      const restoredAt = nowIso()
      withTransaction(() => {
        recordHistory(current, 'restored')
        storeDb.exec({
          sql: 'UPDATE tasks SET deleted_at = NULL, updated_at = $updatedAt WHERE id = $id',
          bind: { '$id': id, '$updatedAt': restoredAt },
        })
      })
      return { ...current, deletedAt: null, updatedAt: restoredAt }
    },
  }
}
