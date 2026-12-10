import { nextTick, onScopeDispose, watch, type Ref } from 'vue'
import { cancelSiblingFlip, playSiblingFlip } from './useDetailRowMotion'
import { animateGlide } from './underdampedSpring'
import { isMotionReduced } from './useDirectionalViewMotion'

const boundarySelector = '.task-detail-body, .settings-view, .task-layout, main'

// 每层只取后面的兄弟；下一层从父节点继续，避免同时移动祖先和后代。
export function collectDisclosureFollowing(container: HTMLElement, boundaryMatch = boundarySelector): HTMLElement[] {
  const boundary = container.closest(boundaryMatch)
  const following: HTMLElement[] = []
  for (let row: HTMLElement | null = container; row && row !== boundary; row = row.parentElement) {
    for (let node = row.nextElementSibling; node; node = node.nextElementSibling) {
      if (node instanceof HTMLElement && !node.hidden && !node.hasAttribute('inert')) following.push(node)
    }
  }
  return following
}

function durationFor(expanded: boolean, keyboard: boolean) {
  if (keyboard) return expanded ? 150 : 130
  if (window.matchMedia?.('(max-width: 820px)').matches) return expanded ? 280 : 220
  return expanded ? 260 : 200
}

export function useDisclosurePlayer(getFollowing = collectDisclosureFollowing) {
  const runs = new Map<HTMLElement, Set<Animation>>()

  function stop(container: HTMLElement) {
    const effects = runs.get(container)
    runs.delete(container)
    for (const animation of effects ?? []) animation.cancel()
  }

  function stopAll() {
    for (const container of runs.keys()) stop(container)
  }
  function preferenceChanged() {
    if (isMotionReduced()) stopAll()
  }

  const host = typeof document !== 'undefined' && typeof window !== 'undefined' ? window : undefined
  const media = host?.matchMedia?.('(prefers-reduced-motion: reduce)')
  if (media?.addEventListener) media.addEventListener('change', preferenceChanged)
  else media?.addListener?.(preferenceChanged)
  host?.addEventListener('todou-motion-change', preferenceChanged)
  host?.addEventListener('resize', stopAll)
  onScopeDispose(() => {
    if (media?.removeEventListener) media.removeEventListener('change', preferenceChanged)
    else media?.removeListener?.(preferenceChanged)
    host?.removeEventListener('todou-motion-change', preferenceChanged)
    host?.removeEventListener('resize', stopAll)
    stopAll()
  })

  // 先记录在途动画的实际屏幕坐标，再取消旧动画。原生和 Vue 都只切换一次业务状态。
  return function prepare(container: HTMLElement, getBody: () => HTMLElement | null, expanded: boolean, keyboard: boolean) {
    if (isMotionReduced() || typeof container.animate !== 'function') return
    const oldBody = getBody()
    let initialHeight = oldBody?.getBoundingClientRect().height ?? 0
    if (oldBody && expanded && runs.has(container) && typeof getComputedStyle === 'function') {
      // 异步正文可能在揭示中替换加载提示，从当前可见底边继续。
      const clip = getComputedStyle(oldBody).clipPath
      const bottomInset = /^inset\(\S+\s+\S+\s+([-\d.]+)px/.exec(clip)
      if (bottomInset) initialHeight -= Number(bottomInset[1])
    }
    const before = getFollowing(container)
      .filter(element => element !== oldBody)
      .map(element => ({ element, rect: element.getBoundingClientRect() }))
    stop(container)
    const effects = new Set<Animation>()
    runs.set(container, effects)

    function track(animation?: Animation) {
      if (!animation) return
      effects.add(animation)
      const done = () => {
        effects.delete(animation)
        if (!effects.size && runs.get(container) === effects) runs.delete(container)
      }
      if (animation.finished) void animation.finished.then(done, done)
      else animation.onfinish = animation.oncancel = done
    }
    return function play(changed = true) {
      if (runs.get(container) !== effects) return
      if (!changed || !container.isConnected || isMotionReduced()) return stop(container)
      const body = getBody()
      const duration = durationFor(expanded, keyboard)
      // 清掉 #7 或其他折叠面板交回的 transform 后，批量读取最终布局。
      for (const { element } of before) cancelSiblingFlip(element)
      const shifts = before.flatMap(({ element, rect }) => {
        if (!element.isConnected || element.hidden || element.hasAttribute('inert') || element === body) return []
        const end = element.getBoundingClientRect()
        const viewport = element.parentElement?.closest('.settings-view, .task-detail-body, .capture-panel, .results-panel, .task-column, main')?.getBoundingClientRect()
        const top = Math.max(0, viewport?.top ?? 0)
        const bottom = Math.min(window.innerHeight, viewport?.bottom ?? window.innerHeight)
        if (!rect.width || !end.width || Math.min(rect.top, end.top) >= bottom || Math.max(rect.bottom, end.bottom) <= top) return []
        return [{ element, delta: rect.top - end.top }]
      })
      const inset = body && expanded ? body.getBoundingClientRect().height - initialHeight : 0
      for (const { element, delta } of shifts) track(playSiblingFlip(element, delta, duration))
      if (body && inset >= 1) {
        track(animateGlide(body, duration, progress => ({ clipPath: `inset(0 -4px ${inset * (1 - progress)}px -4px)` })))
        for (const child of body.children) {
          if (child instanceof HTMLElement && child.tagName !== 'SUMMARY' && !child.hidden) {
            track(child.animate([{ opacity: 0 }, { opacity: 1 }], { duration: Math.round(duration * .85), easing: 'ease-out', fill: 'none' }))
          }
        }
      }
      if (!effects.size) runs.delete(container)
    }
  }
}

/** 按钮面板以现有状态为准，关闭时立即隐藏内容，Vue 更新后再播放兄弟位移。 */
export function useDisclosureMotion() {
  const prepare = useDisclosurePlayer()
  let keyboard = false
  function toggle(event: MouseEvent, container: HTMLElement, getBody: () => HTMLElement | null, expanded: boolean, change: () => void) {
    if (!expanded && event.currentTarget instanceof HTMLElement && getBody()?.contains(document.activeElement)) {
      event.currentTarget.focus({ preventScroll: true })
    }
    keyboard = event.detail === 0
    const play = prepare(container, getBody, expanded, keyboard)
    change()
    if (play) void nextTick(() => play())
  }
  function resize(container: HTMLElement, getBody: () => HTMLElement | null) {
    const play = prepare(container, getBody, true, keyboard)
    if (play) void nextTick(() => play())
  }
  return { toggle, resize }
}

/** 保留 summary 的原生默认动作和 toggle 事件，包括业务组件已有的按需加载。 */
export function useDetailsMotion(main: Readonly<Ref<HTMLElement | null>>) {
  const prepare = useDisclosurePlayer()
  watch(main, (root, _, onCleanup) => {
    if (!root) return
    const pending = new Map<HTMLDetailsElement, () => void>()
    function onClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || !(event.target instanceof Element)) return
      const summary = event.target.closest('summary')
      const details = summary?.parentElement
      if (!(details instanceof HTMLDetailsElement) || details.querySelector('summary') !== summary) return
      pending.get(details)?.()
      const expanded = !details.open
      const play = prepare(details, () => details, expanded, event.detail === 0)
      if (!play) return
      const cleanup = () => {
        details.removeEventListener('toggle', finish)
        cancelAnimationFrame(frame)
        pending.delete(details)
      }
      const finish = () => {
        cleanup()
        play(details.open === expanded)
      }
      const frame = requestAnimationFrame(finish)
      pending.set(details, cleanup)
      details.addEventListener('toggle', finish, { once: true })
    }
    root.addEventListener('click', onClick, true)
    onCleanup(() => {
      root.removeEventListener('click', onClick, true)
      for (const cleanup of pending.values()) cleanup()
    })
  }, { flush: 'post', immediate: true })
}
