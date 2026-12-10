import { nextTick, onScopeDispose, watch } from 'vue'
import { animateGlide, SPRING_LINEAR } from './underdampedSpring'
import { isMotionReduced } from './useDirectionalViewMotion'

export interface DetailRowMotionOptions {
  items: () => readonly unknown[]
  itemKey: (item: unknown) => string
  resolveList: () => HTMLElement | null
  resolvePanel: () => HTMLElement | null
  resetKey?: () => string | null | undefined
  enabled?: () => boolean
  onFocusBeforeLeave?: (row: Element) => void
}

export interface ChecklistRowMotionOptions {
  editing: () => boolean
  resolveArticle: () => HTMLElement | null
  resolveReadTitle: () => HTMLElement | null
  resolveEditor: () => HTMLElement | null
  resolveActions: () => HTMLElement | null
}

interface PinnedBox {
  top: number
  left: number
  width: number
}

const VIEWPORT_BUFFER_PX = 120
const activeSiblingFlips = new WeakMap<HTMLElement, Animation>()

export function clampTitleDelta(delta: number, limit = 28): number {
  if (!Number.isFinite(delta)) return 0
  return Math.max(-limit, Math.min(limit, delta))
}

export function computeRevealInset(fromHeight: number, toHeight: number): number {
  if (!Number.isFinite(fromHeight) || !Number.isFinite(toHeight)) return 0
  return Math.max(0, toHeight - fromHeight)
}

function isHtmlElement(node: unknown): node is HTMLElement {
  return typeof HTMLElement !== 'undefined' && node instanceof HTMLElement
}

function isVisibleElement(node: Element | null | undefined): node is HTMLElement {
  return Boolean(isHtmlElement(node) && !node.hasAttribute('inert') && !node.hasAttribute('hidden'))
}

function collectNextSiblings(start: Element | null, out: HTMLElement[], skipInert = true) {
  for (let node = start?.nextElementSibling ?? null; node; node = node.nextElementSibling) {
    if (!isHtmlElement(node)) continue
    if (skipInert && node.hasAttribute('inert')) continue
    if (node.hasAttribute('hidden')) continue
    out.push(node)
  }
}

/** 收集列表所在区块及同级详情面板中位于其后的兄弟节点，避免重复包含祖先与后代。 */
export function collectDetailSectionFollowing(panel: HTMLElement | null, list: HTMLElement | null): HTMLElement[] {
  const result: HTMLElement[] = []
  if (list) {
    collectNextSiblings(list, result)
    // HistoryPanel 列表包在折叠内容容器中，若其外层容器之后仍有兄弟再向面板层收敛。
    const listParent = list.parentElement
    if (listParent && panel && listParent !== panel && panel.contains(listParent)) {
      collectNextSiblings(listParent, result)
    }
  }
  if (panel && (panel.parentElement?.classList.contains('task-detail-body') || panel.parentElement?.classList.contains('task-detail'))) {
    collectNextSiblings(panel, result)
  }
  return result
}

/** 收集检查项三类宿主（详情列表、时间线、任务总览检查项区）内位于当前行之后的兄弟节点。 */
export function collectChecklistFollowing(article: HTMLElement | null): HTMLElement[] {
  if (!article) return []
  const parent = article.parentElement
  if (!parent) return []
  const result: HTMLElement[] = []

  if (parent.classList.contains('detail-motion-row')) {
    collectNextSiblings(parent, result)
    const list = parent.parentElement
    const panel = list?.closest<HTMLElement>('.checklist-panel') ?? null
    result.push(...collectDetailSectionFollowing(panel, list))
    return result
  }

  if (parent.classList.contains('agenda-row') || parent.classList.contains('measured-row')) {
    collectNextSiblings(parent, result)
    return result
  }

  if (parent.classList.contains('checklist-rows')) {
    collectNextSiblings(article, result)
    return result
  }

  return result
}

function resolveViewportBounds(anchor: HTMLElement): { top: number; bottom: number } {
  const scroller = anchor.closest<HTMLElement>('.task-detail-body, .task-detail, .results-panel, .task-column')
  const fallbackBottom = typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : 900
  if (scroller) {
    const rect = scroller.getBoundingClientRect()
    if (rect.height > 0) {
      return {
        top: Math.max(0, rect.top),
        bottom: Math.min(fallbackBottom, rect.bottom),
      }
    }
  }
  return { top: 0, bottom: fallbackBottom }
}

function intersectsViewport(rect: DOMRect, bounds: { top: number; bottom: number }): boolean {
  return rect.width > 0 && rect.bottom > bounds.top - VIEWPORT_BUFFER_PX && rect.top < bounds.bottom + VIEWPORT_BUFFER_PX
}

function isNarrowViewport(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(max-width: 820px)').matches
}

export function cancelSiblingFlip(element: HTMLElement) {
  const running = activeSiblingFlips.get(element)
  if (!running) return
  activeSiblingFlips.delete(element)
  running.cancel()
}

export function playSiblingFlip(element: HTMLElement, deltaY: number, duration: number): Animation | undefined {
  if (Math.abs(deltaY) < 0.5 || typeof element.animate !== 'function') return undefined
  cancelSiblingFlip(element)
  const animation = animateGlide(element, duration, progress => ({ transform: `translateY(${deltaY * (1 - progress)}px)` }))
  activeSiblingFlips.set(element, animation)
  const clear = () => {
    if (activeSiblingFlips.get(element) === animation) activeSiblingFlips.delete(element)
  }
  void animation.finished?.then(clear, clear)
  return animation
}

function attachModalityAndMotionListeners(
  onInput: (kind: 'pointer' | 'keyboard') => void,
  onReduced: () => void,
  onResize?: () => void,
): AbortController | undefined {
  if (typeof window === 'undefined' || typeof document === 'undefined') return undefined
  const controller = new AbortController()
  const { signal } = controller
  document.addEventListener('pointerdown', () => onInput('pointer'), { capture: true, signal })
  document.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key === 'Shift' || event.key === 'Control' || event.key === 'Alt' || event.key === 'Meta') return
    onInput('keyboard')
  }, { capture: true, signal })
  const handleMotionChange = () => {
    if (isMotionReduced()) onReduced()
  }
  window.addEventListener('todou-motion-change', handleMotionChange, { signal })
  if (typeof window.matchMedia === 'function') {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    media.addEventListener('change', handleMotionChange, { signal })
  }
  if (onResize) {
    window.addEventListener('resize', onResize, { signal })
  }
  return controller
}

/**
 * 详情检查项与历史列表合成层离场 / 入场与兄弟 FLIP。
 * 彻底消除 grid-template-rows 每帧重排，并让列表内剩余行与表外紧邻区块同频合拢。
 */
export function useDetailRowMotion(options: DetailRowMotionOptions) {
  let revision = 0
  let skipTurn = false
  let lastInput: 'pointer' | 'keyboard' = 'pointer'
  let listeners: AbortController | undefined

  const pinnedBoxes = new Map<HTMLElement, PinnedBox>()
  let addedKeys = new Set<string>()
  const activeLeaves = new Map<Element, { animation: Animation; finish: () => void }>()
  const activeEnters = new Map<Element, { animation: Animation; finish: () => void }>()
  const trackedSiblings = new Set<HTMLElement>()

  function flipDuration() {
    if (lastInput === 'keyboard') return 140
    return isNarrowViewport() ? 260 : 240
  }

  function leaveDuration() {
    if (lastInput === 'keyboard') return 80
    return isNarrowViewport() ? 140 : 120
  }

  function enterDuration() {
    if (lastInput === 'keyboard') return 120
    return isNarrowViewport() ? 220 : 180
  }

  function stopAll() {
    revision++
    pinnedBoxes.clear()
    addedKeys.clear()
    for (const { finish } of [...activeLeaves.values()]) finish()
    for (const { finish } of [...activeEnters.values()]) finish()
    for (const sibling of trackedSiblings) cancelSiblingFlip(sibling)
    trackedSiblings.clear()
  }

  listeners = attachModalityAndMotionListeners(
    kind => { lastInput = kind },
    stopAll,
  )

  onScopeDispose(() => {
    stopAll()
    listeners?.abort()
    listeners = undefined
  })

  watch(
    () => [options.items().map(options.itemKey), options.resetKey?.() ?? ''] as const,
    ([nextKeys, nextReset], [prevKeys, prevReset]) => {
      const list = options.resolveList()
      const panel = options.resolvePanel()
      const enabled = options.enabled ? options.enabled() : true
      if (nextReset !== prevReset || !enabled || isMotionReduced() || !list || list.offsetWidth === 0) {
        stopAll()
        skipTurn = true
        return
      }

      if (nextKeys.length === prevKeys.length && nextKeys.every((key, i) => key === prevKeys[i])) return

      const turn = ++revision
      skipTurn = false
      pinnedBoxes.clear()
      const prevSet = new Set(prevKeys)
      const nextSet = new Set(nextKeys)
      addedKeys = new Set(nextKeys.filter(key => !prevSet.has(key)))

      const beforeRects = new Map<HTMLElement, DOMRect>()
      for (const child of Array.from(list.children)) {
        if (!isVisibleElement(child)) continue
        const key = child.dataset.detailRowKey
        if (key && !nextSet.has(key)) {
          pinnedBoxes.set(child, {
            top: child.offsetTop,
            left: child.offsetLeft,
            width: child.offsetWidth,
          })
        } else {
          beforeRects.set(child, child.getBoundingClientRect())
        }
      }

      for (const following of collectDetailSectionFollowing(panel, list)) {
        beforeRects.set(following, following.getBoundingClientRect())
      }

      void nextTick(() => {
        if (turn !== revision) return
        const currentList = options.resolveList()
        if (!currentList || isMotionReduced() || (options.enabled && !options.enabled())) {
          pinnedBoxes.clear()
          addedKeys.clear()
          return
        }
        const bounds = resolveViewportBounds(currentList)
        const duration = flipDuration()
        for (const [element, beforeRect] of beforeRects) {
          if (!element.isConnected || element.hasAttribute('inert') || element.hasAttribute('hidden')) continue
          cancelSiblingFlip(element)
          const afterRect = element.getBoundingClientRect()
          if (!intersectsViewport(beforeRect, bounds) && !intersectsViewport(afterRect, bounds)) continue
          const animation = playSiblingFlip(element, beforeRect.top - afterRect.top, duration)
          if (animation) {
            trackedSiblings.add(element)
            void animation.finished?.then(() => { trackedSiblings.delete(element) }, () => { trackedSiblings.delete(element) })
          }
        }
        pinnedBoxes.clear()
        addedKeys.clear()
      })
    },
    { flush: 'pre' },
  )

  function beforeLeave(row: Element) {
    options.onFocusBeforeLeave?.(row)
    if (typeof row.setAttribute === 'function') row.setAttribute('inert', '')
    if (skipTurn || isMotionReduced() || !isHtmlElement(row)) return
    const box = pinnedBoxes.get(row)
    if (!box) return
    row.style.position = 'absolute'
    row.style.top = `${box.top}px`
    row.style.left = `${box.left}px`
    row.style.width = `${box.width}px`
    row.style.pointerEvents = 'none'
    row.style.zIndex = '0'
    row.dataset.detailRowPinned = '1'
  }

  function leave(row: Element, done: () => void) {
    activeLeaves.get(row)?.finish()
    activeEnters.get(row)?.finish()
    if (skipTurn || isMotionReduced() || !isHtmlElement(row) || row.dataset.detailRowPinned !== '1' || typeof row.animate !== 'function') {
      done()
      return
    }
    const startOpacity = Number.parseFloat(getComputedStyle(row).opacity)
    const animation = row.animate(
      [
        { opacity: Number.isFinite(startOpacity) ? startOpacity : 1 },
        { opacity: 0 },
      ],
      { duration: leaveDuration(), easing: 'ease-out', fill: 'both' },
    )
    let finished = false
    const finish = () => {
      if (finished) return
      finished = true
      if (activeLeaves.get(row)?.animation === animation) activeLeaves.delete(row)
      animation.cancel()
      done()
    }
    activeLeaves.set(row, { animation, finish })
    void animation.finished?.then(finish, finish)
  }

  function enter(row: Element, done: () => void) {
    activeEnters.get(row)?.finish()
    if (skipTurn || isMotionReduced() || !isHtmlElement(row) || typeof row.animate !== 'function') {
      done()
      return
    }
    const key = row.dataset.detailRowKey
    if (!key || !addedKeys.has(key)) {
      done()
      return
    }
    const animation = row.animate(
      [{ opacity: 0 }, { opacity: 1 }],
      { duration: enterDuration(), easing: 'ease-out', fill: 'none' },
    )
    let finished = false
    const finish = () => {
      if (finished) return
      finished = true
      if (activeEnters.get(row)?.animation === animation) activeEnters.delete(row)
      animation.cancel()
      done()
    }
    activeEnters.set(row, { animation, finish })
    void animation.finished?.then(finish, finish)
  }

  return { beforeLeave, leave, enter, stopAll }
}

/**
 * 检查项只读态 ↔ 行内编辑态连续过渡：
 * 左侧状态点原位锚定，整行一次落位最终高度后由 clip-path 快门揭示 + 标题微落位 + 共享兄弟 translateY FLIP。
 */
export function useChecklistRowMotion(options: ChecklistRowMotionOptions) {
  let revision = 0
  let lastInput: 'pointer' | 'keyboard' = 'pointer'
  let listeners: AbortController | undefined
  const localAnimations: Animation[] = []
  const trackedSiblings = new Set<HTMLElement>()

  interface PendingTransition {
    turn: number
    expanding: boolean
    fromHeight: number
    beforeTitleRect: DOMRect | null
    beforeSiblings: Map<HTMLElement, DOMRect>
  }

  let pending: PendingTransition | null = null

  function openDuration() {
    if (lastInput === 'keyboard') return 140
    return isNarrowViewport() ? 260 : 240
  }

  function closeDuration() {
    if (lastInput === 'keyboard') return 120
    return isNarrowViewport() ? 220 : 200
  }

  function stopLocal() {
    for (const animation of localAnimations.splice(0)) animation.cancel()
  }

  function stopAll() {
    revision++
    pending = null
    stopLocal()
    for (const sibling of trackedSiblings) cancelSiblingFlip(sibling)
    trackedSiblings.clear()
  }

  function playLocal(element: HTMLElement, keyframes: Keyframe[], timing: KeyframeAnimationOptions) {
    if (typeof element.animate !== 'function') return undefined
    const animation = element.animate(keyframes, timing)
    localAnimations.push(animation)
    const clear = () => {
      const idx = localAnimations.indexOf(animation)
      if (idx >= 0) localAnimations.splice(idx, 1)
    }
    void animation.finished?.then(clear, clear)
    return animation
  }

  listeners = attachModalityAndMotionListeners(
    kind => { lastInput = kind },
    stopAll,
    stopLocal,
  )

  onScopeDispose(() => {
    stopAll()
    listeners?.abort()
    listeners = undefined
  })

  watch(
    options.editing,
    (expanding) => {
      const turn = ++revision
      pending = null
      const article = options.resolveArticle()
      if (isMotionReduced() || !article || article.offsetWidth === 0 || typeof article.animate !== 'function') {
        stopLocal()
        return
      }

      const articleRect = article.getBoundingClientRect()
      const following = collectChecklistFollowing(article)
      const beforeSiblings = new Map<HTMLElement, DOMRect>()
      for (const sibling of following) {
        beforeSiblings.set(sibling, sibling.getBoundingClientRect())
      }

      let fromHeight = articleRect.height
      if (expanding && following.length > 0) {
        const firstNextRect = beforeSiblings.get(following[0]!)
        if (firstNextRect && firstNextRect.top > articleRect.top) {
          fromHeight = Math.max(fromHeight, firstNextRect.top - articleRect.top)
        }
      }

      let beforeTitleRect: DOMRect | null = null
      if (expanding) {
        beforeTitleRect = options.resolveReadTitle()?.getBoundingClientRect() ?? null
      } else {
        const titleInput = options.resolveEditor()?.querySelector<HTMLElement>('input')
        beforeTitleRect = titleInput?.getBoundingClientRect() ?? null
      }

      stopLocal()
      pending = { turn, expanding, fromHeight, beforeTitleRect, beforeSiblings }
    },
    { flush: 'pre' },
  )

  watch(
    options.editing,
    () => {
      const state = pending
      pending = null
      if (!state || state.turn !== revision || isMotionReduced()) return
      const article = options.resolveArticle()
      if (!article || !article.isConnected) return

      const bounds = resolveViewportBounds(article)
      if (state.expanding) {
        const duration = openDuration()
        const toArticleRect = article.getBoundingClientRect()
        const effectiveFrom = Math.min(state.fromHeight, toArticleRect.height)
        const revealInset = computeRevealInset(effectiveFrom, toArticleRect.height)
        if (revealInset >= 1) {
          playLocal(
            article,
            [
              { clipPath: `inset(0 -4px ${revealInset}px -4px)` },
              { clipPath: 'inset(0 -4px 0px -4px)' },
            ],
            { duration, easing: SPRING_LINEAR.glide, fill: 'none' },
          )
        }

        const editor = options.resolveEditor()
        if (editor) {
          const titleField = isHtmlElement(editor.firstElementChild) ? editor.firstElementChild : null
          const titleInput = editor.querySelector<HTMLElement>('input')
          const toInputRect = titleInput?.getBoundingClientRect()
          if (titleField && toInputRect && state.beforeTitleRect) {
            const titleDelta = clampTitleDelta(state.beforeTitleRect.top - toInputRect.top)
            if (Math.abs(titleDelta) >= 0.5) {
              playLocal(
                titleField,
                [
                  { transform: `translateY(${titleDelta}px)` },
                  { transform: 'translateY(0px)' },
                ],
                { duration, easing: SPRING_LINEAR.glide, fill: 'none' },
              )
            }
          }
          const secondaryDuration = Math.round(duration * 0.85)
          for (const child of Array.from(editor.children).slice(1)) {
            if (!isHtmlElement(child)) continue
            playLocal(
              child,
              [
                { opacity: 0 },
                { opacity: 0, offset: 0.2 },
                { opacity: 1 },
              ],
              { duration: secondaryDuration, easing: 'ease-out', fill: 'none' },
            )
          }
        }

        for (const [sibling, beforeRect] of state.beforeSiblings) {
          if (!sibling.isConnected || sibling.hasAttribute('inert') || sibling.hasAttribute('hidden')) continue
          cancelSiblingFlip(sibling)
          const afterRect = sibling.getBoundingClientRect()
          if (!intersectsViewport(beforeRect, bounds) && !intersectsViewport(afterRect, bounds)) continue
          const animation = playSiblingFlip(sibling, beforeRect.top - afterRect.top, duration)
          if (animation) {
            trackedSiblings.add(sibling)
            void animation.finished?.then(() => { trackedSiblings.delete(sibling) }, () => { trackedSiblings.delete(sibling) })
          }
        }
      } else {
        const duration = closeDuration()
        const readTitle = options.resolveReadTitle()
        const readMain = isHtmlElement(readTitle?.parentElement) ? readTitle.parentElement : readTitle
        if (readTitle && readMain && state.beforeTitleRect) {
          const toTitleRect = readTitle.getBoundingClientRect()
          const titleDelta = clampTitleDelta(state.beforeTitleRect.top - toTitleRect.top)
          playLocal(
            readMain,
            [
              { transform: `translateY(${titleDelta}px)`, opacity: 0.68 },
              { transform: 'translateY(0px)', opacity: 1 },
            ],
            { duration, easing: SPRING_LINEAR.glide, fill: 'none' },
          )
        }
        const actions = options.resolveActions()
        if (actions) {
          playLocal(
            actions,
            [{ opacity: 0 }, { opacity: 1 }],
            { duration: Math.min(140, duration), easing: 'ease-out', fill: 'none' },
          )
        }
        for (const [sibling, beforeRect] of state.beforeSiblings) {
          if (!sibling.isConnected || sibling.hasAttribute('inert') || sibling.hasAttribute('hidden')) continue
          cancelSiblingFlip(sibling)
          const afterRect = sibling.getBoundingClientRect()
          if (!intersectsViewport(beforeRect, bounds) && !intersectsViewport(afterRect, bounds)) continue
          const animation = playSiblingFlip(sibling, beforeRect.top - afterRect.top, duration)
          if (animation) {
            trackedSiblings.add(sibling)
            void animation.finished?.then(() => { trackedSiblings.delete(sibling) }, () => { trackedSiblings.delete(sibling) })
          }
        }
      }
    },
    { flush: 'post' },
  )

  return { stopAll }
}
