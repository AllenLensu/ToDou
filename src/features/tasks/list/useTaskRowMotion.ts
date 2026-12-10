import { nextTick, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'
import { SPRING_SPECS, stepMicroSpring } from '../../../shared/ui/underdampedSpring'
import type { Task } from '../taskModel'

type ListHost = Readonly<Ref<HTMLElement | null>>
type ListView = 'tasks' | 'trash'
type TaskLists = Record<ListView, readonly Task[]> & { view: ListView }

const stepSpring = stepMicroSpring
const microDurationMs = SPRING_SPECS.micro.durationMs
const microDurationSeconds = microDurationMs / 1000
const enterOffset = 16
const exitOffset = -20
const enterFrames = Array.from({ length: 28 }, (_, index) => {
  const y = index === 27 ? 0 : stepSpring(enterOffset, 0, 0, index * microDurationSeconds / 27).position
  return { translate: `0 ${y}px`, opacity: Math.min(1, 1 - y / enterOffset) }
})

/** 任务增删和状态变化可带动同屏邻行；搜索、切换视图和虚拟窗口滚动保持即时。 */
export function useTaskRowMotion(
  lists: () => TaskLists,
  scope: () => string,
  loading: () => boolean,
  hosts: readonly { host: ListHost; hasRows: () => boolean }[],
) {
  const leavingRows = ref(0)
  const active = new Map<Element, { animation: Animation; finish: () => void }>()
  const moves = new Map<HTMLElement, { animation: Animation; offset: number; velocity: number }>()
  let hit: { button: HTMLButtonElement; bounds: DOMRect; surface?: HTMLElement } | undefined
  let statusUpdate = false
  let preference: MediaQueryList | undefined
  let added = new Set<string>()
  let exitPositions = new Map<HTMLElement, { top: number; keepSpace: boolean }>()
  const arrivals = { tasks: new Set<string>(), trash: new Set<string>() }

  function clearStatusHit() {
    hit?.surface?.remove()
    hit = undefined
  }

  function rememberStatusHit(event: MouseEvent) {
    if (hit?.surface && event.target === hit.surface) return
    clearStatusHit()
    if (!event.detail || preference?.matches || !(event.target instanceof Element)) return
    const button = event.target.closest<HTMLButtonElement>('[data-task-id] > button.status-dot')
    if (button) hit = { button, bounds: button.getBoundingClientRect() }
  }

  function stopMoves() {
    for (const [row, { animation }] of moves) {
      animation.cancel()
      row.classList.remove('task-status-travelling')
    }
    moves.clear()
  }

  function stopAnimations() {
    clearStatusHit()
    stopMoves()
    for (const { finish } of active.values()) finish()
  }

  // 测量真实任务/检查项，日程行可能在同一次更新中接过上一行的日期标题。
  function visibleRows() {
    const positions = new Map<HTMLElement, number>()
    for (const { host } of hosts) {
      const list = host.value
      const viewport = (list?.closest('.results-panel') ?? list?.parentElement)?.getBoundingClientRect()
      if (!list || !viewport?.width) continue
      const top = Math.max(0, viewport.top), bottom = Math.min(window.innerHeight, viewport.bottom)
      for (const row of list.querySelectorAll<HTMLElement>(':scope > :not([inert]) > .task-row')) {
        const rect = row.getBoundingClientRect()
        if (rect.width && rect.bottom > top && rect.top < bottom) positions.set(row, rect.top)
      }
    }
    return positions
  }

  function moveStatusRows(before: Map<HTMLElement, number>, velocities: Map<HTMLElement, number>, changed: Set<string>) {
    for (const [row, top] of visibleRows()) {
      const from = before.get(row)
      if (from === undefined || Math.abs(from - top) < 0.5) continue
      const offset = from - top
      const velocity = velocities.get(row) ?? 0
      const offsets = Array.from({ length: 28 }, (_, i) =>
        i === 27 ? 0 : stepSpring(offset, velocity, 0, i * microDurationSeconds / 27).position)
      const changedTask = changed.has(row.dataset.taskId ?? '')
      if (changedTask) row.classList.add('task-status-travelling')
      // 反向抵消行位移，仅保留刚刚激活的按钮在原坐标的 44px 热区。
      // 两个热区均属于同一个原生按钮，键盘和其他行沿用既有事件路径。
      if (changedTask && hit && row.contains(hit.button)) {
        hit.surface?.remove()
        const destination = hit.button.getBoundingClientRect()
        const x = hit.bounds.left - destination.left, y = hit.bounds.top - destination.top
        const surface = document.createElement('span')
        surface.className = 'task-status-hit'
        surface.setAttribute('aria-hidden', 'true')
        hit.button.append(surface)
        hit.surface = surface
        surface.animate(offsets.map(offsetY => ({ transform: `translate(${x}px, ${y - offsetY}px)` })), { duration: microDurationMs })
      }
      const animation = row.animate(offsets.map(y => ({ transform: `translateY(${y}px)` })), { duration: microDurationMs })
      moves.set(row, { animation, offset, velocity })
      void animation.finished.then(() => {
        if (moves.get(row)?.animation !== animation) return
        moves.delete(row)
        row.classList.remove('task-status-travelling')
        if (hit && row.contains(hit.button)) clearStatusHit()
      }, () => {})
    }
    if (hit && !hit.surface?.isConnected) clearStatusHit()
  }

  function updatePreference() {
    if (!preference?.matches) return
    stopAnimations()
    arrivals.tasks.clear()
    arrivals.trash.clear()
  }

  onMounted(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    preference = window.matchMedia('(prefers-reduced-motion: reduce)')
    preference.addEventListener('change', updatePreference)
  })
  onBeforeUnmount(() => {
    preference?.removeEventListener('change', updatePreference)
    stopAnimations()
  })

  watch([lists, scope, loading], ([current, currentScope, isLoading], [previous, previousScope, wasLoading]) => {
    if (currentScope !== previousScope) stopAnimations()
    if (isLoading || wasLoading || !preference || preference.matches) return

    const { view } = current
    const hiddenView = view === 'tasks' ? 'trash' : 'tasks'
    // 搜索词或筛选范围改变时数据集通常未变；这类切换不产生进出场。
    if (view === previous.view && current[hiddenView] === previous[hiddenView]) {
      const before = previous[view], after = current[view]
      if (before === after || (before.length === after.length && before.every((task, i) => task.id === after[i]!.id && task.status === after[i]!.status))) return
    }
    const previousStatuses = new Map(previous[view].map(task => [task.id, task.status]))
    const currentIds = new Set(current[view].map(task => task.id))
    if (current[hiddenView] !== previous[hiddenView]) {
      // 移入另一视图的任务，在用户打开目标列表时只播放一次入场。
      const hiddenIds = new Set(current[hiddenView].map(task => task.id))
      for (const id of arrivals[hiddenView]) if (!hiddenIds.has(id)) arrivals[hiddenView].delete(id)
      for (const id of hiddenIds) {
        if (previousStatuses.has(id) && !currentIds.has(id)) arrivals[hiddenView].add(id)
      }
    }

    const sameScope = currentScope === previousScope
    const changed = new Set<string>()
    if (sameScope && view === 'tasks') {
      for (const task of current.tasks) {
        const status = previousStatuses.get(task.id)
        if (status !== undefined && status !== task.status) changed.add(task.id)
      }
    }
    statusUpdate = changed.size > 0
    const before = statusUpdate ? visibleRows() : undefined
    const velocities = new Map<HTMLElement, number>()
    if (before) {
      for (const [row, { animation, offset, velocity }] of moves) {
        velocities.set(row, stepSpring(offset, velocity, 0, Number(animation.currentTime) / 1000).velocity)
      }
      stopMoves()
      hit?.surface?.remove()
    }
    if (view !== previous.view) {
      added = new Set(arrivals[view])
      arrivals[view].clear()
    } else if (sameScope) {
      added = new Set([...currentIds].filter(id => !previousStatuses.has(id) || changed.has(id)))
    }
    if (sameScope && (statusUpdate || previous[view].some(task => !currentIds.has(task.id)))) {
      // 在 Vue 改动文档流之前量好所有离场行，多行同时删除时仍从原位开始。
      for (const { host, hasRows } of hosts) {
        const keepSpace = !hasRows()
        for (const element of host.value?.children ?? []) {
          if (!(element instanceof HTMLElement)) continue
          const id = element.dataset.motionTaskId
          if (id && (!currentIds.has(id) || changed.has(id)) && !element.inert && element.offsetWidth > 0) {
            exitPositions.set(element, { top: element.offsetTop, keepSpace })
          }
        }
      }
    }
    void nextTick(() => {
      if (before && scope() === currentScope && !preference?.matches) moveStatusRows(before, velocities, changed)
      statusUpdate = false
      added.clear()
      exitPositions.clear()
    })
  })

  function animate(element: HTMLElement, frames: Keyframe[], duration: number, done: () => void) {
    const animation = element.animate(frames, { duration, fill: 'both' })
    function finish() {
      if (active.get(element)?.animation !== animation) return
      active.delete(element)
      animation.cancel()
      done()
    }
    active.set(element, { animation, finish })
    void animation.finished.then(finish, finish)
  }

  function enter(element: Element, done: () => void) {
    if (!(element instanceof HTMLElement) || !added.has(element.dataset.motionTaskId ?? '') || preference?.matches) return done()
    animate(element, enterFrames, microDurationMs, done)
  }

  function leave(element: Element, done: () => void) {
    if (!(element instanceof HTMLElement)) return done()
    const position = exitPositions.get(element)
    const previous = active.get(element)
    const style = previous && getComputedStyle(element)
    const startY = style ? Number.parseFloat(style.translate.split(' ')[1] ?? '0') || 0 : 0
    const startOpacity = style ? Number(style.opacity) : 1
    previous?.finish()
    if (!position || preference?.matches) return done()

    element.inert = true
    element.classList.add('task-motion-leaving')
    if (!position.keepSpace) {
      element.style.position = 'absolute'
      element.style.insetInline = '0'
      element.style.top = `${position.top}px`
    }
    leavingRows.value++
    const frames = Array.from({ length: 20 }, (_, index) => {
      const progress = index / 19
      const y = stepSpring(startY, 110, exitOffset, progress * 0.3).position
      return { translate: `0 ${y}px`, opacity: startOpacity * (1 - progress) }
    })
    animate(element, frames, 300, () => {
      leavingRows.value--
      done()
    })
  }

  const moveClass = () => !statusUpdate && (added.size || exitPositions.size) ? 'task-motion-move' : 'task-motion-static'
  return { enter, leave, leavingRows, moveClass, rememberStatusHit, clearStatusHit }
}
