import type { Task } from '../taskModel'

export type HistoryTextField = 'title' | 'notes' | 'url'

export const isHistoryTextField = (field: string): field is HistoryTextField =>
  field === 'title' || field === 'notes' || field === 'url'

export type HistoryOperation = 'created' | 'updated' | 'deleted' | 'restored' | 'history_restored'

export type TaskSnapshot = Omit<Task, 'tagIds'> & { tagIds: string[] }

export interface TaskHistoryEntry {
  id: string
  taskId: string
  operation: HistoryOperation
  snapshot: TaskSnapshot | null
  createdAt: string
}
