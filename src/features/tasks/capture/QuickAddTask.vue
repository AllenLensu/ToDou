<script setup lang="ts">
import { feedbackText, t } from '../../../shared/i18n'

import { computed, inject, nextTick, shallowRef, useId, useTemplateRef, watch } from 'vue'
import { quickReminderPreviewKey } from '../../reminders/useReminderDisplay'
import { useQuickCaptureContext } from './quickCaptureContext'
import { QUICK_ADD_ID } from '../../settings/shortcuts/useKeyboardShortcuts'
import { fromLocalDateTime } from '../../../shared/time/localDateTime'
import { parseQuickAddTime } from './quickAddTime'
import BatchQuickAdd from './BatchQuickAdd.vue'
import NothingInput from '../../../shared/ui/NothingInput.vue'
import NotificationPermissionHint from '../../reminders/NotificationPermissionHint.vue'

const props = defineProps<{ now: Date; workspace?: boolean }>()
const emit = defineEmits<{ 'layout-change': [section: 'batch' | 'reminder', expanded: boolean, keyboard: boolean] }>()
const capture = useQuickCaptureContext()
const reminderButtonId = useId()
const reminderDateId = `${reminderButtonId}-date`
const batchButton = useTemplateRef<HTMLButtonElement>('batchButton')
const batchOpen = computed(() => Boolean(capture.batch?.draft.value))

let batchKeyboard = false
watch(batchOpen, open => {
  if (props.workspace) emit('layout-change', 'batch', open, batchKeyboard)
}, { flush: 'sync' })

function openBatch(event?: MouseEvent) {
  batchKeyboard = event?.detail === 0
  capture.batch?.open()
}

let returningFromBatch = false
watch([batchOpen, capture.canQuickAdd], ([open, ready], [wasOpen]) => {
  if (wasOpen && !open) returningFromBatch = true
  if (returningFromBatch && ready) {
    returningFromBatch = false
    if (globalThis.document?.activeElement === globalThis.document?.body) batchButton.value?.focus()
  }
}, { flush: 'post' })
const title = computed({
  get: () => capture.title.value,
  set: (value: string | number) => capture.setTitle(String(value)),
})
const showReminder = computed(() => capture.reminder.showReminder)
const date = computed({
  get: () => capture.reminder.date,
  set: (value: string | number) => {
    capture.updateReminder({ date: String(value) })
    dateError.value = ''
    error.value = ''
  },
})
const time = computed({
  get: () => capture.reminder.time,
  set: (value: string | number) => {
    capture.updateReminder({ time: String(value) })
    timeError.value = ''
    error.value = ''
  },
})
const canQuickAdd = capture.canQuickAdd

const candidate = computed(() => parseQuickAddTime(title.value, props.now))
const injectedPreview = inject(quickReminderPreviewKey, undefined)
const reminderPreview = computed(() => showReminder.value && date.value && time.value
  ? (injectedPreview ?? capture.previewReminder)(`${date.value}T${time.value}`) : '')
const error = shallowRef('')
const dateError = shallowRef('')
const timeError = shallowRef('')
const composing = shallowRef(false)
// 同一轮的 Enter／提交先同步锁住；父层负责整个异步保存期间禁用，并在成功后清空标题。
const pending = shallowRef(false)
const disabled = computed(() => !canQuickAdd.value || pending.value)

function clearErrors() {
  error.value = ''
  dateError.value = ''
  timeError.value = ''
}
function clearReminder() {
  capture.clearReminder()
  clearErrors()
}
async function toggleReminder(event?: MouseEvent) {
  const wasOpen = showReminder.value
  if (wasOpen) clearReminder()
  else capture.updateReminder({ showReminder: true })
  if (props.workspace) emit('layout-change', 'reminder', !wasOpen, event?.detail === 0)
  await nextTick()
  globalThis.document?.getElementById(wasOpen ? reminderButtonId : reminderDateId)?.focus()
}

watch(() => capture.title.value, value => {
  if (!value) {
    clearReminder()
  }
})
watch(canQuickAdd, enabled => { if (enabled) pending.value = false })

function applyCandidate(event?: MouseEvent) {
  if (disabled.value || !candidate.value) return
  const result = candidate.value
  capture.setTitle(result.title)
  capture.updateReminder({ date: result.date, time: result.time, showReminder: true })
  clearErrors()
  if (props.workspace) emit('layout-change', 'reminder', true, event?.detail === 0)
}

function submit() {
  if (disabled.value || composing.value || !title.value.trim()) return
  let remindAt: string | null = null
  clearErrors()
  if (showReminder.value) {
    if (!date.value || !time.value) {
      const message = t('请选择提醒日期和具体时间，或清除提醒后只保存标题。')
      error.value = message
      if (!date.value) dateError.value = message
      if (!time.value) timeError.value = message
      return
    }
    try { remindAt = fromLocalDateTime(`${date.value}T${time.value}`) }
    catch {
      const message = t('时间无效，请重新选择。')
      error.value = message
      dateError.value = message
      timeError.value = message
      return
    }
  }
  pending.value = true
  void capture.submit({ title: title.value.trim(), remindAt })
  // 同步拒绝或极快失败可能不会让父层的忙碌状态渲染出来，下一轮允许重试。
  void nextTick(() => { if (canQuickAdd.value) pending.value = false })
}

function keydown(event: KeyboardEvent) {
  if (event.key !== 'Enter') return
  event.preventDefault()
  if (event.isComposing || event.keyCode === 229 || composing.value || event.repeat) return
  submit()
}
</script>

<template>
  <div v-if="workspace" class="quick-add-heading">
    <h2 id="capture-heading">{{ t('快速新建') }}</h2>
    <slot name="heading-action" />
  </div>
  <BatchQuickAdd v-if="capture.batch?.draft.value" :batch="capture.batch" :enabled="canQuickAdd"
    @click.capture="batchKeyboard = $event.detail === 0" @keydown.capture="batchKeyboard = true" />
  <form v-else class="quick-add-task tw:grid tw:gap-xs" @submit.prevent="submit">
    <div class="quick-add-entry tw:grid tw:grid-cols-[minmax(0,1fr)_auto] tw:items-start tw:gap-xs">
      <NothingInput
        :id="QUICK_ADD_ID" v-model="title" :label="t('快速新建')" type="text"
        placeholder-mode="raw" :placeholder="t('写下任务标题')" enterkeyhint="done" :disabled="!canQuickAdd && !pending" :readonly="pending"
        @keydown="keydown" @compositionstart="composing = true" @compositionend="composing = false"
      />
      <button class="quick-add-action quick-add-submit button button-primary tw:shrink-0" type="submit" :disabled="disabled || composing || !title.trim()" :aria-label="t('添加任务')">{{ pending ? t('添加中…') : t('添加') }}</button>
    </div>
    <div v-if="candidate && !showReminder" class="quick-add-candidate tw:flex tw:flex-wrap tw:items-center tw:gap-xs tw:text-label tw:text-muted">
      <span role="status">{{ t('识别到：{0} · {1} {2}', candidate.title, candidate.date, candidate.time || t('（请补充提醒时间）')) }}</span>
      <button class="quick-add-action button button-quiet" type="button" :disabled="disabled" @click="applyCandidate">{{ t('使用识别结果') }}</button>
    </div>
    <div class="capture-options">
      <button v-if="!showReminder" :id="reminderButtonId" class="quick-add-action button button-link" type="button" :disabled="disabled" @click="toggleReminder">{{ t('添加提醒') }}</button>
      <button v-if="capture.batch" ref="batchButton" class="quick-add-action button button-link" type="button" :disabled="disabled" @click="openBatch">{{ t('批量录入') }}</button>
    </div>
    <div v-if="showReminder" class="quick-add-reminder tw:grid tw:gap-xs">
      <div class="quick-add-datetime tw:grid tw:grid-cols-2 tw:gap-xs">
        <NothingInput :id="reminderDateId" v-model="date" type="date" :label="t('提醒日期')" show-label :placeholder="t('选择日期')" :disabled="disabled" :error="dateError" />
        <NothingInput v-model="time" type="time" :label="t('提醒时间')" show-label :placeholder="t('选择几点')" :disabled="disabled" :error="timeError" />
      </div>
      <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-xs">
        <button class="quick-add-action button button-quiet" type="button" :disabled="disabled" @click="toggleReminder">{{ t('清除提醒') }}</button>
      </div>
    </div>
    <p v-if="reminderPreview" class="tw:text-muted tw:text-label" aria-live="polite">{{ reminderPreview }}</p>
    <NotificationPermissionHint v-if="showReminder" />
    <p v-if="error" class="sr-only" role="alert">{{ feedbackText(error) }}</p>
  </form>
</template>

<style scoped>
.quick-add-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-xs);
  min-height: 44px;
  margin-bottom: var(--space-xs);
}
.quick-add-heading h2 {
  color: var(--text-display);
  font: 500 var(--type-subheading) / 1.3 var(--font-ui);
  letter-spacing: -.025em;
}
.capture-options { display: flex; flex-wrap: wrap; column-gap: var(--space-sm); }
.capture-options .button-link { padding-inline: var(--space-2xs); }
.quick-add-submit { min-height: 48px; min-width: 64px; }
.quick-add-entry :deep(.nothing-input-control) { font-size: max(16px, var(--type-body)); }
@media (max-width: 820px) {
  .quick-add-heading { min-height: 36px; }
}
@media (max-width: 380px) { .quick-add-datetime { grid-template-columns: minmax(0, 1fr); } }
</style>
