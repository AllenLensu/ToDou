<script setup lang="ts">
import { computed, nextTick, shallowRef, useId, watch } from 'vue'
import { usePendingEditorDraft } from '../../checklists/useChecklistEditDrafts'
import { useRecurrenceDraft } from './useRecurrenceDraft'
import { describeRecurrence, encodeRecurrenceRule } from './recurrence'
import { t } from '../../../shared/i18n'
import { weekdayNames } from '../../../shared/i18n/calendar'
import NothingInput from '../../../shared/ui/NothingInput.vue'

const { dueAt, remindAt } = defineProps<{ dueAt: string; remindAt: string }>()
const model = defineModel<string>({ required: true })
const { rule, legacyText, config, changed, cadence, resetCadence } = useRecurrenceDraft(model)
const workdays = [1, 2, 3, 4, 5]
const presets = { day: '每天', workdays: '每个工作日', week: '每周', month: '每月', year: '每年' } as const
type Choice = keyof typeof presets | 'off' | 'custom'
const editing = shallowRef<Choice | null>(null)
const selectId = useId()
const weekdays = shallowRef<number[]>([])
const weekLabels = computed(() => weekdayNames())
const count = shallowRef<number | string>('')
const until = shallowRef('')
const error = shallowRef('')
const intervalError = shallowRef('')
const countError = shallowRef('')
const untilError = shallowRef('')
const hasFieldError = computed(() => Boolean(intervalError.value || countError.value || untilError.value))

const savedChoice = computed(() => {
  const saved = rule.value
  if (!saved) return 'off'
  if (saved.mode === 'calendar' && saved.interval === 1 && !saved.count && !saved.until) {
    if (!saved.weekdays) return saved.unit
    if (saved.weekdays.join() === workdays.join()) return 'workdays'
    return 'week'
  }
  return 'saved'
})
const options = computed(() => [
  { value: 'off', label: t('不重复') },
  ...Object.entries(presets).map(([value, label]) => ({ value, label: t(label) })),
  ...(savedChoice.value === 'saved' ? [{ value: 'saved', label: describeRecurrence(model.value) }] : []),
  { value: 'custom', label: t('自定义重复') },
])
const weekly = computed(() => config.mode === 'calendar' && config.unit === 'week')
const showWeekdays = computed(() => (editing.value ?? savedChoice.value) === 'week' || (editing.value === 'custom' && weekly.value))
const limits = computed(() => [until.value && t('至 {0}', until.value), count.value && t('共 {0} 次', count.value)].filter(Boolean).join(' · '))
function clearErrors() {
  error.value = ''
  intervalError.value = ''
  countError.value = ''
  untilError.value = ''
}
function reset() {
  editing.value = null
  resetCadence()
  weekdays.value = [...(rule.value?.weekdays ?? [])]
  count.value = rule.value?.count ?? ''
  until.value = rule.value?.until ?? ''
  clearErrors()
}
watch(model, reset, { immediate: true })
watch(() => config.interval, () => { intervalError.value = ''; error.value = '' })
watch(until, () => { untilError.value = ''; error.value = '' })
watch(count, () => { countError.value = ''; error.value = '' })

const pending = computed(() => {
  if (!editing.value) return false
  if (editing.value === 'off') return Boolean(rule.value)
  const saved = rule.value
  if (!saved) return true
  const savedDays = saved.weekdays ?? []
  return changed.value || until.value !== (saved.until ?? '')
    || (count.value === '' ? undefined : Number(count.value)) !== saved.count
    || (weekly.value && (weekdays.value.length !== savedDays.length || weekdays.value.some(day => !savedDays.includes(day))))
})
usePendingEditorDraft(() => pending.value, reset)

function choose(value: string | number) {
  if (value === 'saved' || value === savedChoice.value) { reset(); return }
  if (value === 'custom' || value === 'off') {
    editing.value = value
  } else if (Object.hasOwn(presets, value)) {
    const preset = value as keyof typeof presets
    editing.value = preset
    config.mode = 'calendar'
    config.interval = 1
    config.unit = preset === 'workdays' ? 'week' : preset
    if (preset === 'week') weekdays.value = [...(rule.value?.weekdays ?? [])]
    else weekdays.value = preset === 'workdays' ? [...workdays] : []
  }
  clearErrors()
}

function finish() {
  reset()
  void nextTick(() => globalThis.document?.getElementById(selectId)?.focus())
}

function apply() {
  clearErrors()
  if (editing.value === 'off') {
    model.value = legacyText.value
  } else if (pending.value) {
    if (!cadence.value) {
      error.value = '重复间隔须为大于 0 的整数'
      intervalError.value = t(error.value)
      return
    }
    if (!dueAt && !remindAt) { error.value = '请先填写本期的截止时间或提醒时间，作为重复起点'; return }
    const maxCount = Number(count.value)
    if (count.value !== '' && (!Number.isSafeInteger(maxCount) || maxCount < 1)) {
      error.value = '总次数须为大于 0 的整数，包含首期'
      countError.value = t(error.value)
      return
    }
    if (until.value && until.value < (dueAt || remindAt).slice(0, 10)) {
      error.value = '结束日期不能早于本期日期'
      untilError.value = t(error.value)
      return
    }
    model.value = encodeRecurrenceRule({ ...cadence.value,
      ...(weekly.value && weekdays.value.length ? { weekdays: weekdays.value } : {}),
      ...(count.value !== '' ? { count: maxCount } : {}),
      ...(until.value ? { until: until.value } : {}),
      ...(legacyText.value ? { legacyText: legacyText.value } : {}) })
  }
  finish()
}
</script>

<template>
  <section class="tw:grid tw:min-w-0 tw:gap-xs" :aria-label="t('自动重复规则')">
    <NothingInput :id="selectId" :model-value="editing ?? savedChoice" :options="options" :label="t('重复')" kind="select" show-label @update:model-value="choose" />
    <p v-if="legacyText" class="tw:m-0 tw:text-muted tw:text-label tw:whitespace-pre-wrap tw:break-words">{{ t('原规则：{0}', legacyText) }}</p>
    <template v-if="editing === 'custom'">
      <NothingInput v-model="config.mode" :label="t('重复依据')" kind="select" variant="compact" show-label>
        <option value="calendar">{{ t('固定日历') }}</option><option value="completion">{{ t('按实际完成日') }}</option>
      </NothingInput>
      <div class="tw:grid tw:grid-cols-2 tw:gap-xs">
        <NothingInput v-model="config.interval" :label="t('每隔')" type="number" min="1" step="1" variant="compact" show-label :error="intervalError" />
        <NothingInput v-model="config.unit" :label="t('时间单位')" kind="select" variant="compact" show-label>
          <option value="day">{{ t('天') }}</option><option value="week">{{ t('周') }}</option><option value="month">{{ t('月') }}</option><option value="year">{{ t('年') }}</option>
        </NothingInput>
      </div>
    </template>
    <fieldset v-if="showWeekdays" class="weekday-field tw:m-0 tw:min-w-0 tw:p-0 tw:border-0">
      <legend class="tw:p-0 tw:font-data tw:text-label tw:text-muted">{{ t('重复星期') }}</legend>
      <div class="weekday-options">
        <label v-for="(name, index) in weekLabels" :key="index" class="weekday-option" :class="{ 'is-selected': weekdays.includes(index + 1) }">
          <input v-model="weekdays" type="checkbox" :value="index + 1" @change="editing ??= 'week'" />{{ name }}
        </label>
      </div>
      <small v-if="editing || !weekdays.length" class="tw:text-label tw:text-muted">{{ t('首期保留所填日期。留空时沿用首期的星期。') }}</small>
    </fieldset>
    <template v-if="editing === 'custom'">
      <div class="tw:grid tw:grid-cols-2 tw:gap-xs tw:le-500:grid-cols-1">
        <NothingInput v-model="until" type="date" :label="t('结束日期（含当天）')" :placeholder="t('不限日期')" variant="compact" show-label :error="untilError" />
        <NothingInput v-model="count" type="number" min="1" step="1" :label="t('整个系列的总次数（含首期）')" :placeholder="t('不限次数')" variant="compact" show-label :error="countError" />
      </div>
    </template>
    <small v-else-if="editing && editing !== 'off' && limits" class="tw:text-label tw:text-muted">{{ limits }}</small>
    <p v-if="error" :class="hasFieldError ? 'sr-only' : 'tw:m-0 tw:text-accent-text tw:text-label'" role="alert">{{ t(error) }}</p>
    <div v-if="editing" class="tw:flex tw:flex-wrap tw:gap-xs">
      <button class="button button-quiet touch-target" type="button" @click="apply">{{ editing === 'off' ? t('停止自动重复') : rule ? t('应用重复设置') : t('启用自动重复') }}</button>
      <button class="button button-quiet touch-target" type="button" @click="finish">{{ t('取消') }}</button>
    </div>
  </section>
</template>

<style scoped>
.weekday-field { container-type: inline-size; }
.weekday-options {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  width: min(100%, 25rem);
  margin-block: var(--space-xs);
  padding: 2px;
  border: 1px solid var(--control-border);
  border-radius: 999px;
}
.weekday-option {
  --start-radius: 22px;
  --end-radius: 22px;
  position: relative;
  isolation: isolate;
  display: grid;
  place-items: center;
  min-height: 44px;
  border-radius: var(--start-radius) var(--end-radius) var(--end-radius) var(--start-radius);
  color: var(--muted);
  font: 700 var(--type-label)/1 var(--font-data);
  letter-spacing: .06em;
  white-space: nowrap;
}
.weekday-option input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}
.weekday-option::before {
  position: absolute;
  inset: 0;
  inset-inline-start: var(--join-overlap, 0px);
  z-index: -1;
  border-radius: inherit;
  background: var(--text-display);
  content: '';
  opacity: 0;
  transform: scale(.84);
}
.weekday-option.is-selected { color: var(--bg); }
.weekday-option.is-selected::before { opacity: 1; transform: scale(1); }
.is-selected + .weekday-option.is-selected { --start-radius: 0px; --join-overlap: -1px; }
.weekday-option.is-selected:has(+ .is-selected) { --end-radius: 0px; }
.weekday-option:has(input:focus-visible) { outline: 2px solid currentColor; outline-offset: -4px; }
@media (prefers-reduced-motion: no-preference) {
  .weekday-option { transition: border-radius var(--motion-base) var(--ease-out), color var(--motion-fast) var(--ease-out); }
  .weekday-option::before { transition: transform var(--motion-base) var(--ease-out), opacity var(--motion-fast) var(--ease-out); }
}
/* Seven 44px targets plus the track padding and border need 314px. */
@container (width < 314px) {
  .weekday-options { grid-template-columns: repeat(4, 1fr); row-gap: 2px; border-radius: 16px; }
  .weekday-options > .weekday-option:nth-child(4) { --end-radius: 22px; }
  .weekday-options > .weekday-option:nth-child(5) { --start-radius: 22px; --join-overlap: 0px; }
}
@media (forced-colors: active) {
  .weekday-option.is-selected { forced-color-adjust: none; color: HighlightText; }
  .weekday-option.is-selected::before { background: Highlight; }
}
</style>
