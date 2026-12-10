<script setup lang="ts">
import { feedbackText, t } from '../i18n'

// 统一原生文本输入、自定义单选及日期入口；属性显式分发到实际控件，保持标签和错误关联。
import {
  computed,
  shallowRef,
  useId,
} from 'vue'
import NothingDateTimePicker from './NothingDateTimePicker.vue'
import NothingSelectControl from './NothingSelectControl.vue'

// 额外属性和未声明事件显式转发给实际控件（下拉和日期分支继续转发给触发器），而非外层容器。
defineOptions({ inheritAttrs: false })

type InputKind = 'input' | 'textarea' | 'select'
type InputVariant = 'default' | 'hero' | 'compact'
type InputPlaceholderMode = 'contextual' | 'raw'

export interface NothingInputOption {
  value: string | number
  label: string
  disabled?: boolean
}

const {
  kind = 'input',
  type = 'text',
  label,
  showLabel = false,
  id,
  ariaLabel,
  ariaDescribedby,
  placeholder,
  placeholderMode = 'contextual',
  variant = 'default',
  required = false,
  disabled = false,
  autofocus = false,
  rows = 4,
  options,
  help,
  error,
} = defineProps<{
  kind?: InputKind
  type?: string
  label?: string
  showLabel?: boolean
  id?: string
  ariaLabel?: string
  ariaDescribedby?: string
  placeholder?: string
  placeholderMode?: InputPlaceholderMode
  variant?: InputVariant
  required?: boolean
  disabled?: boolean
  autofocus?: boolean
  rows?: number
  options?: readonly NothingInputOption[]
  help?: string
  error?: string
}>()

const model = defineModel<string | number>({ default: '' })

const emit = defineEmits<{
  change: [value: string | number]
  blur: [value: string | number]
}>()

const generatedId = useId()
// 普通 input 由原生 v-model 处理中文组词；转发组词／键盘事件，搜索与快速新建由调用方拦截误提交。
const inputValue = computed({
  get: () => model.value ?? '',
  set: (value: string | number) => { model.value = value },
})
const controlId = computed(() => id ?? generatedId)
const listboxId = `${generatedId}-listbox`
const selectOpen = shallowRef(false)
const contextualPlaceholder = computed(() => {
  const hint = placeholder?.trim()
  if (showLabel && label) return hint || ''
  if (placeholderMode === 'raw' || !label || !hint) return hint || label || ariaLabel || ''
  return t('{0}｜{1}', label, hint)
})
const accessibleLabel = computed(() => ariaLabel || label || contextualPlaceholder.value || undefined)
const hasValue = computed(() => model.value !== '' && model.value !== null && model.value !== undefined)
const pickerType = computed(() => kind === 'input' && (type === 'date' || type === 'time' || type === 'datetime-local') ? type : null)
const describedBy = computed(() => {
  const ids = []
  if (ariaDescribedby) ids.push(ariaDescribedby)
  if (help) ids.push(`${controlId.value}-help`)
  if (error) ids.push(`${controlId.value}-error`)
  return ids.length ? ids.join(' ') : undefined
})
const controlAttrs = computed(() => ({
  id: controlId.value,
  required,
  disabled,
  autofocus,
  placeholder: contextualPlaceholder.value,
}))
const nativeBindings = computed(() => ({
  ...controlAttrs.value,
  'aria-label': accessibleLabel.value,
  'aria-invalid': error ? 'true' as const : undefined,
  'aria-describedby': describedBy.value,
  onChange: (event: Event) => emit('change', valueFromEvent(event)),
  onBlur: (event: Event) => emit('blur', valueFromEvent(event)),
}))
const pickerBindings = computed(() => ({
  ...controlAttrs.value,
  invalid: Boolean(error),
  'described-by': describedBy.value,
  onChange: (value: string) => emit('change', value),
  onBlur: (value: string) => emit('blur', value),
}))

// 完整字面量确保 Tailwind 可扫描各输入变体；日期触发器的等价样式由日期组件维护。
const controlClasses = computed(() => [
  'tw:relative tw:z-[1] tw:w-full tw:border tw:border-solid tw:rounded-[8px] tw:bg-surface tw:[outline:none] tw:font-data tw:font-normal tw:leading-[normal] tw:[transition:border-color_var(--motion-fast)_var(--ease-out),background-color_var(--motion-slow)_var(--ease-standard),color_var(--motion-slow)_var(--ease-standard)] tw:[&:hover]:bg-surface-raised tw:focus:bg-surface-raised tw:focus:caret-text-display tw:focus-visible:outline-offset-[3px] tw:placeholder:text-dim tw:placeholder:opacity-100 tw:disabled:cursor-not-allowed tw:disabled:opacity-40',
  kind === 'select'
    ? 'tw:focus-visible:outline-2 tw:focus-visible:outline-solid tw:focus-visible:outline-interactive'
    : 'tw:focus-visible:[outline:2px_solid_transparent]',
  variant === 'hero'
    ? 'tw:min-h-[56px] tw:text-text-display tw:text-subheading tw:py-[14px] tw:px-[15px]'
    : variant === 'compact'
      ? 'tw:min-h-[44px] tw:text-text tw:text-label tw:py-xs tw:px-[11px]'
      : 'tw:min-h-[48px] tw:text-text tw:text-body tw:py-[11px] tw:px-[13px]',
  error
    ? 'tw:border-accent tw:[&:hover]:border-accent tw:focus:border-accent'
    : variant === 'hero'
      ? 'tw:border-text tw:[&:hover]:border-text tw:focus:border-text'
      : 'tw:border-control-border tw:[&:hover:not(:focus)]:border-text tw:focus:border-text-display',
  'tw:[.field-title_&]:text-text-display tw:[.field-title_&]:text-body tw:[.field-title_&]:py-[12px] tw:[.field-title_&]:px-[13px] tw:[.field-title_&]:tracking-[-.02em] tw:[.quick-add_&&]:pr-[72px]',
])

function valueFromEvent(event: Event) {
  const value = (event.target as HTMLInputElement | HTMLTextAreaElement).value
  if (type === 'number') return value === '' ? '' : Number(value)
  return value
}

</script>

<template>
  <div class="nothing-input tw:grid tw:gap-xs tw:min-w-0" :class="[`nothing-input-${variant}`, { 'nothing-input-invalid': error, 'nothing-input-disabled': disabled, 'nothing-input-has-value': hasValue }]">
    <label v-if="label && showLabel" class="nothing-input-label tw:text-muted tw:font-data tw:text-label tw:font-normal tw:leading-[normal] tw:tracking-[.06em] tw:uppercase" :for="controlId">
      {{ label }} <b v-if="required" class="tw:text-text-display tw:font-bold" aria-hidden="true">*</b>
    </label>

    <div class="nothing-input-shell tw:relative tw:min-w-0 tw:isolate" :class="{ 'nothing-input-shell-motion': kind !== 'select', 'nothing-input-shell-singleline': kind === 'input', 'nothing-input-shell-select': kind === 'select', 'nothing-input-shell-select-open tw:z-[20]': kind === 'select' && selectOpen, 'nothing-input-shell-picker': pickerType }">
      <textarea
        v-if="kind === 'textarea'"
        v-bind="{ ...$attrs, ...nativeBindings }"
        class="nothing-input-control tw:resize-y tw:[&&]:min-h-[96px] tw:[&&]:leading-[1.5] tw:[scrollbar-gutter:stable] tw:[&&]:pe-[var(--scroll-reading-gap)]"
        :class="controlClasses"
        :value="model ?? ''"
        :rows="rows"
        @input="model = valueFromEvent($event)"
      />

      <NothingSelectControl
        v-else-if="kind === 'select'"
        v-bind="{ ...$attrs, ...pickerBindings }"
        v-model="model"
        :listbox-id="listboxId"
        :control-classes="controlClasses"
        :variant="variant"
        :accessible-label="accessibleLabel"
        :options="options"
        @open-change="selectOpen = $event"
      >
        <slot />
      </NothingSelectControl>

      <NothingDateTimePicker
        v-else-if="pickerType"
        v-bind="{ ...$attrs, ...pickerBindings }"
        v-model="model"
        :type="pickerType"
        :aria-label="accessibleLabel"
      />

      <input
        v-else
        v-bind="{ ...$attrs, ...nativeBindings }"
        v-model="inputValue"
        class="nothing-input-control"
        :class="controlClasses"
        :type="type"
      />
    </div>

    <small v-if="help" :id="`${controlId}-help`" class="nothing-input-help tw:text-label tw:leading-[1.5] tw:text-dim">{{ help }}</small>
    <small v-if="error" :id="`${controlId}-error`" class="nothing-input-error tw:text-label tw:leading-[1.5] tw:text-accent-text">{{ t('[ERROR] {0}', feedbackText(error)) }}</small>
  </div>
</template>
