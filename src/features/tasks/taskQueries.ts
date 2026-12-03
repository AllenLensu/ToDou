import { t } from '../../shared/i18n'
import type { Database } from '@sqlite.org/sqlite-wasm'
import { rowsFor } from '../../shared/database/database'
import { listRows } from '../../shared/database/listRows'
import type { Task } from './taskModel'
import { taskFromRow } from './taskRows'

export function createTaskQueries(db: Database) {
  // 按任务主键读取其标签。JSON 数组保留 ID 中的分隔符和引号，空集合得到 []。
  const readTasks = (clause: string, bind?: Record<string, string>, cte = '', project = taskFromRow, read = rowsFor) =>
    read(db, `${cte} SELECT tasks.*, (
        SELECT json_group_array(tag_id ORDER BY tag_id)
        FROM task_tags WHERE task_id = tasks.id AND tag_id <> ''
      ) AS tag_ids FROM tasks ${clause}`, bind)
      .map(row => project(row, JSON.parse(String(row.tag_ids))))

  const getById = (id: string): Task => {
    const [task] = readTasks('WHERE id = $id', { '$id': id })
    if (!task) throw new Error(t('任务不存在'))
    return task
  }

  // 先按状态分组，再按更新时间倒序；父子展示顺序由领域层在可见任务集上另行整理。
  const order = `ORDER BY CASE status
    WHEN 'todo' THEN 0 WHEN 'in_progress' THEN 1 WHEN 'waiting' THEN 2
    WHEN 'paused' THEN 3 WHEN 'completed' THEN 4 WHEN 'cancelled' THEN 5
    END, updated_at DESC, id ASC`
  const listByDeleted = (deleted: boolean, project = taskFromRow) => readTasks(
    `WHERE deleted_at IS ${deleted ? 'NOT ' : ''}NULL ${order}`, undefined, '', project, project === taskFromRow ? listRows : rowsFor,
  )
  const activeIndex = (id: string) => Number(db.selectValue(`SELECT position FROM
    (SELECT id, row_number() OVER (${order}) - 1 AS position FROM tasks WHERE deleted_at IS NULL) WHERE id = ?`, [id]))

  const validateParent = (taskId: string | null, parentTaskId: string | null) => {
    if (!parentTaskId) return
    if (taskId && parentTaskId === taskId) throw new Error(t('任务不能成为自己的父任务'))
    // UNION 让旧数据里的环也能终止；保留缺失的祖先 ID，供完整性校验。
    const [chain] = rowsFor(db, `WITH RECURSIVE ancestors(id) AS (
      VALUES ($parent) UNION SELECT tasks.parent_task_id FROM tasks JOIN ancestors ON tasks.id = ancestors.id
      WHERE tasks.parent_task_id IS NOT NULL AND tasks.parent_task_id <> ''
    ) SELECT max(tasks.id = $task) AS includes_task, count(tasks.id) < count(*) AS missing,
        max(tasks.parent_task_id IS NULL OR tasks.parent_task_id = '') AS has_root
      FROM ancestors LEFT JOIN tasks ON tasks.id = ancestors.id`, { '$parent': parentTaskId, '$task': taskId || null })
    if (chain?.includes_task) throw new Error(t('父子任务层级不能形成循环'))
    if (chain?.missing) throw new Error(t('任务不存在'))
    if (!chain?.has_root) throw new Error(t('父子任务层级存在循环'))
  }

  return { readTasks, getById, listByDeleted, activeIndex, validateParent }
}
