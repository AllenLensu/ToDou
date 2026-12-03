import type { Database } from '@sqlite.org/sqlite-wasm'
import { rowsFor } from '../../shared/database/database'
import { listRows } from '../../shared/database/listRows'
import { checklistColumns, checklistFromRow } from './checklistRows'

export function createChecklistQueries(db: Database) {
  // includeDeleted 为 true 时只查已删除项，并非在正常结果中附加已删除项；未完成项排在完成项前。
  const listChecklistRows = (taskId: string, includeDeleted = false) => rowsFor(
    db,
    `SELECT ${checklistColumns} FROM checklist_items
      WHERE task_id = $taskId AND deleted_at IS ${includeDeleted ? 'NOT ' : ''}NULL
      ORDER BY completed, updated_at DESC`,
    { '$taskId': taskId },
  ).map(checklistFromRow)

  const listActiveChecklist = () => listRows(db, `SELECT item.* FROM checklist_items AS item
    JOIN tasks AS task ON task.id = item.task_id WHERE item.deleted_at IS NULL AND task.deleted_at IS NULL
    ORDER BY item.task_id, item.completed, item.updated_at DESC`).map(checklistFromRow)
  return { listChecklistRows, listActiveChecklist }
}
