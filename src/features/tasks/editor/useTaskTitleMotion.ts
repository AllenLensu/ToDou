import { nextTick, onBeforeUnmount, onMounted, watch, type Ref } from 'vue'

type Face = {
  family: string; weight: string; size: number; line: number; spacing: string; color: string
  width: number; indent: number; wrap: boolean; ellipsis: boolean; decoration: string
}
type Point = { x: number; middle: number; size: number; clip: number; height: number; inset: number; face: Face }
type Flight = { id: string; label: HTMLElement; marker: HTMLElement; masked?: HTMLElement; dock?: HTMLElement; point: Point }

function rowButton(id: string) {
  return document.querySelector<HTMLElement>(`[data-task-id="${CSS.escape(id)}"]:not([inert] *) .task-main-selectable`)
}

function pointFor(element: HTMLElement, text: HTMLElement | null = null): Point | undefined {
  const rect = element.getBoundingClientRect()
  if (!rect.width || !rect.height) return
  const css = getComputedStyle(element)
  const size = parseFloat(css.fontSize), line = parseFloat(css.lineHeight) || size * 1.2
  const face: Face = { family: css.fontFamily, weight: css.fontWeight, size, line, spacing: css.letterSpacing,
    color: css.color, width: rect.width, indent: 0, wrap: false, ellipsis: false, decoration: css.textDecorationLine }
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

function mix(from: Point, to: Point, progress: number): Point {
  const at = (a: number, b: number) => a + (b - a) * progress
  return { x: at(from.x, to.x), middle: at(from.middle, to.middle), size: at(from.size, to.size),
    height: at(from.height, to.height), clip: at(from.clip, to.clip), inset: at(from.inset, to.inset),
    face: progress < .5 ? from.face : to.face }
}

function paint(flight: Flight, point: Point) {
  const { label } = flight, { face } = point
  const scale = point.size / face.size
  const origin = flight.dock?.getBoundingClientRect()
  Object.assign(label.style, {
    fontFamily: face.family, fontWeight: face.weight, fontSize: `${face.size}px`, lineHeight: `${face.line}px`,
    letterSpacing: face.spacing, color: face.color, textDecoration: face.decoration,
    width: `${face.width}px`, textIndent: `${face.indent}px`, whiteSpace: face.wrap ? 'normal' : 'nowrap',
    display: face.wrap ? '-webkit-box' : 'block', webkitBoxOrient: 'vertical', webkitLineClamp: face.wrap ? '2' : '',
    overflowWrap: face.wrap ? 'anywhere' : 'normal', textOverflow: face.ellipsis ? 'ellipsis' : 'clip',
    clipPath: `inset(0 ${Math.max(0, face.width - face.indent - point.clip / scale)}px max(0px, calc(100% - ${point.height / scale}px)) ${point.inset / scale}px)`,
    transform: `translate(${point.x - (origin?.left ?? 0) - face.indent * scale}px, ${point.middle - (origin?.top ?? 0) - face.line * scale / 2}px) scale(${scale})`,
  })
  flight.point = point
}

export function useTaskTitleMotion(view: Readonly<Ref<string>>, mode: Readonly<Ref<string>>, selected: Readonly<Ref<string | null>>) {
  if (typeof window === 'undefined' || typeof KeyframeEffect !== 'function') return
  const narrow = window.matchMedia('(max-width: 820px)')
  const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
  let flight: Flight | undefined
  let keyboard = false, frame = 0, revision = 0
  let clock: Animation | undefined

  function detailElement() {
    return narrow.matches ? document.querySelector<HTMLElement>('#todou-detail-heading [data-detail-title-label]')
      : document.getElementById('todou-task-title')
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

  function stopClock() {
    cancelAnimationFrame(frame)
    clock?.cancel()
    clock = undefined
  }

  function release() {
    revision++
    stopClock()
    if (!flight) return
    const { label, marker, masked } = flight
    flight.dock?.classList.remove('task-title-dock')
    masked?.closest<HTMLElement>('.task-detail')?.style.removeProperty('--task-title-duration')
    masked?.classList.remove('task-title-masked')
    label.classList.remove('task-title-in-flight', 'task-title-local')
    label.removeAttribute('style')
    label.removeAttribute('aria-hidden')
    if (marker.parentNode) marker.replaceWith(label)
    else label.remove()
    flight = undefined
  }

  function borrow(id: string, point: Point) {
    if (flight?.id === id) {
      if (flight.dock) {
        document.body.append(flight.label)
        flight.label.classList.remove('task-title-local')
        flight.dock.classList.remove('task-title-dock')
        flight.dock = undefined
      }
      paint(flight, point)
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
    paint(flight, point)
    return flight
  }

  function maskDetail(current: Flight) {
    current.masked?.classList.remove('task-title-masked')
    current.masked = detailElement() ?? undefined
    current.masked?.classList.add('task-title-masked')
  }

  function travel(destination: () => Point | undefined, duration: number, returning = false) {
    if (!flight) return
    stopClock()
    const current = flight, start = current.point
    const end = destination()
    // 窄屏返回时列表已能接回标题，旧详情的文字和边框一起退出。
    if (returning && narrow.matches && end) current.masked?.closest('.task-detail')?.setAttribute('data-title-return', '')
    if (!end || (Math.abs(start.x - end.x) < .5 && Math.abs(start.middle - end.middle) < .5 && Math.abs(start.size - end.size) < .1)) return release()
    // 由浏览器计算曲线；每帧追踪现有布局弹簧、焦点和滚动之后的真实落点。
    clock = new Animation(new KeyframeEffect(null, [], { duration, easing: 'cubic-bezier(.32,.72,0,1)', fill: 'both' }), document.timeline)
    clock.play()
    let dockedAt = 0, offsetX = 0, offsetY = 0
    let lastTarget: Point | undefined, restingFrames = 0
    function tick() {
      if (!clock || flight !== current) return
      const target = destination()
      if (!target || !current.marker.isConnected) return release()
      const progress = clock.effect?.getComputedTiming().progress ?? 0
      const point = mix(start, target, progress)
      // 最后一段由真正的行承载。即便左栏的弹簧在本帧稍后绘制，
      // 文字也随行移动；只有文字相对于行的剩余距离要归零。
      if (returning && !narrow.matches && !current.dock && progress >= .5 &&
          Math.abs(point.x - target.x) < 40 && Math.abs(point.middle - target.middle) < 40) {
        const button = current.marker.parentElement!
        button.classList.add('task-title-dock')
        current.label.classList.add('task-title-local')
        current.marker.after(current.label)
        current.dock = button
        dockedAt = progress
        offsetX = point.x - target.x
        offsetY = point.middle - target.middle
      }
      if (current.dock) {
        const remainder = dockedAt < 1 ? (1 - progress) / (1 - dockedAt) : 0
        point.x = target.x + offsetX * remainder
        point.middle = target.middle + offsetY * remainder
      }
      paint(current, point)
      if (progress >= 1) {
        if (!current.dock) return release()
        const still = lastTarget && Math.abs(lastTarget.x - target.x) < .4 && Math.abs(lastTarget.middle - target.middle) < .4
        restingFrames = still ? restingFrames + 1 : 0
        if (restingFrames >= 2 && !current.dock.closest('.workspace')?.querySelector(':scope > .task-detail-exiting')) return release()
        lastTarget = target
      }
      frame = requestAnimationFrame(tick)
    }
    tick()
  }

  watch([view, mode, selected], async ([page, state, id], [oldPage, oldState, oldId]) => {
    if (page !== oldPage || preference.matches || state === 'create') {
      return release()
    }
    const entering = state === 'edit' && id !== null
    const taskId = entering ? id : oldState === 'edit' && state === 'empty' ? oldId : null
    if (!taskId) return release()
    if (flight && flight.id !== taskId) release()
    const rowOrigin = entering ? listPoint(taskId) : undefined
    const source = flight?.point ?? (entering ? rowOrigin : detailPoint())
    if (!source) return release()
    const current = borrow(taskId, source)
    if (!current) return
    stopClock()
    if (!entering) maskDetail(current)
    const turn = ++revision
    await nextTick()
    if (turn !== revision || flight !== current) return
    if (entering) maskDetail(current)
    const duration = keyboard ? 150 : narrow.matches ? 480 : 300
    if (entering) current.masked?.closest<HTMLElement>('.task-detail')?.style.setProperty('--task-title-duration', `${duration}ms`)
    travel(entering ? detailPoint : () => listPoint(taskId), duration, !entering)
  })

  function pointer(event: Event) {
    keyboard = false
    if (flight && (event.target as Element)?.closest('#todou-task-title')) release()
  }
  function key() { keyboard = true }
  function edit(event: Event) { if ((event.target as HTMLElement)?.id === 'todou-task-title') release() }
  function preferenceChanged() { if (preference.matches) release() }
  const events = new AbortController()
  onMounted(() => {
    const capture = { capture: true, signal: events.signal }
    document.addEventListener('pointerdown', pointer, capture)
    document.addEventListener('keydown', key, capture)
    document.addEventListener('beforeinput', edit, capture)
    window.addEventListener('resize', release, { signal: events.signal })
    preference.addEventListener('change', preferenceChanged)
  })
  onBeforeUnmount(() => {
    events.abort()
    preference.removeEventListener('change', preferenceChanged)
    release()
  })
}
