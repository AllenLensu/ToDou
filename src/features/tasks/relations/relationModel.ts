

export type TaskRelationKind = 'related'

export interface TaskRelation {
  taskId: string
  relatedTaskId: string
  kind: TaskRelationKind
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}
