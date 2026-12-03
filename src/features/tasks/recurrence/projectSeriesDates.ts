import type { TaskStore } from '../../../shared/database/types'
import type { ChecklistItem } from '../../checklists/checklistModel'
import { readChecklistRecurrence } from '../../checklists/checklistRecurrence'
import type { Task } from '../taskModel'
import { hasWallDate, readRecurrence, recurrenceDate } from './recurrence'

/** Resolve only historical wall times whose series records its zone. Storage and exports keep the original values. */
export function projectSeriesDates<C extends ChecklistItem>(
  tasks: Task[], checklistItems: C[], otherTasks: readonly Task[] = [], hiddenRoots: readonly ChecklistItem[] = [],
) {
  let owners: Map<string, Task> | undefined
  let checklistRoots: Map<string, ChecklistItem> | undefined
  const owner = (id: string) => (owners ??= new Map([...tasks, ...otherTasks].map(task => [task.id, task]))).get(id)
  const zoneFor = (task?: Task) => {
    if (!task) return undefined
    const root = task.recurrenceSeriesId && task.recurrenceSeriesId !== task.id ? owner(task.recurrenceSeriesId) : task
    return readRecurrence(root?.recurrenceRule)?.plan?.zone
  }
  const resolve = (value: string | null, zone: string) => {
    if (!hasWallDate(value)) return value
    try { return recurrenceDate(value, zone) }
    catch { return value } // Preserve historical values outside the four-digit UTC range.
  }
  // Normal rows retain their identity, including the store's incremental overview cache.
  const project = <T>(rows: T[], convert: (row: T) => T) => {
    let result = rows
    rows.forEach((row, index) => {
      const value = convert(row)
      if (value === row) return
      if (result === rows) result = rows.slice()
      result[index] = value
    })
    return result
  }
  return {
    get tasks() { return project(tasks, task => {
      if (![task.dueAt, task.remindAt, task.occurrenceAt].some(hasWallDate)) return task
      const zone = zoneFor(task)
      return zone ? { ...task, dueAt: resolve(task.dueAt, zone), remindAt: resolve(task.remindAt, zone),
        occurrenceAt: resolve(task.occurrenceAt, zone) } : task
    }) },
    checklistItems: project(checklistItems, item => {
      if (!hasWallDate(item.remindAt)) return item
      let zone: string | undefined
      if (item.recurrenceMode === 'follow_task') zone = zoneFor(owner(item.taskId))
      else {
        const metadata = readChecklistRecurrence(item.recurrenceRule)
        const root = metadata?.series === item.id ? item : metadata &&
          (checklistRoots ??= new Map([...checklistItems, ...hiddenRoots].map(check => [check.id, check]))).get(metadata.series)
        if (root && root.taskId === item.taskId) {
          const lineage = readChecklistRecurrence(root.recurrenceRule)
          zone = (lineage?.generation ?? 0) === (metadata?.generation ?? 0) ? lineage?.plan?.zone :
            lineage?.previous?.find(entry => entry.generation === (metadata?.generation ?? 0))?.plan.zone
        }
      }
      return zone ? { ...item, remindAt: resolve(item.remindAt, zone) } : item
    }),
  }
}

/** A soft-deleted series root can still own an active occurrence. Fetch only missing checklist roots, in one read. */
export async function projectStoredSeriesDates<C extends ChecklistItem>(
  store: TaskStore, tasks: Task[], checklistItems: C[], otherTasks: readonly Task[],
) {
  const missing = new Set<string>()
  for (const item of checklistItems) {
    if (item.recurrenceMode !== 'independent' || !hasWallDate(item.remindAt)) continue
    const series = readChecklistRecurrence(item.recurrenceRule)?.series
    if (series && series !== item.id) missing.add(series)
  }
  if (missing.size) for (const item of checklistItems) missing.delete(item.id)
  const roots = missing.size ? await store.listChecklistSeriesRoots([...missing]) : []
  return projectSeriesDates(tasks, checklistItems, otherTasks, roots)
}
