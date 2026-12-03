import { createInjection } from '../../shared/ui/injection'
import type { ChecklistItem } from './checklistModel'
import type { SaveChecklistItem } from './checklistDraft'
import type { NewChecklistPayload } from './useChecklistWorkflow'

export interface ChecklistActionsContext {
  addItem: (payload: NewChecklistPayload) => Promise<boolean>
  saveItem: SaveChecklistItem
  toggleItem: (item: ChecklistItem) => Promise<void> | void
  removeItem: (item: ChecklistItem) => Promise<void> | void
}

export const { provide: provideChecklistActions, optional: useOptionalChecklistActions } =
  createInjection<ChecklistActionsContext>('checklistActions')
