import type { ParentCompletionStrategy } from '../tasks/taskModel'

export interface Category {
  id: string
  name: string
  /** null 或缺少字段时继承全局追提醒间隔。 */
  followUpMinutes?: number | null
  /** null 继续继承全局完成策略。 */
  completionStrategy: ParentCompletionStrategy | null
  createdAt: string
  updatedAt: string
}

export interface Tag {
  id: string
  name: string
  createdAt: string
  updatedAt: string
}
