import type { ChecklistItem, ChecklistRecurrenceMode } from './checklistModel'
import type { TaskStatus } from '../tasks/taskModel'
import type { RecurrenceScope } from '../tasks/recurrence/recurrence'

export type ChecklistRow = ChecklistItem & { taskTitle: string; parentStatus: TaskStatus }

export type ChecklistEdit = Partial<Pick<ChecklistItem, 'title' | 'notes' | 'remindAt' | 'recurrenceMode' | 'recurrenceRule'>>

export type SaveChecklistItem = (id: string, changes: ChecklistEdit, scope?: RecurrenceScope) => Promise<boolean>

/** 总览的虚拟行卸载时仍保留编辑状态；仅在成功保存或取消后移除。 */
export type ChecklistEditDraft = ChecklistDraft & {
  editing: boolean
  saving: boolean
  rescheduleScope: RecurrenceScope | ''
  titleError: string
  reminderError: string
  rescheduleScopeError: string
  original: Omit<ChecklistDraft, 'remindAt'> & { remindAt: string | null }
}

export type ChecklistDraft = {
  title: string
  notes: string
  remindAt: string
  recurrenceRule: string
  recurrenceMode: ChecklistRecurrenceMode
}

export function emptyChecklistDraft(): ChecklistDraft {
  return { title: '', notes: '', remindAt: '', recurrenceRule: '', recurrenceMode: 'independent' }
}
