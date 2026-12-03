<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue'
import { locale, t } from '../../shared/i18n'

import AppIcon from '../../shared/ui/AppIcon.vue'
import SpringValue from '../../shared/ui/SpringValue.vue'
import { stepSegmentSpring } from '../../shared/ui/segmentSpring'
import { animateSprings, createUnderdampedSpring, springAxis } from '../../shared/ui/underdampedSpring'
// 导航通过显式事件请求切换视图；上层工作区执行草稿离开保护并回传实际当前视图。
import { appViews, type AppView } from './appViews'

const { currentView, trashCount } = defineProps<{
  currentView: AppView
  trashCount: number
}>()

const emit = defineEmits<{
  selectView: [view: AppView]
}>()

const viewNames = computed<Record<AppView, string>>(() => ({
  tasks: t('任务'),
  trash: t('回收站'),
  settings: t('设置'),
}))

const navElement = useTemplateRef<HTMLElement>('nav')
const indicatorElement = useTemplateRef<HTMLElement>('indicator')
const visibleTrashCount = computed<string | null>(() => trashCount > 0 ? (trashCount > 99 ? '99+' : String(trashCount)) : null)
const stepCountSpring = createUnderdampedSpring(400, 24)
let navIndicator: ReturnType<typeof attachNavIndicator> | undefined

onMounted(() => {
  if (navElement.value && indicatorElement.value) {
    navIndicator = attachNavIndicator(navElement.value, indicatorElement.value, visibleTrashCount.value !== null)
  }
})
watch(() => currentView, () => navIndicator?.syncSelection(), { flush: 'post' })
watch(locale, () => navIndicator?.syncSelection(true), { flush: 'post' })
watch(visibleTrashCount, count => navIndicator?.syncCount(count !== null), { flush: 'post' })
onBeforeUnmount(() => navIndicator?.destroy())

function iconVisualBounds(svg: SVGSVGElement): { left: number; right: number } {
  const svgRect = svg.getBoundingClientRect()
  const path = svg.querySelector<SVGGraphicsElement>('path')
  if (!path || typeof path.getBBox !== 'function' || svgRect.width <= 0) {
    return { left: svgRect.left, right: svgRect.right }
  }
  try {
    const box = path.getBBox()
    if (box.width <= 0) return { left: svgRect.left, right: svgRect.right }
    const viewBoxWidth = svg.viewBox?.baseVal?.width || 24
    const stroke = Number.parseFloat(svg.getAttribute('stroke-width') ?? '0') || 0
    const halfStroke = stroke / 2
    const scale = svgRect.width / viewBoxWidth
    return {
      left: svgRect.left + Math.max(0, box.x - halfStroke) * scale,
      right: svgRect.left + Math.min(viewBoxWidth, box.x + box.width + halfStroke) * scale,
    }
  } catch {
    return { left: svgRect.left, right: svgRect.right }
  }
}

function contentVisualBounds(content: HTMLElement): { left: number; width: number } {
  const svg = content.querySelector<SVGSVGElement>('svg')
  const label = content.querySelector<HTMLElement>('.app-nav-label')
  if (!svg || !label) {
    const rect = content.getBoundingClientRect()
    return { left: rect.left, width: rect.width }
  }
  const icon = iconVisualBounds(svg)
  const text = label.getBoundingClientRect()
  const tracking = Math.max(0, Number.parseFloat(getComputedStyle(label).letterSpacing) || 0)
  const textRight = Math.max(text.left, text.right - tracking)
  const left = Math.min(icon.left, text.left)
  const right = Math.max(icon.right, textRight)
  return { left, width: Math.max(0, right - left) }
}

function attachNavIndicator(nav: HTMLElement, indicator: HTMLElement, countVisible: boolean) {
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const shell = nav.parentElement
  const settingsContent = nav.querySelector<HTMLElement>('[data-app-view="settings"] .app-nav-content')!
  const x = springAxis(), width = springAxis(), settingsOffset = springAxis()
  const underline = animateSprings([x, width], stepSegmentSpring, paint)
  const countMotion = animateSprings([settingsOffset], stepCountSpring, paintSettingsOffset, 0.05, 0.5)
  let reservedSpace = 0
  let followsSettings = false
  let isCountVisible = countVisible
  let countElement: HTMLElement | null = null
  let alive = true

  function paint() {
    const left = x.position + (followsSettings ? settingsOffset.position : 0)
    // Set the actual width so fractional display scaling cannot magnify a rounded 1px stroke.
    indicator.style.width = `${Math.max(0, width.position)}px`
    indicator.style.transform = `translateX(${left}px)`
  }

  function syncSelection(immediate = false) {
    const content = nav.querySelector<HTMLElement>('[aria-current="page"] .app-nav-content')
    if (!content) return
    const isSettings = content === settingsContent
    if (isSettings !== followsSettings) {
      const direction = isSettings ? -1 : 1
      x.position += direction * settingsOffset.position
      x.velocity += direction * settingsOffset.velocity
      followsSettings = isSettings
    }
    const bounds = contentVisualBounds(content)
    const border = getComputedStyle(nav)
    // 浏览器缩放可能把 1px 边框绘制成小数宽度，按实际宽度居中。
    const thickness = Math.max(Number.parseFloat(border.borderTopWidth), Number.parseFloat(border.borderBottomWidth))
    const nextX = bounds.left - nav.getBoundingClientRect().left - (Number.parseFloat(border.borderLeftWidth) || 0)
      - (isSettings ? settingsOffset.position : 0)
    indicator.style.setProperty('--app-nav-half-divider', `${thickness / 2}px`)
    if (nextX === x.target && bounds.width === width.target) return
    x.target = nextX
    width.target = bounds.width
    underline.settle(immediate || motion.matches)
  }

  function onMotionChange() {
    if (!motion.matches) return
    countMotion.snap()
    underline.snap()
  }

  function paintSettingsOffset() {
    settingsContent.style.transform = settingsOffset.position ? `translateX(${settingsOffset.position}px)` : ''
    if (followsSettings) paint()
  }

  function syncCount(visible: boolean, immediate = false) {
    isCountVisible = visible
    const badge = visible ? nav.querySelector<HTMLElement>('.app-nav-count') : null
    if (badge !== countElement) {
      if (countElement) observer.unobserve(countElement)
      countElement = badge
      if (badge) observer.observe(badge)
    }
    // 使用未变换的排版宽度，计数弹出时的缩放不会改变设置项的目标位置。
    const width = badge ? Number.parseFloat(getComputedStyle(badge).width) : 0
    const gap = Number.parseFloat(getComputedStyle(nav).getPropertyValue('--space-2xs'))
    const next = width > 0 ? width + gap : 0
    if (next === reservedSpace) return
    const before = settingsContent.getBoundingClientRect().left
    reservedSpace = next
    nav.style.setProperty('--app-nav-count-space', `${next}px`)
    const shift = settingsContent.getBoundingClientRect().left - before
    settingsOffset.position -= shift
    if (followsSettings) x.position += shift
    if (!immediate && !motion.matches) paintSettingsOffset()
    countMotion.settle(immediate || motion.matches)
    syncSelection(!underline.running)
  }

  function onFontsLoaded() {
    if (!alive) return
    syncCount(isCountVisible, !countMotion.running)
    syncSelection(!underline.running)
  }

  function syncNavHeight() {
    const height = nav.getBoundingClientRect().height
    if (height > 0) shell?.style.setProperty('--bottom-nav-height', `${height}px`)
  }

  const observer = new ResizeObserver(entries => {
    if (entries.some(entry => entry.target === nav)) syncNavHeight()
    if (countElement && entries.some(entry => entry.target === countElement)) syncCount(true)
    syncSelection(!underline.running)
  })
  observer.observe(nav, { box: 'border-box' })
  syncNavHeight()
  const items = nav.querySelector<HTMLElement>('.app-nav-items')
  if (items) observer.observe(items)
  nav.querySelectorAll('.app-nav-item, .app-nav-content, .app-nav-label').forEach(el => observer.observe(el))
  motion.addEventListener('change', onMotionChange)
  const fontSet = typeof document !== 'undefined' ? document.fonts : undefined
  fontSet?.addEventListener?.('loadingdone', onFontsLoaded)
  void fontSet?.ready?.then(onFontsLoaded)
  syncCount(countVisible, true)
  syncSelection(true)

  return {
    syncSelection,
    syncCount,
    destroy() {
      alive = false
      underline.stop()
      countMotion.stop()
      observer.disconnect()
      shell?.style.removeProperty('--bottom-nav-height')
      motion.removeEventListener('change', onMotionChange)
      fontSet?.removeEventListener?.('loadingdone', onFontsLoaded)
    },
  }
}
</script>

<template>
  <nav ref="nav" class="app-nav" :aria-label="t('视图')">
    <span ref="indicator" class="app-nav-indicator" aria-hidden="true" />
    <div class="app-nav-items">
      <button
        v-for="item in appViews"
        :key="item.value"
        class="app-nav-item touch-target"
        :class="{ active: currentView === item.value }"
        type="button"
        :aria-current="currentView === item.value ? 'page' : undefined"
        :aria-label="item.value === 'trash' && trashCount > 0 ? t('回收站，{0} 条任务', trashCount) : viewNames[item.value]"
        :data-app-view="item.value"
        @click="emit('selectView', item.value)"
      >
        <span class="app-nav-content">
          <AppIcon :name="item.value" />
          <span class="app-nav-label-wrap">
            <span class="app-nav-label">{{ item.label }}</span>
            <Transition name="app-nav-count" appear>
              <span v-if="item.value === 'trash' && visibleTrashCount" class="app-nav-count">
                <SpringValue :value="visibleTrashCount" />
              </span>
            </Transition>
          </span>
        </span>
      </button>
    </div>
  </nav>
</template>
