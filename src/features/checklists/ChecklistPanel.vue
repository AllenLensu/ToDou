<script setup lang="ts">
import { computed, inject, reactive, useTemplateRef } from 'vue'
import { t } from '../../shared/i18n'
import { useDetailRowMotion } from '../../shared/ui/useDetailRowMotion'

// 当前任务的检查项编辑区：自身持有新建检查项草稿并通过 usePendingEditorDraft 纳入离开守卫；
// 提交、编辑及状态操作通过检查项上下文或显式事件交给工作区调用存储层。
import { emptyChecklistDraft, type ChecklistDraft, type SaveChecklistItem } from './checklistDraft'
import type { ChecklistItem } from './checklistModel'
import type { TaskStatus } from '../tasks/taskModel'
import NothingInput from '../../shared/ui/NothingInput.vue'
import ChecklistItemRow from './ChecklistItemRow.vue'
import { useChecklistEditDrafts, useNewChecklistDraftGuard } from './useChecklistEditDrafts'
import { checklistPreviewKey } from '../reminders/useReminderDisplay'
import { useOptionalChecklistActions } from './checklistContext'
import type { NewChecklistPayload } from './useChecklistWorkflow'
import ChecklistRecurrenceEditor from './ChecklistRecurrenceEditor.vue'

const props = defineProps<{
  selectedId?: string | null
  parentStatus?: TaskStatus
  items: ChecklistItem[]
  previewReminder?: (local: string) => string
  saveItem?: SaveChecklistItem
}>()

const emit = defineEmits<{
  toggle: [item: ChecklistItem]
  remove: [item: ChecklistItem]
  add: [payload: NewChecklistPayload]
}>()

const checklistActions = useOptionalChecklistActions()
const injectedPreview = inject(checklistPreviewKey, undefined)
const edits = useChecklistEditDrafts()
const draft = reactive<ChecklistDraft>(emptyChecklistDraft())

function resetDraft() {
  Object.assign(draft, emptyChecklistDraft())
}

function hasChanges() {
  return Boolean(draft.title || draft.notes || draft.remindAt || draft.recurrenceRule || draft.recurrenceMode !== 'independent')
}

useNewChecklistDraftGuard(hasChanges, resetDraft)

const reminderPreviewText = computed(() => {
  if (!draft.remindAt) return ''
  if (props.previewReminder) return props.previewReminder(draft.remindAt)
  if (injectedPreview && props.selectedId) return injectedPreview(null, props.selectedId, draft.remindAt, null)
  return ''
})

async function submitNewChecklist() {
  if (!draft.title.trim()) return
  const captured: NewChecklistPayload = {
    title: draft.title,
    notes: draft.notes,
    remindAt: draft.remindAt,
    recurrenceRule: draft.recurrenceRule,
    recurrenceMode: draft.recurrenceMode,
  }
  if (checklistActions) {
    if (await checklistActions.addItem(captured) && JSON.stringify(captured) === JSON.stringify(draft)) {
      resetDraft()
    }
    return
  }
  emit('add', captured)
  resetDraft()
}

function submitKeydown(event: KeyboardEvent) {
  if (event.key !== 'Enter') return
  event.preventDefault()
  if (event.isComposing || event.keyCode === 229) return
  void submitNewChecklist()
}

const panel = useTemplateRef<HTMLElement>('panel')

function prepareRowLeave(row: Element) {
  if (typeof document !== 'undefined' && row.contains(document.activeElement)) {
    const neighbor = [row.nextElementSibling, row.previousElementSibling].find(el => el && !el.hasAttribute('inert'))
    const edit = props.items.length ? neighbor?.querySelector<HTMLElement>('.checklist-edit-button') : null
    const target = edit ?? document.getElementById('todou-checklist-title')
    target?.focus({ preventScroll: true })
  }
}

const rowMotion = useDetailRowMotion({
  items: () => props.items,
  itemKey: item => (item as ChecklistItem).id,
  resolveList: () => panel.value?.querySelector<HTMLElement>(':scope > .selected-checklist') ?? null,
  resolvePanel: () => panel.value,
  onFocusBeforeLeave: prepareRowLeave,
})
</script>

<template>
  <section ref="panel" class="checklist-panel tw:max-w-[680px] tw:mt-section" :aria-label="t('检查项')">
    <div class="section-heading history-heading tw:flex tw:justify-between tw:items-start tw:gap-md tw:mb-md">
      <h2 class="tw:m-0 tw:text-text-display tw:text-subheading tw:font-medium tw:tracking-[-.025em] tw:leading-[1.3]">{{ t('检查项') }}</h2>
      <span class="save-hint tw:font-data tw:tracking-[.08em] tw:uppercase tw:text-dim tw:text-label">{{ t('{0} 项', items.length) }}</span>
    </div>
    <TransitionGroup :css="false" tag="div" class="selected-checklist tw:grid tw:gap-px" :role="items.length ? 'list' : undefined" :aria-label="items.length ? t('检查项列表') : undefined" @enter="rowMotion.enter" @before-leave="rowMotion.beforeLeave" @leave="rowMotion.leave">
      <div v-for="item in items" :key="item.id" :data-detail-row-key="item.id" class="detail-motion-row" role="listitem">
        <ChecklistItemRow :item="item" :parent-status="parentStatus" :save-item="saveItem" :edit-drafts="edits" @toggle="emit('toggle', item)" @remove="emit('remove', item)" />
      </div>
    </TransitionGroup>
    <div class="checklist-create tw:grid tw:gap-xs tw:le-500:grid-cols-[1fr]">
      <div class="checklist-quick-add tw:flex tw:items-end tw:gap-xs tw:[&>.nothing-input]:flex-1">
        <NothingInput id="todou-checklist-title" v-model="draft.title" :label="t('检查项')" type="text" :placeholder="t('按 Enter 添加')" variant="compact" @keydown="submitKeydown"  show-label/>
        <button class="button button-quiet button-pointer-feedback touch-target tw:px-[13px] tw:whitespace-nowrap" type="button" :aria-label="t('添加检查项')" @click="submitNewChecklist">{{ t('添加') }}</button>
      </div>
      <details class="advanced-fields checklist-options tw:m-0 tw:p-0 tw:[&>.nothing-input]:mb-sm">
        <summary class="advanced-summary tw:flex tw:items-center tw:gap-[12px] tw:min-h-[44px] tw:text-text tw:cursor-pointer tw:list-none tw:font-data tw:text-label tw:font-bold tw:leading-[normal] tw:tracking-[.06em] tw:uppercase tw:[transition:color_var(--motion-fast)_var(--ease-out)] tw:[.advanced-fields[open]_&]:mb-md">{{ t('提醒与重复') }}</summary>
        <NothingInput v-model="draft.remindAt" :label="t('检查项提醒时间')" type="datetime-local" :placeholder="t('无提醒')" variant="compact"  show-label/>
        <p v-if="reminderPreviewText" class="tw:text-muted tw:text-label" aria-live="polite">{{ reminderPreviewText }}</p>
        <ChecklistRecurrenceEditor v-model="draft.recurrenceRule" v-model:recurrence-mode="draft.recurrenceMode" :remind-at="draft.remindAt" />
      </details>
    </div>
  </section>
</template>
