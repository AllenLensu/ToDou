import { t } from '../../shared/i18n'
import { rowsFor } from '../../shared/database/database'
import type { createStoreHelpers } from '../../shared/database/helpers'
import { tagVisibilityKey } from '../sync/tagVisibility'
import { PARENT_COMPLETION_STRATEGIES } from '../tasks/taskModel'
import { type Category, type Tag } from './taxonomyModel'
import { type TaskStore } from '../../shared/database/types'
import { nowIso, newId, textValue } from '../../shared/database/transform'
import { followUpMinutesValue } from '../reminders/reminderSettings'

export function createTaxonomyStorage(
  helpers: Pick<ReturnType<typeof createStoreHelpers>, 'db' | 'listTags' | 'listCategories' | 'writeSetting'>,
): Pick<TaskStore,
  'listCategories' | 'createCategory' | 'updateCategory' | 'listTags' | 'createTag' | 'renameTag' | 'deleteTag'
> {
  const { db: storeDb, listTags, listCategories } = helpers
  return {
    async listCategories() { return listCategories() },

    async createCategory(name, completionStrategy = null, followUpMinutes = null) {
      const normalized = name.trim()
      if (!normalized) throw new Error(t('分类名称不能为空'))
      if (completionStrategy !== null && !PARENT_COMPLETION_STRATEGIES.includes(completionStrategy)) {
        throw new Error(t('未知父任务完成策略: {0}', completionStrategy))
      }
      if (followUpMinutes !== null && followUpMinutesValue(followUpMinutes) === null) throw new Error(t('追提醒间隔须为 5 至 1440 的整数'))
      const existing = rowsFor(storeDb, 'SELECT id FROM categories WHERE name = $name', { '$name': normalized })[0]
      if (existing) return listCategories().find((item) => item.id === textValue(existing.id)) as Category
      const timestamp = nowIso()
      const category: Category = { id: newId(), name: normalized, completionStrategy, followUpMinutes, createdAt: timestamp, updatedAt: timestamp }
      storeDb.exec({
        sql: 'INSERT INTO categories (id, name, completion_strategy, follow_up_minutes, created_at, updated_at) VALUES ($id, $name, $completionStrategy, $followUpMinutes, $createdAt, $updatedAt)',
        bind: { '$id': category.id, '$name': category.name, '$completionStrategy': completionStrategy, '$followUpMinutes': followUpMinutes, '$createdAt': timestamp, '$updatedAt': timestamp },
      })
      return category
    },

    async updateCategory(id, input) {
      const current = listCategories().find((item) => item.id === id)
      if (!current) throw new Error(t('分类不存在'))
      const name = 'name' in input ? input.name?.trim() ?? '' : current.name
      if (!name) throw new Error(t('分类名称不能为空'))
      if (rowsFor(storeDb, 'SELECT id FROM categories WHERE name=$name AND id<>$id', { '$name': name, '$id': id })[0]) throw new Error(t('已有同名分类'))
      const completionStrategy = 'completionStrategy' in input ? input.completionStrategy ?? null : current.completionStrategy
      if (completionStrategy !== null && !PARENT_COMPLETION_STRATEGIES.includes(completionStrategy)) {
        throw new Error(t('未知父任务完成策略: {0}', completionStrategy))
      }
      const followUpMinutes = 'followUpMinutes' in input ? input.followUpMinutes ?? null : current.followUpMinutes ?? null
      if (followUpMinutes !== null && followUpMinutesValue(followUpMinutes) === null) throw new Error(t('追提醒间隔须为 5 至 1440 的整数'))
      const updatedAt = nowIso()
      storeDb.exec({
        sql: 'UPDATE categories SET name = $name, completion_strategy = $completionStrategy, follow_up_minutes = $followUpMinutes, updated_at = $updatedAt WHERE id = $id',
        bind: { '$id': id, '$name': name, '$completionStrategy': completionStrategy, '$followUpMinutes': followUpMinutes, '$updatedAt': updatedAt },
      })
      return { ...current, name, completionStrategy, followUpMinutes, updatedAt }
    },

    async listTags() { return listTags() },

    async createTag(name) {
      const normalized = name.trim()
      if (!normalized) throw new Error(t('标签名称不能为空'))
      const existing = rowsFor(storeDb, 'SELECT id FROM tags WHERE name = $name', { '$name': normalized })[0]
      if (existing) {
        const id = String(existing.id)
        storeDb.exec({ sql: "UPDATE task_settings SET value='active', updated_at=$at WHERE key=$key AND value='deleted'",
          bind: { '$key': tagVisibilityKey(id), '$at': nowIso() } })
        return listTags().find(item => item.id === id) as Tag
      }
      const timestamp = nowIso()
      const tag: Tag = { id: newId(), name: normalized, createdAt: timestamp, updatedAt: timestamp }
      storeDb.exec({
        sql: 'INSERT INTO tags (id, name, created_at, updated_at) VALUES ($id, $name, $createdAt, $updatedAt)',
        bind: { '$id': tag.id, '$name': tag.name, '$createdAt': timestamp, '$updatedAt': timestamp },
      })
      return tag
    },

    async renameTag(id, requested) {
      const name = requested.trim()
      if (!name) throw new Error(t('标签名称不能为空'))
      const current = listTags().find(tag => tag.id === id)
      if (!current) throw new Error(t('标签不存在'))
      // 修剪后名称未变就不是修改。重写 updated_at 会让这次空保存压过另一台设备更早的真实改名。
      if (current.name === name) return current
      if (rowsFor(storeDb, 'SELECT id FROM tags WHERE name=$name AND id<>$id', { '$name': name, '$id': id })[0]) throw new Error(t('已有同名标签'))
      const updatedAt = nowIso()
      storeDb.exec({ sql: 'UPDATE tags SET name=$name, updated_at=$at WHERE id=$id',
        bind: { '$name': name, '$at': updatedAt, '$id': id } })
      return { ...current, name, updatedAt }
    },

    async deleteTag(id) {
      if (!listTags().some(tag => tag.id === id)) return
      const updatedAt = nowIso()
      helpers.writeSetting(tagVisibilityKey(id), 'deleted', updatedAt)
      storeDb.exec({ sql: 'UPDATE tasks SET updated_at=$at WHERE id IN (SELECT task_id FROM task_tags WHERE tag_id=$id)',
        bind: { '$id': id, '$at': updatedAt } })
      storeDb.exec({ sql: 'DELETE FROM task_tags WHERE tag_id=$id', bind: { '$id': id } })
    },
  }
}
