import { t } from '../../shared/i18n'
import { toValue, type MaybeRefOrGetter, type Ref } from 'vue'
import type { Tag } from './taxonomyModel'
import type { TaskStore } from '../../shared/database/types'

interface TagsOptions {
  store: MaybeRefOrGetter<TaskStore | null>
  tags: Ref<Tag[]>
  flushDraft: () => Promise<boolean>
  onTagAddedToDraft: (tagId: string) => void
  onTagRemovedFromDraft: (tagId: string) => void
  onRefreshTasks: () => Promise<void>
  onError: (error: unknown) => void
}

export function useTags(options: TagsOptions) {
  function tagLabel(tagId: string) {
    return options.tags.value.find((tag) => tag.id === tagId)?.name ?? tagId
  }

  async function editTag(id: string, name: string | null) {
    const db = toValue(options.store)
    if (!db) throw new Error(t('请等待本机数据准备就绪。'))
    if (name !== null) await db.renameTag(id, name)
    else {
      if (!await options.flushDraft()) throw new Error(t('请先保存当前编辑。'))
      await db.deleteTag(id)
      options.onTagRemovedFromDraft(id)
    }
    await options.onRefreshTasks()
  }

  async function addTag(name: string) {
    const db = toValue(options.store)
    if (!db || !name.trim()) return false
    try {
      const tag = await db.createTag(name)
      options.tags.value = await db.listTags()
      options.onTagAddedToDraft(tag.id)
      return true
    } catch (error) {
      options.onError(error)
      return false
    }
  }

  return { tagLabel, editTag, addTag }
}
