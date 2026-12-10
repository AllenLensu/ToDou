<script lang="ts">
export interface SelectOption {
  value: string
  label: string
  disabled: boolean
}
</script>
<script setup lang="ts">
import { computed, onMounted, shallowRef, useTemplateRef } from 'vue'
import { t } from '../i18n'
import { useMeasuredWindow } from './useMeasuredWindow'

const props = defineProps<{
  id: string
  label?: string
  options: readonly SelectOption[]
  activeIndex: number
  selectedValue: string
  virtual: boolean
  open: boolean
  keyboard: boolean
}>()
const emit = defineEmits<{ choose: [option: SelectOption] }>()
const host = useTemplateRef<HTMLElement>('host')
const listbox = useTemplateRef<HTMLElement>('listbox')
const ready = shallowRef(false)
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
function shutterTransition() {
  return listbox.value?.getAnimations?.().find(animation =>
    (animation as CSSTransition).transitionProperty === 'clip-path')
}
onMounted(() => {
  reveal(props.activeIndex)
  // 挂载时只读取一次起始裁切，让不支持 @starting-style 的 WebView 也能从触发器边缘展开。
  if (listbox.value && typeof getComputedStyle === 'function') getComputedStyle(listbox.value).clipPath
  ready.value = true
})
defineExpose({ reveal, shutterTransition })
</script>
<template>
  <div ref="listbox" :id="id" class="nothing-input-select-menu tw:absolute tw:z-[30] tw:top-[calc(100%+8px)] tw:right-0 tw:left-0 tw:max-h-[280px] tw:m-0 tw:py-2xs tw:px-0 tw:overflow-y-auto tw:border tw:border-solid tw:border-control-border tw:rounded-[8px] tw:bg-surface-raised tw:text-text tw:list-none tw:font-data tw:text-body tw:font-normal tw:leading-[normal] tw:overscroll-contain" role="listbox" :aria-label="label"
    :inert="!open || undefined" :aria-hidden="!open || undefined" :data-revealed="ready && open || undefined" :data-keyboard="keyboard || undefined">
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
          index === activeIndex ? 'tw:bg-surface tw:outline-1 tw:outline-solid tw:outline-control-border tw:outline-offset-[-1px]' : '',
          option.value === selectedValue ? 'tw:border-l-interactive tw:pl-[11px] tw:text-text-display' : 'tw:border-l-transparent tw:pl-[13px]',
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

<style scoped>
.nothing-input-select-menu {
  --select-duration: 180ms;
  clip-path: inset(0 0 100% 0 round 8px);
  transition: clip-path var(--select-duration) var(--ease-spring-glide);
}
.nothing-input-select-menu[data-revealed] { clip-path: inset(0 0 0 0 round 8px); }
.nothing-input-select-menu[inert] { pointer-events: none; }
@media (max-width: 820px) {
  .nothing-input-select-menu { --select-duration: 220ms; }
}
.nothing-input-select-menu[data-keyboard] { --select-duration: 120ms; }
@media (prefers-reduced-motion: reduce) {
  .nothing-input-select-menu { transition: none; }
}
</style>
