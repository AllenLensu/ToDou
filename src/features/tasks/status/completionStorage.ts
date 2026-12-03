import { t } from '../../../shared/i18n'
import type { createChecklistRecurrenceStorage } from '../../checklists/checklistRecurrenceStore'
import { checklistFromRow } from '../../checklists/checklistRows'
import { readRecurrence } from '../recurrence/recurrence'
import { rowsFor } from '../../../shared/database/database'
import type { createStoreHelpers } from '../../../shared/database/helpers'
import { PARENT_COMPLETION_STRATEGIES, type Task } from '../taskModel'
import { type TaskStore } from '../../../shared/database/types'
import { nowIso } from '../../../shared/database/transform'
import { strategyValue } from '../taskRows'

// UNION 避免历史数据中的环。先遍历子树，再用父任务索引查找下一层。
const subtree = `WITH RECURSIVE subtree(id) AS (
  SELECT $taskId UNION SELECT child.id FROM subtree CROSS JOIN tasks child
    ON child.parent_task_id = subtree.id WHERE child.deleted_at IS NULL
)`
const openChildren = "WHERE id IN subtree AND id <> $taskId AND status <> 'completed'"
const openChecklist = 'WHERE task_id IN subtree AND deleted_at IS NULL AND completed <> 1'

export function createCompletionStorage(
  helpers: Pick<ReturnType<typeof createStoreHelpers>, 'db' | 'readTasks' | 'recordHistory' | 'readSetting' | 'writeSetting'>,
  checklistRecurrence: ReturnType<typeof createChecklistRecurrenceStorage>,
) {
  const { db: storeDb, readTasks, recordHistory } = helpers
  const defaultStrategy = () => strategyValue(helpers.readSetting('default_completion_strategy'))
  const applyCompletionStrategy = (task: Task) => {
    if (task.deletedAt) return
    // null 表示继续继承：任务 → 全局；均未配置时只完成父任务，不写入隐式默认值。
    const strategy = task.completionStrategy ?? defaultStrategy()
    if (strategy === null || strategy === 'complete_parent_only') return
    const bind = { '$taskId': task.id }
    if (strategy === 'require_children') {
      const blocked = rowsFor(storeDb, `${subtree} SELECT 1 FROM tasks ${openChildren}
        UNION ALL SELECT 1 FROM checklist_items ${openChecklist} LIMIT 1`, bind)
      if (blocked.length) throw new Error(t('请先完成全部子任务和检查项，再完成父任务'))
      return
    }
    const recurring = rowsFor(storeDb, `${subtree} SELECT * FROM checklist_items
      WHERE task_id IN subtree AND recurrence_rule IS NOT NULL`, bind)
    checklistRecurrence.stopSeries(recurring.map(checklistFromRow))
    const changedAt = nowIso()
    for (const child of readTasks(openChildren, bind, subtree)) {
      // 批量完成也固定实际完成时间，避免之后编辑备注改变按完成日计算的下一期。
      const rule = readRecurrence(child.recurrenceRule)
      const recurrenceRule = rule ? JSON.stringify({ ...rule, completedAt: changedAt }) : child.recurrenceRule
      recordHistory(child, 'updated')
      storeDb.exec({ sql: "UPDATE tasks SET status = 'completed', recurrence_rule = $recurrenceRule, updated_at = $updatedAt WHERE id = $id",
        bind: { '$id': child.id, '$recurrenceRule': recurrenceRule, '$updatedAt': changedAt } })
    }
    storeDb.exec({ sql: `${subtree} UPDATE checklist_items SET completed = 1, updated_at = $updatedAt ${openChecklist}`,
      bind: { ...bind, '$updatedAt': changedAt } })
  }

  const methods: Pick<TaskStore, 'getDefaultCompletionStrategy' | 'setDefaultCompletionStrategy'> = {
    async getDefaultCompletionStrategy() { return defaultStrategy() },

    async setDefaultCompletionStrategy(strategy) {
      if (!PARENT_COMPLETION_STRATEGIES.includes(strategy)) throw new Error(t('未知父任务完成策略: {0}', strategy))
      helpers.writeSetting('default_completion_strategy', strategy)
    },
  }
  return { methods, applyCompletionStrategy }
}
