import type { Database } from '@sqlite.org/sqlite-wasm'
import type { HistoryOperation, TaskSnapshot } from './historyModel'
import type { Task } from '../taskModel'
import { newId, nowIso } from '../../../shared/database/transform'
import { snapshotOf } from './historyRows'

export function createHistoryQueries(db: Database) {
  const recordHistory = (task: Task, operation: HistoryOperation, snapshot: TaskSnapshot | null = snapshotOf(task)) => {
    db.exec({
      sql: `INSERT INTO task_history (id, task_id, operation, snapshot_json, created_at)
            VALUES ($id, $taskId, $operation, $snapshot, $createdAt)`,
      bind: {
        '$id': newId(), '$taskId': task.id, '$operation': operation,
        '$snapshot': snapshot ? JSON.stringify(snapshot) : null, '$createdAt': nowIso(),
      },
    })
  }

  return { recordHistory }
}
