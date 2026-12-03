import { inject, onScopeDispose, provide, shallowRef, type InjectionKey } from 'vue'
import { toLocalDateTime } from '../../shared/time/localDateTime'
import type { ChecklistEditDraft } from './checklistDraft'

type DraftGroup = Map<string, ChecklistEditDraft>
type PendingEditor = { hasChanges: () => boolean; discard: () => void }
type DraftRegistry<T> = { items: Set<T>; notify: () => void }
const draftGroupsKey: InjectionKey<DraftRegistry<DraftGroup>> = Symbol('checklist-edit-drafts')
const pendingEditorsKey: InjectionKey<DraftRegistry<PendingEditor>> = Symbol('pending-editor-drafts')
const newChecklistEditorsKey: InjectionKey<DraftRegistry<PendingEditor>> = Symbol('new-checklist-drafts')

function registerDraft<T>(registry: DraftRegistry<T> | null, draft: T): T {
  if (!registry) return draft
  registry.items.add(draft)
  registry.notify()
  onScopeDispose(() => {
    registry.items.delete(draft)
    registry.notify()
  })
  return draft
}

export function usePendingEditorDraft(hasChanges: () => boolean, discard: () => void) {
  registerDraft(inject(pendingEditorsKey, null), { hasChanges, discard })
}

export function useNewChecklistDraftGuard(hasChanges: () => boolean, discard: () => void) {
  const registry = inject(newChecklistEditorsKey, null) ?? inject(pendingEditorsKey, null)
  registerDraft(registry, { hasChanges, discard })
}

export function useChecklistEditDrafts(): DraftGroup {
  return registerDraft(inject(draftGroupsKey, null), new Map<string, ChecklistEditDraft>())
}

export function provideChecklistEditDrafts() {
  const groups = new Set<DraftGroup>()
  const editors = new Set<PendingEditor>()
  const newChecklistEditors = new Set<PendingEditor>()
  const revision = shallowRef(0)
  const notify = () => { revision.value++ }

  provide(draftGroupsKey, { items: groups, notify })
  provide(pendingEditorsKey, { items: editors, notify })
  provide(newChecklistEditorsKey, { items: newChecklistEditors, notify })

  const hasNewChecklistChanges = () => {
    void revision.value
    for (const editor of newChecklistEditors) if (editor.hasChanges()) return true
    return false
  }

  const discardNewChecklist = () => {
    for (const editor of newChecklistEditors) editor.discard()
    notify()
  }

  return {
    hasNewChecklistChanges,
    discardNewChecklist,
    hasChanges: () => {
      void revision.value
      if (hasNewChecklistChanges()) return true
      for (const editor of editors) if (editor.hasChanges()) return true
      for (const group of groups) for (const draft of group.values()) {
        const original = draft.original
        if (draft.editing && (draft.title !== original.title || draft.notes !== original.notes
          || draft.remindAt !== toLocalDateTime(original.remindAt) || draft.recurrenceMode !== original.recurrenceMode
          || draft.recurrenceRule !== original.recurrenceRule)) return true
      }
      return false
    },
    discard: () => {
      discardNewChecklist()
      for (const editor of editors) editor.discard()
      for (const group of groups) {
        for (const draft of group.values()) draft.editing = false
        group.clear()
      }
      notify()
    },
  }
}
