import { sameSnapshotValue } from './snapshotRules'
import { compareRowTime } from './rowTime'
// 遗留的 P4 整行同步实验；当前设备共享清单使用 sync/fieldMerge.ts 的字段级合并。
import type { Task } from '../tasks/taskModel'
import type { TaskRelation } from '../tasks/relations/relationModel'
import type { SyncSnapshot } from './syncSnapshot'
export type { SyncSnapshot } from './syncSnapshot'

export type SyncEntityType =
  | 'task'
  | 'checklist_item'
  | 'task_relation'
  | 'category'
  | 'tag'
  | 'history'
  | 'setting'

export interface SyncMergeConflict {
  entityType: SyncEntityType
  id: string
  localUpdatedAt: string | null
  incomingUpdatedAt: string | null
  reason: 'equal_timestamp_different_content' | 'same_history_id_different_content'
}

export interface SyncMergeResult {
  snapshot: SyncSnapshot
  applied: number
  skipped: number
  conflicts: SyncMergeConflict[]
}

const normalizeTask = (task: Task): Task => ({ ...task, tagIds: [...new Set(task.tagIds)].sort() })

const normalizeRelation = (relation: TaskRelation): TaskRelation => {
  const [taskId, relatedTaskId] = [relation.taskId, relation.relatedTaskId].sort()
  return { ...relation, taskId, relatedTaskId }
}

const cloneItem = <T>(item: T): T => {
  if (item instanceof Uint8Array) return new Uint8Array(item) as T
  if (Array.isArray(item)) return item.map((entry) => cloneItem(entry)) as T
  if (item && typeof item === 'object') {
    const copy: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(item)) {
      if (key !== '__proto__') copy[key] = cloneItem(value)
    }
    return copy as T
  }
  return item
}

const byId = (item: { id: string }) => item.id
const updatedAt = (item: { updatedAt: string }) => item.updatedAt

/**
 * 按行合并设备快照，不整体替换数据库。
 * 可变行按 updatedAt 取较新版本，删除标记同样参与比较；
 * 同刻不同内容暂留本地行，并返回冲突信息供调用方处理。
 */
export const mergeSyncSnapshots = (local: SyncSnapshot, incoming: SyncSnapshot): SyncMergeResult => {
  const result: Omit<SyncMergeResult, 'snapshot'> = { applied: 0, skipped: 0, conflicts: [] }

  function merge<T>(
    entityType: SyncEntityType, localRows: T[], incomingRows: T[],
    keyFor: (row: T) => string, timestamp: (row: T) => string, normalize = (row: T) => row,
  ): T[] {
    const copy = (row: T) => cloneItem(normalize(row))
    const merged = localRows.map(copy)
    const positions = new Map(merged.map((row, index) => [keyFor(row), index]))

    for (const raw of incomingRows) {
      const row = copy(raw)
      const id = keyFor(row)
      const index = positions.get(id)
      if (index === undefined) {
        positions.set(id, merged.length)
        merged.push(row)
        result.applied++
        continue
      }

      const current = merged[index]!
      if (sameSnapshotValue(current, row, true)) {
        result.skipped++
        continue
      }
      const localUpdatedAt = timestamp(current)
      const incomingUpdatedAt = timestamp(row)
      if (entityType !== 'history') {
        const order = compareRowTime(incomingUpdatedAt, localUpdatedAt)
        if (order > 0) {
          merged[index] = row
          result.applied++
          continue
        }
        if (order < 0) {
          result.skipped++
          continue
        }
      }
      // 历史只追加；同一 ID 下内容不同，即使时间戳不同也要保留冲突。
      result.conflicts.push({
        entityType, id, localUpdatedAt, incomingUpdatedAt,
        reason: entityType === 'history' ? 'same_history_id_different_content' : 'equal_timestamp_different_content',
      })
      result.skipped++
    }
    return merged
  }

  const snapshot: SyncSnapshot = {
    tasks: merge('task', local.tasks, incoming.tasks, byId, updatedAt, normalizeTask),
    checklistItems: merge('checklist_item', local.checklistItems, incoming.checklistItems, byId, updatedAt),
    relations: merge('task_relation', local.relations, incoming.relations,
      row => `${row.taskId}\u0000${row.relatedTaskId}`, updatedAt, normalizeRelation),
    categories: merge('category', local.categories, incoming.categories, byId, updatedAt),
    tags: merge('tag', local.tags, incoming.tags, byId, updatedAt),
    history: merge('history', local.history, incoming.history, byId, row => row.createdAt),
    settings: merge('setting', local.settings, incoming.settings, row => row.key, updatedAt),
  }
  return { snapshot, ...result }
}
