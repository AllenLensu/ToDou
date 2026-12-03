import { t } from '../../shared/i18n'
import { decodeTemplate, instantiateTemplate } from './taskTemplate'
import { rowsFor } from '../../shared/database/database'
import type { createStoreHelpers } from '../../shared/database/helpers'
import type { TaskStore } from '../../shared/database/types'
import { nowIso } from '../../shared/database/transform'

export function createTemplateStorage(
  helpers: Pick<ReturnType<typeof createStoreHelpers>, 'db' | 'readSetting'>,
  store: () => Pick<TaskStore, 'createTask' | 'createChecklistItem'>,
): Pick<TaskStore,
  'listTemplates' | 'saveTemplate' | 'deleteTemplate' | 'applyTemplate'
> {
  const { db: storeDb } = helpers
  return {
    async listTemplates() {
      const rows = rowsFor(storeDb, "SELECT key, value FROM task_settings WHERE key GLOB 'task_template.*' ORDER BY updated_at DESC, key")
      return rows.flatMap(row => {
        try { return [decodeTemplate(String(row.value), String(row.key))] } catch { return [] }
      })
    },

    async saveTemplate(template) {
      storeDb.exec({ sql: 'INSERT INTO task_settings (key, value, updated_at) VALUES ($key,$value,$at)',
        bind: { '$key': 'task_template.' + template.id, '$value': JSON.stringify(template), '$at': nowIso() } })
    },

    async deleteTemplate(id) {
      storeDb.exec({ sql: 'DELETE FROM task_settings WHERE key = $key', bind: { '$key': 'task_template.' + id } })
    },

    async applyTemplate(id, day) {
      const key = 'task_template.' + id
      const value = helpers.readSetting(key)
      if (value === null) throw new Error(t('此模板已删除。'))
      const content = instantiateTemplate(decodeTemplate(value, key), day)
      // The outer store mutation commits the task, its history and all steps together.
      const task = await store().createTask(content.task)
      for (const step of content.steps) await store().createChecklistItem(task.id, step)
      return task
    },
  }
}
