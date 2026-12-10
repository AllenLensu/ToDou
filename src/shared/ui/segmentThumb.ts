import { PointerVelocity, stepSegmentSpring } from './segmentSpring'
import { animateSprings, springAxis } from './underdampedSpring'

/** 滑块与反色文字共用轨道坐标，模型在点击或松手时切换。 */
export function attachSegmentThumb(group: HTMLElement, track: HTMLElement, select: (index: number) => void) {
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const listeners = new AbortController()
  const { signal } = listeners
  const buttons = Array.from(group.querySelectorAll<HTMLButtonElement>('[role="radio"]'))
  let segments: { left: number; width: number }[] = []
  let wrapped = false
  let overflowing = false
  const left = springAxis(), width = springAxis()
  const thumb = animateSprings([left, width], stepSegmentSpring, paint)
  let gesture: {
    id: number
    startX: number
    grabOffset: number
    dragging: boolean
    pausedSpring: boolean
    speed: PointerVelocity
  } | null = null

  function boundedLeft(x: number) {
    const first = segments[0]!
    const last = segments[segments.length - 1]!
    return Math.max(first.left, Math.min(last.left + last.width - width.position, x))
  }

  function paint() {
    // 模拟保留释放速度，绘制受轨道两端约束；仅更新合成层变量，避免动画帧写入 width 重排。
    const clampedLeft = boundedLeft(left.position)
    const clampedWidth = Math.max(0, width.position)
    group.style.setProperty('--thumb-x', `${clampedLeft}px`)
    group.style.setProperty('--thumb-width', `${clampedWidth}px`)
    group.style.setProperty('--thumb-scale', String(clampedWidth))
  }

  function settle(index: number, immediate = false) {
    const segment = segments[index]
    if (!segment) return
    left.target = segment.left
    width.target = segment.width
    thumb.settle(immediate || motion.matches)
  }

  function syncSelection(immediate = false) {
    if (wrapped) return
    const index = buttons.findIndex(button => button.getAttribute('aria-checked') === 'true')
    const button = buttons[index]
    if (overflowing && button) {
      // Reveal only inside the rail, without moving the surrounding editor.
      const bounds = button.getBoundingClientRect()
      const start = group.getBoundingClientRect().left + group.clientLeft
      const end = start + group.clientWidth
      if (bounds.left < start) group.scrollLeft += bounds.left - start - 2
      else if (bounds.right > end) group.scrollLeft += bounds.right - end + 2
    }
    settle(index, immediate)
  }

  function measure() {
    // 先清零填充轨宽再测 scrollWidth，防止缩窄窗口时旧轨宽污染溢出判定。
    group.style.setProperty('--track-width', '0px')
    overflowing = group.classList.contains('segmented-single-line') && group.scrollWidth > group.clientWidth
    group.classList.toggle('segmented-overflowing', overflowing)
    const start = track.getBoundingClientRect().left
    const rects = buttons.map(button => button.getBoundingClientRect())
    wrapped = rects.some(rect => rect.top !== rects[0]!.top)
    group.classList.toggle('segmented-wrapped', wrapped)
    if (wrapped) {
      gesture = null
      thumb.stop()
      return
    }
    segments = rects.map((rect, index) => {
      const left = rect.left - start
      buttons[index]!.style.setProperty('--option-x', `${left}px`)
      return { left, width: rect.width }
    })
    const last = segments[segments.length - 1]
    group.style.setProperty('--track-width', `${last ? last.left + last.width : 0}px`)
    // A font change can resize the options during selection. Retarget the
    // running spring with its current velocity, and snap an idle thumb to fit.
    syncSelection(!thumb.running)
  }

  function down(event: PointerEvent) {
    if (overflowing && event.pointerType === 'touch') return
    if (wrapped || !event.isPrimary || event.button !== 0 || gesture || !(event.target instanceof HTMLButtonElement)) return
    if (event.target.matches(':disabled')) return
    const offset = event.clientX - track.getBoundingClientRect().left - boundedLeft(left.position)
    const onThumb = offset >= 0 && offset <= width.position
    const pausedSpring = thumb.running && onThumb
    if (pausedSpring) {
      thumb.stop()
      left.velocity = 0
      width.velocity = 0
    }
    const speed = new PointerVelocity()
    speed.sample(event.clientX, event.timeStamp)
    gesture = {
      id: event.pointerId, startX: event.clientX, dragging: false, pausedSpring, speed,
      grabOffset: onThumb ? offset : width.position / 2,
    }
  }

  function move(event: PointerEvent) {
    if (!gesture || event.pointerId !== gesture.id) return
    const velocity = gesture.speed.sample(event.clientX, event.timeStamp)
    if (!gesture.dragging) {
      if (Math.abs(event.clientX - gesture.startX) < 4) return
      gesture.dragging = true
      thumb.stop()
      width.velocity = 0
      group.setPointerCapture(event.pointerId)
    }
    const x = event.clientX - track.getBoundingClientRect().left - gesture.grabOffset
    left.position = boundedLeft(x)
    left.velocity = velocity
    paint()
  }

  function up(event: PointerEvent) {
    if (!gesture || event.pointerId !== gesture.id) return
    if (gesture.dragging) {
      if (buttons[0]?.matches(':disabled')) {
        cancel(event)
        return
      }
      move(event)
      const x = event.clientX - track.getBoundingClientRect().left
      // 按松手位置选择；两项之间的空隙按中点平分。
      const index = segments.findIndex((segment, i) => {
        const next = segments[i + 1]
        return !next || x < (segment.left + segment.width + next.left) / 2
      })
      select(index)
      buttons[index]?.focus({ preventScroll: true })
      settle(index)
    } else if (gesture.pausedSpring) {
      syncSelection()
    }
    gesture = null
  }

  function cancel(event: PointerEvent) {
    if (event.pointerId !== gesture?.id) return
    const resume = gesture.dragging || gesture.pausedSpring
    gesture = null
    if (resume) {
      left.velocity = 0
      syncSelection()
    }
  }

  group.addEventListener('pointerdown', down, { signal })
  group.addEventListener('pointermove', move, { signal })
  group.addEventListener('pointerup', up, { signal })
  group.addEventListener('pointercancel', cancel, { signal })
  group.addEventListener('lostpointercapture', event => {
    // 触摸拖动时，捕获由原按钮移交给整条轨道。
    if (event.target === group) cancel(event)
  }, { signal })
  group.addEventListener('pointerleave', event => {
    if (!gesture?.dragging) cancel(event)
  }, { signal })
  motion.addEventListener('change', () => { if (motion.matches) syncSelection(true) }, { signal })
  const observer = new ResizeObserver(measure)
  observer.observe(group)
  buttons.forEach(button => observer.observe(button))
  measure()
  return {
    syncSelection,
    destroy() {
      thumb.stop()
      group.classList.remove('segmented-wrapped', 'segmented-overflowing')
      observer.disconnect()
      listeners.abort()
    },
  }
}
