<script setup lang="ts">
import { getLocale, t } from '../i18n'
import { localCalendarDate } from '../time/localDateTime'
import { weekdayNames } from '../i18n/calendar'
import { isMotionReduced } from './useDirectionalViewMotion'
import { SPRING_SPECS, stepGlideSpring } from './underdampedSpring'

// 日期／时间的本地钟面选择器；只输出表单字符串，UTC 往返转换由领域层负责。
import { computed, nextTick, onBeforeUnmount, shallowRef, useId, useTemplateRef, watch } from 'vue'

defineOptions({ inheritAttrs: false })

export type PickerType = 'date' | 'time' | 'datetime-local'

const {
  type,
  minYear = 0,
  id,
  placeholder,
  ariaLabel,
  required = false,
  disabled = false,
  autofocus = false,
  invalid = false,
  describedBy,
} = defineProps<{
  type: PickerType
  minYear?: number
  id?: string
  placeholder?: string
  ariaLabel?: string
  required?: boolean
  disabled?: boolean
  autofocus?: boolean
  invalid?: boolean
  describedBy?: string
}>()

const model = defineModel<string | number>({ default: '' })

const emit = defineEmits<{
  change: [value: string]
  blur: [value: string]
}>()

/** 日期时间模式选日期时沿用已有时间，否则补 09:00；纯日期模式不会输出时间。 */
const DEFAULT_TIME = '09:00'
const weekdays = computed(() => weekdayNames(true))
const compactWeekdays = computed(() => getLocale() === 'en' ? weekdays.value.map(day => day.slice(0, 2)) : weekdays.value)
const dayLabel = computed(() => new Intl.DateTimeFormat(getLocale(), { month: 'short', day: 'numeric', weekday: 'long' }))
const HOURS = Array.from({ length: 24 }, (_, index) => index)
const MINUTES = Array.from({ length: 60 }, (_, index) => index)

const panelId = `${useId()}-picker`
const displayValueId = `${panelId}-value`
const triggerDescription = computed(() => [displayValueId, describedBy].filter(Boolean).join(' '))
const rootRef = useTemplateRef<HTMLElement>('rootRef')
const triggerRef = useTemplateRef<HTMLButtonElement>('triggerRef')
const panelRef = useTemplateRef<HTMLElement>('panelRef')
const hourColumnRef = useTemplateRef<HTMLElement>('hourColumnRef')
const minuteColumnRef = useTemplateRef<HTMLElement>('minuteColumnRef')
const isOpen = shallowRef(false)
const panelMounted = shallowRef(false)
const alignEnd = shallowRef(false)
const openAbove = shallowRef(false)
const panelPosition = shallowRef<Record<string, string>>({})
const viewYear = shallowRef(0)
const viewMonth = shallowRef(0)
const focusDate = shallowRef('')
const focusHour = shallowRef(0)
const focusMinute = shallowRef(0)
const slide = shallowRef<'next' | 'prev' | ''>('')
const canTeleport = typeof document !== 'undefined' && Boolean(document.body)
const teleportTarget = canTeleport ? document.getElementById('app') ?? document.body : null
let inertSiblings: HTMLElement[] = []

function setBackgroundInert(active: boolean) {
  if (!teleportTarget) return
  if (!active) {
    for (const el of inertSiblings.splice(0)) el.removeAttribute('inert')
    return
  }
  const panel = panelRef.value
  for (const child of Array.from(teleportTarget.children)) {
    if (!(child instanceof HTMLElement)) continue
    if (panel && (child === panel || child.contains(panel))) continue
    if (child.hasAttribute('inert')) continue
    child.setAttribute('inert', '')
    inertSiblings.push(child)
  }
}

const hasDate = computed(() => type !== 'time')
const hasTime = computed(() => type !== 'date')

function pad(value: number) {
  return String(value).padStart(2, '0')
}

function isoDate(date: Date) {
  return `${String(date.getFullYear()).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function fromIso(value: string) {
  const [year, month, day] = value.split('-').map(Number)
  return localCalendarDate(year, month - 1, day)
}

function nowTime() {
  const now = new Date()
  return `${pad(now.getHours())}:${pad(now.getMinutes())}`
}

const parsed = computed(() => {
  const raw = String(model.value ?? '').trim()
  if (!raw) return { date: '', time: '' }
  if (type === 'time') return { date: '', time: raw.slice(0, 5) }
  const [date = '', time = ''] = raw.split('T')
  return { date: date.slice(0, 10), time: time.slice(0, 5) }
})
const hasValue = computed(() => Boolean(parsed.value.date || parsed.value.time))
const selectedHour = computed(() => parsed.value.time ? Number(parsed.value.time.slice(0, 2)) : -1)
const openingHour = shallowRef(0)
const activeHour = computed(() => selectedHour.value < 0 ? openingHour.value : selectedHour.value)
const selectedMinute = computed(() => parsed.value.time ? Number(parsed.value.time.slice(3, 5)) : -1)
const todayIso = shallowRef(isoDate(new Date()))

const triggerDate = computed(() => parsed.value.date)
const triggerWeekday = computed(() => parsed.value.date ? fromIso(parsed.value.date).toLocaleDateString(getLocale(), { weekday: 'short' }) : '')
const triggerTime = computed(() => hasTime.value ? parsed.value.time : '')

function yearAllowed(year: number) { return year >= minYear && year <= 9999 }

const monthDays = computed(() => {
  const first = localCalendarDate(viewYear.value, viewMonth.value, 1)
  const start = localCalendarDate(viewYear.value, viewMonth.value, 1 - ((first.getDay() + 6) % 7))
  // 从周一开始补齐相邻月份，固定六周，切换月份时日历区高度不变。
  return Array.from({ length: 42 }, (_, index) => {
    const date = localCalendarDate(start.getFullYear(), start.getMonth(), start.getDate() + index)
    return { iso: isoDate(date), day: date.getDate(), label: dayLabel.value.format(date),
      unavailable: !yearAllowed(date.getFullYear()), outside: date.getMonth() !== viewMonth.value }
  })
})

function commit(date: string, time: string) {
  const value = type === 'date' ? date : type === 'time' ? time : date && time ? `${date}T${time}` : ''
  model.value = value
  emit('change', value)
}

function showMonth(iso: string) {
  const date = fromIso(iso)
  const before = viewYear.value * 12 + viewMonth.value
  const after = date.getFullYear() * 12 + date.getMonth()
  if (after === before) return
  slide.value = after > before ? 'next' : 'prev'
  viewYear.value = date.getFullYear()
  viewMonth.value = date.getMonth()
}

function stepMonth(delta: number) {
  const target = localCalendarDate(viewYear.value, viewMonth.value + delta, 1)
  if (!yearAllowed(target.getFullYear())) return
  const focused = fromIso(focusDate.value || todayIso.value)
  const lastDay = localCalendarDate(target.getFullYear(), target.getMonth() + 1, 0).getDate()
  focusDate.value = isoDate(localCalendarDate(target.getFullYear(), target.getMonth(), Math.min(focused.getDate(), lastDay)))
  showMonth(focusDate.value)
}

function selectDay(iso: string) {
  focusDate.value = iso
  showMonth(iso)
  commit(iso, parsed.value.time || DEFAULT_TIME)
  if (type === 'date') close(true)
}

function selectTime(hour: number, minute: number) {
  focusHour.value = hour
  focusMinute.value = minute
  // 先选时间且尚无日期时补今天；与先选日期时补 09:00 的路径不同。
  commit(parsed.value.date || todayIso.value, `${pad(hour)}:${pad(minute)}`)
}

function selectNow() {
  const today = isoDate(new Date())
  todayIso.value = today
  focusDate.value = today
  showMonth(today)
  commit(today, nowTime())
  if (type === 'date') close(true)
}

function clear() {
  commit('', '')
  close(true)
}

function scrollColumn(column: HTMLElement | null, index: number, smooth: boolean) {
  // 时间列居中是滚动定位，不由滚动位置提交值；减弱动效模式不使用平滑滚动。
  const item = column?.children[index] as HTMLElement | undefined
  if (!column || !item) return
  const top = item.offsetTop - (column.clientHeight - item.offsetHeight) / 2
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  column.scrollTo({ top, behavior: smooth && !reduced ? 'smooth' : 'auto' })
}

function syncTimeColumns(smooth: boolean) {
  // 空值仅将小时列定位到当前小时、分钟列定位到 00，不据此选中或提交默认时间。
  scrollColumn(hourColumnRef.value, activeHour.value, smooth)
  scrollColumn(minuteColumnRef.value, Math.max(selectedMinute.value, 0), smooth)
}

function placePanel() {
  // 桌面按触发器及可用高度定位；600px 及以下清空坐标，由 CSS 固定为底部面板。
  const panel = panelRef.value
  const trigger = triggerRef.value
  if (!panel || !trigger) return
  if (window.matchMedia('(max-width: 600px)').matches) {
    panelPosition.value = {}
    return
  }
  const triggerRect = trigger.getBoundingClientRect()
  const width = panel.offsetWidth
  const height = panel.offsetHeight
  const viewportMaxHeight = Math.max(120, window.innerHeight - 16)
  alignEnd.value = triggerRect.left + width > window.innerWidth - 8 && triggerRect.right - width >= 8
  const below = window.innerHeight - triggerRect.bottom - 16
  const above = triggerRect.top - 16
  const showAbove = height > below && above > below
  const fitsAnchorSide = Math.max(above, below) >= Math.min(height, viewportMaxHeight)
  const maximumHeight = fitsAnchorSide
    ? Math.min(viewportMaxHeight, Math.max(44, showAbove ? above : below))
    : viewportMaxHeight
  const renderedHeight = Math.min(height, maximumHeight)
  const preferredTop = fitsAnchorSide
    ? (showAbove ? triggerRect.top - renderedHeight - 8 : triggerRect.bottom + 8)
    : Math.round((window.innerHeight - renderedHeight) / 2)
  const top = Math.max(8, Math.min(preferredTop, window.innerHeight - renderedHeight - 8))
  panelPosition.value = {
    left: `${Math.max(8, Math.min(triggerRect.left, window.innerWidth - width - 8))}px`,
    top: `${top}px`,
    right: 'auto', bottom: 'auto', maxHeight: `${maximumHeight}px`, overflowY: 'auto',
  }
  openAbove.value = showAbove
}

function focusInitial() {
  const panel = panelRef.value
  if (!panel) return
  const target = hasDate.value
    ? panel.querySelector<HTMLElement>(`[data-date="${focusDate.value}"]`)
    : panel.querySelector<HTMLElement>('.nothing-picker-time-item[tabindex="0"]')
  target?.focus({ preventScroll: true })
}

let motion: Animation | undefined
let keyboardInput = false
let drag: { id: number; start: number; origin: number; offset: number; lastY: number; time: number; velocity: number } | undefined

const isSheet = () => window.matchMedia('(max-width: 600px)').matches

function stopMotion() {
  if (!motion) return
  motion.cancel()
  motion = undefined
}

function settlePanel() {
  stopMotion()
  drag = undefined
  panelRef.value?.style?.removeProperty('transform')
  panelMounted.value = isOpen.value
}

// 取消旧动画前读取此刻实际绘制的位移或裁切量，用于反向与拖动接管。
function hiddenDistance(panel: HTMLElement, sheet: boolean) {
  const style = getComputedStyle(panel)
  if (sheet) return style.transform === 'none' ? 0 : new DOMMatrixReadOnly(style.transform).m42
  const edges = style.clipPath.match(/^inset\(([^)]+?)(?: round [^)]+)?\)$/)?.[1]?.split(' ').map(parseFloat)
  return Math.max(edges?.[0] ?? 0, edges?.[2] ?? 0)
}

function movePanel(openingFromRest = false, velocity = 0) {
  const panel = panelRef.value
  if (!panel || isMotionReduced() || typeof panel.animate !== 'function') return settlePanel()
  const sheet = isSheet()
  const height = panel.getBoundingClientRect().height
  const from = openingFromRest ? height : hiddenDistance(panel, sheet)
  const to = isOpen.value ? 0 : height
  stopMotion()
  if (Math.abs(from - to) < 0.1 && !velocity) return settlePanel()
  const duration = sheet ? 280 : keyboardInput ? 130 : 200
  // 按实际播放时长换算松手速度；采样统一 glide 弹簧也兼容不支持 linear() 的 WebView。
  const timeScale = SPRING_SPECS.glide.durationMs / duration
  const frames = Array.from({ length: 21 }, (_, i) => {
    const seconds = i / 20 * SPRING_SPECS.glide.durationMs / 1000
    const position = i === 20 ? to : stepGlideSpring(from, velocity / timeScale, to, seconds).position
    const distance = Math.min(height, Math.max(0, position))
    if (sheet) return { transform: `translateY(${distance}px)` }
    return { clipPath: openAbove.value ? `inset(${distance}px 0 0 0 round 8px)` : `inset(0 0 ${distance}px 0 round 8px)` }
  })
  const flight = panel.animate(frames, { duration, easing: 'linear', fill: 'both' })
  motion = flight
  const arrived = () => { if (motion === flight) settlePanel() }
  if (flight.finished) void flight.finished.then(arrived, () => {})
  else flight.onfinish = arrived
}

function startDrag(event: PointerEvent) {
  const panel = panelRef.value
  if (!panel || !isOpen.value || !isSheet() || drag || !event.isPrimary || event.button !== 0 || panel.scrollTop > 0) return
  const origin = hiddenDistance(panel, true)
  stopMotion()
  if (!isMotionReduced()) panel.style.transform = `translateY(${origin}px)`
  drag = { id: event.pointerId, start: event.clientY, origin, offset: origin, lastY: event.clientY, time: event.timeStamp, velocity: 0 }
  const grip = event.currentTarget as HTMLElement
  grip.setPointerCapture(event.pointerId)
}

function moveDrag(event: PointerEvent) {
  if (!drag || drag.id !== event.pointerId) return
  const elapsed = event.timeStamp - drag.time
  if (elapsed > 0 && event.clientY !== drag.lastY) {
    drag.velocity = (event.clientY - drag.lastY) / elapsed * 1000
    drag.time = event.timeStamp
    drag.lastY = event.clientY
  }
  drag.offset = Math.max(0, drag.origin + event.clientY - drag.start)
  if (panelRef.value && !isMotionReduced()) panelRef.value.style.transform = `translateY(${drag.offset}px)`
}

function endDrag(event: PointerEvent) {
  if (!drag || drag.id !== event.pointerId || !panelRef.value) return
  const released = event.type === 'pointerup'
  if (released) moveDrag(event)
  const velocity = released && event.timeStamp - drag.time < 100 ? drag.velocity : 0
  const dismiss = released && drag.offset + velocity * 0.12 >= panelRef.value.getBoundingClientRect().height / 2
  drag = undefined
  if (dismiss) close(true, velocity)
  else movePanel(false, velocity)
}

function open() {
  if (disabled || isOpen.value) return
  const now = new Date()
  openingHour.value = now.getHours()
  todayIso.value = isoDate(now)
  focusDate.value = parsed.value.date || todayIso.value
  focusHour.value = selectedHour.value < 0 ? openingHour.value : selectedHour.value
  focusMinute.value = Math.max(selectedMinute.value, 0)
  const shown = fromIso(focusDate.value)
  slide.value = ''
  viewYear.value = shown.getFullYear()
  viewMonth.value = shown.getMonth()
  alignEnd.value = false
  openAbove.value = false
  isOpen.value = true
  const fresh = !panelMounted.value
  panelMounted.value = true
  void nextTick(() => {
    if (!isOpen.value || !panelRef.value) return
    panelRef.value?.showPopover?.()
    setBackgroundInert(true)
    placePanel()
    syncTimeColumns(false)
    focusInitial()
    // 桌面定位和可用高度写入后再测量快门行程。
    void nextTick(() => { if (isOpen.value) movePanel(fresh) })
  })
}

function close(restoreFocus = false, velocity = 0) {
  // 完成、清除及 Escape 会回到触发器；外部点击或焦点移出不抢回焦点。
  if (!isOpen.value) return
  setBackgroundInert(false)
  isOpen.value = false
  drag = undefined
  movePanel(false, velocity)
  if (restoreFocus) void nextTick(() => { if (!isOpen.value) triggerRef.value?.focus({ preventScroll: true }) })
  emit('blur', String(model.value ?? ''))
}

function focusDay(date: Date) {
  if (!yearAllowed(date.getFullYear())) return
  const iso = isoDate(date)
  focusDate.value = iso
  showMonth(iso)
  void nextTick(() => panelRef.value?.querySelector<HTMLElement>(`[data-date="${iso}"]`)?.focus({ preventScroll: true }))
}

function dayKeydown(event: KeyboardEvent) {
  // 方向键按日／周移动焦点，Home／End 到周首尾；翻页按月，配合 Shift 则按年，不直接选值。
  const current = fromIso(focusDate.value)
  const shift = (days: number) => localCalendarDate(current.getFullYear(), current.getMonth(), current.getDate() + days)
  const weekday = (current.getDay() + 6) % 7
  const moves: Record<string, () => Date> = {
    ArrowLeft: () => shift(-1),
    ArrowRight: () => shift(1),
    ArrowUp: () => shift(-7),
    ArrowDown: () => shift(7),
    Home: () => shift(-weekday),
    End: () => shift(6 - weekday),
  }
  if (moves[event.key]) {
    event.preventDefault()
    focusDay(moves[event.key]())
  } else if (event.key === 'PageUp' || event.key === 'PageDown') {
    event.preventDefault()
    stepMonth((event.key === 'PageDown' ? 1 : -1) * (event.shiftKey ? 12 : 1))
    void nextTick(() => panelRef.value?.querySelector<HTMLElement>(`[data-date="${focusDate.value}"]`)?.focus({ preventScroll: true }))
  }
}

function timeKeydown(event: KeyboardEvent, unit: 'hour' | 'minute') {
  // 上下键和 Home/End 仅移动焦点，左右键换列；按 Enter/Space 或点击才确认提交时间，避免浏览时意外保存。
  if (event.key === 'ArrowUp' || event.key === 'ArrowDown' || event.key === 'Home' || event.key === 'End') {
    event.preventDefault()
    if (unit === 'hour') {
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? 23 : (focusHour.value + (event.key === 'ArrowDown' ? 1 : -1) + 24) % 24
      focusHour.value = next
      scrollColumn(hourColumnRef.value, next, true)
    } else {
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? 59 : (focusMinute.value + (event.key === 'ArrowDown' ? 1 : -1) + 60) % 60
      focusMinute.value = next
      scrollColumn(minuteColumnRef.value, next, true)
    }
    const column = unit === 'hour' ? hourColumnRef : minuteColumnRef
    void nextTick(() => column.value?.querySelector<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true }))
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault()
    const column = event.key === 'ArrowRight' ? minuteColumnRef.value : hourColumnRef.value
    column?.querySelector<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true })
  }
}

function triggerKeydown(event: KeyboardEvent) {
  if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
    keyboardInput = true
    event.preventDefault()
    open()
  }
}

function panelKeydown(event: KeyboardEvent) {
  keyboardInput = true
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    close(true)
  } else if (event.key === 'Tab' && panelRef.value) {
    const focusables = Array.from(panelRef.value.querySelectorAll<HTMLElement>('button:not(:disabled):not([tabindex="-1"]), [tabindex="0"]'))
    if (!focusables.length) return
    const first = focusables[0]!
    const last = focusables[focusables.length - 1]!
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }
}

function containsNode(node: unknown) {
  return Boolean(node && (rootRef.value?.contains?.(node as Node) || panelRef.value?.contains?.(node as Node)))
}

function rootFocusout(event: FocusEvent) {
  if (event.relatedTarget && !containsNode(event.relatedTarget)) close()
}

function documentPointerDown(event: PointerEvent) {
  keyboardInput = false
  if (isOpen.value && event.target && !containsNode(event.target)) close()
}

onBeforeUnmount(() => {
  stopMotion()
  setBackgroundInert(false)
})

watch(panelMounted, (mounted, _, onCleanup) => {
  if (!mounted || !canTeleport) return
  const media = window.matchMedia('(prefers-reduced-motion: reduce)')
  const changed = () => { if (isMotionReduced()) settlePanel() }
  if (media.addEventListener) media.addEventListener('change', changed)
  else media.addListener(changed)
  window.addEventListener('resize', settlePanel)
  onCleanup(() => {
    if (media.removeEventListener) media.removeEventListener('change', changed)
    else media.removeListener(changed)
    window.removeEventListener('resize', settlePanel)
  })
})

function layoutChanged(event?: Event) {
  if (!isOpen.value || (event?.target instanceof Node && panelRef.value?.contains(event.target))) return
  placePanel()
}

watch(() => parsed.value.time, () => {
  if (isOpen.value) void nextTick(() => syncTimeColumns(true))
})

watch(isOpen, (openState, _previous, onCleanup) => {
  if (!openState) return
  document.addEventListener('pointerdown', documentPointerDown)
  document.addEventListener('scroll', layoutChanged, true)
  window.addEventListener('resize', layoutChanged)
  onCleanup(() => {
    document.removeEventListener('pointerdown', documentPointerDown)
    document.removeEventListener('scroll', layoutChanged, true)
    window.removeEventListener('resize', layoutChanged)
  })
})
</script>

<template>
  <div
    ref="rootRef"
    class="nothing-picker tw:relative"
    :class="[`nothing-picker-${type}`, { 'is-open': isOpen }]"
    data-nothing-picker
    @pointerdown.capture="keyboardInput = false"
    @focusout="rootFocusout"
  >
    <button
      ref="triggerRef"
      v-bind="$attrs"
      :id="id"
      class="nothing-input-control nothing-picker-trigger tw:relative tw:z-[1] tw:w-full tw:min-h-[48px] tw:border tw:border-solid tw:border-control-border tw:rounded-[8px] tw:text-text tw:bg-surface tw:py-[11px] tw:px-[13px] tw:outline-none tw:font-data tw:text-body tw:font-normal tw:leading-[normal] tw:[transition:border-color_var(--motion-fast)_var(--ease-out),background-color_var(--motion-slow)_var(--ease-standard),color_var(--motion-slow)_var(--ease-standard)] tw:[&:hover:not(:focus)]:border-text tw:[&:hover]:bg-surface-raised tw:focus:border-text-display tw:focus:bg-surface-raised tw:focus:caret-text-display tw:focus-visible:outline-2 tw:focus-visible:outline-solid tw:focus-visible:outline-interactive tw:focus-visible:outline-offset-[3px] tw:disabled:cursor-not-allowed tw:disabled:opacity-40 tw:[.nothing-input-hero_&]:min-h-[56px] tw:[.nothing-input-hero_&]:text-text-display tw:[.nothing-input-hero_&]:text-subheading tw:[.nothing-input-hero_&]:py-[14px] tw:[.nothing-input-hero_&]:px-[15px] tw:[.nothing-input-hero_&]:border-text tw:[.nothing-input-compact_&]:min-h-[44px] tw:[.nothing-input-compact_&]:py-xs tw:[.nothing-input-compact_&]:px-[11px] tw:[.nothing-input-compact_&]:text-label tw:[.nothing-input-invalid_&]:border-accent tw:[.nothing-picker.is-open_&]:border-text-display tw:[.nothing-picker.is-open_&]:bg-surface-raised tw:appearance-none tw:flex tw:items-center tw:justify-between tw:gap-[12px] tw:text-left tw:cursor-pointer"
      type="button"
      aria-haspopup="dialog"
      :aria-expanded="isOpen ? 'true' : 'false'"
      :aria-controls="isOpen ? panelId : undefined"
      :aria-label="ariaLabel"
      :aria-required="required ? 'true' : undefined"
      :aria-invalid="invalid ? 'true' : undefined"
      :aria-describedby="triggerDescription"
      :disabled="disabled"
      :autofocus="autofocus"
      @click="isOpen ? close() : open()"
      @keydown="triggerKeydown"
    >
      <span v-if="hasValue" :id="displayValueId" class="nothing-picker-value tw:flex tw:items-baseline tw:gap-xs tw:min-w-0 tw:overflow-hidden tw:whitespace-nowrap tw:text-ellipsis">
        <span v-if="triggerDate" class="nothing-picker-value-date tw:text-text tw:[transition:color_var(--motion-fast)_var(--ease-out)] tw:[.nothing-picker.is-open_&]:text-text-display">{{ triggerDate }}</span>
        <span v-if="triggerWeekday" class="nothing-picker-value-weekday tw:text-dim tw:text-label tw:tracking-[.06em]">{{ triggerWeekday }}</span>
        <span v-if="triggerTime" class="nothing-picker-value-time tw:text-text-display tw:[transition:color_var(--motion-fast)_var(--ease-out)]">{{ triggerTime }}</span>
      </span>
      <span v-else :id="displayValueId" class="nothing-picker-value nothing-picker-placeholder tw:items-baseline tw:gap-xs tw:min-w-0 tw:overflow-hidden tw:whitespace-nowrap tw:text-ellipsis tw:block tw:text-dim">{{ placeholder }}</span>
      <span class="nothing-input-select-chevron tw:flex-none tw:w-[9px] tw:h-[9px] tw:border-r tw:border-b tw:border-current tw:text-muted tw:[transform:translateY(-2px)_rotate(45deg)] tw:[transition:transform_var(--motion-fast)_var(--ease-out),color_var(--motion-fast)_var(--ease-out)] tw:[.nothing-picker.is-open_&]:text-text-display tw:[.nothing-picker.is-open_&]:[transform:translateY(2px)_rotate(225deg)]" aria-hidden="true" />
    </button>

    <Teleport :to="teleportTarget" :disabled="!teleportTarget">
      <div
        v-if="panelMounted"
        :inert="!isOpen || undefined"
        :id="panelId"
        ref="panelRef"
        class="nothing-picker-panel tw:grid tw:grid-cols-[minmax(0,1fr)] tw:gap-sm tw:w-max tw:m-0 tw:max-w-[calc(100vw-32px)] tw:border tw:border-solid tw:border-control-border tw:rounded-[8px] tw:p-sm tw:bg-surface-raised tw:text-text tw:font-data tw:[font-size:var(--type-caption)] tw:font-normal tw:leading-none tw:le-600:w-auto tw:le-600:max-w-none tw:le-600:max-h-[calc(100dvh-48px)] tw:le-600:overflow-y-auto tw:le-600:border-x-0 tw:le-600:border-b-0 tw:le-600:rounded-t-[16px] tw:le-600:rounded-b-none tw:le-600:overscroll-contain tw:le-600:[padding:24px_clamp(4px,calc((100vw_-_308px)/2),16px)_calc(16px+env(safe-area-inset-bottom))]"
        popover="manual"
        :style="panelPosition"
        :class="{ 'is-align-end': alignEnd, 'is-above': openAbove }"
        role="dialog"
        aria-modal="true"
        :aria-label="ariaLabel"
        @keydown="panelKeydown"
        @focusout="rootFocusout"
      >
        <div class="nothing-picker-grip" aria-hidden="true"
          @pointerdown="startDrag" @pointermove="moveDrag" @pointerup="endDrag"
          @pointercancel="endDrag" @lostpointercapture="endDrag" />
        <div class="nothing-picker-body tw:flex tw:items-stretch tw:gap-sm tw:le-600:flex-col">
          <section v-if="hasDate" class="nothing-picker-calendar" :aria-label="t('日期')">
            <header class="nothing-picker-head tw:flex tw:items-center tw:justify-between tw:mb-sm tw:le-600:flex-wrap tw:le-600:gap-xs">
              <p class="nothing-picker-month tw:flex tw:items-baseline tw:gap-xs tw:m-0" aria-live="polite">
                <span class="nothing-picker-month-number tw:text-text-display tw:font-data tw:[font-size:calc(1.75rem*var(--display-body-scale))] tw:font-bold tw:leading-none tw:tracking-[-.02em]">{{ pad(viewMonth + 1) }}</span>
                <span class="nothing-picker-month-year tw:text-muted tw:text-label tw:tracking-[.06em]">{{ viewYear }}</span>
              </p>
              <div class="nothing-picker-nav tw:flex tw:gap-2xs">
                <button class="nothing-picker-nav-button is-prev tw:relative tw:w-[44px] tw:h-[44px] tw:border tw:border-solid tw:border-control-border tw:rounded-[999px] tw:p-0 tw:bg-transparent tw:text-muted tw:cursor-pointer tw:[transition:border-color_var(--motion-fast)_var(--ease-out),color_var(--motion-fast)_var(--ease-out)] tw:[&:hover]:border-text tw:[&:hover]:text-text-display tw:active:border-text-display tw:active:text-text-display" type="button" :aria-label="t('上个月')" :disabled="viewYear === minYear && viewMonth === 0" @click="stepMonth(-1)" />
                <button class="nothing-picker-nav-button is-next tw:relative tw:w-[44px] tw:h-[44px] tw:border tw:border-solid tw:border-control-border tw:rounded-[999px] tw:p-0 tw:bg-transparent tw:text-muted tw:cursor-pointer tw:[transition:border-color_var(--motion-fast)_var(--ease-out),color_var(--motion-fast)_var(--ease-out)] tw:[&:hover]:border-text tw:[&:hover]:text-text-display tw:active:border-text-display tw:active:text-text-display" type="button" :aria-label="t('下个月')" :disabled="viewYear === 9999 && viewMonth === 11" @click="stepMonth(1)" />
              </div>
            </header>

            <div
              :key="`${viewYear}-${viewMonth}`"
              class="nothing-picker-days tw:grid tw:grid-cols-1"
              :class="slide && `is-from-${slide}`"
              role="grid"
              :aria-label="t('选择日期')"
            >
              <div class="nothing-picker-weekdays tw:grid tw:grid-cols-[repeat(7,44px)] tw:le-600:grid-cols-[repeat(7,minmax(0,1fr))]" role="row">
                <span v-for="(weekday, wIdx) in weekdays" :key="weekday" role="columnheader" :aria-label="weekday" class="picker-weekday tw:grid tw:place-items-center tw:min-h-[24px] tw:mb-2xs tw:text-label tw:tracking-[.06em]" :class="wIdx >= 5 ? 'tw:text-muted' : 'tw:text-dim'">
                  <span aria-hidden="true" class="picker-weekday-full">{{ weekday }}</span>
                  <span aria-hidden="true" class="picker-weekday-compact">{{ compactWeekdays[wIdx] }}</span>
                </span>
              </div>
              <div v-for="week in 6" :key="week" class="nothing-picker-week tw:grid tw:grid-cols-[repeat(7,44px)] tw:le-600:grid-cols-[repeat(7,minmax(0,1fr))]" role="row">
              <div
                v-for="day in monthDays.slice((week - 1) * 7, week * 7)"
                :key="day.iso"
                class="tw:block"
                role="gridcell"
                :aria-selected="day.iso === parsed.date ? 'true' : 'false'"
              >
              <button
                class="nothing-picker-day tw:relative tw:grid tw:place-items-center tw:w-[44px] tw:h-[44px] tw:border-0 tw:p-0 tw:bg-transparent tw:text-text tw:[font:inherit] tw:cursor-pointer tw:isolate tw:[&.is-outside:not(.is-selected)]:text-dim tw:[&.is-selected]:text-bg tw:focus-visible:outline-2 tw:focus-visible:outline-solid tw:focus-visible:outline-interactive tw:focus-visible:outline-offset-[-2px] tw:focus-visible:rounded-[999px] tw:le-600:w-full tw:[&.is-outside]:opacity-100"
                :class="{ 'is-outside': day.outside, 'is-today': day.iso === todayIso, 'is-selected': day.iso === parsed.date }"
                type="button"
                :data-date="day.iso"
                :tabindex="day.iso === focusDate ? 0 : -1"
                :aria-current="day.iso === todayIso ? 'date' : undefined"
                :aria-label="day.label"
                :disabled="day.unavailable"
                @click="selectDay(day.iso)"
                @keydown="dayKeydown"
              >
                <span>{{ day.day }}</span>
              </button>
              </div>
              </div>
            </div>
          </section>

          <section v-if="hasTime" class="nothing-picker-time tw:grid tw:grid-rows-[auto_1fr] tw:min-h-0 tw:[.nothing-picker-calendar+&]:border-l tw:[.nothing-picker-calendar+&]:border-line tw:[.nothing-picker-calendar+&]:pl-sm tw:[.nothing-picker-calendar+&]:le-600:border-t tw:[.nothing-picker-calendar+&]:le-600:border-l-0 tw:[.nothing-picker-calendar+&]:le-600:pt-sm tw:[.nothing-picker-calendar+&]:le-600:pl-0" :aria-label="t('时间')">
            <div class="nothing-picker-time-head tw:grid tw:grid-cols-[repeat(2,56px)] tw:gap-2xs tw:items-center tw:h-[44px] tw:mb-sm tw:text-dim tw:text-label tw:tracking-[.06em] tw:[&_span]:text-center tw:[.nothing-picker-time:only-child_&]:mb-xs tw:le-600:grid-cols-[repeat(2,1fr)] tw:le-600:h-auto tw:le-600:mb-xs" aria-hidden="true">
              <span>{{ t('时') }}</span>
              <span>{{ t('分') }}</span>
            </div>
            <div class="nothing-picker-time-columns tw:grid tw:grid-cols-[repeat(2,56px)] tw:gap-2xs tw:relative tw:min-h-0 tw:le-600:grid-cols-[repeat(2,1fr)]">
              <div ref="hourColumnRef" class="nothing-picker-time-column tw:overflow-y-auto tw:overscroll-contain tw:[scroll-snap-type:y_proximity]" role="group" :aria-label="t('小时')">
                <button
                  v-for="hour in HOURS"
                  :key="hour"
                  class="nothing-picker-time-item tw:relative tw:grid tw:place-items-center tw:w-full tw:h-[44px] tw:border-0 tw:rounded-[4px] tw:p-0 tw:bg-transparent tw:text-muted tw:[font:inherit] tw:cursor-pointer tw:[scroll-snap-align:center] tw:[transition:color_var(--motion-fast)_var(--ease-out),background-color_var(--motion-fast)_var(--ease-out)] tw:[&:hover]:text-text-display tw:[&:hover]:bg-surface tw:[&.is-selected]:text-text-display tw:[&.is-selected]:bg-surface tw:focus-visible:outline-2 tw:focus-visible:outline-solid tw:focus-visible:outline-text-display tw:focus-visible:outline-offset-[-2px]"
                  :class="{ 'is-selected': hour === selectedHour }"
                  type="button"
                  :tabindex="hour === focusHour ? 0 : -1"
                  :aria-pressed="hour === selectedHour ? 'true' : 'false'"
                  :aria-label="t('{0} 时', hour)"
                  @click="selectTime(hour, Math.max(selectedMinute, 0))"
                  @keydown="timeKeydown($event, 'hour')"
                >{{ pad(hour) }}</button>
              </div>
              <div ref="minuteColumnRef" class="nothing-picker-time-column tw:overflow-y-auto tw:overscroll-contain tw:[scroll-snap-type:y_proximity]" role="group" :aria-label="t('分钟')">
                <button
                  v-for="minute in MINUTES"
                  :key="minute"
                  class="nothing-picker-time-item tw:relative tw:grid tw:place-items-center tw:w-full tw:h-[44px] tw:border-0 tw:rounded-[4px] tw:p-0 tw:bg-transparent tw:text-muted tw:[font:inherit] tw:cursor-pointer tw:[scroll-snap-align:center] tw:[transition:color_var(--motion-fast)_var(--ease-out),background-color_var(--motion-fast)_var(--ease-out)] tw:[&:hover]:text-text-display tw:[&:hover]:bg-surface tw:[&.is-selected]:text-text-display tw:[&.is-selected]:bg-surface tw:focus-visible:outline-2 tw:focus-visible:outline-solid tw:focus-visible:outline-text-display tw:focus-visible:outline-offset-[-2px]"
                  :class="{ 'is-selected': minute === selectedMinute }"
                  type="button"
                  :tabindex="minute === focusMinute ? 0 : -1"
                  :aria-pressed="minute === selectedMinute ? 'true' : 'false'"
                  :aria-label="t('{0} 分', minute)"
                  @click="selectTime(activeHour, minute)"
                  @keydown="timeKeydown($event, 'minute')"
                >{{ pad(minute) }}</button>
              </div>
            </div>
          </section>
        </div>

        <footer class="nothing-picker-foot tw:flex tw:flex-wrap tw:items-center tw:gap-xs tw:border-t tw:border-line tw:pt-[12px]">
          <button class="nothing-picker-action tw:min-h-[44px] tw:min-w-[44px] tw:border tw:border-solid tw:border-transparent tw:rounded-[999px] tw:py-[6px] tw:px-[12px] tw:bg-transparent tw:text-muted tw:font-data tw:text-label tw:font-bold tw:leading-[normal] tw:tracking-[.06em] tw:cursor-pointer tw:[transition:border-color_var(--motion-fast)_var(--ease-out),color_var(--motion-fast)_var(--ease-out),background-color_var(--motion-fast)_var(--ease-out),opacity_var(--motion-fast)_var(--ease-out)] tw:[&:hover:not(.is-primary)]:border-control-border tw:[&:hover:not(.is-primary)]:text-text-display tw:active:border-text-display tw:focus-visible:outline-2 tw:focus-visible:outline-solid tw:focus-visible:outline-interactive tw:focus-visible:outline-offset-2 tw:focus-visible:border-text-display tw:[&:focus-visible:not(.is-primary)]:text-text-display tw:disabled:cursor-not-allowed tw:disabled:opacity-40 tw:[&:disabled:hover]:border-transparent tw:[&:disabled:hover]:text-muted tw:[&.is-primary]:border-text-display tw:[&.is-primary]:bg-text-display tw:[&.is-primary]:text-bg tw:[&.is-primary:hover]:opacity-[.86] tw:[&.is-primary:active]:bg-text tw:[&.is-primary:focus-visible]:outline-2 tw:[&.is-primary:focus-visible]:outline-solid tw:[&.is-primary:focus-visible]:outline-text-display tw:[&.is-primary:focus-visible]:outline-offset-2 tw:le-600:px-sm" type="button" :disabled="!hasValue" @click="clear">{{ t('清除') }}</button>
          <button class="nothing-picker-action tw:min-h-[44px] tw:min-w-[44px] tw:border tw:border-solid tw:border-transparent tw:rounded-[999px] tw:py-[6px] tw:px-[12px] tw:bg-transparent tw:text-muted tw:font-data tw:text-label tw:font-bold tw:leading-[normal] tw:tracking-[.06em] tw:cursor-pointer tw:[transition:border-color_var(--motion-fast)_var(--ease-out),color_var(--motion-fast)_var(--ease-out),background-color_var(--motion-fast)_var(--ease-out),opacity_var(--motion-fast)_var(--ease-out)] tw:[&:hover:not(.is-primary)]:border-control-border tw:[&:hover:not(.is-primary)]:text-text-display tw:active:border-text-display tw:focus-visible:outline-2 tw:focus-visible:outline-solid tw:focus-visible:outline-interactive tw:focus-visible:outline-offset-2 tw:focus-visible:border-text-display tw:[&:focus-visible:not(.is-primary)]:text-text-display tw:disabled:cursor-not-allowed tw:disabled:opacity-40 tw:[&:disabled:hover]:border-transparent tw:[&:disabled:hover]:text-muted tw:[&.is-primary]:border-text-display tw:[&.is-primary]:bg-text-display tw:[&.is-primary]:text-bg tw:[&.is-primary:hover]:opacity-[.86] tw:[&.is-primary:active]:bg-text tw:[&.is-primary:focus-visible]:outline-2 tw:[&.is-primary:focus-visible]:outline-solid tw:[&.is-primary:focus-visible]:outline-text-display tw:[&.is-primary:focus-visible]:outline-offset-2 tw:le-600:px-sm" type="button" @click="selectNow">{{ type === 'date' ? t('今天') : t('现在') }}</button>
          <button class="nothing-picker-action is-primary tw:min-h-[44px] tw:min-w-[44px] tw:border tw:border-solid tw:border-transparent tw:rounded-[999px] tw:py-[6px] tw:px-[12px] tw:bg-transparent tw:text-muted tw:font-data tw:text-label tw:font-bold tw:leading-[normal] tw:tracking-[.06em] tw:cursor-pointer tw:[transition:border-color_var(--motion-fast)_var(--ease-out),color_var(--motion-fast)_var(--ease-out),background-color_var(--motion-fast)_var(--ease-out),opacity_var(--motion-fast)_var(--ease-out)] tw:[&:hover:not(.is-primary)]:border-control-border tw:[&:hover:not(.is-primary)]:text-text-display tw:active:border-text-display tw:focus-visible:outline-2 tw:focus-visible:outline-solid tw:focus-visible:outline-interactive tw:focus-visible:outline-offset-2 tw:focus-visible:border-text-display tw:[&:focus-visible:not(.is-primary)]:text-text-display tw:disabled:cursor-not-allowed tw:disabled:opacity-40 tw:[&:disabled:hover]:border-transparent tw:[&:disabled:hover]:text-muted tw:[&.is-primary]:border-text-display tw:[&.is-primary]:bg-text-display tw:[&.is-primary]:text-bg tw:[&.is-primary:hover]:opacity-[.86] tw:[&.is-primary:active]:bg-text tw:[&.is-primary:focus-visible]:outline-2 tw:[&.is-primary:focus-visible]:outline-solid tw:[&.is-primary:focus-visible]:outline-text-display tw:[&.is-primary:focus-visible]:outline-offset-2 tw:le-600:px-sm" type="button" @click="close(true)">{{ t('完成') }}</button>
        </footer>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
:global(.nothing-input-shell-motion) .nothing-picker-trigger:focus-visible { outline-color: transparent; }
.picker-weekday { min-width: 0; line-height: 1.15; text-align: center; overflow-wrap: anywhere; }
.picker-weekday-full, .picker-weekday-compact { max-width: 100%; }
.picker-weekday-compact { display: none; }
.nothing-picker-action { max-width: 100%; overflow-wrap: anywhere; }
.nothing-picker-action:first-child { margin-inline-end: auto; }
@media (max-width: 600px) {
  .picker-weekday-full { display: none; }
  .picker-weekday-compact { display: block; }
  .nothing-picker-action.is-primary { margin-inline-start: auto; }
}
</style>
