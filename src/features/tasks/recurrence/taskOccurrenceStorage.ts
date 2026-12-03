import { t } from '../../../shared/i18n'
import type { createChecklistRecurrenceStorage } from '../../checklists/checklistRecurrenceStore'
import type { createRecurrenceStorage } from './recurrenceStore'
import type { createStoreHelpers } from '../../../shared/database/helpers'
import type { Task } from '../taskModel'
import type { TaskStore } from '../../../shared/database/types'
import { insertTaskRow } from '../taskRows'
import { nowIso, newId } from '../../../shared/database/transform'
import { hasWallDate, readRecurrence, recurrenceDate } from './recurrence'
import { writtenDateInput } from '../../../shared/time/persistedDate'
import type { createTaskCommands } from '../editor/taskCommands'

interface TaskOccurrenceStorageOptions {
  helpers: Pick<ReturnType<typeof createStoreHelpers>, 'db' | 'getById' | 'recordHistory' | 'setTags'>
  withTransaction: <T>(work: () => T) => T
  recurrence: ReturnType<typeof createRecurrenceStorage>
  checklistRecurrence: ReturnType<typeof createChecklistRecurrenceStorage>
  saveTaskWithRelations: ReturnType<typeof createTaskCommands>['saveTaskWithRelations']
}

export function createTaskOccurrenceStorage({
  helpers,
  withTransaction,
  recurrence,
  checklistRecurrence,
  saveTaskWithRelations,
}: TaskOccurrenceStorageOptions): Pick<TaskStore, 'generateTaskOccurrences' | 'rescheduleTaskOccurrence' | 'createTaskOccurrence'> {
  const { db: storeDb, getById, recordHistory, setTags } = helpers
  return {
    async generateTaskOccurrences(now = new Date()) {
      return await recurrence.generate(now) + checklistRecurrence.generate(now)
    },

    async rescheduleTaskOccurrence(id, input, scope) {
      return saveTaskWithRelations(id, input, undefined, undefined, scope)
    },

    async createTaskOccurrence(taskId, occurrenceAt) {
      const source = getById(taskId)
      if (source.deletedAt) throw new Error(t('已删除任务不能创建重复期次'))
      let at = occurrenceAt
      if (hasWallDate(at)) {
        const root = source.recurrenceSeriesId && source.recurrenceSeriesId !== source.id ? getById(source.recurrenceSeriesId) : source
        const zone = readRecurrence(root.recurrenceRule)?.plan?.zone
        if (zone) at = recurrenceDate(at, zone)!
      }
      const timestamp = nowIso()
      const created: Task = {
        ...source,
        id: newId(),
        status: 'todo',
        recurrenceSeriesId: source.recurrenceSeriesId ?? source.id,
        occurrenceAt: writtenDateInput(at) ?? timestamp,
        createdAt: timestamp,
        updatedAt: timestamp,
        deletedAt: null,
      }
      withTransaction(() => {
        insertTaskRow(storeDb, created)
        setTags(created.id, created.tagIds)
        recordHistory(created, 'created')
      })
      return created
    },
  }
}
