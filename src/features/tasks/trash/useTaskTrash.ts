import type { Ref } from 'vue'
import type { Task } from '../taskModel'
import type { TaskStore } from '../../../shared/database/types'
import { notice } from '../../../shared/i18n'
import { useTaskDeleteUndo } from './useTaskDeleteUndo'

interface TrashOptions {
  store: Readonly<Ref<TaskStore | null>>
  getPurgeStore: () => TaskStore | null
  tasks: Readonly<Ref<Task[]>>
  isMutating: Readonly<Ref<boolean>>
  canChange: () => boolean
  withMutation: <T>(action: () => Promise<T>) => Promise<T>
  selection: {
    id: Readonly<Ref<string | null>>
    flush: () => Promise<boolean>
    clear: () => void
    open: (task: Task) => Promise<void>
  }
  refreshTasks: () => Promise<void>
  statusNotice: Ref<(() => string) | null>
  errorMessage: Ref<string>
  reportSaveError: (error: unknown) => void
}

export function useTaskTrash({
  store, getPurgeStore, tasks, isMutating, canChange, withMutation, selection,
  refreshTasks, statusNotice, errorMessage, reportSaveError,
}: TrashOptions) {
  const deleteUndo = useTaskDeleteUndo(statusNotice)

  async function removeTask(task: Task) {
    if (!store.value || !canChange()) return
    if (selection.id.value === task.id && !await selection.flush()) return
    await withMutation(async () => {
      try {
        await store.value!.deleteTask(task.id)
        const reselect = selection.id.value === task.id
        if (reselect) selection.clear()
        await refreshTasks()
        deleteUndo.offer(task, reselect)
      } catch (error) {
        reportSaveError(error)
      }
    })
  }

  async function undoRemove() {
    if (isMutating.value) return
    const undo = deleteUndo.take()
    if (!store.value || !undo) return
    try {
      await store.value.restoreTask(undo.taskId)
      await refreshTasks()
      const restored = tasks.value.find((task) => task.id === undo.taskId)
      if (restored && undo.reselect) void selection.open(restored)
      statusNotice.value = notice('[已撤销删除] {0}', restored?.title ?? '')
    } catch (error) {
      reportSaveError(error)
    }
  }

  async function restoreTask(task: Task) {
    if (!store.value || !canChange()) return
    await withMutation(async () => {
      try {
        await store.value!.restoreTask(task.id)
        await refreshTasks()
        statusNotice.value = notice('[已恢复]')
      } catch (error) {
        reportSaveError(error)
      }
    })
  }

  async function permanentlyDeleteTask(task: Task) {
    const purgeStore = getPurgeStore()
    if (!purgeStore || !canChange()) return
    await withMutation(async () => {
      try {
        await purgeStore.permanentlyDeleteTask(task.id)
        if (selection.id.value === task.id) selection.clear()
        await refreshTasks()
        errorMessage.value = ''
        statusNotice.value = notice('[已永久删除] {0}', task.title)
      } catch (error) {
        reportSaveError(error)
      }
    })
  }

  return { removeTask, undoRemove, restoreTask, permanentlyDeleteTask, undoAvailable: deleteUndo.available }
}
