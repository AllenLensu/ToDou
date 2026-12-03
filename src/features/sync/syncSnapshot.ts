import type { Task } from '../tasks/taskModel'
import type { ChecklistItem } from '../checklists/checklistModel'
import type { TaskRelation } from '../tasks/relations/relationModel'
import type { Category, Tag } from '../tags/taxonomyModel'
import type { TaskSetting } from '../../shared/database/types'
import type { TaskHistoryEntry } from '../tasks/history/historyModel'

/** 遗留整行合并及当前字段投影共用的存储无关业务快照，不含本机同步元数据。 */
export interface SyncSnapshot {
  tasks: Task[]
  checklistItems: ChecklistItem[]
  relations: TaskRelation[]
  categories: Category[]
  tags: Tag[]
  history: TaskHistoryEntry[]
  settings: TaskSetting[]
}
