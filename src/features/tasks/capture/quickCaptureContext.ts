import { computed, readonly, type ComputedRef, type Ref } from 'vue'
import { createInjection } from '../../../shared/ui/injection'
import type { QuickAddInput, QuickAddReminderDraft } from './quickAddTime'
import type { QuickCaptureControls } from './useQuickCapture'

export interface QuickCaptureContext {
  batch?: QuickCaptureControls['batch']
  title: Readonly<Ref<string>>
  reminder: Readonly<QuickAddReminderDraft>
  canQuickAdd: ComputedRef<boolean>
  setTitle: (value: string) => void
  updateReminder: (changes: Partial<QuickAddReminderDraft>) => void
  clearReminder: () => void
  previewReminder: (local: string) => string
  submit: (input?: QuickAddInput) => Promise<void> | void
}

const quickCapture = createInjection<QuickCaptureContext>('quickCapture')
export const quickCaptureContextKey = quickCapture.key

export function provideQuickCapture(
  capture: QuickCaptureControls,
  isDatabaseReady: Readonly<Ref<boolean>>,
): QuickCaptureContext {
  return quickCapture.provide({
    batch: capture.batch,
    title: readonly(capture.title),
    reminder: readonly(capture.reminder),
    canQuickAdd: computed(() => isDatabaseReady.value && !capture.busy.value),
    setTitle: capture.setTitle,
    updateReminder: capture.updateReminder,
    clearReminder: capture.clearReminder,
    previewReminder: capture.previewQuickReminder,
    submit: capture.submit,
  })
}

export function useQuickCaptureContext(): QuickCaptureContext {
  return quickCapture.required('useQuickCaptureContext requires a QuickCapture provider')
}
