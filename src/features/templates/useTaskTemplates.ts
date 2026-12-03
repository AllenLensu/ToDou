import { notice } from '../../shared/i18n'
import { toValue, type MaybeRefOrGetter, type Ref } from 'vue'
import { captureTemplate, type TaskTemplate } from './taskTemplate'
import type { Task } from '../tasks/taskModel'
import type { TaskStore } from '../../shared/database/types'

interface TaskTemplatesOptions {
  store: MaybeRefOrGetter<TaskStore | null>
  selectedId: MaybeRefOrGetter<string | null>
  tasks: MaybeRefOrGetter<readonly Task[]>
  templates: Ref<TaskTemplate[]>
  canMutate: () => boolean
  withMutation: <T>(action: () => Promise<T>) => Promise<T>
  flushDraft: () => Promise<boolean>
  onRefreshTasks: () => Promise<void>
  onNotice: (message: () => string) => void
  onError: (error: unknown) => void
}

export function useTaskTemplates(options: TaskTemplatesOptions) {
  async function saveTemplate(day: string) {
    const db = toValue(options.store)
    const id = toValue(options.selectedId)
    if (!db || !id || !options.canMutate()) return
    await options.withMutation(async () => {
      try {
        if (!await options.flushDraft() || id !== toValue(options.selectedId)) return
        const source = toValue(options.tasks).find(task => task.id === id)
        if (!source) return
        await db.saveTemplate(captureTemplate(source, await db.listChecklistItems(id), day))
        options.templates.value = await db.listTemplates()
        options.onNotice(notice('[已保存本机模板] {0}', source.title))
      } catch (error) {
        options.onError(error)
      }
    })
  }

  async function applyTemplate(id: string, day: string) {
    const db = toValue(options.store)
    if (!db || !options.canMutate()) return
    await options.withMutation(async () => {
      try {
        const task = await db.applyTemplate(id, day)
        await options.onRefreshTasks()
        options.onNotice(notice('[已从模板创建] {0}', task.title))
      } catch (error) {
        options.onError(error)
      }
    })
  }

  async function deleteTemplate(id: string) {
    const db = toValue(options.store)
    if (!db || !options.canMutate()) return
    await options.withMutation(async () => {
      try {
        await db.deleteTemplate(id)
        options.templates.value = await db.listTemplates()
        options.onNotice(notice('[已删除本机模板]'))
      } catch (error) {
        options.onError(error)
      }
    })
  }

  return { saveTemplate, applyTemplate, deleteTemplate }
}
