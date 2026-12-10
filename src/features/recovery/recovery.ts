import { newId } from '../../shared/database/transform'
import { t } from '../../shared/i18n'
import type { SqlValue } from '@sqlite.org/sqlite-wasm'
import { loadSqliteEngine, migrateTaskDatabase, restoreSerializedDatabase, rowsFor, writeOpfsFile } from '../../shared/database/database'
import { createStoreHelpers } from '../../shared/database/helpers'
import { writeTransaction } from '../../shared/database/transaction'
import { createSnapshotStorage, readSnapshot } from '../sync/snapshotStorage'
import { taskFromRow } from '../tasks/taskRows'
import { categoryFromRow } from '../tags/tagQueries'
import { checklistFromRow } from '../checklists/checklistRows'
import { historyWithSnapshot } from '../tasks/history/historyRows'
import { parseLocalDataExport, validateLocalSnapshot } from './localDataTransfer'
import type { LocalDataExport } from './localDataExport'
import { restoreMetaKey, type RestoreBinding } from '../sync/sharedRestore'
import { pauseRestoredFieldSync } from '../sync/fieldSyncSchema'
import { createKvvfsRecoveryStorage } from './kvvfsRecovery'
import { indexedRecoveryCopies } from '../../shared/database/kvvfsArchive'

export type LocalRecoveryCopy = { name: string; byteLength: number }
export type LocalRecoveryResult = { preservedCopy: string | null }

/** 只接受应用生成的副本名；各后端另在当前站点／应用自己的数据目录中定位文件。 */
export const isLocalRecoveryCopyName = (name: string) =>
  /^todou\.before-(?:schema-\d+|app-[A-Za-z0-9_.-]+|recovery)-\d+(?:-[a-fA-F0-9-]+)?\.sqlite3$/.test(name)

export interface RecoveryStorage {
  list(): Promise<LocalRecoveryCopy[]>
  readCopy(name: string): Promise<Uint8Array>
  /** 候选镜像由上层先校验；后端须先保留现有数据，副本保存失败则不得开始替换。 */
  replace(bytes: Uint8Array): Promise<LocalRecoveryResult>
}

export const createOpfsRecoveryStorage = (directory: FileSystemDirectoryHandle): RecoveryStorage => ({
  async list() {
    const entries: LocalRecoveryCopy[] = []
    const iterable = directory as FileSystemDirectoryHandle & { entries(): AsyncIterableIterator<[string, FileSystemHandle]> }
    for await (const [name, handle] of iterable.entries()) {
      if (handle.kind !== 'file' || !isLocalRecoveryCopyName(name)) continue
      const file = await (handle as FileSystemFileHandle).getFile()
      entries.push({ name, byteLength: file.size })
    }
    return entries.sort((a, b) => b.name.localeCompare(a.name))
  },
  async readCopy(name) {
    if (!isLocalRecoveryCopyName(name)) throw new Error(t('请选择当前应用列出的本地副本'))
    return new Uint8Array(await (await (await directory.getFileHandle(name)).getFile()).arrayBuffer())
  },
  async replace(bytes) {
    let previous: File | null = null
    try { previous = await (await directory.getFileHandle('todou.sqlite3')).getFile() } catch (error) {
      if (!(error instanceof DOMException) || error.name !== 'NotFoundError') throw error
    }
    let preservedCopy: string | null = null
    if (previous !== null) {
      preservedCopy = `todou.before-recovery-${Date.now()}-${newId()}.sqlite3`
      await writeOpfsFile(directory, preservedCopy, previous)
    }
    // 先成功保留原始字节（即使旧库损坏），再写主文件；createWritable 在 close 时提交，异常时 abort。
    await writeOpfsFile(directory, 'todou.sqlite3', bytes)
    return { preservedCopy }
  },
})

const localStorage = async (): Promise<RecoveryStorage> => {
  if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) {
    const sqlite = await loadSqliteEngine()
    if (!sqlite.oo1.JsStorageDb || !globalThis.indexedDB) throw new Error(t('当前环境无法保存恢复前副本，请检查浏览器本地存储权限。'))
    return createKvvfsRecoveryStorage(sqlite, indexedRecoveryCopies(globalThis.indexedDB))
  }
  return createOpfsRecoveryStorage(await navigator.storage.getDirectory())
}

export const listLocalRecoveryCopies = async (): Promise<LocalRecoveryCopy[]> => (await localStorage()).list()

/** 在独立内存库生成替换镜像，不接触失败数据库或仍在使用的存储实例。 */
export const databaseImageFromLocalData = async (data: LocalDataExport, binding?: RestoreBinding): Promise<Uint8Array> => {
  const validated = parseLocalDataExport(JSON.stringify(data))
  const sqlite3 = await loadSqliteEngine()
  const db = new sqlite3.oo1.DB(':memory:')
  try {
    migrateTaskDatabase(db)
    createSnapshotStorage(createStoreHelpers(db), work => writeTransaction(db, 'immediate', work)).replaceValidatedSnapshot(validated.snapshot)
    if (binding) db.exec({ sql: 'INSERT INTO sync_meta(key) VALUES ($key)', bind: { '$key': restoreMetaKey(binding) } })
    return sqlite3.capi.sqlite3_js_db_export(db)
  } finally { db.close() }
}

/** 候选副本只在内存中校验和迁移，暂停其旧同步状态后导出，不直接作为正式库打开。 */
export const validatedRecoveryImage = async (bytes: Uint8Array): Promise<Uint8Array> => {
  const header = new TextDecoder().decode(bytes.subarray(0, 16))
  if (bytes.byteLength < 100 || header !== 'SQLite format 3\0') throw new Error(t('该副本不是可读取的 SQLite 数据库，当前数据未被替换'))
  const sqlite3 = await loadSqliteEngine()
  const db = restoreSerializedDatabase(sqlite3, bytes, () => t('副本无法读取，当前数据未被替换'))
  try {
    const integrity = rowsFor(db, 'PRAGMA integrity_check')
    if (integrity.length !== 1 || Object.values(integrity[0]!).some((value) => value !== 'ok')) throw new Error(t('副本未通过数据库完整性检查，当前数据未被替换'))
    if (rowsFor(db, "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('tasks', 'schema_meta')").length !== 2) throw new Error(t('该副本不是 ToDou 数据库，当前数据未被替换'))
    migrateTaskDatabase(db)
    if (rowsFor(db, 'PRAGMA foreign_key_check').length) throw new Error(t('副本包含无效引用，当前数据未被替换'))
    // 同一次读取保留候选副本的原值，避免日常读取的枚举回退或历史容错掩盖损坏。
    const rawJson = (value: SqlValue | undefined) => value === null ? null : JSON.parse(String(value))
    const snapshot = readSnapshot(createStoreHelpers(db), {
      task: (row, tags) => Object.assign(taskFromRow(row, tags), {
        id: row.id, priority: row.priority, status: row.status, planDay: row.plan_day, dueAt: row.due_at, remindAt: row.remind_at,
        occurrenceAt: row.occurrence_at, completionStrategy: row.completion_strategy, reminderSettings: rawJson(row.reminder_settings),
      }),
      category: row => Object.assign(categoryFromRow(row), {
        completionStrategy: row.completion_strategy, followUpMinutes: row.follow_up_minutes,
      }),
      checklist: row => {
        if (row.completed !== 0 && row.completed !== 1) throw new Error(t('副本中的检查项状态无效，当前数据未被替换'))
        return Object.assign(checklistFromRow(row), { recurrenceMode: row.recurrence_mode })
      },
      history: row => historyWithSnapshot(row, rawJson(row.snapshot_json)),
    })
    validateLocalSnapshot(snapshot, 9)
    // 清除旧同步交换状态并暂停设备，避免恢复后的旧内容直接继续同步；不自动替换其他设备的数据。
    pauseRestoredFieldSync(db)
    return sqlite3.capi.sqlite3_js_db_export(db)
  } finally { db.close() }
}

/** 调用方须暂停同步、停止提醒、排空写入并关闭旧库，但持续持有应用窗口锁。 */
export const recoverLocalData = async (data: LocalDataExport, storage?: RecoveryStorage): Promise<LocalRecoveryResult> => {
  const bytes = await databaseImageFromLocalData(data)
  return (storage ?? await localStorage()).replace(bytes)
}

export const recoverSharedData = async (data: LocalDataExport, binding: RestoreBinding, checkDirectory?: () => Promise<void>): Promise<LocalRecoveryResult> => {
  const bytes = await databaseImageFromLocalData(data, binding)
  const target = await localStorage()
  await checkDirectory?.()
  return target.replace(bytes)
}

export const recoverLocalDatabaseCopy = async (name: string, storage?: RecoveryStorage): Promise<LocalRecoveryResult> => {
  if (!isLocalRecoveryCopyName(name)) throw new Error(t('请选择当前应用列出的本地副本'))
  const target = storage ?? await localStorage()
  // 与 JSON 恢复共用上方调用前提；副本全部校验通过后才进入保留旧数据及替换流程。
  const bytes = await validatedRecoveryImage(await target.readCopy(name))
  return target.replace(bytes)
}
