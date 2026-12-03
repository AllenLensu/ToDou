import { t } from '../../shared/i18n'
import { optionalDateInput, repairLegacyCalendarDay } from '../../shared/time/persistedDate'
import {
  CHECKLIST_RECURRENCE_MODES,
  type ChecklistItem,
  type ChecklistItemInput,
} from './checklistModel'
import { type SqlRow } from '../../shared/database/types'
import { enumReader, textValue } from '../../shared/database/transform'

export const checklistColumns = 'id, task_id, title, notes, completed, remind_at, recurrence_rule, recurrence_mode, created_at, updated_at, deleted_at'
export const checklistInsertTarget = `checklist_items (${checklistColumns}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
export const checklistValues = (item: ChecklistItem) => [
  item.id, item.taskId, item.title, item.notes, item.completed ? 1 : 0, item.remindAt,
  item.recurrenceRule, item.recurrenceMode, item.createdAt, item.updatedAt, item.deletedAt,
]

export const recurrenceModeValue = enumReader(CHECKLIST_RECURRENCE_MODES, 'independent')

export const normalizeChecklistInput = (
  input: Partial<ChecklistItemInput> & { title?: string },
): ChecklistItemInput => {
  const title = input.title?.trim() ?? ''
  if (!title) throw new Error(t('检查项标题不能为空'))
  const recurrenceMode = input.recurrenceMode ?? 'independent'
  if (!CHECKLIST_RECURRENCE_MODES.includes(recurrenceMode)) throw new Error(t('未知检查项重复模式: {0}', recurrenceMode))
  return {
    title,
    notes: input.notes?.trim() || null,
    completed: Boolean(input.completed),
    remindAt: optionalDateInput(input.remindAt),
    recurrenceRule: input.recurrenceRule?.trim() || null,
    recurrenceMode,
  }
}

export const checklistFromRow = (row: SqlRow): ChecklistItem => ({
  id: textValue(row.id) ?? '',
  taskId: textValue(row.task_id) ?? '',
  title: textValue(row.title) ?? '',
  notes: textValue(row.notes),
  completed: Number(row.completed ?? 0) === 1,
  remindAt: repairLegacyCalendarDay(textValue(row.remind_at)),
  recurrenceRule: textValue(row.recurrence_rule),
  recurrenceMode: recurrenceModeValue(row.recurrence_mode),
  createdAt: repairLegacyCalendarDay(textValue(row.created_at)) ?? '',
  updatedAt: repairLegacyCalendarDay(textValue(row.updated_at)) ?? '',
  deletedAt: repairLegacyCalendarDay(textValue(row.deleted_at)),
})
