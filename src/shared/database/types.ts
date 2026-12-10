import type { TaskTemplate } from '../../features/templates/taskTemplate'
import type { RecurrenceScope } from '../../features/tasks/recurrence/recurrence'
import type { SqlValue } from '@sqlite.org/sqlite-wasm'
import type { FieldChange, FieldValue } from '../../features/sync/fieldMerge'
import type { UiTheme } from '../../features/settings/appearance/themeModel'
import type { ReminderSettings, ReminderRuntimeStateMap } from '../../features/reminders/reminderModel'
import type { ParentCompletionStrategy, Task, TaskInput } from '../../features/tasks/taskModel'
import type { ChecklistItem, ChecklistItemInput } from '../../features/checklists/checklistModel'
import type { ChecklistRow } from '../../features/checklists/checklistDraft'
import type { TaskRelation } from '../../features/tasks/relations/relationModel'
import type { Category, Tag } from '../../features/tags/taxonomyModel'
import type { HistoryTextField, TaskHistoryEntry } from '../../features/tasks/history/historyModel'
import type { SyncSnapshot } from '../../features/sync/syncSnapshot'
import type { LocalDataExport } from '../../features/recovery/localDataExport'

/** A task setting is independently timestamped so it can be merged by key. */
export interface TaskSetting {
  key: string
  value: string
  updatedAt: string
}

export type TaskOverview = { tasks: Task[]; deletedTasks: Task[]; allChecklistItems: ChecklistRow[] }

/** 写操作完成所需持久化后才兑现 Promise；读操作先等待已入队写入，不绕过保存过程。 */
export interface TaskStore {
  /** 传入上次未修改的工作区任务数组时，可复用仍有效的列表行。 */
  readTaskOverview(previousTasks?: readonly Task[]): Promise<TaskOverview>
  listTasks(): Promise<Task[]>
  listDeletedTasks(): Promise<Task[]>
  listTemplates(): Promise<TaskTemplate[]>
  saveTemplate(template: TaskTemplate): Promise<void>
  deleteTemplate(id: string): Promise<void>
  applyTemplate(id: string, day: string): Promise<Task>
  createTask(input: Partial<TaskInput> & Pick<TaskInput, 'title'>): Promise<Task>
  createTasks(inputs: readonly Pick<TaskInput, 'title' | 'remindAt' | 'planDay'>[]): Promise<Task[]>
  updateTask(id: string, input: Partial<TaskInput>): Promise<Task>
  saveTask(id: string | null, input: Partial<TaskInput>, relatedTaskIds: string[], editBatchId?: string, scope?: RecurrenceScope): Promise<Task>
  generateTaskOccurrences(now?: Date): Promise<number>
  rescheduleTaskOccurrence(id: string, input: Pick<Partial<TaskInput>, 'dueAt'|'remindAt'>, scope: RecurrenceScope): Promise<Task>
  createTaskOccurrence(taskId: string, occurrenceAt?: string): Promise<Task>
  deleteTask(id: string): Promise<void>
  permanentlyDeleteTask(id: string): Promise<void>
  restoreTask(id: string): Promise<Task>
  listChecklistItems(taskId: string): Promise<ChecklistItem[]>
  listChecklistSeriesRoots(ids: string[]): Promise<ChecklistItem[]>
  /** Undeleted checklist items whose owning task is also undeleted. */
  listAllChecklistItems(): Promise<ChecklistItem[]>
  createChecklistItem(taskId: string, input: Partial<ChecklistItemInput> & Pick<ChecklistItemInput, 'title'>): Promise<ChecklistItem>
  updateChecklistItem(id: string, input: Partial<ChecklistItemInput>, scope?: RecurrenceScope): Promise<ChecklistItem>
  deleteChecklistItem(id: string): Promise<void>
  listTaskRelations(taskId: string): Promise<TaskRelation[]>
  listTaskRelationChanges(): Promise<TaskRelation[]>
  linkTasks(taskId: string, relatedTaskId: string): Promise<TaskRelation>
  unlinkTasks(taskId: string, relatedTaskId: string): Promise<void>
  setTaskRelations(taskId: string, relatedTaskIds: string[]): Promise<void>
  getDefaultCompletionStrategy(): Promise<ParentCompletionStrategy | null>
  setDefaultCompletionStrategy(strategy: ParentCompletionStrategy): Promise<void>
  getUiTheme(): Promise<UiTheme>
  setUiTheme(theme: UiTheme): Promise<UiTheme>
  getReminderSettings(): Promise<ReminderSettings>
  setReminderSettings(settings: Partial<ReminderSettings>): Promise<ReminderSettings>
  getReminderRuntimeState(): Promise<ReminderRuntimeStateMap>
  setReminderRuntimeState(state: ReminderRuntimeStateMap): Promise<void>
  listHistory(taskId: string): Promise<TaskHistoryEntry[]>
  restoreHistory(taskId: string, historyId: string, field?: HistoryTextField): Promise<Task>
  listCategories(): Promise<Category[]>
  createCategory(name: string, completionStrategy?: ParentCompletionStrategy | null, followUpMinutes?: number | null): Promise<Category>
  updateCategory(id: string, input: { name?: string; completionStrategy?: ParentCompletionStrategy | null; followUpMinutes?: number | null }): Promise<Category>
  listTags(): Promise<Tag[]>
  createTag(name: string): Promise<Tag>
  renameTag(id: string, name: string): Promise<Tag>
  deleteTag(id: string): Promise<void>
  /** Export all syncable rows, including tombstones. */
  exportSyncSnapshot(): Promise<SyncSnapshot>
  /** Apply a snapshot already produced by the storage-independent merge layer. */
  applySyncSnapshot(snapshot: SyncSnapshot): Promise<void>
  enableFieldSync(scope: string): Promise<void>
  /** 冻结可重试的待传版本；generation 随网络结果回传，用于拒绝恢复前的旧结果。 */
  prepareFieldSync(scope: string): Promise<{ changes: FieldChange[]; seen: string[]; generation: string; restoreId?: string }>
  finishFieldSync(scope: string, incoming: Array<{ name: string; changes: FieldChange[] }>,
    sent: FieldChange[], acknowledged: string[], expectedGeneration?: string,
    checkpoint?: import('../../features/sync/syncCheckpoint').CheckpointCommit): Promise<void>
  readFieldSyncReceipt(scope: string, name: string): Promise<string | null>
  fieldSyncStatus(scope: string): Promise<{ generation: string | null; pending: number; conflicts: Array<{ key: string; versions: FieldChange[] }>; lastSuccess: string | null; paused: boolean; restoreId?: string }>
  fieldSyncPendingDetails(scope: string, offset?: number): Promise<import('../../features/sync/pendingSyncDetails').PendingDetailsPage>
  chooseSyncField(scope: string, key: string, value: FieldValue): Promise<void>
  exportLocalData(): Promise<LocalDataExport>
  replaceLocalData(snapshot: SyncSnapshot): Promise<void>
  restoreTaskFromBackup(snapshot: SyncSnapshot, taskId: string): Promise<Task>
  /** Observes committed changes to the data included in a local export. */
  onDataSaved(listener: () => void): () => void
  /** 持久化失败后保持禁写，直至重新打开数据库；此标志可同步读取。 */
  getLocalWriteRevision(): number
  isRecoveryRequired(): boolean
  /** Stops accepting writes immediately and resolves after queued writes and database close. */
  close(): Promise<void>
}

export type SqlRow = Record<string, SqlValue>
