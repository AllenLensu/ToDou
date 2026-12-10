import { localCalendarDate, toLocalDateTime } from '../../../shared/time/localDateTime'
import { t } from '../../../shared/i18n'
import type { ChecklistItem } from '../../checklists/checklistModel'
import type { ReminderRuntimeStateMap } from '../../reminders/reminderModel'
import type { Task } from '../taskModel'

/**
 * TODAY 包含截至今天的计划、当天到期／提醒和此前逾期的未结束任务，
 * UPCOMING 包含后续七天内到期／提醒的未结束任务，DONE 包含完成或取消。
 * 日期窗口以本地日历日的零点为界；调用方先排除回收站，本模块不检查 deletedAt。
 */
export type TaskListFilter = 'all' | 'today' | 'upcoming' | 'done'

export type TaskFilterConditions = {
  status: Task['status'] | ''
  priority: Task['priority'] | ''
  tagIds: string[]
}

export function emptyConditions(): TaskFilterConditions {
  return { status: '', priority: '', tagIds: [] }
}

export function matchesConditions(task: Task, conditions: TaskFilterConditions) {
  return (!conditions.status || task.status === conditions.status)
    && (!conditions.priority || task.priority === conditions.priority)
    && conditions.tagIds.every(id => task.tagIds.includes(id))
}

export const taskListFilters: Array<{ value: TaskListFilter; label: string }> = [
  { value: 'all', get label() { return t('ALL') } },
  { value: 'today', get label() { return t('TODAY') } },
  { value: 'upcoming', get label() { return t('UPCOMING') } },
  { value: 'done', get label() { return t('DONE') } },
]


export function isClosed(task: Pick<Task, 'status'>) {
  return task.status === 'completed' || task.status === 'cancelled'
}

export function startOfLocalDay(now: Date, offset = 0) {
  return localCalendarDate(now.getFullYear(), now.getMonth(), now.getDate() + offset)
}

function timeOf(value: string | null) {
  return value ? Date.parse(value) : NaN
}

/** 逾期只依据未结束任务的截止时间，不把已过去的提醒时间算作逾期。 */
export function isOverdue(task: Pick<Task, 'status' | 'dueAt'>, now = new Date()) {
  return !isClosed(task) && timeOf(task.dueAt) < now.getTime()
}

export function snoozedTime(runtime: ReminderRuntimeStateMap, kind: 'task' | 'checklist', id: string) {
  const state = runtime[kind + ':' + id]
  const time = state?.snoozedUntil
  return time && Number.isFinite(time) && time > (state?.lastNotifiedAt ?? 0) ? time : null
}

export function scheduleWindow(filter: 'today' | 'upcoming', now: Date, runtime: ReminderRuntimeStateMap) {
  const today = filter === 'today'
  const localDay = today ? toLocalDateTime(now.toISOString()).slice(0, 10) : ''
  const from = +startOfLocalDay(now, today ? 0 : 1)
  const to = +startOfLocalDay(now, today ? 1 : 8)
  function reminder(kind: 'task' | 'checklist', item: Pick<Task, 'id' | 'remindAt'>) {
    if (!item.remindAt) return null
    const time = snoozedTime(runtime, kind, item.id) ?? timeOf(item.remindAt)
    return time >= from && time < to ? time : null
  }
  function taskTime(task: Task) {
    const due = timeOf(task.dueAt)
    const remind = reminder('task', task)
    return due < to && (today || due >= from) ? Math.min(due, remind ?? Infinity) : remind
  }
  function includesPlan(task: Task) {
    return Boolean(task.planDay && task.planDay <= localDay)
  }
  function timing(task: Task) {
    const time = taskTime(task)
    if (time === null && !includesPlan(task)) return null
    return {
      time: time ?? from,
      overdue: today && isOverdue(task, now),
      previousPlan: Boolean(task.planDay && task.planDay < localDay),
      dateOnly: time === null ? task.planDay : null,
    }
  }
  return { to, taskTime, includesPlan, timing, reminder }
}

export function scheduledTime(task: Task, filter: 'today' | 'upcoming', now: Date, runtime: ReminderRuntimeStateMap) {
  return scheduleWindow(filter, now, runtime).taskTime(task)
}

export function taskCounts(tasks: Task[], now: Date, runtime: ReminderRuntimeStateMap) {
  const counts = { open: 0, overdue: 0, today: 0 }
  const window = scheduleWindow('today', now, runtime)
  for (const task of tasks) {
    if (task.deletedAt || isClosed(task)) continue
    counts.open++
    const due = timeOf(task.dueAt)
    if (due < now.getTime()) counts.overdue++
    if (due < window.to || window.includesPlan(task) || window.reminder('task', task) !== null) counts.today++
  }
  return counts
}

export function matchesFilter(task: Task, filter: TaskListFilter, now = new Date(), runtime: ReminderRuntimeStateMap = {}) {
  if (filter === 'all') return true
  if (filter === 'done') return isClosed(task)
  if (isClosed(task)) return false
  const window = scheduleWindow(filter, now, runtime)
  return window.includesPlan(task) || window.taskTime(task) !== null
}

export function filterTasks(tasks: Task[], filter: TaskListFilter, now = new Date(), runtime: ReminderRuntimeStateMap = {}) {
  if (filter === 'all') return tasks.slice()
  if (filter === 'done') return tasks.filter(isClosed)
  const window = scheduleWindow(filter, now, runtime)
  return tasks.filter(task => !isClosed(task) && (window.includesPlan(task) || window.taskTime(task) !== null))
}

/** 日常视图按检查项自己的提醒筛选；ALL 保持既有的完整检查项总览。 */
export function filterChecklistItems<T extends ChecklistItem>(items: T[], tasks: Task[], filter: TaskListFilter, now = new Date(), runtime: ReminderRuntimeStateMap = {}): T[] {
  if (filter === 'all') return items
  if (filter === 'done') return []
  const owners = new Map<string, Task>()
  for (const task of tasks) owners.set(task.id, task)
  const window = scheduleWindow(filter, now, runtime)
  return items.filter(item => {
    const owner = owners.get(item.taskId)
    return !item.deletedAt && !item.completed && owner && !owner.deletedAt
      && window.reminder('checklist', item) !== null
  })
}
