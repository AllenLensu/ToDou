import type { createRecurrenceStorage } from '../recurrence/recurrenceStore'
import type { RecurrenceScope } from '../recurrence/recurrence'
import type { createStoreHelpers } from '../../../shared/database/helpers'
import type { Task, TaskInput } from '../taskModel'
import type { TaskStore } from '../../../shared/database/types'
import { bindForTask, insertTaskRow, normalizeTaskInput, taskUpdateAssignments } from '../taskRows'
import { nowIso, newId } from '../../../shared/database/transform'
import { taskDateFields, writtenDateInput } from '../../../shared/time/persistedDate'
import type { createReminderStorage } from '../../reminders/reminderStorage'
import type { createRelationStorage } from '../relations/relationStorage'

type TaskSaveInput = Partial<TaskInput>

interface TaskCommandsOptions {
  edits: { batch: { taskId: string; id: string } | null }
  helpers: Pick<ReturnType<typeof createStoreHelpers>, 'db' | 'getById' | 'recordHistory' | 'setTags' | 'validateParent'>
  withTransaction: <T>(work: () => T) => T
  recurrence: ReturnType<typeof createRecurrenceStorage>
  relations: Omit<ReturnType<typeof createRelationStorage>, 'methods'>
  applyCompletionStrategy: (task: Task) => void
  clearChangedReminderCycle: ReturnType<typeof createReminderStorage>['clearChangedReminderCycle']
}

export function createTaskCommands({
  edits,
  helpers,
  withTransaction,
  recurrence,
  relations,
  applyCompletionStrategy,
  clearChangedReminderCycle,
}: TaskCommandsOptions) {
  const { db: storeDb, getById, recordHistory, setTags, validateParent } = helpers

  const writeTaskInTransaction = (current: Task | null, input: TaskSaveInput, recordUpdate = true,
    creation?: { id: string; timestamp: string }) => {
    const next = normalizeTaskInput(current ? { ...current, ...input } : input)
    for (const field of taskDateFields) next[field] = writtenDateInput(next[field], current?.[field])
    validateParent(current?.id ?? null, next.parentTaskId)
    if (next.recurrenceRule && !next.recurrenceSeriesId && current) next.recurrenceSeriesId = current.recurrenceSeriesId ?? current.id
    if (current && !next.recurrenceRule && !('recurrenceSeriesId' in input)) next.recurrenceSeriesId = null
    if (current && Object.entries(next).every(([key, value]) =>
      JSON.stringify(current[key as keyof Task]) === JSON.stringify(value))) return current
    const timestamp = creation?.timestamp ?? nowIso()
    const task: Task = current
      ? { ...current, ...next, updatedAt: timestamp }
      : {
          id: creation?.id ?? newId(),
          ...next,
          recurrenceSeriesId: next.recurrenceRule ? next.recurrenceSeriesId : null,
          createdAt: timestamp,
          updatedAt: timestamp,
          deletedAt: null,
        }
    if (!current && task.recurrenceRule && !task.recurrenceSeriesId) task.recurrenceSeriesId = task.id

    if (current) {
      if (recordUpdate) recordHistory(current, 'updated')
      storeDb.exec({
        sql: `UPDATE tasks SET ${taskUpdateAssignments} WHERE id = $id`,
        bind: { '$id': task.id, ...bindForTask(task), '$updatedAt': timestamp },
      })
    } else {
      insertTaskRow(storeDb, task)
      recordHistory(task, 'created')
    }
    if (current) clearChangedReminderCycle('task', task.id, current.remindAt, task.remindAt)
    setTags(task.id, task.tagIds)
    if (task.status === 'completed' && current?.status !== 'completed') applyCompletionStrategy(task)
    return task
  }

  const saveTaskWithRelations = async (id: string | null, input: TaskSaveInput, relatedTaskIds?: string[], editBatchId?: string, scope: RecurrenceScope = 'this') => {
    const current = id ? getById(id) : null
    input = await recurrence.prepare(current,input,scope)
    const sameBatch = Boolean(id && editBatchId && edits.batch?.taskId === id && edits.batch.id === editBatchId)
    const separateAction = current !== null && input.status !== undefined && input.status !== current.status
    const recordUpdate = !sameBatch || separateAction
    let changed = false
    const saved = withTransaction(() => {
      const task = writeTaskInTransaction(current, input, recordUpdate)
      const before = current ? relations.currentRelationIds(current.id).sort() : []
      const normalizedRelationIds = relations.normalizeRelationIds(task.id, relatedTaskIds ?? before)
      const relationsChanged = JSON.stringify(before) !== JSON.stringify([...normalizedRelationIds].sort())
      changed = task !== current || relationsChanged
      if (current && task === current && relationsChanged && recordUpdate) recordHistory(current, 'updated')
      if (!current || before.length || normalizedRelationIds.length) {
        relations.replaceTaskRelationsInTransaction(task.id, normalizedRelationIds, task === current && relationsChanged ? nowIso() : task.updatedAt)
      }
      return task
    })
    if (changed) edits.batch = editBatchId && !separateAction ? { taskId: saved.id, id: editBatchId } : null
    if ((saved.status === 'completed') !== (current?.status === 'completed')) await recurrence.generate(new Date(), true)
    return saved
  }

  const methods: Pick<TaskStore,
  'createTask' | 'createTasks' | 'updateTask' | 'saveTask'
> = {
    async createTask(input) {
      return saveTaskWithRelations(null, input, [])
    },

    async createTasks(inputs) {
      // The default list sorts simultaneous edits by ID. Assign sorted UUIDs in pasted order
      // so this transaction reads back the same way on every device, including after sync.
      const ids = inputs.map(() => newId()).sort()
      const timestamp = nowIso()
      const created: Task[] = []
      for (const [index, { title, remindAt, planDay }] of inputs.entries()) {
        const identity = { id: ids[index]!, timestamp }
        created.push(writeTaskInTransaction(null, { title, remindAt, planDay }, true, identity))
      }
      if (created.length) edits.batch = null
      return created
    },

    async updateTask(id, input) {
      return saveTaskWithRelations(id, input)
    },

    async saveTask(id, input, relatedTaskIds, editBatchId, scope) {
      return saveTaskWithRelations(id, input, relatedTaskIds, editBatchId, scope)
    },
  }
  return { methods, saveTaskWithRelations }
}
