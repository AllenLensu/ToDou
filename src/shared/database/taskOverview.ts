import type { createStoreHelpers } from './helpers'
import type { TaskOverview } from './types'
import type { SyncSnapshot } from '../../features/sync/syncSnapshot'
import type { ChecklistRow } from '../../features/checklists/checklistDraft'
import type { Task } from '../../features/tasks/taskModel'

/** 通过同一连接的事务前后像判断哪些行仍可复用，普通列表和同步导出始终独立读取。 */
export function createTaskOverview({ db, getById, activeIndex, listByDeleted, listActiveChecklist }: ReturnType<typeof createStoreHelpers>) {
  let last: TaskOverview | undefined
  let changedId: string | undefined
  let changes = 0n
  let dataVersion = 0
  const children = new Map<string, ChecklistRow[]>()

  function committed(start: bigint, end: bigint, images?: { before: SyncSnapshot; after: SyncSnapshot }) {
    if (!last) return
    if (start !== changes || !images || images.before.checklistItems.length || images.after.checklistItems.length) {
      last = undefined
    } else if (images.before.tasks.length || images.after.tasks.length) {
      const old = images.before.tasks, next = images.after.tasks
      const task = next[0]
      if (old.length === 1 && next.length === 1 && task && old[0]?.id === task.id &&
          old[0].deletedAt === null && task.deletedAt === null && (changedId === undefined || changedId === task.id)) {
        changedId = task.id
      } else last = undefined
    }
    changes = end
  }

  function read(previousTasks?: readonly Task[]): TaskOverview {
    const count = db.changes(true, true)
    const version = Number(db.selectValue('PRAGMA data_version'))
    let tasks: Task[], deletedTasks: Task[]
    if (last && last.tasks === previousTasks && count === changes && version === dataVersion) {
      if (changedId === undefined) return last
      const task = getById(changedId)
      tasks = last.tasks.slice()
      tasks.splice(tasks.findIndex(row => row.id === task.id), 1)
      tasks.splice(activeIndex(task.id), 0, task)
      deletedTasks = last.deletedTasks
      const group = children.get(task.id)
      if (group?.length && (group[0]!.taskTitle !== task.title || group[0]!.parentStatus !== task.status)) {
        children.set(task.id, group.map(item => ({ ...item, taskTitle: task.title, parentStatus: task.status })))
      }
    } else {
      tasks = listByDeleted(false)
      deletedTasks = listByDeleted(true)
      const owners = new Map(tasks.map(task => [task.id, task]))
      children.clear()
      for (const item of listActiveChecklist()) {
        const owner = owners.get(item.taskId)
        if (!owner) continue
        const group = children.get(owner.id) ?? []
        group.push({ ...item, taskTitle: owner.title, parentStatus: owner.status })
        children.set(owner.id, group)
      }
    }
    changes = count
    dataVersion = version
    changedId = undefined
    last = { tasks, deletedTasks, allChecklistItems: tasks.flatMap(task => children.get(task.id) ?? []) }
    return last
  }
  return { read, committed }
}
