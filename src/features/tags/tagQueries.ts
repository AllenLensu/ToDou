import type { Database } from '@sqlite.org/sqlite-wasm'
import { rowsFor } from '../../shared/database/database'
import type { Category } from './taxonomyModel'
import { followUpMinutesValue } from '../reminders/reminderSettings'
import { strategyValue } from '../tasks/taskRows'
import { textValue } from '../../shared/database/transform'
import type { SqlRow } from '../../shared/database/types'

export const categoryFromRow = (row: SqlRow): Category => ({
  id: textValue(row.id) ?? '', name: textValue(row.name) ?? '',
  completionStrategy: strategyValue(row.completion_strategy),
  followUpMinutes: followUpMinutesValue(row.follow_up_minutes),
  createdAt: textValue(row.created_at) ?? '', updatedAt: textValue(row.updated_at) ?? '',
})

export function createTagQueries(db: Database) {
  const visibleTag = (id: string) =>
    `NOT EXISTS (SELECT 1 FROM task_settings WHERE key = 'tag_visibility:' || ${id} AND value = 'deleted')`
  const setTags = (taskId: string, tagIds: string[]) => {
    const ids = tagIds.filter(Boolean)
    // 不同旧 ID 可能绑定为同一个 UTF-8 值。逐项绑定保留原来的约束与报错顺序。
    if (ids.some(id => /[\uD800-\uDFFF]/u.test(id))) {
      db.exec({ sql: 'DELETE FROM task_tags WHERE task_id = ?', bind: [taskId] })
      for (const id of new Set(ids)) db.exec({
        sql: `INSERT INTO task_tags (task_id, tag_id) SELECT $taskId, $id WHERE ${visibleTag('$id')}`,
        bind: { $taskId: taskId, $id: id },
      })
      return
    }
    const bind = { $taskId: taskId, $tags: JSON.stringify(ids) }
    const visible = `SELECT wanted.value FROM json_each($tags) wanted WHERE ${visibleTag('wanted.value')}`
    db.exec({ sql: `DELETE FROM task_tags WHERE task_id = $taskId AND tag_id NOT IN (${visible})`, bind })
    if (ids.length) db.exec({ sql: `INSERT INTO task_tags (task_id, tag_id)
      SELECT $taskId, value FROM (${visible} EXCEPT SELECT tag_id FROM task_tags WHERE task_id = $taskId)`, bind })
  }

  const listCategories = (project = categoryFromRow): Category[] => rowsFor(
    db,
    'SELECT id, name, completion_strategy, follow_up_minutes, created_at, updated_at FROM categories ORDER BY name COLLATE NOCASE',
  ).map(project)

  const listTags = (includeDeleted = false) => rowsFor(
    db,
    `SELECT id, name, created_at, updated_at FROM tags
       ${includeDeleted ? '' : 'WHERE ' + visibleTag('tags.id')}
       ORDER BY name COLLATE NOCASE`,
  ).map((row) => ({
    id: textValue(row.id) ?? '', name: textValue(row.name) ?? '',
    createdAt: textValue(row.created_at) ?? '', updatedAt: textValue(row.updated_at) ?? '',
  }))

  return { setTags, listCategories, listTags }
}
