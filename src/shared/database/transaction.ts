import type { Database } from '@sqlite.org/sqlite-wasm'

const statements = {
  immediate: ['BEGIN IMMEDIATE', 'COMMIT', 'ROLLBACK'],
  savepoint: ['SAVEPOINT task_operation', 'RELEASE task_operation', 'ROLLBACK TO task_operation; RELEASE task_operation'],
} as const

export function writeTransaction<T>(db: Database, mode: keyof typeof statements, work: () => T): T {
  const [begin, commit, rollback] = statements[mode]
  db.exec(begin)
  try {
    const result = work()
    db.exec(commit)
    return result
  } catch (error) {
    try { db.exec(rollback) } catch { /* SQLite may already have rolled back after an I/O error. */ }
    throw error
  }
}
