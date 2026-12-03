

/** How a recurring checklist item gets its next occurrence. */
export const CHECKLIST_RECURRENCE_MODES = ['independent', 'follow_task'] as const

export type ChecklistRecurrenceMode = (typeof CHECKLIST_RECURRENCE_MODES)[number]

export interface ChecklistItem {
  id: string
  taskId: string
  title: string
  notes: string | null
  completed: boolean
  remindAt: string | null
  recurrenceRule: string | null
  recurrenceMode: ChecklistRecurrenceMode
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

export type ChecklistItemInput = Pick<
  ChecklistItem,
  'title' | 'notes' | 'completed' | 'remindAt' | 'recurrenceRule' | 'recurrenceMode'
>
