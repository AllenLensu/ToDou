import { projectSeriesDates, projectStoredSeriesDates } from '../../features/tasks/recurrence/projectSeriesDates'
// 聚合工作区与详情读取，事务及落盘由 TaskStore 负责。
import type { Category, Tag } from '../../features/tags/taxonomyModel'
import type { ParentCompletionStrategy, Task } from '../../features/tasks/taskModel'
import type { TaskHistoryEntry } from '../../features/tasks/history/historyModel'
import type { ChecklistItem } from '../../features/checklists/checklistModel'
import type { TaskOverview, TaskStore } from '../../shared/database/types'

export type WorkspaceSnapshot = TaskOverview & {
  categories: Category[]
  tags: Tag[]
  defaultCompletionStrategy: ParentCompletionStrategy | null
}

export type TaskExtras = {
  history: TaskHistoryEntry[]
  checklistItems: ChecklistItem[]
  relatedTaskIds: string[]
}

export async function loadWorkspace(store: TaskStore, previousTasks?: readonly Task[]): Promise<WorkspaceSnapshot> {
  // 刷新会补齐重复期次，生成后再读才能让新任务及其检查项出现在同一份快照中。
  await store.generateTaskOccurrences()
  const overview = await store.readTaskOverview(previousTasks)
  const categories = await store.listCategories()
  const tags = await store.listTags()
  const defaultCompletionStrategy = await store.getDefaultCompletionStrategy()
  const active = await projectStoredSeriesDates(store, overview.tasks, overview.allChecklistItems, overview.deletedTasks)
  return { tasks: active.tasks, allChecklistItems: active.checklistItems,
    deletedTasks: projectSeriesDates(overview.deletedTasks, [], overview.tasks).tasks, categories, tags, defaultCompletionStrategy }
}

export async function loadChecklistDates(store: TaskStore, taskId: string, tasks: Task[], deletedTasks: Task[]) {
  const items = await store.listChecklistItems(taskId)
  return (await projectStoredSeriesDates(store, tasks, items, deletedTasks)).checklistItems
}

export async function loadTaskExtras(store: TaskStore, taskId: string, tasks: Task[], deletedTasks: Task[]): Promise<TaskExtras> {
  const history = await store.listHistory(taskId)
  const checklistItems = await loadChecklistDates(store, taskId, tasks, deletedTasks)
  const relations = await store.listTaskRelations(taskId)
  return {
    history,
    checklistItems,
    relatedTaskIds: relations.map((relation) => relation.relatedTaskId),
  }
}
