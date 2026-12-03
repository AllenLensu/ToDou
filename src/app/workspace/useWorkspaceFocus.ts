import { nextTick, onBeforeUnmount, toValue, watch, type MaybeRefOrGetter } from 'vue'
import type { AppView } from '../shell/appViews'
import type { TaskListEntry } from '../../features/tasks/list/taskHierarchy'
import { createAsyncFocus } from '../../shared/ui/asyncFocus'

export const WORKSPACE_LIST_ID = 'todou-workspace-list'
export const WORKSPACE_DETAIL_ID = 'todou-workspace-detail'
export const DETAIL_HEADING_ID = 'todou-detail-heading'
export const NEW_TASK_ID = 'todou-new-task'

/** 隐藏、卸载或禁用的节点不接收焦点；聚焦后只滚动到最近可见位置。 */
export function focusVisible(element: HTMLElement | null) {
  if (!element || !element.isConnected || element.getClientRects().length === 0 || element.matches(':disabled')) return false
  element.focus({ preventScroll: true })
  element.scrollIntoView({ block: 'nearest' })
  return document.activeElement === element
}

export function focusExistingTaskDetail() {
  if (window.matchMedia('(max-width: 820px)').matches) {
    const body = document.querySelector<HTMLElement>('.task-detail-body')
    if (body) body.scrollTop = 0
  } else if (focusVisible(document.getElementById('todou-task-title'))) return true
  return focusVisible(document.getElementById(DETAIL_HEADING_ID))
}

export function focusWorkspaceList(ids: string[], preferredId: string | null, preferredIndex = 0) {
  // 原任务已离开当前列表时按原索引找邻项；没有可见行时退到新建入口或列表本身。
  const taskId = preferredId && ids.includes(preferredId) ? preferredId : ids[Math.min(preferredIndex, ids.length - 1)]
  const row = taskId
    ? document.querySelector<HTMLElement>(`[data-task-id="${CSS.escape(taskId)}"] .task-main-selectable`)
    : null
  return focusVisible(row)
    || focusVisible(document.getElementById('todou-quick-add'))
    || focusVisible(document.getElementById(NEW_TASK_ID))
    || focusVisible(document.getElementById(WORKSPACE_LIST_ID))
}

function verticalViewport(element: HTMLElement) {
  let top = 0, bottom = window.innerHeight
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (getComputedStyle(parent).overflowY === 'visible') continue
    const edge = parent.getBoundingClientRect().top + parent.clientTop
    top = Math.max(top, edge)
    bottom = Math.min(bottom, edge + parent.clientHeight)
  }
  return { top, bottom }
}

// offsetTop ignores transforms on both the task and its wrapper. Agenda headings
// and nested buttons still contribute their real layout offsets inside the list.
function settledTop(button: HTMLElement, host: HTMLElement, hostTop: number) {
  let y = hostTop
  let node = button
  while (node !== host) {
    const parent = node.offsetParent
    if (!(parent instanceof HTMLElement)) return null
    y += node.offsetTop + parent.clientTop - parent.scrollTop
    node = parent
  }
  return y
}
function restoreRowFocus(host: HTMLElement, original: HTMLElement, taskId: string, index: number) {
  if (!host.isConnected || !host.getClientRects().length) return
  if (document.activeElement !== original && document.activeElement !== document.body) return
  const { top, bottom } = verticalViewport(host)
  const hostTop = host.getBoundingClientRect().top
  const selector = ['.status-dot', '.delete-button', '.task-main-selectable'].find(kind => original.matches(kind)) ?? '.task-main-selectable'
  let nearest: HTMLElement | null = null
  let distance = Infinity
  let ordinal = 0
  for (const wrapper of host.children) {
    if (!(wrapper instanceof HTMLElement) || wrapper.inert) continue
    const row = wrapper.querySelector<HTMLElement>('[data-task-id]')
    if (!row) continue
    const position = Number(wrapper.dataset.agendaIndex ?? wrapper.dataset.windowIndex ?? ordinal)
    ordinal++
    const sameTask = row.dataset.taskId === taskId
    const gap = Math.abs(position - index)
    if (!sameTask && gap >= distance) continue
    const button = (sameTask && row.contains(original) ? original : row.querySelector<HTMLElement>(selector))
      ?? row.querySelector<HTMLElement>('.task-main-selectable')
    if (!button || button.matches(':disabled') || !button.getClientRects().length) continue
    const y = settledTop(button, host, hostTop)
    if (y === null || y + button.offsetHeight <= top || y >= bottom) continue
    nearest = button
    if (sameTask) break
    distance = gap
  }
  const target = nearest ?? ['todou-quick-add', NEW_TASK_ID, WORKSPACE_LIST_ID]
    .map(id => document.getElementById(id))
    .find(el => {
      if (!el || !el.getClientRects().length || el.matches(':disabled')) return false
      const rect = el.getBoundingClientRect()
      const clip = verticalViewport(el)
      return rect.bottom > clip.top && rect.top < clip.bottom
    })
  if (target && target !== document.activeElement) target.focus({ preventScroll: true })
}

type Options = {
  view: MaybeRefOrGetter<AppView>
  entries: MaybeRefOrGetter<readonly TaskListEntry[]>
  selectedId: MaybeRefOrGetter<string | null>
  detailMode: MaybeRefOrGetter<'empty' | 'create' | 'edit'>
  isBusy?: MaybeRefOrGetter<boolean>
}

/** 观察导航后的实际状态而非点击意图恢复焦点；记住原行位置，任务消失时可落到邻项。 */
export function useWorkspaceFocus(options: Options) {
  const pendingFocus = createAsyncFocus(nextTick)
  let returnId: string | null = null
  let returnIndex = 0
  let returningToList = false
  let enteringDetail = false
  const ids = () => toValue(options.entries).map(({ task }) => task.id)

  watch(() => [toValue(options.view), toValue(options.detailMode), toValue(options.selectedId), Boolean(toValue(options.isBusy))] as const,
    ([view, mode, selectedId], [previousView, previousMode, previousId]) => {
      if (view !== previousView || mode !== previousMode || selectedId !== previousId) {
        enteringDetail = mode !== 'empty' && view !== 'settings' &&
          (mode === 'create' || window.matchMedia('(max-width: 820px)').matches)
      }
      if (mode === 'create' && previousMode !== 'create') {
        returnId = null
        returnIndex = -1
      }
      if (selectedId) {
        returnId = selectedId
        const index = ids().indexOf(selectedId)
        if (index >= 0) returnIndex = index
      }
      if (view !== previousView) returningToList = false
      if (view === 'settings') { pendingFocus.cancel(); return }
      if (mode === 'empty' && previousMode !== 'empty' && view === previousView) returningToList = true
      if (mode === 'empty' && returningToList) {
        // 导航／写入未结束时保留返回意图；忙碌状态变化会重试，下一轮渲染后再核对页面。
        void pendingFocus.after(() => undefined,
          () => !toValue(options.isBusy) && toValue(options.detailMode) === 'empty' && toValue(options.view) === view,
          () => { returningToList = false; focusWorkspaceList(ids(), returnId, returnIndex) })
      } else if (enteringDetail) {
        // 仅在进入详情时设置焦点，保存或其他写入结束后保留用户正在编辑的字段。
        returningToList = false
        void pendingFocus.after(() => undefined,
          () => !toValue(options.isBusy) && toValue(options.detailMode) !== 'empty' && toValue(options.selectedId) === selectedId && toValue(options.view) === view,
          () => {
            enteringDetail = false
            if (mode === 'create' && focusVisible(document.getElementById('todou-task-title'))) return
            focusExistingTaskDetail()
          })
      } else {
        pendingFocus.cancel()
      }
    })

  watch(ids, (current, previous) => {
    const original = document.activeElement
    const row = original?.closest<HTMLElement>('[data-task-id]')
    const activeId = row?.dataset.taskId
    if (!(original instanceof HTMLElement) || !activeId) return
    const view = toValue(options.view)
    const mode = toValue(options.detailMode)
    // Keep the existing deletion handoff to a task title, so pressing Space again cannot delete its neighbour.
    const deletedFromButton = original.matches('.delete-button') && !current.includes(activeId)
    if (view === 'tasks' && !deletedFromButton) {
      const host = row.closest<HTMLElement>('.task-motion-list')
      const index = Number(row.closest<HTMLElement>('[data-agenda-index]')?.dataset.agendaIndex ?? previous.indexOf(activeId))
      if (host && index >= 0 && (current.length !== previous.length || current.some((id, i) => id !== previous[i]))) {
        void nextTick(() => {
          if (toValue(options.view) === view && toValue(options.detailMode) === mode) restoreRowFocus(host, original, activeId, index)
        })
      }
      return
    }
    if (view === 'settings' || mode !== 'empty' || current.includes(activeId)) return
    const index = previous.indexOf(activeId)
    returnId = null
    returnIndex = Math.max(0, index)
    returningToList = true
    void pendingFocus.after(() => undefined,
      () => !toValue(options.isBusy) && toValue(options.detailMode) === 'empty' && toValue(options.view) !== 'settings',
      () => { returningToList = false; focusWorkspaceList(ids(), returnId, returnIndex) })
  })

  onBeforeUnmount(() => pendingFocus.cancel())
}
