import { NEW_TASK_ID } from '../../../app/workspace/useWorkspaceFocus'
import { isMotionReduced } from '../../../shared/ui/useDirectionalViewMotion'
import { SPRING_LINEAR } from '../../../shared/ui/underdampedSpring'

export type RectLike = Pick<DOMRect, 'left' | 'top' | 'width' | 'height' | 'right' | 'bottom'>

export interface CreateMotionGeometry {
  fromTransform: string
  fromClipPath: string
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function isRectVisible(rect: RectLike | null | undefined, viewportWidth: number, viewportHeight: number): rect is RectLike {
  if (!rect || rect.width <= 0 || rect.height <= 0) return false
  return rect.right > 0 && rect.left < viewportWidth && rect.bottom > 0 && rect.top < viewportHeight
}

/** 根据触发按钮与新建详情面板的真实视口坐标，生成不缩放文字的纯合成层起止形变。 */
export function computeCreateMotionGeometry(
  origin: RectLike | null | undefined,
  target: RectLike,
  narrow: boolean,
  viewportWidth = 1280,
  viewportHeight = 800,
): CreateMotionGeometry {
  if (!isRectVisible(origin, viewportWidth, viewportHeight)) {
    return narrow
      ? { fromTransform: 'translate(0px, 16px)', fromClipPath: 'inset(12% 0 0 0)' }
      : { fromTransform: 'translate(-20px, 0px)', fromClipPath: 'inset(0 28% 0 0)' }
  }
  if (narrow) {
    const topGap = clamp(origin.top - target.top, 0, Math.max(0, target.height - 44))
    const bottomGap = clamp(target.bottom - origin.bottom, 0, Math.max(0, target.height - topGap - 44))
    const dy = clamp((origin.top + origin.height / 2) - (target.top + Math.min(target.height, 120) / 2), -24, 24)
    return {
      fromTransform: `translate(0px, ${Math.round(dy)}px)`,
      fromClipPath: `inset(${Math.round(topGap)}px 0 ${Math.round(bottomGap)}px 0)`,
    }
  }
  const originCenterX = origin.left + origin.width / 2
  const originCenterY = origin.top + origin.height / 2
  const targetCenterX = target.left + target.width / 2
  const fromLeft = originCenterX <= targetCenterX
  const dx = clamp((originCenterX - target.left) * 0.25, -40, 40)
  const dy = clamp((originCenterY - target.top) * 0.2, -24, 24)
  return {
    fromTransform: `translate(${Math.round(dx)}px, ${Math.round(dy)}px)`,
    fromClipPath: fromLeft ? 'inset(0 82% 12% 0)' : 'inset(0 0 12% 82%)',
  }
}

export function createDetailCreateMotion() {
  let originRect: RectLike | null = null
  let lastInput: 'pointer' | 'keyboard' = 'pointer'
  let activeHost: HTMLElement | null = null
  const animations: Animation[] = []
  let listeners: AbortController | undefined
  let mounted = false

  function onPointerDown() {
    lastInput = 'pointer'
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Shift' || event.key === 'Control' || event.key === 'Alt' || event.key === 'Meta') return
    lastInput = 'keyboard'
  }

  function clearHostStyles(host: HTMLElement | null) {
    if (!host) return
    host.removeAttribute('data-create-motion')
    host.style.removeProperty('background')
    host.style.removeProperty('position')
    host.style.removeProperty('z-index')
  }

  function stop() {
    for (const animation of animations.splice(0)) animation.cancel()
    clearHostStyles(activeHost)
    activeHost = null
  }

  function onMotionChange() {
    if (isMotionReduced()) stop()
  }

  function onResize() {
    stop()
  }

  function mount() {
    if (mounted || typeof window === 'undefined' || typeof document === 'undefined') return
    mounted = true
    listeners = new AbortController()
    const { signal } = listeners
    document.addEventListener('pointerdown', onPointerDown, { capture: true, signal })
    document.addEventListener('keydown', onKeyDown, { capture: true, signal })
    window.addEventListener('resize', onResize, { signal })
    window.addEventListener('todou-motion-change', onMotionChange, { signal })
    if (typeof window.matchMedia === 'function') {
      window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', onMotionChange, { signal })
    }
  }

  function unmount() {
    stop()
    listeners?.abort()
    listeners = undefined
    mounted = false
  }

  function captureOrigin(triggerElement?: HTMLElement | null) {
    if (typeof document === 'undefined') {
      originRect = null
      return
    }
    const trigger = triggerElement ?? document.getElementById(NEW_TASK_ID)
    if (!trigger) {
      originRect = null
      return
    }
    const rect = trigger.getBoundingClientRect()
    originRect = rect.width > 0 && rect.height > 0
      ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height, right: rect.right, bottom: rect.bottom }
      : null
  }

  function currentDurations(entering: boolean) {
    const narrow = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      && window.matchMedia('(max-width: 820px)').matches
    if (lastInput === 'keyboard') return { narrow, duration: entering ? 150 : 120 }
    return { narrow, duration: entering ? (narrow ? 320 : 240) : (narrow ? 240 : 180) }
  }

  function playEnter(panel: Element) {
    stop()
    if (!(panel instanceof HTMLElement) || isMotionReduced() || typeof panel.animate !== 'function') return
    const target = panel.getBoundingClientRect()
    if (target.width <= 0 || target.height <= 0) return
    const { narrow, duration } = currentDurations(true)
    const geometry = computeCreateMotionGeometry(
      originRect,
      target,
      narrow,
      typeof window !== 'undefined' ? window.innerWidth : 1280,
      typeof window !== 'undefined' ? window.innerHeight : 800,
    )
    activeHost = panel
    panel.setAttribute('data-create-motion', 'enter')
    panel.style.background = 'var(--bg)'
    if (!narrow) {
      panel.style.position = 'relative'
      panel.style.zIndex = '2'
    }

    const shellAnim = panel.animate(
      [
        { transform: geometry.fromTransform, clipPath: geometry.fromClipPath },
        { transform: 'translate(0px, 0px)', clipPath: 'inset(0 0 0 0)' },
      ],
      { duration, easing: SPRING_LINEAR.glide, fill: 'none' },
    )
    animations.push(shellAnim)

    const bodyTargets = [
      panel.querySelector<HTMLElement>('.task-detail-body'),
      panel.querySelector<HTMLElement>('.form-actions'),
    ].filter((el): el is HTMLElement => Boolean(el && typeof el.animate === 'function'))
    for (const child of bodyTargets) {
      animations.push(
        child.animate(
          [
            { opacity: 0, offset: 0 },
            { opacity: 0, offset: 0.45 },
            { opacity: 1, offset: 1 },
          ],
          { duration, easing: 'linear', fill: 'none' },
        ),
      )
    }

    const finish = () => {
      if (activeHost === panel) {
        clearHostStyles(panel)
        activeHost = null
      }
    }
    void shellAnim.finished?.then(finish, finish)
  }

  function playLeave(panel: Element, done: () => void) {
    stop()
    if (!(panel instanceof HTMLElement) || isMotionReduced() || typeof panel.animate !== 'function') {
      done()
      return
    }
    const target = panel.getBoundingClientRect()
    if (target.width <= 0 || target.height <= 0) {
      done()
      return
    }
    // 尝试重新量取可见的 #todou-new-task（桌面可见），不可见时回退打开时记录的原坐标。
    const liveTrigger = typeof document !== 'undefined' ? document.getElementById(NEW_TASK_ID) : null
    const liveRect = liveTrigger?.getBoundingClientRect()
    const destination = liveRect && liveRect.width > 0 && liveRect.height > 0 ? liveRect : originRect

    const { narrow, duration } = currentDurations(false)
    const geometry = computeCreateMotionGeometry(
      destination,
      target,
      narrow,
      typeof window !== 'undefined' ? window.innerWidth : 1280,
      typeof window !== 'undefined' ? window.innerHeight : 800,
    )
    activeHost = panel
    panel.setAttribute('data-create-motion', 'leave')
    panel.style.background = 'var(--bg)'
    if (!narrow) {
      panel.style.position = 'relative'
      panel.style.zIndex = '2'
    }

    const shellAnim = panel.animate(
      [
        { transform: 'translate(0px, 0px)', clipPath: 'inset(0 0 0 0)' },
        { transform: geometry.fromTransform, clipPath: geometry.fromClipPath },
      ],
      { duration, easing: SPRING_LINEAR.glide, fill: 'forwards' },
    )
    animations.push(shellAnim)

    const bodyTargets = [
      panel.querySelector<HTMLElement>('.task-detail-body'),
      panel.querySelector<HTMLElement>('.form-actions'),
    ].filter((el): el is HTMLElement => Boolean(el && typeof el.animate === 'function'))
    for (const child of bodyTargets) {
      animations.push(
        child.animate(
          [
            { opacity: 1, offset: 0 },
            { opacity: 0, offset: 0.3 },
            { opacity: 0, offset: 1 },
          ],
          { duration, easing: 'linear', fill: 'forwards' },
        ),
      )
    }

    let completed = false
    const finish = () => {
      if (completed) return
      completed = true
      if (activeHost === panel) {
        clearHostStyles(panel)
        activeHost = null
      }
      done()
    }
    void shellAnim.finished?.then(finish, finish)
  }

  return { mount, unmount, captureOrigin, playEnter, playLeave, stop }
}
