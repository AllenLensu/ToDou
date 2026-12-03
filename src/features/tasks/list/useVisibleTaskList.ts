import { computed, type Ref } from 'vue'
import type { Task } from '../taskModel'
import type { ReminderRuntimeStateMap } from '../../reminders/reminderModel'
import type { ChecklistRow } from '../../checklists/checklistDraft'
import { filterChecklistItems, filterTasks, isClosed, isOverdue, scheduleWindow, taskCounts, type TaskListFilter } from '../filters/taskFilters'
import { orderByHierarchy } from './taskHierarchy'

interface ListOptions {
  tasks: Readonly<Ref<Task[]>>
  deletedTasks: Readonly<Ref<Task[]>>
  allChecklistItems: Readonly<Ref<ChecklistRow[]>>
  showTrash: Readonly<Ref<boolean>>
  listFilter: Readonly<Ref<TaskListFilter>>
  now: Readonly<Ref<Date>>
  reminderRuntime: Readonly<Ref<ReminderRuntimeStateMap>>
  searchActive: Readonly<Ref<boolean>>
  searchIds: Readonly<Ref<ReadonlySet<string>>>
  presetActive: Readonly<Ref<boolean>>
  presetOwnerIds: Readonly<Ref<ReadonlySet<string> | null>>
}

export function useVisibleTaskList({
  tasks, deletedTasks, allChecklistItems, showTrash, listFilter, now,
  reminderRuntime, searchActive, searchIds, presetActive, presetOwnerIds,
}: ListOptions) {
  const visibleTasks = computed(() => {
    if (showTrash.value) return deletedTasks.value
    const filter = listFilter.value
    const scoped = filter === 'all' ? tasks.value.slice() : filter === 'done' ? tasks.value.filter(isClosed)
      : filterTasks(tasks.value, filter, now.value, reminderRuntime.value)
    const owners = presetOwnerIds.value
    return owners ? scoped.filter(task => owners.has(task.id)) : scoped
  })
  const orderedEntries = computed(() => orderByHierarchy(showTrash.value ? deletedTasks.value : tasks.value))
  const visibleEntries = computed(() => {
    if (showTrash.value) return orderedEntries.value
    const filter = listFilter.value
    if (!searchActive.value && (filter === 'today' || filter === 'upcoming')) {
      const clock = now.value
      const window = scheduleWindow(filter, clock, reminderRuntime.value)
      const owners = presetOwnerIds.value
      const entries = []
      for (const task of tasks.value) {
        if (isClosed(task) || (owners && !owners.has(task.id))) continue
        const time = window.taskTime(task)
        if (time !== null) entries.push({ task, depth: 0, time, overdue: filter === 'today' && isOverdue(task, clock) })
      }
      return entries.sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.time - b.time || a.task.id.localeCompare(b.task.id))
    }
    if (filter === 'all' && !presetOwnerIds.value) {
      return searchActive.value ? orderedEntries.value.filter(({ task }) => searchIds.value.has(task.id)) : orderedEntries.value
    }
    if (!searchActive.value && !presetOwnerIds.value) return orderByHierarchy(visibleTasks.value)
    const scope = new Set(visibleTasks.value.map((task) => task.id))
    return orderedEntries.value.filter(({ task }) => scope.has(task.id) && (!searchActive.value || searchIds.value.has(task.id)))
  })
  const visibleChecklistItems = computed(() => {
    if (showTrash.value || (searchActive.value && !presetActive.value)) return []
    const filter = listFilter.value
    if (filter === 'done') return []
    const scoped = filter === 'all' ? allChecklistItems.value
      : filterChecklistItems(allChecklistItems.value, tasks.value, filter, now.value, reminderRuntime.value)
    const owners = presetOwnerIds.value
    if (!owners && !searchActive.value) return scoped
    return scoped.filter(item => (!owners || owners.has(item.taskId)) && (!searchActive.value || searchIds.value.has(item.taskId)))
  })
  const headerCounts = computed(() => taskCounts(tasks.value, now.value, reminderRuntime.value))

  return { visibleTasks, visibleEntries, visibleChecklistItems, headerCounts }
}
