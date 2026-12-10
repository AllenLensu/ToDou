import { t } from '../i18n'
import { createChecklistRecurrenceStorage } from '../../features/checklists/checklistRecurrenceStore'
import { createRecurrenceStorage } from '../../features/tasks/recurrence/recurrenceStore'
import { DATABASE_PERSIST, openTaskDatabase } from './database'
import type { Database } from '@sqlite.org/sqlite-wasm'
import { createStoreHelpers } from './helpers'
import { writeTransaction } from './transaction'
import { createTaskOverview } from './taskOverview'
import { installFieldCapture } from '../../features/sync/fieldSyncCapture'
import type { TaskStore } from './types'
import type { LocalDataExport } from '../../features/recovery/localDataExport'
import { nowIso } from './transform'
import { createReminderStorage } from '../../features/reminders/reminderStorage'
import { createRelationStorage } from '../../features/tasks/relations/relationStorage'
import { createSnapshotStorage } from '../../features/sync/snapshotStorage'
import { validateLocalSnapshot } from '../../features/recovery/localDataTransfer'
import { restoreBackupTask } from '../../features/recovery/restoreBackupTask'
import { createTemplateStorage } from '../../features/templates/templateStorage'
import { createChecklistStorage } from '../../features/checklists/checklistStorage'
import { createCompletionStorage } from '../../features/tasks/status/completionStorage'
import { createThemeStorage } from '../../features/settings/themeStorage'
import { createHistoryStorage } from '../../features/tasks/history/historyStorage'
import { createTaxonomyStorage } from '../../features/tags/taxonomyStorage'
import { createTrashStorage } from '../../features/tasks/trash/trashStorage'
import { createTaskCommands } from '../../features/tasks/editor/taskCommands'
import { createTaskOccurrenceStorage } from '../../features/tasks/recurrence/taskOccurrenceStorage'

export { CHECKLIST_RECURRENCE_MODES } from '../../features/checklists/checklistModel'
export { PARENT_COMPLETION_STRATEGIES, TASK_PRIORITIES, TASK_STATUSES } from '../../features/tasks/taskModel'
export type { Category, Tag } from '../../features/tags/taxonomyModel'
export type { ChecklistItem, ChecklistItemInput, ChecklistRecurrenceMode } from '../../features/checklists/checklistModel'
export type { HistoryOperation, TaskSnapshot, TaskHistoryEntry } from '../../features/tasks/history/historyModel'
export type { ParentCompletionStrategy, Task, TaskInput, TaskPriority, TaskStatus } from '../../features/tasks/taskModel'
export type { TaskRelation, TaskRelationKind } from '../../features/tasks/relations/relationModel'
export type { TaskStore, TaskSetting } from './types'
export type { ReminderSettings, TaskReminderSettings } from '../../features/reminders/reminderModel'
export type { SyncSnapshot } from '../../features/sync/syncSnapshot'

// 业务存储统一维护任务、历史及同步元数据；公开写操作经队列提交并完成所需落盘后才返回。

export class PersistenceRecoveryError extends Error {
  constructor(cause?: unknown) {
    super(t('保存失败，已停止后续写入。请保留草稿并重新打开最后成功保存的数据后重试。'), { cause })
    this.name = 'PersistenceRecoveryError'
  }
}

export const createTaskStore = async (): Promise<TaskStore> => {
  const database = await openTaskDatabase()
  return createTaskStoreFromDatabase(database, database[DATABASE_PERSIST])
}

export const createTaskStoreFromDatabase = (db: Database, persistDatabase?: () => Promise<void>): TaskStore => {
  installFieldCapture(db)
  const helpers = createStoreHelpers(db)
  const { db: storeDb, listByDeleted } = helpers
  const overview = createTaskOverview(helpers)

  // 内层保存点允许复合业务操作整体回滚，不代表数据库文件已经持久化。
  const withTransaction = <T>(work: () => T) => writeTransaction(storeDb, 'savepoint', work)

  const relationStorage = createRelationStorage(helpers, withTransaction)

  const reminderStorage = createReminderStorage(helpers)
  const { clearChangedReminderCycle } = reminderStorage

  const recurrence = createRecurrenceStorage(helpers, clearChangedReminderCycle)
  const checklistRecurrence = createChecklistRecurrenceStorage(helpers, clearChangedReminderCycle)
  const completionStorage = createCompletionStorage(helpers, checklistRecurrence)
  const { applyCompletionStrategy } = completionStorage

  const edits: { batch: { taskId: string; id: string } | null } = { batch: null }
  const taskCommands = createTaskCommands({
    edits,
    helpers,
    withTransaction,
    recurrence,
    relations: relationStorage,
    applyCompletionStrategy,
    clearChangedReminderCycle,
  })
  const { saveTaskWithRelations } = taskCommands

  const { exportSyncSnapshot, applySyncSnapshot, replaceValidatedSnapshot, fields } = createSnapshotStorage(helpers, withTransaction)

  let recoveryRequired = false
  const ready = Promise.resolve().then(async () => {
    const repaired = withTransaction(fields.reconcileConflictOrder)
    if (repaired && persistDatabase) {
      try { await persistDatabase() } catch (error) {
        recoveryRequired = true
        throw new PersistenceRecoveryError(error)
      }
    }
  })
  // Calls await the original rejection; opening and immediately closing also stays safe.
  void ready.catch(() => {})

  const savedData = new EventTarget()
  const store: TaskStore = {
    async readTaskOverview(previousTasks) { return overview.read(previousTasks) },
    async listTasks() { return listByDeleted(false) },
    async listDeletedTasks() { return listByDeleted(true) },

    ...createTemplateStorage(helpers, () => store),
    ...taskCommands.methods,

    ...createTaskOccurrenceStorage({
      helpers,
      withTransaction,
      recurrence,
      checklistRecurrence,
      saveTaskWithRelations,
    }),

    ...createTrashStorage(helpers, withTransaction, fields),
    ...createChecklistStorage({
      helpers,
      withTransaction,
      recurrence,
      checklistRecurrence,
      clearChangedReminderCycle,
    }),

    ...relationStorage.methods,
    ...completionStorage.methods,

    ...createThemeStorage(helpers),
    ...reminderStorage.methods,

    ...createHistoryStorage({
      helpers,
      withTransaction,
      clearChangedReminderCycle,
      applyCompletionStrategy,
    }),

    ...createTaxonomyStorage(helpers),

    restoreTaskFromBackup(snapshot, taskId) { return restoreBackupTask(helpers, snapshot, taskId) },

    async exportSyncSnapshot() {
      return exportSyncSnapshot()
    },

    async applySyncSnapshot(snapshot) {
      applySyncSnapshot(snapshot)
    },

    async exportLocalData(): Promise<LocalDataExport> {
      return {
        format: 'todou-local',
        version: 1,
        schemaVersion: 9,
        exportedAt: nowIso(),
        snapshot: exportSyncSnapshot(),
      }
    },

    async replaceLocalData(snapshot) {
      replaceValidatedSnapshot(validateLocalSnapshot(snapshot))
    },

    async enableFieldSync(scope) { fields.enable(scope) },
    async prepareFieldSync(scope) { return fields.prepare(scope) },
    readFieldSyncReceipt: fields.readReceipt,
    async finishFieldSync(scope, incoming, sent, acknowledged, generation, checkpoint) {
      fields.finish(scope, incoming, sent, acknowledged, generation, checkpoint)
    },
    async fieldSyncStatus(scope) { return fields.status(scope) },
    async fieldSyncPendingDetails(scope, offset) { return fields.pendingDetails(scope, offset) },
    async chooseSyncField(scope, key, value) { fields.choose(scope, key, value) },

    onDataSaved(listener) {
      savedData.addEventListener('saved', listener)
      return () => savedData.removeEventListener('saved', listener)
    },
    getLocalWriteRevision() { return localWriteRevision },
    isRecoveryRequired() { return recoveryRequired },

    async close() {
      storeDb.close()
    },
  }

  const persistedMethods = new Set<keyof TaskStore>([
    'saveTemplate', 'deleteTemplate', 'applyTemplate', 'createTask', 'createTasks', 'updateTask', 'saveTask', 'generateTaskOccurrences', 'rescheduleTaskOccurrence', 'createTaskOccurrence', 'deleteTask', 'restoreTask',
    'permanentlyDeleteTask', 'restoreTaskFromBackup', 'createChecklistItem', 'updateChecklistItem', 'deleteChecklistItem', 'linkTasks', 'unlinkTasks',
    'setTaskRelations', 'setDefaultCompletionStrategy', 'setUiTheme', 'setReminderSettings', 'setReminderRuntimeState',
    'restoreHistory', 'createCategory', 'updateCategory', 'createTag', 'renameTag', 'deleteTag', 'applySyncSnapshot', 'replaceLocalData',
    'enableFieldSync', 'prepareFieldSync', 'finishFieldSync', 'chooseSyncField',
  ])
  // 写事务与其后的异步落盘共用队列，避免下一次写入污染本次持久化镜像。
  let queue: Promise<void> = Promise.resolve()
  let localWriteRevision = 0
  let closed = false
  return new Proxy(store, {
    get(target, property, receiver) {
      const value = Reflect.get(target, property, receiver)
      if (typeof value !== 'function' || property === 'isRecoveryRequired' || property === 'getLocalWriteRevision' || property === 'onDataSaved') return value
      if (property === 'close') return () => {
        closed = true
        const closing = queue.then(() => ready).catch(() => {}).then(() => store.close())
        // Existing callers need not wait; a window handoff must observe close failures.
        void closing.catch(() => {})
        return closing
      }
      // 读操作等待调用时已入队的写入完成；恢复标志单独同步读取，不进入此等待。
      if (!persistedMethods.has(property as keyof TaskStore)) return async (...args: unknown[]) => {
        await queue
        await ready
        if (closed) throw new Error(t('本地数据库已关闭'))
        return (value as (...values: unknown[]) => Promise<unknown>).apply(target, args)
      }
      return (...args: unknown[]) => {
        if (closed) return Promise.reject(new Error(t('本地数据库已关闭')))
        // Include queued user writes even while their SQLite transaction has yet to start.
        const onlySyncMetadata = property === 'enableFieldSync' || property === 'prepareFieldSync'
          || (property === 'finishFieldSync' && Array.isArray(args[1]) && args[1].length === 0)
        if (!onlySyncMetadata) localWriteRevision++
        const result = queue.then(async () => {
          await ready
          if (recoveryRequired) throw new PersistenceRecoveryError()
          const before = storeDb.changes(true, true)
          let result: unknown
          let images: ReturnType<typeof fields.recordLocal> | undefined
          // 整体替换、字段合并及冲突选择自行维护同步状态，不再捕获为新的本机编辑。
          // 遗留 applySyncSnapshot 不在此列，仍按本机变更捕获。
          const externalWrite = property === 'replaceLocalData' || property === 'finishFieldSync' || property === 'chooseSyncField'
          const previousEditBatch = edits.batch
          storeDb.exec('BEGIN IMMEDIATE')
          try {
            if (externalWrite) storeDb.exec('INSERT INTO skip_field_capture VALUES (1)')
            result = await (value as (...values: unknown[]) => Promise<unknown>).apply(target, args)
            if (externalWrite) storeDb.exec('DELETE FROM skip_field_capture')
            else images = fields.recordLocal()
            storeDb.exec('COMMIT')
          } catch (cause) {
            edits.batch = previousEditBatch
            try { storeDb.exec('ROLLBACK') } catch { /* retain the operation failure */ }
            const message = cause instanceof Error ? cause.message : String(cause)
            // 存储 I/O 或容量错误同样禁写；普通业务校验失败只回滚本次事务。
            if (/SQLITE_(IOERR|FULL)|disk I\/O|disk is full|quota/i.test(message)) {
              recoveryRequired = true
              throw new PersistenceRecoveryError(cause)
            }
            throw cause
          }
          if (['deleteTask', 'permanentlyDeleteTask', 'restoreTask', 'restoreHistory', 'replaceLocalData'].includes(property as string)) edits.batch = null
          const after = storeDb.changes(true, true)
          overview.committed(before, after, images)
          // 调用入口已计入修订；标签空保存没有行变更，收回这次计数。
          if (property === 'renameTag' && after === before) localWriteRevision--
          // 文件型后端的 COMMIT 只更新内存，须等待导出落盘；失败禁写，重新打开最后成功数据后再用。
          if (persistDatabase && after !== before) {
            try { await persistDatabase() } catch (cause) {
              recoveryRequired = true
              throw new PersistenceRecoveryError(cause)
            }
          }
          if (!onlySyncMetadata && after !== before) {
            // An empty recurrence scan may seed sync metadata without changing exported rows.
            const changedRows = !images || [images.before, images.after].some(snapshot =>
              Object.values(snapshot).some(rows => rows.length > 0))
            if (changedRows) savedData.dispatchEvent(new Event('saved'))
          }
          return result
        })
        // 吞掉的仅是队列尾部拒绝，调用者仍收到原异常；禁写标志会拦住后续已排队写入。
        queue = result.then(() => undefined, () => undefined)
        return result
      }
    },
  })
}
