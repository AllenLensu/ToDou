import type { Database } from '@sqlite.org/sqlite-wasm'
import { createTaskQueries } from '../../features/tasks/taskQueries'
import { createTagQueries } from '../../features/tags/tagQueries'
import { createHistoryQueries } from '../../features/tasks/history/historyQueries'
import { createChecklistQueries } from '../../features/checklists/checklistQueries'
import { relationPair } from '../../features/tasks/relations/normalizeRelation'
import { nowIso, textValue } from './transform'

/** Bind every feature query to this store’s connection and transaction. */
export function createStoreHelpers(db: Database) {
  return {
    db,
    readSetting: (key: string) => textValue(db.selectValue('SELECT value FROM task_settings WHERE key = ?', [key])),
    writeSetting(key: string, value: string, updatedAt = nowIso()) {
      db.exec({
        sql: `INSERT INTO task_settings (key, value, updated_at) VALUES (?, ?, ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        bind: [key, value, updatedAt],
      })
    },
    ...createTaskQueries(db),
    ...createTagQueries(db),
    ...createHistoryQueries(db),
    ...createChecklistQueries(db),
    relationPair,
  }
}
