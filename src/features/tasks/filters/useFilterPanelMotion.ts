import { nextTick, onBeforeUnmount, onMounted, shallowRef, watch, type Ref } from 'vue'
import { SPRING_LINEAR } from '../../../shared/ui/underdampedSpring'

const easing = SPRING_LINEAR.glide
type Box = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>

function transformFrom(box: Box, base: Box) {
  return `translate(${box.left - base.left}px, ${box.top - base.top}px) scale(${box.width / base.width}, ${box.height / base.height})`
}

// 行宿主供虚拟窗口读取坐标；只移动它们的内容，让行高和滚动锚点照常测量。
function collectSurrounding(node: Element, controls: HTMLElement[]) {
  if (node.matches('.scope-results')) {
    for (const child of Array.from(node.children)) collectSurrounding(child, controls)
  } else if (node.matches('.task-motion-list')) {
    controls.push(...node.querySelectorAll<HTMLElement>(':scope > :not([inert])'))
  } else if (node.matches('.checklist-list')) {
    controls.push(...node.querySelectorAll<HTMLElement>(':scope > h3, .checklist-rows > *'))
  } else if (node instanceof HTMLElement) {
    controls.push(node)
  }
}

function surroundingElements(button: HTMLElement) {
  const toolbar = button.closest('.view-tools')
  const controls: HTMLElement[] = []
  for (let node = toolbar?.nextElementSibling; node; node = node.nextElementSibling) {
    collectSurrounding(node, controls)
  }
  return controls
}

export function useFilterPanelMotion(open: Ref<boolean>, toggle: Readonly<Ref<HTMLButtonElement | null>>, fields: Readonly<Ref<HTMLElement | null>>) {
  const leavingStyle = shallowRef<{ width: string } | null>(null)
  const animations: Animation[] = []
  let revision = 0
  let keyboard = false
  const preference = window.matchMedia('(prefers-reduced-motion: reduce)')

  function stop() {
    for (const animation of animations.splice(0)) animation.cancel()
    fields.value?.classList.remove('filter-fields-moving')
  }

  function settle() {
    revision++
    stop()
    leavingStyle.value = null
  }

  function change(value: boolean, event: Event) {
    keyboard = event instanceof KeyboardEvent || (event instanceof MouseEvent && event.detail === 0)
    open.value = value
  }

  watch(open, async expanded => {
    const turn = ++revision
    const button = toggle.value
    if (!button || !button.offsetWidth || preference.matches || typeof button.animate !== 'function') return settle()
    const duration = keyboard ? 150 : window.matchMedia('(max-width: 820px)').matches ? 360 : 240
    const trigger = button.getBoundingClientRect()
    const oldField = fields.value
    const from = oldField?.getBoundingClientRect() ?? trigger
    const opacity = Array.from(oldField?.children ?? [], child => Number(getComputedStyle(child).opacity))
    const before = surroundingElements(button).map(element => ({ element, rect: element.getBoundingClientRect() }))
    stop()
    const fieldBox = oldField?.getBoundingClientRect()
    leavingStyle.value = !expanded && fieldBox ? { width: `${fieldBox.width}px` } : null
    await nextTick()
    if (turn !== revision) return
    const form = fields.value
    if (!form || !button.isConnected) return settle()
    // 收起先恢复最终的列表布局。退出的真实表单维持原尺寸，脱离文档流并立即 inert。
    if (!expanded && fieldBox) {
      const parent = form.offsetParent
      if (!(parent instanceof HTMLElement)) return settle()
      const origin = parent.getBoundingClientRect()
      form.style.left = `${fieldBox.left - origin.left}px`
      form.style.top = `${fieldBox.top - origin.top}px`
    } else {
      form.style.removeProperty('left')
      form.style.removeProperty('top')
    }
    const base = form.getBoundingClientRect()
    if (!base.width || !base.height) return settle()
    const to = expanded ? base : button.getBoundingClientRect()
    const viewport = button.closest('.results-panel')?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight }
    const shifts = before.flatMap(({ element, rect }) => {
      if (!element.isConnected) return []
      const now = element.getBoundingClientRect()
      if (!now.width || Math.min(rect.top, now.top) >= viewport.bottom || Math.max(rect.bottom, now.bottom) <= viewport.top) return []
      const x = rect.left - now.left, y = rect.top - now.top
      return Math.abs(x) + Math.abs(y) >= .5 ? [{ element, x, y }] : []
    })
    const play = (element: Element, keyframes: Keyframe[], delay = 0) => {
      const animation = element.animate(keyframes, { duration: duration - delay, delay, easing, fill: 'both' })
      animations.push(animation)
      return animation
    }
    for (const { element, x, y } of shifts) {
      play(element, [{ translate: `${x}px ${y}px` }, { translate: '0px 0px' }])
    }
    form.classList.add('filter-fields-moving')
    const reveal = play(form, [{ transform: transformFrom(from, base) }, { transform: transformFrom(to, base) }])
    Array.from(form.children).forEach((child, i) => {
      const initial = opacity[i] ?? 0
      const fade = expanded ? [{ opacity: initial, offset: 0 }, { opacity: initial, offset: .45 }, { opacity: 1 }]
        : [{ opacity: initial }, { opacity: 0, offset: .32 }, { opacity: 0 }]
      play(child, fade, expanded ? Math.min(i * 25, duration / 2) : 0)
    })
    void reveal.finished.then(() => { if (turn === revision) settle() }, () => {})
  })

  function onPreference() { if (preference.matches) settle() }
  function onResize() {
    settle()
    const focus = document.activeElement
    if (focus instanceof HTMLElement && fields.value?.contains(focus)) {
      void nextTick(() => {
        if (document.activeElement === focus && open.value) focus.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      })
    }
  }
  onMounted(() => {
    preference.addEventListener('change', onPreference)
    window.addEventListener('resize', onResize)
    window.visualViewport?.addEventListener('resize', onResize)
  })
  onBeforeUnmount(() => {
    preference.removeEventListener('change', onPreference)
    window.removeEventListener('resize', onResize)
    window.visualViewport?.removeEventListener('resize', onResize)
    settle()
  })
  return { change, leavingStyle }
}
