import { nextTick, onBeforeUnmount, onMounted, watch } from 'vue'
import { SPRING_LINEAR } from './underdampedSpring'

export type DirectionalSign = -1 | 0 | 1

export function directionalSign<T extends string>(order: readonly T[], previous: T, next: T): DirectionalSign {
  const from = order.indexOf(previous)
  const to = order.indexOf(next)
  if (from < 0 || to < 0 || from === to) return 0
  return to > from ? 1 : -1
}

export function isMotionReduced(): boolean {
  if (typeof window === 'undefined') return true
  if (typeof document !== 'undefined' && document.documentElement?.hasAttribute('data-reduced-motion')) return true
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export interface DirectionalViewMotionOptions<T extends string> {
  resolveTarget: () => HTMLElement | null
  active: () => T
  order: readonly T[]
  enabled?: () => boolean
  offsetPx?: number
  desktopDurationMs?: number
  narrowDurationMs?: number
  keyboardDurationMs?: number
  startOpacity?: number
}

/**
 * 视图与范围标签切换时的合成层同侧微滑入淡入。
 * 仅驱动单宿主 translateX + opacity（使用统一 glide 弹簧，<= 1% 过冲），
 * 动画结束通过 fill: 'none' 立即释放 transform，不残留新 containing block；
 * 减弱动效严格 0ms 硬切。
 */
export function useDirectionalViewMotion<T extends string>(options: DirectionalViewMotionOptions<T>) {
  const offsetPx = options.offsetPx ?? 14
  const desktopDurationMs = options.desktopDurationMs ?? 200
  const narrowDurationMs = options.narrowDurationMs ?? 260
  const keyboardDurationMs = options.keyboardDurationMs ?? 120
  const startOpacity = options.startOpacity ?? 0.72

  let currentAnimation: Animation | undefined
  let revision = 0
  let lastInput: 'pointer' | 'keyboard' = 'pointer'
  let media: MediaQueryList | undefined
  let listeners: AbortController | undefined

  function stop() {
    currentAnimation?.cancel()
    currentAnimation = undefined
  }

  function onPointerDown() {
    lastInput = 'pointer'
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Shift' || event.key === 'Control' || event.key === 'Alt' || event.key === 'Meta') return
    lastInput = 'keyboard'
  }

  function onMotionChange() {
    if (isMotionReduced()) {
      revision++
      stop()
    }
  }

  onMounted(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return
    listeners = new AbortController()
    const { signal } = listeners
    document.addEventListener('pointerdown', onPointerDown, { capture: true, signal })
    document.addEventListener('keydown', onKeyDown, { capture: true, signal })
    window.addEventListener('todou-motion-change', onMotionChange, { signal })
    if (typeof window.matchMedia === 'function') {
      media = window.matchMedia('(prefers-reduced-motion: reduce)')
      media.addEventListener('change', onMotionChange, { signal })
    }
  })

  watch(options.active, async (next, previous) => {
    const sign = directionalSign(options.order, previous, next)
    if (!sign) return
    const turn = ++revision
    stop()
    if ((options.enabled && !options.enabled()) || isMotionReduced()) return
    await nextTick()
    if (turn !== revision || (options.enabled && !options.enabled()) || isMotionReduced()) return
    const element = options.resolveTarget()
    if (!element || typeof element.animate !== 'function') return
    const narrow = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      && window.matchMedia('(max-width: 820px)').matches
    const duration = lastInput === 'keyboard'
      ? keyboardDurationMs
      : narrow
        ? narrowDurationMs
        : desktopDurationMs
    const animation = element.animate(
      [
        { transform: `translateX(${sign * offsetPx}px)`, opacity: startOpacity },
        { transform: 'translateX(0px)', opacity: 1 },
      ],
      { duration, easing: SPRING_LINEAR.glide, fill: 'none' },
    )
    currentAnimation = animation
    const clear = () => {
      if (currentAnimation === animation) currentAnimation = undefined
    }
    void animation.finished?.then(clear, clear)
  })

  onBeforeUnmount(() => {
    revision++
    stop()
    listeners?.abort()
    listeners = undefined
    media = undefined
  })

  return { stop }
}
