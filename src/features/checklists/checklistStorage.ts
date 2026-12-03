import { t } from '../../shared/i18n'
import type { createChecklistRecurrenceStorage } from './checklistRecurrenceStore'
import type { createRecurrenceStorage } from '../tasks/recurrence/recurrenceStore'
import { rowsFor } from '../../shared/database/database'
import type { createStoreHelpers } from '../../shared/database/helpers'
import type { ChecklistItem } from './checklistModel'
import type { TaskStore } from '../../shared/database/types'
import { checklistColumns, checklistFromRow, checklistInsertTarget, checklistValues, normalizeChecklistInput } from './checklistRows'
import { nowIso, newId } from '../../shared/database/transform'
import type { createReminderStorage } from '../reminders/reminderStorage'

interface ChecklistStorageOptions {
  helpers: Pick<ReturnType<typeof createStoreHelpers>, 'db' | 'getById' | 'listChecklistRows' | 'listActiveChecklist'>
  withTransaction: <T>(work: () => T) => T
  recurrence: ReturnType<typeof createRecurrenceStorage>
  checklistRecurrence: ReturnType<typeof createChecklistRecurrenceStorage>
  clearChangedReminderCycle: ReturnType<typeof createReminderStorage>['clearChangedReminderCycle']
}

export function createChecklistStorage({
  helpers,
  withTransaction,
  recurrence,
  checklistRecurrence,
  clearChangedReminderCycle,
}: ChecklistStorageOptions): Pick<TaskStore,
  'listChecklistItems' | 'listChecklistSeriesRoots' | 'listAllChecklistItems' | 'createChecklistItem' | 'updateChecklistItem' | 'deleteChecklistItem'
> {
  const { db: storeDb, getById, listChecklistRows } = helpers
  return {
    async listChecklistItems(taskId) {
      getById(taskId)
      return listChecklistRows(taskId)
    },

    async listChecklistSeriesRoots(ids) {
      const rows = await rowsFor(storeDb, `SELECT ${checklistColumns} FROM checklist_items
        WHERE id IN (SELECT value FROM json_each($ids))`, { '$ids': JSON.stringify(ids) })
      return rows.map(checklistFromRow)
    },

    async listAllChecklistItems() {
      return helpers.listActiveChecklist()
    },

    async createChecklistItem(taskId, input) {
      const parent = getById(taskId)
      if (parent.deletedAt) throw new Error(t('已删除任务不能添加检查项'))
      const item = normalizeChecklistInput(input)
      const timestamp = nowIso()
      let created: ChecklistItem = {
        id: newId(), taskId, ...item, createdAt: timestamp, updatedAt: timestamp, deletedAt: null,
      }
      created = { ...created, ...checklistRecurrence.prepare(null, created) }
      storeDb.exec({ sql: `INSERT INTO ${checklistInsertTarget}`, bind: checklistValues(created) })
      return created
    },

    async updateChecklistItem(id, input, scope = 'this') {
      const row = rowsFor(storeDb, `SELECT ${checklistColumns} FROM checklist_items WHERE id = $id`, { '$id': id })[0]
      if (!row) throw new Error(t('检查项不存在'))
      const current = checklistFromRow(row)
      let next = normalizeChecklistInput({
        title: 'title' in input ? input.title : current.title,
        notes: 'notes' in input ? input.notes : current.notes,
        completed: 'completed' in input ? input.completed : current.completed,
        remindAt: 'remindAt' in input ? input.remindAt : current.remindAt,
        recurrenceRule: 'recurrenceRule' in input ? input.recurrenceRule : current.recurrenceRule,
        recurrenceMode: 'recurrenceMode' in input ? input.recurrenceMode : current.recurrenceMode,
      })
      next = checklistRecurrence.prepare(current, { ...current, ...next }, scope)
      const updatedAt = nowIso()
      withTransaction(() => {
        storeDb.exec({
          sql: `UPDATE checklist_items SET title = $title, notes = $notes, completed = $completed,
              remind_at = $remindAt, recurrence_rule = $recurrenceRule, recurrence_mode = $recurrenceMode,
              updated_at = $updatedAt WHERE id = $id`,
          bind: {
            '$id': id, '$title': next.title, '$notes': next.notes, '$completed': next.completed ? 1 : 0,
            '$remindAt': next.remindAt, '$recurrenceRule': next.recurrenceRule,
            '$recurrenceMode': next.recurrenceMode, '$updatedAt': updatedAt,
          },
        })
        if (next.recurrenceMode !== current.recurrenceMode) recurrence.updateChecklistMode(current, next.recurrenceMode)
        clearChangedReminderCycle('checklist', id, current.remindAt, next.remindAt)
      })
      if (next.completed !== current.completed) checklistRecurrence.generate(new Date(), true)
      return { ...current, ...next, updatedAt }
    },

    async deleteChecklistItem(id) {
      const existing = rowsFor(storeDb, 'SELECT id FROM checklist_items WHERE id = $id', { '$id': id })[0]
      if (!existing) throw new Error(t('检查项不存在'))
      storeDb.exec({ sql: 'UPDATE checklist_items SET deleted_at = $deletedAt, updated_at = $deletedAt WHERE id = $id', bind: { '$id': id, '$deletedAt': nowIso() } })
    },
  }
}
