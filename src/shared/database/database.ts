import { t } from '../i18n'
import { writeTransaction } from './transaction'
import { indexedRecoveryCopies, type CopyArchive } from './kvvfsArchive'
import { newId } from './transform'
import sqlite3InitModule, {
  type Database,
  type SqlValue,
  type Sqlite3Static,
} from '@sqlite.org/sqlite-wasm'
import { installFieldSyncSchema } from '../../features/sync/fieldSyncSchema'
import appPackage from '../../../package.json' with { type: 'json' }

// OPFS在内存运行 SQLite，靠导出整库持久化；kvvfs 则由 SQLite 直接写 Web Storage。
export const DATABASE_PERSIST = Symbol('todou.database.persist')
export const DATABASE_STORAGE_KIND = Symbol('todou.database.storageKind')
const DATABASE_FINISH_OPEN = Symbol('todou.database.finishOpen')
const DATABASE_NEEDS_PERSIST = Symbol('todou.database.needsPersist')

export type PersistentDatabase = Database & {
  [DATABASE_PERSIST]?: () => Promise<void>
  [DATABASE_STORAGE_KIND]?: 'opfs' | 'kvvfs'
  [DATABASE_FINISH_OPEN]?: () => Promise<void>
  [DATABASE_NEEDS_PERSIST]?: boolean
}

const CURRENT_SCHEMA_VERSION = 9

export type LocalDatabaseErrorKind = 'engine-load' | 'unsupported' | 'quota' | 'corrupt' | 'migration' | 'unknown'

/** 统一各本地后端的打开错误，让界面按有限的错误类别提供下一步操作。 */
export class LocalDatabaseError extends Error {
  readonly kind: LocalDatabaseErrorKind
  readonly cause: unknown

  constructor(kind: LocalDatabaseErrorKind, message: string, cause?: unknown) {
    super(message)
    this.name = 'LocalDatabaseError'
    this.kind = kind
    this.cause = cause
  }
}

const rawErrorMessage = (error: unknown) => error instanceof Error ? error.message : String(error)

export async function loadSqliteEngine(): Promise<Sqlite3Static> {
  try {
    return await sqlite3InitModule()
  } catch (error) {
    if (rawErrorMessage(error).includes('both async and sync fetching of the wasm failed')) {
      throw new LocalDatabaseError('engine-load', t('未能加载 SQLite 引擎，请确认本地预览服务已启动，然后重新打开本地数据'), error)
    }
    throw error
  }
}

const errorKindFor = (message: string): LocalDatabaseErrorKind => {
  const normalized = message.toLocaleLowerCase()
  if (/quota|storage.*full|exceed|容量|空间不足|too large/.test(normalized)) return 'quota'
  if (/malformed|corrupt|not a database|database disk image|损坏|完整性/.test(normalized)) return 'corrupt'
  if (/迁移|migration|schema|higher than current|newer than the supported version|版本/.test(normalized)) return 'migration'
  if (/可持久化|persist|kvvfs|storage.*support|不支持/.test(normalized)) return 'unsupported'
  return 'unknown'
}

const userMessageFor = (kind: LocalDatabaseErrorKind, detail: string) => {
  switch (kind) {
    case 'unsupported':
      return t('当前浏览器无法提供可持久化的本地数据库，请使用 Chrome 或 ego browser，并检查站点存储权限。')
    case 'quota':
      return t('浏览器本地存储空间不足，请删除不需要的站点数据后重试。')
    case 'corrupt':
      return t('本地数据库无法读取，可能已损坏。请保留现有数据和升级前副本，重新加载后重试；仍失败时请使用可用的本地导出或升级前副本恢复。')
    case 'migration':
      return t('本地数据库升级失败：{0} 请重新加载后重试。', detail)
    default:
      return t('本地数据库初始化失败：{0}', detail)
  }
}

export const toLocalDatabaseError = (error: unknown): LocalDatabaseError => {
  if (error instanceof LocalDatabaseError) return error
  const detail = rawErrorMessage(error)
  const kind = errorKindFor(detail)
  return new LocalDatabaseError(kind, userMessageFor(kind, detail), error)
}

const BASE_SCHEMA = `
  CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    notes TEXT,
    url TEXT,
    priority TEXT NOT NULL DEFAULT 'none',
    status TEXT NOT NULL DEFAULT 'todo'
      CHECK (status IN ('todo', 'in_progress', 'waiting', 'paused', 'completed', 'cancelled')),
    due_at TEXT,
    remind_at TEXT,
    category_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_tasks_active_updated
    ON tasks (deleted_at, updated_at DESC);
`

const V2_SCHEMA = `
  CREATE TABLE IF NOT EXISTS categories (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS tags (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS task_tags (
    task_id TEXT NOT NULL,
    tag_id TEXT NOT NULL,
    PRIMARY KEY (task_id, tag_id),
    FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
    FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_task_tags_tag ON task_tags(tag_id);
  CREATE TABLE IF NOT EXISTS task_history (
    id TEXT PRIMARY KEY NOT NULL,
    task_id TEXT NOT NULL,
    operation TEXT NOT NULL,
    snapshot_json TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_task_history_task_created
    ON task_history(task_id, created_at DESC);
`

const V3_SCHEMA = `
  CREATE INDEX IF NOT EXISTS idx_tasks_parent ON tasks(parent_task_id, deleted_at, updated_at DESC);
  CREATE INDEX IF NOT EXISTS idx_tasks_recurrence ON tasks(recurrence_series_id, occurrence_at);
  -- Constant keys keep recurrence candidates in rowid order without storing IDs or rule JSON.
  CREATE INDEX IF NOT EXISTS idx_tasks_recurrence_roots ON tasks(1) WHERE id = recurrence_series_id;
  CREATE TABLE IF NOT EXISTS checklist_items (
    id TEXT PRIMARY KEY NOT NULL,
    task_id TEXT NOT NULL,
    title TEXT NOT NULL,
    notes TEXT,
    completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
    remind_at TEXT,
    recurrence_rule TEXT,
    recurrence_mode TEXT NOT NULL DEFAULT 'independent'
      CHECK (recurrence_mode IN ('independent', 'follow_task')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_checklist_items_task
    ON checklist_items(task_id, deleted_at, updated_at DESC);
  CREATE INDEX IF NOT EXISTS idx_checklist_structured_recurrence ON checklist_items(1) WHERE recurrence_rule GLOB '{*';
  CREATE TABLE IF NOT EXISTS task_relations (
    task_id TEXT NOT NULL,
    related_task_id TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'related',
    created_at TEXT NOT NULL,
    PRIMARY KEY (task_id, related_task_id),
    CHECK (task_id <> related_task_id),
    FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
    FOREIGN KEY (related_task_id) REFERENCES tasks(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_task_relations_related ON task_relations(related_task_id);
  CREATE TABLE IF NOT EXISTS task_settings (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );
`

const V4_SCHEMA = `
  CREATE INDEX IF NOT EXISTS idx_task_relations_updated
    ON task_relations(updated_at, deleted_at);
`

const V6_SCHEMA = `
  CREATE INDEX IF NOT EXISTS idx_task_settings_updated
    ON task_settings(updated_at, key);
`

export const rowsFor = (db: Database, sql: string, bind?: Record<string, SqlValue | undefined>) =>
  db.selectObjects(sql, bind)

function ensureColumns(db: Database, table: string, names: string[], definition = 'TEXT') {
  const existing = new Set(db.selectValues('SELECT name FROM pragma_table_info(?)', [table]))
  for (const name of names) {
    if (!existing.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`)
  }
}

const readSchemaVersion = (db: Database) => {
  const row = rowsFor(db, "SELECT value FROM schema_meta WHERE key = 'version'")[0]
  const version = Number.parseInt(String(row?.value ?? '1'), 10)
  return Number.isFinite(version) ? version : 1
}

const writeSchemaVersion = (db: Database, version: number) => {
  db.exec({
    sql: `INSERT INTO schema_meta (key, value) VALUES ('version', $version)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    bind: { '$version': String(version) },
  })
}

export const migrateTaskDatabase = (db: Database) => {
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('CREATE TABLE IF NOT EXISTS schema_meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)')
  if (!rowsFor(db, "SELECT value FROM schema_meta WHERE key = 'version'")[0]) writeSchemaVersion(db, 1)

  const version = readSchemaVersion(db)
  if (version > CURRENT_SCHEMA_VERSION) {
    throw new Error(t('本地数据库版本 {0} 高于当前应用支持的版本 {1}', version, CURRENT_SCHEMA_VERSION))
  }
  if (version >= 9 && !rowsFor(db, "SELECT 1 FROM pragma_table_info('tasks') WHERE name='plan_day'").length) {
    throw new Error(t('本地数据库结构损坏，缺少字段 {0}。', 'tasks.plan_day'))
  }
  db.exec(BASE_SCHEMA)
  // 每个版本独立提交。失败时保留原错误，已完成的版本可直接用于下次重试。
  function migrateTo(target: number, change?: () => void) {
    if (version >= target) return
    writeTransaction(db, 'immediate', () => {
      if (readSchemaVersion(db) < target) {
        change?.()
        writeSchemaVersion(db, target)
      }
    })
  }

  const ensureRelationTimes = () => {
    ensureColumns(db, 'task_relations', ['updated_at', 'deleted_at'])
    db.exec('UPDATE task_relations SET updated_at = created_at WHERE updated_at IS NULL')
  }
  const ensureSettingsTime = () =>
    ensureColumns(db, 'task_settings', ['updated_at'], "TEXT NOT NULL DEFAULT '1970-01-01T00:00:00.000Z'")

  migrateTo(2, () => {
    ensureColumns(db, 'tasks', ['category_id'])
    db.exec(V2_SCHEMA)
  })
  migrateTo(3, () => {
    ensureColumns(db, 'tasks', ['parent_task_id', 'recurrence_rule', 'recurrence_series_id', 'occurrence_at', 'completion_strategy'])
    ensureColumns(db, 'categories', ['completion_strategy'])
    db.exec(V3_SCHEMA)
  })
  migrateTo(4, () => {
    ensureRelationTimes()
    db.exec(V4_SCHEMA)
  })
  migrateTo(5) // 旧附件表保留原样，新库只推进版本。
  migrateTo(6, () => {
    ensureSettingsTime()
    db.exec(V6_SCHEMA)
  })
  migrateTo(7, () => ensureColumns(db, 'tasks', ['reminder_settings']))
  migrateTo(8, () => ensureColumns(db, 'categories', ['follow_up_minutes'], 'INTEGER'))
  migrateTo(9, () => {
    ensureColumns(db, 'tasks', ['plan_day'], "TEXT CHECK (plan_day IS NULL OR (length(plan_day) = 10 AND substr(plan_day, 1, 4) <> '0000' AND date(plan_day, '+0 days') IS plan_day))")
    // Older history rows can predate per-task reminders as well as planned days.
    db.exec(`UPDATE task_history SET snapshot_json = json_insert(snapshot_json, '$.planDay', NULL, '$.reminderSettings', NULL)
      WHERE CASE WHEN json_valid(snapshot_json) THEN json_type(snapshot_json) = 'object'
        AND (json_type(snapshot_json, '$.planDay') IS NULL OR json_type(snapshot_json, '$.reminderSettings') IS NULL) END`)
  })

  // 补齐曾中断初始化的旧库；单凭版本号不能保证列和索引完整。
  ensureColumns(db, 'categories', ['follow_up_minutes'], 'INTEGER')
  installFieldSyncSchema(db)
  ensureColumns(db, 'categories', ['completion_strategy'])
  ensureRelationTimes()
  db.exec(V3_SCHEMA)
  db.exec(V4_SCHEMA)
  ensureSettingsTime()
  db.exec(V6_SCHEMA)
  ensureColumns(db, 'tasks', ['reminder_settings'])
  if (readSchemaVersion(db) !== CURRENT_SCHEMA_VERSION) throw new Error(t('本地数据库迁移未完成'))
}

export const openKvvfsDatabase = async (
  sqlite3: Sqlite3Static, copies: Pick<CopyArchive, 'preserve'> = indexedRecoveryCopies(globalThis.indexedDB),
): Promise<Database> => {
  if (!sqlite3.oo1.JsStorageDb) throw new Error(t('当前浏览器不支持可持久化的 SQLite WASM 存储'))
  const db = new sqlite3.oo1.JsStorageDb('local')
  try {
    if (rowsFor(db, "SELECT 1 FROM sqlite_master WHERE type='table' AND name='tasks'").length && needsUpgrade(db)) {
      await copies.preserve(`todou.before-schema-${CURRENT_SCHEMA_VERSION}-${Date.now()}-${newId()}.sqlite3`,
        sqlite3.capi.sqlite3_js_db_export(db))
    }
    return db
  } catch (error) {
    try { db.close() } catch { /* preserve the backup failure */ }
    throw error
  }
}

const OPFS_DATABASE_FILE = 'todou.sqlite3'

const opfsDirectory = async (): Promise<FileSystemDirectoryHandle | null> => {
  if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) return null
  return navigator.storage.getDirectory()
}

const readOpfsDatabase = async (directory: FileSystemDirectoryHandle, name = OPFS_DATABASE_FILE): Promise<Uint8Array | null> => {
  try {
    const handle = await directory.getFileHandle(name)
    return new Uint8Array(await (await handle.getFile()).arrayBuffer())
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') return null
    throw error
  }
}

function opfsWriteData(bytes: Uint8Array | Blob, source?: 'sqlite-export') {
  if (bytes instanceof Blob) return bytes
  const { buffer, byteOffset, byteLength } = bytes
  // SQLite 导出的独占缓冲区可直接写入；调用方提供的视图按其边界复制。
  if (source === 'sqlite-export' && buffer instanceof ArrayBuffer && byteOffset === 0 && byteLength === buffer.byteLength) return buffer
  return buffer.slice(byteOffset, byteOffset + byteLength) as ArrayBuffer
}

/** close 才提交字节；write 或 close 失败时 abort，并继续抛出最初的错误。 */
export const writeOpfsFile = async (directory: FileSystemDirectoryHandle, name: string, bytes: Uint8Array | Blob, source?: 'sqlite-export') => {
  const handle = await directory.getFileHandle(name, { create: true })
  const writable = await handle.createWritable()
  try {
    await writable.write(opfsWriteData(bytes, source))
    await writable.close()
  } catch (error) {
    try { await writable.abort() } catch { /* preserve the original error */ }
    throw error
  }
}

/** 应用版本变化时先留原镜像；返回的回调须在迁移及必要落盘成功后才写版本标记。 */
export const prepareOpfsAppUpgrade = async (
  directory: FileSystemDirectoryHandle,
  existing: Uint8Array | null,
  version: string,
): Promise<() => Promise<void>> => {
  const markerBytes = await readOpfsDatabase(directory, 'todou.app-version')
  const marker = markerBytes === null ? null : new TextDecoder().decode(markerBytes)
  if (marker !== version && existing !== null) {
    const safeVersion = version.replace(/[^A-Za-z0-9_.-]/g, '-')
    await writeOpfsFile(directory, `todou.before-app-${safeVersion}-${Date.now()}.sqlite3`, existing)
  }
  return async () => {
    if (marker !== version) await writeOpfsFile(directory, 'todou.app-version', new TextEncoder().encode(version))
  }
}

/** 串行导出并持久化；导出或写入失败会使此队列后续调用拒绝写入，须重开数据库重建队列。 */
export const createSerialDatabasePersistence = (
  snapshot: () => Uint8Array,
  write: (bytes: Uint8Array) => Promise<void>,
) => {
  let pending = Promise.resolve()
  let failure: unknown = null
  let hasFailed = false
  return (): Promise<void> => {
    const next = pending.then(async () => {
      if (hasFailed) throw new Error(t('本地保存已暂停。请先保留草稿并重新打开最后成功保存的数据，再重试。'), { cause: failure })
      try {
        await write(snapshot())
      } catch (error) {
        failure = error
        hasFailed = true
        throw error
      }
    })
    pending = next.catch(() => undefined)
    return next
  }
}

const needsUpgrade = (db: Database) => {
  const hasMetadata = rowsFor(db, "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'schema_meta'").length > 0
  if (!hasMetadata || readSchemaVersion(db) < CURRENT_SCHEMA_VERSION) return true
  // 同步元数据单独演进，同应用版本缺少该表时也需先留升级副本。
  return rowsFor(db, "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'sync_meta'").length === 0
}

export const restoreSerializedDatabase = (sqlite3: Sqlite3Static, bytes: Uint8Array,
  readError = (code: number) => t('OPFS 数据库读取失败（SQLite {0}）', code),
): Database => {
  const db = new sqlite3.oo1.DB(':memory:')
  try {
    const pointer = sqlite3.wasm.allocFromTypedArray(bytes)
    const result = sqlite3.capi.sqlite3_deserialize(
      db,
      'main',
      pointer,
      bytes.byteLength,
      bytes.byteLength,
      sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE | sqlite3.capi.SQLITE_DESERIALIZE_RESIZEABLE,
    )
    if (result !== sqlite3.capi.SQLITE_OK) throw new Error(readError(result))
    return db
  } catch (error) {
    try { db.close() } catch { /* preserve allocation/deserialization failure */ }
    throw error
  }
}

export const openOpfsDatabase = async (sqlite3: Sqlite3Static, directory: FileSystemDirectoryHandle): Promise<PersistentDatabase> => {
  const existing = await readOpfsDatabase(directory)
  const finishOpen = await prepareOpfsAppUpgrade(directory, existing, appPackage.version)
  let db: PersistentDatabase | null = null
  try {
    if (existing && existing.byteLength > 0) {
      db = restoreSerializedDatabase(sqlite3, existing) as PersistentDatabase
    } else {
      // 没有非空 OPFS 主文件时从旧 kvvfs 导出；不删除旧存储，成功落盘后下次优先读 OPFS。
      const legacy = sqlite3.oo1.JsStorageDb ? new sqlite3.oo1.JsStorageDb('local') : null
      if (legacy) {
        let restoreFailed = false
        try {
          db = restoreSerializedDatabase(sqlite3, sqlite3.capi.sqlite3_js_db_export(legacy)) as PersistentDatabase
        } catch (error) {
          restoreFailed = true
          throw error
        } finally {
          try { legacy.close() } catch (error) { if (!restoreFailed) throw error }
        }
      } else {
        db = new sqlite3.oo1.DB(':memory:') as PersistentDatabase
      }
    }
    // 在调用方执行迁移前保存 schema 副本；应用版本副本与 schema 副本各自判断，可能同时保留。
    if (needsUpgrade(db) && (existing?.length || rowsFor(db, "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'tasks'").length)) {
      const beforeUpgrade = existing?.byteLength ? existing : sqlite3.capi.sqlite3_js_db_export(db)
      await writeOpfsFile(directory, `todou.before-schema-${CURRENT_SCHEMA_VERSION}-${Date.now()}.sqlite3`, beforeUpgrade)
    }
    const ready = db
    ready[DATABASE_STORAGE_KIND] = 'opfs'
    ready[DATABASE_FINISH_OPEN] = finishOpen
    ready[DATABASE_NEEDS_PERSIST] = !existing?.byteLength
    ready[DATABASE_PERSIST] = createSerialDatabasePersistence(
      () => sqlite3.capi.sqlite3_js_db_export(ready),
      (bytes) => writeOpfsFile(directory, OPFS_DATABASE_FILE, bytes, 'sqlite-export'),
    )
    return ready
  } catch (error) {
    try { db?.close() } catch { /* preserve inspection/backup/binding failure */ }
    throw error
  }
}

/** 按 OPFS／kvvfs 选择后端；迁移及所需持久化完成后才返回可用数据库。 */
export const openTaskDatabase = async (): Promise<PersistentDatabase> => {
  let db: Database | null = null
  try {
    const sqlite3 = await loadSqliteEngine()
    const directory = await opfsDirectory()
    db = directory ? await openOpfsDatabase(sqlite3, directory) : await openKvvfsDatabase(sqlite3)
    if (!(DATABASE_STORAGE_KIND in db)) (db as PersistentDatabase)[DATABASE_STORAGE_KIND] = 'kvvfs'
    const beforeChanges = db.changes(true, true)
    const beforeSchema = rowsFor(db, 'PRAGMA schema_version')[0]?.schema_version
    migrateTaskDatabase(db)
    const persistent = db as PersistentDatabase
    const changed = beforeChanges !== db.changes(true, true)
      || beforeSchema !== rowsFor(db, 'PRAGMA schema_version')[0]?.schema_version
    // 文件型后端的 COMMIT 只更新内存，还需整库落盘；kvvfs 已由自身 VFS 持久化，无此钩子。
    if ((changed || persistent[DATABASE_NEEDS_PERSIST]) && persistent[DATABASE_PERSIST]) await persistent[DATABASE_PERSIST]()
    if (persistent[DATABASE_FINISH_OPEN]) await persistent[DATABASE_FINISH_OPEN]()
    return persistent
  } catch (error) {
    try { db?.close() } catch { /* preserve the initialization error */ }
    throw toLocalDatabaseError(error)
  }
}
