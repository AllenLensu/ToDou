import type { Task } from './taskModel'

/** Each parent cycle has one deterministic edge to report, even when peers visit tasks in a different order. */
export function visitParentCycles<T extends Pick<Task, 'id' | 'parentTaskId'>>(tasks: T[], visit: (edge: T) => void) {
  const remaining = new Map<string, T>()
  for (const task of tasks) if (task.parentTaskId != null) remaining.set(task.id, task)
  for (const first of remaining.values()) {
    const path = new Map<string, number>()
    let task: T | undefined = first
    while (task) {
      const start = path.get(task.id)
      if (start !== undefined) {
        const largest = [...path.keys()].slice(start).reduce((a, b) => a > b ? a : b)
        visit(remaining.get(largest)!)
        break
      }
      path.set(task.id, path.size)
      task = remaining.get(task.parentTaskId!)
    }
    for (const id of path.keys()) remaining.delete(id)
  }
}
