<script lang="ts">
export interface SelectOption {
  value: string
  label: string
  disabled: boolean
}
</script>
<script setup lang="ts">
import { computed, onMounted, useTemplateRef } from 'vue'
import { t } from '../i18n'
import { useMeasuredWindow } from './useMeasuredWindow'

const props = defineProps<{
  id: string
  label?: string
  options: readonly SelectOption[]
  activeIndex: number
  selectedValue: string
  virtual: boolean
}>()
const emit = defineEmits<{ choose: [option: SelectOption] }>()
const host = useTemplateRef<HTMLElement>('host')
const keyFor = (option: SelectOption, index: number) => option.value + '-' + index
const measured = props.virtual ? useMeasuredWindow({
  items: () => props.options, key: keyFor, host, estimatedHeight: 44,
  keepVisibleKey: () => props.options[props.activeIndex] ? keyFor(props.options[props.activeIndex]!, props.activeIndex) : null,
}) : null
const rows = computed<{ item: SelectOption; index: number; top?: number }[]>(() => {
  if (!measured) return props.options.map((item, index) => ({ item, index }))
  const visible = measured.rows.value
  const index = props.activeIndex
  const item = props.options[index]
  if (!item || visible.some(row => row.index === index)) return visible
  // 键盘焦点仍在触发器。鼠标滚走时保留活动项的实际位置和读屏引用。
  const active = { index, item, top: measured.topAt(index) }
  return index < (visible[0]?.index ?? 0) ? [active, ...visible] : [...visible, active]
})
function reveal(index: number) {
  const option = props.options[index]
  if (!option) return
  if (measured) measured.reveal(keyFor(option, index))
  else document.getElementById(props.id + '-option-' + index)?.scrollIntoView({ block: 'nearest' })
}
onMounted(() => reveal(props.activeIndex))
defineExpose({ reveal })
</script>
<template>
  <div :id="id" class="nothing-input-select-menu tw:absolute tw:z-[30] tw:top-[calc(100%+8px)] tw:right-0 tw:left-0 tw:max-h-[280px] tw:m-0 tw:py-2xs tw:px-0 tw:overflow-y-auto tw:border tw:border-solid tw:border-control-border tw:rounded-[8px] tw:bg-surface-raised tw:text-text tw:list-none tw:font-data tw:text-body tw:font-normal tw:leading-[normal] tw:overscroll-contain" role="listbox" :aria-label="label">
    <ul ref="host" role="presentation" class="tw:relative tw:m-0 tw:p-0 tw:list-none" :style="measured?.padding.value">
      <li
        v-for="{ item: option, index, top } in rows"
        :id="id + '-option-' + index"
        :key="keyFor(option, index)"
        :ref="measured ? el => measured?.observeRow(keyFor(option, index), el) : undefined"
        :style="top === undefined ? undefined : { position: 'absolute', top: top + 'px', left: 0, right: 0 }"
        class="nothing-input-select-option tw:relative tw:flex tw:items-center tw:min-h-[44px] tw:border-l-[2px] tw:[border-left-style:solid] tw:py-[10px] tw:pr-[13px] tw:[overflow-wrap:anywhere] tw:[transition:background-color_var(--motion-fast)_var(--ease-out),border-color_var(--motion-fast)_var(--ease-out),color_var(--motion-fast)_var(--ease-out)]"
        :class="[
          { 'is-active': index === activeIndex, 'is-selected': option.value === selectedValue, 'is-disabled': option.disabled },
          index === activeIndex ? 'tw:bg-surface' : '',
          option.value === selectedValue ? 'tw:border-l-accent tw:pl-[11px] tw:text-text-display' : 'tw:border-l-transparent tw:pl-[13px]',
          option.disabled ? 'tw:cursor-not-allowed tw:opacity-40 tw:[&:hover]:bg-transparent' : 'tw:cursor-pointer tw:[&:hover]:bg-surface',
        ]"
        role="option"
        :aria-posinset="virtual ? index + 1 : undefined" :aria-setsize="virtual ? options.length : undefined"
        :aria-selected="option.value === selectedValue ? 'true' : 'false'"
        :aria-disabled="option.disabled ? 'true' : undefined"
        @mousedown.prevent
        @click="emit('choose', option)"
      >
        <span>{{ option.label }}</span>
      </li>
      <li v-if="!options.length" class="nothing-input-select-empty tw:text-center tw:min-h-[44px] tw:p-[13px] tw:text-dim tw:font-data tw:text-label tw:font-normal tw:leading-[normal] tw:tracking-[.06em]" role="presentation">{{ t('[NO OPTIONS]') }}</li>
    </ul>
  </div>
</template>
