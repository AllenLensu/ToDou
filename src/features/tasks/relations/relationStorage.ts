import { t } from '../../../shared/i18n'
import { rowsFor } from '../../../shared/database/database'
import type { createStoreHelpers } from '../../../shared/database/helpers'
import type { TaskStore } from '../../../shared/database/types'
import { idsForSql, nowIso } from '../../../shared/database/transform'
import { relationFromRow } from './relationRows'

export function createRelationStorage(
  helpers: Pick<ReturnType<typeof createStoreHelpers>, 'db' | 'getById' | 'relationPair'>,
  withTransaction: <T>(work: () => T) => T,
) {
  const { db, getById, relationPair } = helpers
  const normalizeRelationIds = (taskId: string, relatedTaskIds: string[]) => {
    const ids = [...new Set(relatedTaskIds.map(id => id.trim()).filter(id => id && id !== taskId))]
    if (ids.length && db.selectValue(`SELECT 1 FROM json_each(?) AS wanted
        WHERE NOT EXISTS (SELECT 1 FROM tasks WHERE id = wanted.value) LIMIT 1`, [idsForSql(ids)])) {
      throw new Error(t('任务不存在'))
    }
    return ids
  }

  const activeForTask = 'FROM task_relations WHERE (task_id = $id OR related_task_id = $id) AND deleted_at IS NULL'
  const order = 'ORDER BY updated_at ASC, created_at ASC'
  const currentRelationIds = (taskId: string) => db.selectValues(
    `SELECT CASE WHEN task_id = $id THEN related_task_id ELSE task_id END ${activeForTask} ${order}`, { '$id': taskId },
  ).map(String).filter(Boolean)

  // 按 relationPair 的字符顺序写入两端，单条链接与批量保存共用时间戳、墓碑和空保存规则。
  const savePairs = (pairs: string, changedAt: string) => db.exec({
    sql: `INSERT INTO task_relations (task_id, related_task_id, kind, created_at, updated_at)
      SELECT value ->> 0, value ->> 1, 'related', $at, $at FROM json_each($pairs) WHERE true
      ON CONFLICT (task_id, related_task_id) DO UPDATE SET kind = 'related', updated_at = excluded.updated_at,
        deleted_at = NULL WHERE task_relations.deleted_at IS NOT NULL OR task_relations.kind <> 'related'`,
    bind: { '$pairs': pairs, '$at': changedAt },
  })

  const replaceTaskRelationsInTransaction = (taskId: string, relatedTaskIds: string[], changedAt: string) => {
    const pairs = relatedTaskIds.map(id => relationPair(taskId, id))
    db.exec({
      sql: `UPDATE task_relations SET updated_at = $at, deleted_at = $at
        WHERE (task_id = $id OR related_task_id = $id) AND deleted_at IS NULL
          AND rowid NOT IN (SELECT r.rowid FROM json_each($pairs) AS wanted JOIN task_relations AS r
            ON r.task_id = wanted.value ->> 0 AND r.related_task_id = wanted.value ->> 1)`,
      bind: { '$at': changedAt, '$id': taskId, '$pairs': JSON.stringify(pairs) },
    })
    if (pairs.length) savePairs(idsForSql(pairs), changedAt)
  }

  const methods: Pick<TaskStore,
  'listTaskRelations' | 'listTaskRelationChanges' | 'linkTasks' | 'unlinkTasks' | 'setTaskRelations'
  > = {
    async listTaskRelations(taskId) {
      getById(taskId)
      return rowsFor(db, `SELECT * ${activeForTask} ${order}`, { '$id': taskId }).map(row => relationFromRow(row, taskId))
    },
    async listTaskRelationChanges() {
      return rowsFor(db, `SELECT * FROM task_relations ${order}`).map(row => relationFromRow(row))
    },
    async linkTasks(taskId, relatedTaskId) {
      getById(taskId)
      getById(relatedTaskId)
      const [first, second] = relationPair(taskId, relatedTaskId)
      return withTransaction(() => {
        savePairs(idsForSql([[first, second]]), nowIso())
        const [row] = rowsFor(db, 'SELECT * FROM task_relations WHERE task_id = $first AND related_task_id = $second',
          { '$first': first, '$second': second })
        return { ...relationFromRow(row!), taskId, relatedTaskId }
      })
    },
    async unlinkTasks(taskId, relatedTaskId) {
      const [first, second] = relationPair(taskId, relatedTaskId)
      db.exec({
        sql: `UPDATE task_relations SET updated_at = $at, deleted_at = $at
          WHERE task_id = $first AND related_task_id = $second AND deleted_at IS NULL`,
        bind: { '$at': nowIso(), '$first': first, '$second': second },
      })
    },
    async setTaskRelations(taskId, relatedTaskIds) {
      getById(taskId)
      const ids = normalizeRelationIds(taskId, relatedTaskIds)
      withTransaction(() => replaceTaskRelationsInTransaction(taskId, ids, nowIso()))
    },
  }
  return { methods, normalizeRelationIds, replaceTaskRelationsInTransaction, currentRelationIds }
}
