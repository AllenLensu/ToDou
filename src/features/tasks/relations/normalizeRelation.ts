import { t } from '../../../shared/i18n'

// 关联是无向的：固定两端 ID 次序，使反向操作命中同一条关系；这里不检查任务是否存在。
export const relationPair = (taskId: string, relatedTaskId: string): [string, string] => {
  if (!taskId || !relatedTaskId || taskId === relatedTaskId) throw new Error(t('不能关联同一条任务'))
  return taskId < relatedTaskId ? [taskId, relatedTaskId] : [relatedTaskId, taskId]
}
