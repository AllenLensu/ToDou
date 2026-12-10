import { nextTick, onBeforeUnmount, onMounted, watch, type Ref } from 'vue'
import { isMotionReduced } from '../../../shared/ui/useDirectionalViewMotion'
import { SPRING_LINEAR } from '../../../shared/ui/underdampedSpring'
import {
  computeNarrowSurfaceFrame,
  computeTitleFrame,
  interpolateTitlePoint,
  type RowBand,
  type SurfaceMode,
  type TitleFace,
  type TitlePoint,
} from './taskDetailMotionMath'

type BackMotion = { phase: 'start' | 'progress' | 'cancel' | 'commit'; progress: number }

type SurfaceContext = {
  detail: HTMLElement
  body: HTMLElement | null
  list: HTMLElement | null
  rowBand?: RowBand
  mode: SurfaceMode
  returning: boolean
}

type Flight = {
  id: string
  label: HTMLElement
  marker: HTMLElement
  masked?: HTMLElement
  appliedFace?: TitleFace
  point: TitlePoint
  surface?: SurfaceContext
}

function rowButton(id: string) {
  return document.querySelector<HTMLElement>(
    `[data-task-id="${CSS.escape(id)}"]:not(.task-motion-leaving *) .task-main-selectable`,
  )
}

function pointFor(element: HTMLElement, text: HTMLElement | null = null): TitlePoint | undefined {
  const rect = element.getBoundingClientRect()
  if (!rect.width || !rect.height) return
  const css = getComputedStyle(element)
  const size = parseFloat(css.fontSize), line = parseFloat(css.lineHeight) || size * 1.2
  const face: TitleFace = {
    family: css.fontFamily, weight: css.fontWeight, size, line, spacing: css.letterSpacing,
    color: css.color, width: rect.width, indent: 0, wrap: false, ellipsis: false, decoration: css.textDecorationLine,
  }
  let x = rect.left, middle = rect.top + rect.height / 2, inset = 0, height = line
  if (element instanceof HTMLInputElement) {
    const left = parseFloat(css.borderLeftWidth) + parseFloat(css.paddingLeft)
    const right = parseFloat(css.borderRightWidth) + parseFloat(css.paddingRight)
    const top = parseFloat(css.borderTopWidth) + parseFloat(css.paddingTop)
    const bottom = parseFloat(css.borderBottomWidth) + parseFloat(css.paddingBottom)
    inset = element.scrollLeft
    x += left - inset
    middle = rect.top + (rect.height + top - bottom) / 2
    face.width = rect.width - left - right + inset
  } else if (text) {
    const range = document.createRange()
    range.selectNodeContents(text)
    const lines = range.getClientRects()
    const first = lines[0]
    if (!first) return
    x = first.left
    middle = first.top + first.height / 2
    const rowWrap = css.getPropertyValue('--task-title-lines').trim() === '2'
    face.wrap = rowWrap || text.hasAttribute('data-detail-title-label')
    face.ellipsis = !face.wrap
    face.indent = face.wrap ? Math.max(0, x - rect.left) : 0
    const lineCount = text.hasAttribute('data-task-title-marker') ? Math.round(text.offsetHeight / line) : lines.length
    height = face.wrap ? Math.max(1, Math.min(2, lineCount)) * line : line
  } else return
  // 使用可滚动祖先实际裁剪边界。隐藏或离屏标题没有屏幕端点。
  if (middle < 0 || middle > window.innerHeight || rect.right <= 0 || rect.left >= window.innerWidth) return
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const overflow = getComputedStyle(parent).overflowY
    if (overflow === 'visible') continue
    const bounds = parent.getBoundingClientRect()
    if (middle < bounds.top || middle > bounds.bottom) return
  }
  return { x, middle, size, height, clip: face.width - face.indent, inset, face }
}

/** 仅在飞行起点（及跨越中点字面切换时至多一次）写入静态排版属性，避免 rAF 每帧回流。 */
function applyTitleFace(label: HTMLElement, face: TitleFace) {
  Object.assign(label.style, {
    fontFamily: face.family,
    fontWeight: face.weight,
    fontSize: `${face.size}px`,
    lineHeight: `${face.line}px`,
    letterSpacing: face.spacing,
    color: face.color,
    textDecoration: face.decoration,
    width: `${face.width}px`,
    textIndent: `${face.indent}px`,
    whiteSpace: face.wrap ? 'normal' : 'nowrap',
    display: face.wrap ? '-webkit-box' : 'block',
    webkitBoxOrient: 'vertical',
    webkitLineClamp: face.wrap ? '2' : '',
    overflowWrap: face.wrap ? 'anywhere' : 'normal',
    textOverflow: face.ellipsis ? 'ellipsis' : 'clip',
  })
}

function paintTitleCompositor(flight: Flight, point: TitlePoint) {
  if (flight.appliedFace !== point.face) {
    applyTitleFace(flight.label, point.face)
    flight.appliedFace = point.face
  }
  const { transform, clipPath } = computeTitleFrame(point, flight.appliedFace)
  flight.label.style.transform = transform
  flight.label.style.clipPath = clipPath
  flight.point = point
}

function applySurfaceFrame(surface: SurfaceContext | undefined, progress: number) {
  if (!surface) return
  const frame = computeNarrowSurfaceFrame(progress, surface.mode, surface.returning, surface.rowBand)
  surface.detail.style.transform = frame.detailTransform
  surface.detail.style.clipPath = frame.detailClipPath
  surface.detail.style.opacity = String(frame.detailOpacity)
  if (frame.showDivider) surface.detail.setAttribute('data-surface-divider', 'true')
  else surface.detail.removeAttribute('data-surface-divider')
  if (surface.body) surface.body.style.opacity = String(frame.bodyOpacity)
  if (surface.list) surface.list.style.transform = frame.listTransform
}

function clearSurface(surface: SurfaceContext | undefined, notifyLeave = false) {
  if (!surface) return
  const wasLeave = surface.detail.getAttribute('data-surface-motion') === 'leave'
  surface.detail.removeAttribute('data-surface-motion')
  surface.detail.removeAttribute('data-surface-divider')
  surface.detail.style.removeProperty('transform')
  surface.detail.style.removeProperty('clip-path')
  surface.detail.style.removeProperty('opacity')
  surface.body?.style.removeProperty('opacity')
  surface.list?.style.removeProperty('transform')
  if (notifyLeave && wasLeave) {
    surface.detail.dispatchEvent(new CustomEvent('todou-detail-leave-done'))
  }
}

function measureRowBand(id: string, detail: HTMLElement): RowBand | undefined {
  const row = document.querySelector<HTMLElement>(`[data-task-id="${CSS.escape(id)}"]:not(.task-motion-leaving *)`)
  if (!row) return undefined
  const rowRect = row.getBoundingClientRect()
  const detailRect = detail.getBoundingClientRect()
  if (rowRect.height <= 0 || detailRect.height <= 0) return undefined
  const topInset = Math.max(0, Math.min(detailRect.height - 44, rowRect.top - detailRect.top))
  const bottomInset = Math.max(0, Math.min(detailRect.height - topInset - 44, detailRect.bottom - rowRect.bottom))
  return { topInset, bottomInset }
}

export function useTaskTitleMotion(
  view: Readonly<Ref<string>>,
  mode: Readonly<Ref<string>>,
  selected: Readonly<Ref<string | null>>,
  guard?: Readonly<Ref<unknown>>,
) {
  if (typeof window === 'undefined' || typeof KeyframeEffect !== 'function') return
  const narrow = window.matchMedia('(max-width: 820px)')
  const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
  let flight: Flight | undefined
  let home: { id: string; point: TitlePoint } | undefined
  let gesture: { start: TitlePoint; end: TitlePoint; progress: number; surface?: SurfaceContext } | undefined
  let keyboard = false, frame = 0, revision = 0
  let viewportWidth = window.innerWidth
  let clock: Animation | undefined

  function detailElement() {
    return narrow.matches
      ? document.querySelector<HTMLElement>('#todou-detail-heading [data-detail-title-label]')
      : document.getElementById('todou-task-title')
  }

  function detailPanel() {
    return document.querySelector<HTMLElement>('.workspace > .task-detail')
  }

  function detailPoint() {
    const element = detailElement()
    if (!element) return
    return element instanceof HTMLInputElement ? pointFor(element) : pointFor(element.parentElement!, element)
  }

  function listPoint(id: string) {
    const button = rowButton(id)
    if (!button) return
    const text = button.querySelector<HTMLElement>('[data-task-title-label], [data-task-title-marker]')
    return pointFor(button, text)
  }

  function clearStrayDetailMotion() {
    const panel = detailPanel()
    if (panel?.hasAttribute('data-surface-motion')) {
      const wasLeave = panel.getAttribute('data-surface-motion') === 'leave'
      panel.removeAttribute('data-surface-motion')
      panel.removeAttribute('data-surface-divider')
      panel.style.removeProperty('transform')
      panel.style.removeProperty('clip-path')
      panel.style.removeProperty('opacity')
      if (wasLeave) panel.dispatchEvent(new CustomEvent('todou-detail-leave-done'))
    }
  }

  function stopClock() {
    cancelAnimationFrame(frame)
    frame = 0
    clock?.cancel()
    clock = undefined
  }

  function release() {
    revision++
    stopClock()
    const gestureSurface = gesture?.surface
    gesture = undefined
    if (!flight) {
      clearSurface(gestureSurface, true)
      clearStrayDetailMotion()
      return
    }
    const { label, marker, masked, surface } = flight
    clearSurface(surface ?? gestureSurface, true)
    masked?.closest<HTMLElement>('.task-detail')?.style.removeProperty('--task-title-duration')
    masked?.classList.remove('task-title-masked')
    label.classList.remove('task-title-in-flight', 'task-title-local')
    label.removeAttribute('style')
    label.removeAttribute('aria-hidden')
    if (marker.parentNode) marker.replaceWith(label)
    else label.remove()
    flight = undefined
  }

  function borrow(id: string, point: TitlePoint) {
    if (flight?.id === id) {
      paintTitleCompositor(flight, point)
      return flight
    }
    release()
    const label = rowButton(id)?.querySelector<HTMLElement>('[data-task-title-label]')
    if (!label) return
    const marker = document.createElement('span')
    marker.dataset.taskTitleMarker = ''
    marker.setAttribute('aria-hidden', 'true')
    marker.textContent = '\u200b'
    if (point.face.wrap) marker.style.blockSize = `${label.getBoundingClientRect().height}px`
    label.replaceWith(marker)
    document.body.append(label)
    label.classList.add('task-title-in-flight')
    label.setAttribute('aria-hidden', 'true')
    flight = { id, label, marker, point }
    paintTitleCompositor(flight, point)
    return flight
  }

  function maskDetail(current: Flight) {
    current.masked?.classList.remove('task-title-masked')
    current.masked = detailElement() ?? undefined
    current.masked?.classList.add('task-title-masked')
  }

  function attachSurface(
    id: string,
    surfaceMode: SurfaceMode,
    returning: boolean,
    panelOverride?: HTMLElement | null,
  ): SurfaceContext | undefined {
    if (!narrow.matches) return undefined
    const detail = panelOverride ?? detailPanel()
    if (!detail) return undefined
    const list = detail.parentElement?.querySelector<HTMLElement>(':scope > .task-column') ?? null
    const body = detail.querySelector<HTMLElement>('.task-detail-body')
    const rowBand = surfaceMode === 'expand' ? measureRowBand(id, detail) : undefined
    detail.setAttribute('data-surface-motion', returning ? 'leave' : 'enter')
    return { detail, body, list, rowBand, mode: surfaceMode, returning }
  }

  function travel(
    end: TitlePoint | undefined,
    duration: number,
    options: { returning: boolean; startSurfaceProgress?: number; endSurfaceProgress?: number },
  ) {
    if (!flight) return
    stopClock()
    const current = flight
    const start = current.point
    const hasSurface = Boolean(current.surface)
    const titleSame = !end || (
      Math.abs(start.x - end.x) < 0.5
      && Math.abs(start.middle - end.middle) < 0.5
      && Math.abs(start.size - end.size) < 0.1
    )
    if (!end || (titleSame && !hasSurface)) return release()

    const fromSurface = options.startSurfaceProgress ?? (options.returning ? 1 : 0)
    const toSurface = options.endSurfaceProgress ?? (options.returning ? 0 : 1)

    // 仅由浏览器计算统一 glide 弹簧曲线（<= 1% 过冲）；rAF 内零布局读写，仅写合成层 transform/clipPath/opacity。
    clock = new Animation(
      new KeyframeEffect(null, [], { duration, easing: SPRING_LINEAR.glide, fill: 'both' }),
      document.timeline,
    )
    clock.play()

    function tick() {
      if (!clock || flight !== current) return
      if (!current.marker.isConnected) return release()
      const progress = clock.effect?.getComputedTiming().progress ?? 0
      const rawProgress = clock.playState === 'finished'
        ? 1
        : Math.min(1, Math.max(0, Number(clock.currentTime ?? 0) / duration))
      paintTitleCompositor(current, interpolateTitlePoint(start, end!, progress))
      if (current.surface) {
        const surfaceProgress = fromSurface + (toSurface - fromSurface) * progress
        applySurfaceFrame(current.surface, surfaceProgress)
      }
      if (rawProgress >= 1) return release()
      frame = requestAnimationFrame(tick)
    }
    tick()
  }

  watch([view, mode, selected], async ([page, state, id], [oldPage, oldState, oldId]) => {
    if (page !== oldPage || isMotionReduced() || state === 'create') {
      home = undefined
      return release()
    }
    const entering = state === 'edit' && id !== null
    const taskId = entering ? id : oldState === 'edit' && state === 'empty' ? oldId : null
    if (!taskId) return release()
    if (flight && flight.id !== taskId) release()

    const rowOrigin = entering ? listPoint(taskId) : undefined
    const source = flight?.point ?? (entering ? rowOrigin : detailPoint())
    if (entering) home = rowOrigin ? { id: taskId, point: rowOrigin } : undefined
    if (!source) {
      clearStrayDetailMotion()
      return release()
    }

    const leavingPanel = !entering ? detailPanel() : null
    const activeGesture = !entering ? gesture : undefined
    gesture = undefined

    const current = borrow(taskId, source)
    if (!current) {
      clearStrayDetailMotion()
      return
    }
    stopClock()
    if (!entering) maskDetail(current)
    const turn = ++revision
    await nextTick()
    if (turn !== revision || flight !== current) return

    if (entering) maskDetail(current)
    else home = undefined

    const target = entering ? detailPoint() : (listPoint(taskId) ?? (activeGesture ? activeGesture.end : undefined))
    if (!target) {
      clearStrayDetailMotion()
      return release()
    }

    if (narrow.matches) {
      const surfaceMode: SurfaceMode = activeGesture ? 'predictive-back' : 'expand'
      const panel = entering ? detailPanel() : (activeGesture?.surface?.detail ?? leavingPanel)
      current.surface = activeGesture?.surface
        ? { ...activeGesture.surface, returning: true }
        : attachSurface(taskId, surfaceMode, !entering, panel)
      if (current.surface) {
        current.surface.detail.setAttribute('data-surface-motion', entering ? 'enter' : 'leave')
      }
    }

    const baseDuration = keyboard ? 150 : narrow.matches ? 360 : 260
    const remaining = activeGesture ? Math.max(0, 1 - activeGesture.progress) : 1
    const duration = Math.max(80, Math.round(baseDuration * remaining))
    if (entering) {
      current.masked?.closest<HTMLElement>('.task-detail')?.style.setProperty('--task-title-duration', `${duration}ms`)
    }
    travel(target, duration, {
      returning: !entering,
      startSurfaceProgress: activeGesture ? 1 - activeGesture.progress : (entering ? 0 : 1),
      endSurfaceProgress: entering ? 1 : 0,
    })
  })

  function back(event: Event) {
    const { phase, progress } = (event as CustomEvent<BackMotion>).detail
    const id = selected.value
    if (isMotionReduced() || !id || mode.value !== 'edit') return
    if (phase === 'start') {
      keyboard = false
      const start = flight?.point ?? detailPoint()
      const end = listPoint(id) ?? (home?.id === id ? home.point : undefined)
      if (!start || !end || end.middle < 0 || end.middle > window.innerHeight || !rowButton(id)) return
      const current = borrow(id, start)
      if (!current) return
      stopClock()
      maskDetail(current)
      const surface = attachSurface(id, 'predictive-back', true)
      current.surface = surface
      gesture = { start, end, progress: 0, surface }
      applySurfaceFrame(surface, 1)
    } else if (phase === 'progress' && gesture && flight) {
      const clamped = Math.min(1, Math.max(0, progress))
      gesture.progress = clamped
      paintTitleCompositor(flight, interpolateTitlePoint(gesture.start, gesture.end, clamped))
      applySurfaceFrame(gesture.surface, 1 - clamped)
    } else if (phase === 'cancel' && gesture) {
      const currentGesture = gesture
      gesture = undefined
      if (flight) {
        flight.surface = currentGesture.surface ? { ...currentGesture.surface, returning: false } : undefined
        flight.surface?.detail.setAttribute('data-surface-motion', 'enter')
        travel(currentGesture.start, 180, {
          returning: false,
          startSurfaceProgress: 1 - currentGesture.progress,
          endSurfaceProgress: 1,
        })
      } else {
        clearSurface(currentGesture.surface)
      }
    }
    // commit 保留当前进度，交由随后的 mode='empty' 导航从当前进度平滑接续。
  }

  if (guard) {
    watch(guard, pending => {
      if (pending && gesture) {
        const currentGesture = gesture
        gesture = undefined
        if (flight) {
          flight.surface = currentGesture.surface ? { ...currentGesture.surface, returning: false } : undefined
          flight.surface?.detail.setAttribute('data-surface-motion', 'enter')
          travel(currentGesture.start, 180, {
            returning: false,
            startSurfaceProgress: 1 - currentGesture.progress,
            endSurfaceProgress: 1,
          })
        } else {
          clearSurface(currentGesture.surface)
        }
      }
    })
  }

  function resetViewport() {
    // 软键盘开合只改变高度；回到列表时仍有原行的同宽坐标。
    if (window.innerWidth !== viewportWidth) home = undefined
    viewportWidth = window.innerWidth
    release()
  }
  function pointer(event: Event) {
    keyboard = false
    if (flight && (event.target as Element)?.closest('#todou-task-title')) release()
  }
  function key() { keyboard = true }
  function edit(event: Event) { if ((event.target as HTMLElement)?.id === 'todou-task-title') release() }
  function preferenceChanged() { if (isMotionReduced()) { home = undefined; release() } }

  const events = new AbortController()
  onMounted(() => {
    const capture = { capture: true, signal: events.signal }
    document.addEventListener('pointerdown', pointer, capture)
    document.addEventListener('keydown', key, capture)
    document.addEventListener('beforeinput', edit, capture)
    window.addEventListener('resize', resetViewport, { signal: events.signal })
    window.addEventListener('todou-detail-back-motion', back, { signal: events.signal })
    window.addEventListener('todou-motion-change', preferenceChanged, { signal: events.signal })
    preference.addEventListener('change', preferenceChanged, { signal: events.signal })
  })
  onBeforeUnmount(() => {
    events.abort()
    release()
  })
}
