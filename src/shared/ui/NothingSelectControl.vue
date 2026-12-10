<script setup lang="ts">
import NothingSelectMenu, { type SelectOption } from './NothingSelectMenu.vue'
import { VIRTUAL_LIST_THRESHOLD } from './useMeasuredWindow'
import { isMotionReduced } from './useDirectionalViewMotion'
import {
  Comment,
  Fragment,
  computed,
  nextTick,
  shallowRef,
  useSlots,
  useTemplateRef,
  watch,
  type VNode,
} from 'vue'
import type { NothingInputOption } from './NothingInput.vue'

defineOptions({ inheritAttrs: false })

const {
  id,
  listboxId,
  controlClasses,
  variant = 'default',
  placeholder = '',
  accessibleLabel,
  describedBy,
  required = false,
  disabled = false,
  autofocus = false,
  invalid = false,
  options = [],
} = defineProps<{
  id: string
  listboxId: string
  controlClasses: ReadonlyArray<string>
  variant?: 'default' | 'hero' | 'compact'
  placeholder?: string
  accessibleLabel?: string
  describedBy?: string
  required?: boolean
  disabled?: boolean
  autofocus?: boolean
  invalid?: boolean
  options?: readonly NothingInputOption[]
}>()

const model = defineModel<string | number>({ default: '' })

const emit = defineEmits<{
  change: [value: string]
  blur: [value: string]
  openChange: [open: boolean]
}>()

const menu = useTemplateRef<InstanceType<typeof NothingSelectMenu>>('menu')

const slots = useSlots()
const isOpen = shallowRef(false)
const menuMounted = shallowRef(false)
const keyboard = shallowRef(false)
const activeIndex = shallowRef(-1)
const triggerRef = useTemplateRef<HTMLButtonElement>('triggerRef')

const displayValueId = computed(() => `${id}-value`)
const triggerDescription = computed(() => [displayValueId.value, describedBy].filter(Boolean).join(' '))
const hasValue = computed(() => model.value !== '' && model.value !== null && model.value !== undefined)

function textFromVNodeChildren(children: VNode['children']): string {
  if (typeof children === 'string' || typeof children === 'number') return String(children).trim()
  if (Array.isArray(children)) {
    return children.map((child) => {
      if (typeof child === 'string' || typeof child === 'number') return String(child)
      if (child && typeof child === 'object') return textFromVNodeChildren((child as VNode).children)
      return ''
    }).join('').trim()
  }
  return ''
}

function optionVNodes(nodes: VNode[]): VNode[] {
  return nodes.flatMap((node) => {
    if (node.type === Comment) return []
    if (node.type === Fragment && Array.isArray(node.children)) return optionVNodes(node.children as VNode[])
    return node.type === 'option' ? [node] : []
  })
}

const selectOptions = computed<SelectOption[]>(() => {
  // 兼容已有 option 插槽（含 Fragment）；有插槽选项就优先采用，否则用 options，值统一为字符串。
  const slotOptions = optionVNodes(slots.default?.() ?? []).map((node) => ({
    value: String(node.props?.value ?? ''),
    label: textFromVNodeChildren(node.children) || String(node.props?.label ?? ''),
    disabled: node.props?.disabled === '' || Boolean(node.props?.disabled),
  }))
  return slotOptions.length ? slotOptions : options.map((option) => ({
    value: String(option.value),
    label: option.label,
    disabled: Boolean(option.disabled),
  }))
})

const virtualMenu = computed(() => selectOptions.value.length > VIRTUAL_LIST_THRESHOLD)
const selectedOption = computed(() => selectOptions.value.find((option) => option.value === String(model.value ?? '')))
const selectLabel = computed(() => hasValue.value && selectedOption.value ? selectedOption.value.label : placeholder || selectedOption.value?.label || '')
let typedPrefix = ''
let lastTypedAt = 0

function optionId(index: number) {
  return `${listboxId}-option-${index}`
}

function firstEnabledIndex(direction = 1, start = direction > 0 ? 0 : selectOptions.value.length - 1) {
  let index = start
  while (index >= 0 && index < selectOptions.value.length) {
    if (!selectOptions.value[index]?.disabled) return index
    index += direction
  }
  return -1
}

function setActiveIndex(index: number) {
  // 单选菜单保留触发器焦点，以 aria-activedescendant 指示活动项；跳过禁用项且不循环到另一端。
  if (!selectOptions.value.length) {
    activeIndex.value = -1
    return
  }
  const direction = index >= activeIndex.value ? 1 : -1
  const nextIndex = firstEnabledIndex(direction, Math.min(Math.max(index, 0), selectOptions.value.length - 1))
  activeIndex.value = nextIndex
  if (nextIndex >= 0 && menu.value) void nextTick(() => menu.value?.reveal(nextIndex))
}

function openMenu() {
  if (disabled) return
  menuMounted.value = true
  isOpen.value = true
  emit('openChange', true)
  const selectedIndex = selectOptions.value.findIndex((option) => option.value === String(model.value ?? ''))
  setActiveIndex(selectedIndex >= 0 ? selectedIndex : firstEnabledIndex())
}

function releaseMenu() {
  menuMounted.value = false
  activeIndex.value = -1
}

function closeMenu(restoreFocus = false) {
  if (!isOpen.value) return
  isOpen.value = false
  typedPrefix = ''
  emit('openChange', false)
  if (!menu.value || isMotionReduced()) releaseMenu()
  if (restoreFocus) void nextTick(() => triggerRef.value?.focus())
}

// 退场期间保留原列表；若再次打开，把同一元素交回浏览器从当前裁切位置继续。
watch(isOpen, async (open, _previous, onCleanup) => {
  if (open || !menuMounted.value) return
  let interrupted = false
  onCleanup(() => { interrupted = true })
  const shutter = menu.value?.shutterTransition()
  if (shutter) {
    try { await shutter.finished } catch { /* 中断或切换减弱动效会取消 CSS 过渡。 */ }
  }
  if (!interrupted && !isOpen.value) releaseMenu()
}, { flush: 'post' })

function toggleMenu(event?: MouseEvent) {
  keyboard.value = event?.detail === 0
  if (isOpen.value) closeMenu()
  else openMenu()
}

function chooseOption(option: SelectOption) {
  if (!isOpen.value || option.disabled) return
  model.value = option.value
  emit('change', option.value)
  closeMenu(true)
}

function moveActive(direction: number) {
  if (!isOpen.value) {
    openMenu()
    return
  }
  const next = firstEnabledIndex(direction, activeIndex.value + direction)
  if (next >= 0) setActiveIndex(next)
}

function findByPrefix(key: string) {
  if (!isOpen.value) openMenu()
  const now = performance.now()
  const letter = key.toLocaleLowerCase()
  const extending = now - lastTypedAt < 700 && typedPrefix !== letter
  typedPrefix = (extending ? typedPrefix : '') + letter
  lastTypedAt = now
  const count = selectOptions.value.length
  for (let offset = 0; offset < count; offset++) {
    const index = (Math.max(0, activeIndex.value + (extending ? 0 : 1)) + offset) % count
    const option = selectOptions.value[index]
    if (option && !option.disabled && option.label.toLocaleLowerCase().startsWith(typedPrefix)) {
      setActiveIndex(index)
      return
    }
  }
}

function triggerKeydown(event: KeyboardEvent) {
  if (disabled) return
  keyboard.value = true
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    moveActive(1)
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    moveActive(-1)
  } else if (event.key === 'Home' && isOpen.value) {
    event.preventDefault()
    setActiveIndex(firstEnabledIndex())
  } else if (event.key === 'End' && isOpen.value) {
    event.preventDefault()
    setActiveIndex(firstEnabledIndex(-1))
  } else if ((event.key === 'Enter' || event.key === ' ') && isOpen.value) {
    event.preventDefault()
    const option = selectOptions.value[activeIndex.value]
    if (option) chooseOption(option)
  } else if (event.key === 'Escape' && isOpen.value) {
    event.preventDefault()
    event.stopPropagation()
    closeMenu(true)
  } else if (event.key.length === 1 && event.key !== ' ' && !event.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault()
    findByPrefix(event.key)
  }
}

function documentPointerDown(event: PointerEvent) {
  keyboard.value = false
  const target = event.target
  if (!(target instanceof Node)) return
  const shell = (target as Element).closest('.nothing-input-shell')
  if (!shell || shell !== triggerRef.value?.parentElement) closeMenu()
}

function isInsideShell(target: EventTarget | null | undefined): boolean {
  const shell = triggerRef.value?.parentElement
  if (!target || !shell || typeof shell.contains !== 'function') return false
  if (typeof Node !== 'undefined' && !(target instanceof Node)) return false
  return shell.contains(target as Node)
}

function handleBlur(event?: FocusEvent) {
  if (isInsideShell(event?.relatedTarget)) return
  closeMenu()
  emit('blur', String(model.value ?? ''))
}

watch(() => isOpen.value && selectOptions.value, (options) => {
  if (options && (!options[activeIndex.value] || options[activeIndex.value]?.disabled)) {
    setActiveIndex(firstEnabledIndex())
  }
})

watch(isOpen, (open, _previous, onCleanup) => {
  if (!open) return
  document.addEventListener('pointerdown', documentPointerDown)
  onCleanup(() => document.removeEventListener('pointerdown', documentPointerDown))
})
</script>

<template>
  <button
    ref="triggerRef"
    v-bind="$attrs"
    :id="id"
    class="nothing-input-control nothing-input-select-trigger tw:appearance-none tw:flex tw:items-center tw:justify-between tw:gap-[12px] tw:text-left tw:cursor-pointer"
    :class="[controlClasses, variant === 'compact' ? 'tw:[&&]:pr-[11px]' : 'tw:[&&]:pr-[13px]']"
    type="button"
    role="combobox"
    aria-haspopup="listbox"
    :aria-expanded="isOpen ? 'true' : 'false'"
    :aria-controls="isOpen ? listboxId : undefined"
    :aria-activedescendant="isOpen && selectOptions[activeIndex] ? optionId(activeIndex) : undefined"
    :aria-required="required ? 'true' : undefined"
    :aria-label="accessibleLabel"
    :aria-invalid="invalid ? 'true' : undefined"
    :aria-describedby="triggerDescription"
    :disabled="disabled"
    :autofocus="autofocus"
    @click="toggleMenu"
    @keydown="triggerKeydown"
    @blur="handleBlur"
  >
    <span :id="displayValueId" class="nothing-input-select-value tw:min-w-0 tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap" :class="{ 'nothing-input-select-placeholder tw:text-dim': !hasValue }">{{ selectLabel }}</span>
    <span class="nothing-input-select-chevron tw:flex-[0_0_auto] tw:size-[9px] tw:border-r tw:border-b tw:border-current tw:[transition:transform_var(--motion-fast)_var(--ease-out),color_var(--motion-fast)_var(--ease-out)]" :class="isOpen ? 'tw:text-text-display tw:[transform:translateY(2px)_rotate(225deg)]' : 'tw:text-muted tw:[transform:translateY(-2px)_rotate(45deg)]'" aria-hidden="true" />
  </button>

  <NothingSelectMenu v-if="menuMounted" ref="menu" :key="virtualMenu ? 'windowed' : 'full'" :virtual="virtualMenu"
    :open="isOpen" :keyboard="keyboard"
    :id="listboxId" :label="accessibleLabel" :options="selectOptions" :active-index="activeIndex"
    :selected-value="String(model ?? '')" @choose="chooseOption" @focusout="handleBlur" />
</template>
