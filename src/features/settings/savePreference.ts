import { toValue, type MaybeRefOrGetter } from 'vue'
import type { TaskStore } from '../../shared/database/types'
import { notice } from '../../shared/i18n'

export interface PreferenceOptions {
  store: MaybeRefOrGetter<TaskStore | null>
  onNotice: (message: () => string) => void
  onError: (error: unknown) => void
}

export async function savePreference(options: PreferenceOptions, message: string, write: (db: TaskStore) => Promise<unknown>) {
  const db = toValue(options.store)
  if (!db) return
  try {
    await write(db)
    options.onNotice(notice(message))
  } catch (error) {
    options.onError(error)
  }
}
