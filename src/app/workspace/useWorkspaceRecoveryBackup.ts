import { onBeforeUnmount, onMounted, watch, type Ref } from 'vue'
import type { TaskStore } from '../../shared/database/types'
import type { BackupControls } from '../../features/recovery/useIndependentBackups'

export function useWorkspaceRecoveryBackup(
  store: Readonly<Ref<TaskStore | null>>,
  readyStore: Readonly<Ref<TaskStore | null>>,
  backups: Pick<BackupControls, 'prepareLocalRecovery' | 'updateLocalRecovery' | 'backupOnPageExit'>,
) {
  let pending: 'prepare' | 'update' | null = null
  let writing = false
  let exiting = false
  let disposed = false

  async function drain() {
    if (writing || disposed) return
    writing = true
    try {
      while (pending && readyStore.value && !disposed && (exiting || document.visibilityState !== 'hidden')) {
        const current = store.value
        const action = pending
        pending = null
        try {
          if (action === 'prepare') await backups.prepareLocalRecovery()
          else await backups.updateLocalRecovery()
        } catch {
          // Keep the verified copy and retry on the next change, foregrounding, or exit.
          if (!pending && current === store.value) { pending = action; break }
        }
      }
    } finally { writing = false }
  }

  function dataChanged() {
    pending = 'update'
    void drain()
  }

  watch(store, (current, _previous, onCleanup) => {
    pending = current ? 'prepare' : null
    if (!current) return
    onCleanup(current.onDataSaved(() => {
      if (current === store.value) dataChanged()
    }))
  }, { immediate: true, flush: 'sync' })
  watch(readyStore, current => {
    if (current) { pending ??= 'prepare'; void drain() }
  }, { immediate: true, flush: 'sync' })

  function pageHidden(event: PageTransitionEvent) {
    if (event.persisted || !readyStore.value || exiting) return
    exiting = true
    if (!backups.backupOnPageExit()) pending = 'update'
    void drain()
  }

  onMounted(() => {
    window.addEventListener('pagehide', pageHidden)
    document.addEventListener('visibilitychange', drain)
  })
  onBeforeUnmount(() => {
    disposed = true
    window.removeEventListener('pagehide', pageHidden)
    document.removeEventListener('visibilitychange', drain)
  })
  return { dataChanged }
}
