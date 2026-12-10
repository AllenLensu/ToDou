import { compareRowTime } from './rowTime'
import type { BindableValue, PreparedStatement } from '@sqlite.org/sqlite-wasm'
import { rowsFor } from '../../shared/database/database'
import type { createStoreHelpers } from '../../shared/database/helpers'
import { createFieldSyncStorage } from './fieldSyncStore'
import type { Tag } from '../tags/taxonomyModel'
import { categoryFromRow } from '../tags/tagQueries'
import { relationFromRow } from '../tasks/relations/relationRows'
import type { SyncSnapshot } from './syncSnapshot'
import type { TaskSetting } from '../../shared/database/types'
import { checklistColumns, checklistFromRow, checklistInsertTarget, checklistValues } from '../checklists/checklistRows'
import { historyFromRow, serializeHistorySnapshot } from '../tasks/history/historyRows'
import { newId, textValue } from '../../shared/database/transform'
import { normalizeTaskReminderSettings } from '../reminders/reminderSettings'
import { insertTaskSql, scalarTaskBindings, taskFromRow, taskUpdateAssignments } from '../tasks/taskRows'
import { pauseRestoredFieldSync } from './fieldSyncSchema'

type SnapshotQueries = Pick<ReturnType<typeof createStoreHelpers>, 'db' | 'listByDeleted' | 'listCategories' | 'listTags'>

export function readSnapshot({ db, listByDeleted, listCategories, listTags }: SnapshotQueries,
  project = { task: taskFromRow, category: categoryFromRow, checklist: checklistFromRow, history: historyFromRow },
): SyncSnapshot {
  const tasks = [...listByDeleted(false, project.task), ...listByDeleted(true, project.task)]
  const checklistItems = rowsFor(db, `SELECT ${checklistColumns} FROM checklist_items ORDER BY id`).map(project.checklist)
  const relations = rowsFor(db, 'SELECT * FROM task_relations ORDER BY task_id, related_task_id').map(row => relationFromRow(row))
  const history = rowsFor(db, 'SELECT id, task_id, operation, snapshot_json, created_at FROM task_history ORDER BY id').map(project.history)
  const settings: TaskSetting[] = rowsFor(db, 'SELECT key, value, updated_at FROM task_settings ORDER BY key')
    .map(row => ({ key: textValue(row.key) ?? '', value: textValue(row.value) ?? '',
      updatedAt: textValue(row.updated_at) ?? '1970-01-01T00:00:00.000Z' }))
  return { tasks, checklistItems, relations, categories: listCategories(project.category), tags: listTags(true), history, settings }
}

export function createSnapshotStorage(
  helpers: SnapshotQueries & Pick<ReturnType<typeof createStoreHelpers>, 'relationPair'>,
  withTransaction: <T>(work: () => T) => T,
) {
  const { db: storeDb, relationPair } = helpers
  const exportSyncSnapshot = () => readSnapshot(helpers)

  // Keep statements local to a single sync/restore transaction, including its rollback path.
  function withStatements(work: (prepare: (sql: string) => PreparedStatement) => void) {
    const statements: PreparedStatement[] = []
    try {
      work(sql => {
        const statement = storeDb.prepare(sql)
        statements.push(statement)
        return statement
      })
    } finally {
      for (const statement of statements) statement.finalize()
    }
  }

  function writeRows<T>(rows: readonly T[], sql: string, valuesFor: (row: T) => BindableValue[] | null) {
    if (!rows.length) return
    withStatements(prepare => {
      const statement = prepare(sql)
      for (const row of rows) {
        const values = valuesFor(row)
        if (values) statement.bind(values).stepReset()
      }
    })
  }

  const applySyncSnapshotInTransaction = (snapshot: SyncSnapshot, overwrite = false) => {
    // Compare in JS so offsets, fractional seconds and local timestamps use the same clock for every row type.
    function acceptNewerRows(table: string, keySql: string, keys: string[]) {
      if (overwrite || !keys.length) return () => true
      const rows = rowsFor(storeDb, `SELECT ${keySql} AS id, updated_at FROM ${table}
        WHERE ${keySql} IN (SELECT value FROM json_each($keys))`, { '$keys': JSON.stringify(keys) })
      const times = new Map(rows.map(row => [String(row.id), String(row.updated_at)]))
      return (key: string, at: string) => {
        const previous = times.get(key)
        if (previous !== undefined && compareRowTime(at, previous) <= 0) return false
        times.set(key, at)
        return true
      }
    }

    function mergeTaxonomy<T extends Tag>(
      table: 'categories' | 'tags', rows: readonly T[], sql: string, extra: (row: T) => BindableValue[] = () => [],
    ) {
      const aliases = new Map<string, string>()
      writeRows(rows, sql, row => {
        // Resolve same-name records first using the table's own SQLite collation.
        const existing = rowsFor(storeDb, `SELECT id, updated_at FROM ${table} WHERE name=$name OR id=$id
          ORDER BY (name=$name) DESC LIMIT 1`, { '$name': row.name, '$id': row.id })[0]
        const id = textValue(existing?.id) ?? row.id
        aliases.set(row.id, id)
        if (existing && !overwrite && compareRowTime(row.updatedAt, textValue(existing.updated_at) ?? '') <= 0) return null
        return [id, row.name, row.createdAt, row.updatedAt, ...extra(row)]
      })
      return aliases
    }

    const categoryIdMap = mergeTaxonomy('categories', snapshot.categories, `INSERT INTO categories
      (id, name, created_at, updated_at, completion_strategy, follow_up_minutes) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name, updated_at=excluded.updated_at,
        completion_strategy=excluded.completion_strategy, follow_up_minutes=excluded.follow_up_minutes`,
    category => [category.completionStrategy, category.followUpMinutes ?? null])
    const tagIdMap = mergeTaxonomy('tags', snapshot.tags, `INSERT INTO tags
      (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name, updated_at=excluded.updated_at`)

    if (snapshot.tasks.length) withStatements(prepare => {
      const tagIds = new Set(rowsFor(storeDb, 'SELECT id FROM tags').map(row => textValue(row.id)).filter(Boolean))
      const readTime = overwrite ? null : prepare('SELECT updated_at FROM tasks WHERE id=?')
      const upsert = prepare(`${insertTaskSql} ON CONFLICT(id) DO UPDATE SET ${taskUpdateAssignments},
        created_at=excluded.created_at, deleted_at=excluded.deleted_at`)
      const clearTags = prepare('DELETE FROM task_tags WHERE task_id=?')
      const addTag = prepare('INSERT INTO task_tags (task_id, tag_id) VALUES (?, ?)')
      for (const task of snapshot.tasks) {
        if (readTime) {
          const existing = readTime.bind([task.id]).step()
          const previous = existing ? readTime.getString(0) : null
          readTime.reset()
          if (existing && compareRowTime(task.updatedAt, previous ?? '') <= 0) continue
        }
        upsert.bind({
          ...scalarTaskBindings(task), '$id': task.id,
          '$dueAt': task.dueAt, '$remindAt': task.remindAt, '$occurrenceAt': task.occurrenceAt,
          '$categoryId': task.categoryId ? categoryIdMap.get(task.categoryId) ?? task.categoryId : null,
          '$reminderSettings': task.reminderSettings ? JSON.stringify(normalizeTaskReminderSettings(task.reminderSettings)) : null,
          '$createdAt': task.createdAt, '$updatedAt': task.updatedAt, '$deletedAt': task.deletedAt,
        }).stepReset()
        clearTags.bind([task.id]).stepReset()
        const mappedTags = new Set(task.tagIds.map(id => tagIdMap.get(id) ?? id))
        for (const id of mappedTags) if (id && tagIds.has(id)) addTag.bind([task.id, id]).stepReset()
      }
    })

    const needsTaskIds = snapshot.checklistItems.length || snapshot.relations.length || snapshot.history.length
    const singleHistory = snapshot.history.length === 1 && !snapshot.checklistItems.length && !snapshot.relations.length
    const owners = singleHistory
      ? rowsFor(storeDb, 'SELECT id FROM tasks WHERE id=$id', { '$id': snapshot.history[0]!.taskId })
      : needsTaskIds ? rowsFor(storeDb, 'SELECT id FROM tasks') : []
    const taskIds = new Set(owners.map(row => textValue(row.id)).filter(Boolean))
    const checklistTime = acceptNewerRows('checklist_items', 'id', snapshot.checklistItems.map(row => row.id))
    writeRows(snapshot.checklistItems, `INSERT INTO ${checklistInsertTarget}
      ON CONFLICT(id) DO UPDATE SET task_id = excluded.task_id, title = excluded.title,
        notes = excluded.notes, completed = excluded.completed, remind_at = excluded.remind_at,
        recurrence_rule = excluded.recurrence_rule, recurrence_mode = excluded.recurrence_mode,
        created_at = excluded.created_at, updated_at = excluded.updated_at, deleted_at = excluded.deleted_at`,
    item => taskIds.has(item.taskId) && checklistTime(item.id, item.updatedAt) ? checklistValues(item) : null)

    const relationKey = (row: SyncSnapshot['relations'][number]) => JSON.stringify(relationPair(row.taskId, row.relatedTaskId))
    const relationTime = acceptNewerRows('task_relations', 'json_array(task_id,related_task_id)', snapshot.relations.map(relationKey))
    writeRows(snapshot.relations, `INSERT INTO task_relations (task_id, related_task_id, kind, created_at, updated_at, deleted_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(task_id, related_task_id) DO UPDATE SET kind = excluded.kind,
        created_at = excluded.created_at, updated_at = excluded.updated_at, deleted_at = excluded.deleted_at`, relation => {
      if (!taskIds.has(relation.taskId) || !taskIds.has(relation.relatedTaskId) || relation.taskId === relation.relatedTaskId) return null
      if (!relationTime(relationKey(relation), relation.updatedAt)) return null
      return [...relationPair(relation.taskId, relation.relatedTaskId), relation.kind, relation.createdAt, relation.updatedAt, relation.deletedAt]
    })

    writeRows(snapshot.history, `INSERT INTO task_history (id, task_id, operation, snapshot_json, created_at)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) ${overwrite
        ? 'DO UPDATE SET task_id=excluded.task_id, operation=excluded.operation, snapshot_json=excluded.snapshot_json, created_at=excluded.created_at'
        : 'DO NOTHING'}`, entry => {
      if (!taskIds.has(entry.taskId)) return null
      return [entry.id, entry.taskId, entry.operation, serializeHistorySnapshot(entry.snapshot), entry.createdAt]
    })

    const settingTime = acceptNewerRows('task_settings', 'key', snapshot.settings.map(row => row.key))
    writeRows(snapshot.settings, `INSERT INTO task_settings (key, value, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    setting => settingTime(setting.key, setting.updatedAt) ? [setting.key, setting.value, setting.updatedAt] : null)
  }

  const applySyncSnapshot = (snapshot: SyncSnapshot) => withTransaction(() => {
    fields.setProjectionChecked(false)
    applySyncSnapshotInTransaction(snapshot)
    fields.reconcileTaskPurges()
  })
  const fields = createFieldSyncStorage(storeDb, exportSyncSnapshot, (changed, removed) => {
    for (const id of removed.tasks) storeDb.exec({ sql: 'DELETE FROM tasks WHERE id=$id', bind: { '$id': id } })
    for (const table of ['categories', 'tags'] as const) {
      for (const id of removed[table]) {
        storeDb.exec({ sql: `DELETE FROM ${table} WHERE id=$id`, bind: { '$id': id } })
      }
      // Names are unique. Free old names before applying swaps or replacing an alias.
      for (const item of changed[table]) {
        storeDb.exec({ sql: `UPDATE ${table} SET name=$temporary WHERE id=$id`,
          bind: { '$id': item.id, '$temporary': 'ToDou-' + newId() } })
      }
    }
    applySyncSnapshotInTransaction(changed, true)
  })

  function replaceValidatedSnapshot(snapshot: SyncSnapshot) {
    withTransaction(() => {
      const tables = ['task_tags', 'task_relations', 'checklist_items', 'task_history', 'tasks', 'categories', 'tags', 'task_settings']
      for (const table of tables) storeDb.exec(`DELETE FROM ${table}`)
      applySyncSnapshotInTransaction(snapshot, true)
      fields.reconcileTaskPurges()
      pauseRestoredFieldSync(storeDb)
      fields.setProjectionChecked(true)
    })
  }

  return { exportSyncSnapshot, applySyncSnapshot, replaceValidatedSnapshot, fields }
}
