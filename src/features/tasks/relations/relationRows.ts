import type { SqlRow } from '../../../shared/database/types'
import { textValue } from '../../../shared/database/transform'
import type { TaskRelation, TaskRelationKind } from './relationModel'

export function relationFromRow(row: SqlRow, taskId = textValue(row.task_id) ?? ''): TaskRelation {
  const first = textValue(row.task_id) ?? ''
  return {
    taskId,
    relatedTaskId: first === taskId ? textValue(row.related_task_id) ?? '' : first,
    kind: (textValue(row.kind) ?? 'related') as TaskRelationKind,
    createdAt: textValue(row.created_at) ?? '',
    updatedAt: textValue(row.updated_at) ?? textValue(row.created_at) ?? '',
    deletedAt: textValue(row.deleted_at),
  }
}
