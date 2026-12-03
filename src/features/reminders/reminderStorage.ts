import type { createStoreHelpers } from '../../shared/database/helpers'
import { sameReminderTime } from './reminderReschedule'
import type { TaskStore } from '../../shared/database/types'
import type { ReminderSettings } from './reminderModel'
import { nowIso } from '../../shared/database/transform'
import { DEFAULT_REMINDER_SETTINGS, normalizeReminderSettings, normalizeReminderRuntimeState } from './reminderSettings'

export function createReminderStorage({ readSetting, writeSetting }: Pick<ReturnType<typeof createStoreHelpers>, 'readSetting' | 'writeSetting'>) {
  const readReminderRuntime = () => {
    const raw = readSetting('reminder_runtime')
    try { return raw ? normalizeReminderRuntimeState(JSON.parse(raw)) : {} } catch { return {} }
  }

  const writeReminderRuntime = (state: ReturnType<typeof readReminderRuntime>) => {
    const serialized = JSON.stringify(normalizeReminderRuntimeState(state))
    if (readSetting('reminder_runtime') !== serialized) writeSetting('reminder_runtime', serialized)
  }

  const clearChangedReminderCycle = (kind: 'task' | 'checklist', id: string, before: string | null, after: string | null) => {
    if (sameReminderTime(before, after)) return
    const state = readReminderRuntime()
    const key = `${kind}:${id}`
    if (!(key in state)) return
    delete state[key]
    writeReminderRuntime(state)
  }

  const methods: Pick<TaskStore,
  'getReminderSettings' | 'setReminderSettings' | 'getReminderRuntimeState' | 'setReminderRuntimeState'
> = {
    async getReminderSettings() {
      const raw = readSetting('reminder_settings')
      let settings = { ...DEFAULT_REMINDER_SETTINGS }
      if (raw) {
        try { settings = normalizeReminderSettings(JSON.parse(raw) as Partial<ReminderSettings>) } catch { /* retain local defaults */ }
      }
      const shared = readSetting('default_follow_up_minutes')
      if (shared && /^[1-9]\d*$/.test(shared) && Number(shared) >= 5 && Number(shared) <= 1440) settings.followUpMinutes = Number(shared)
      return settings
    },

    async setReminderSettings(settings) {
      const current = await this.getReminderSettings()
      const next = normalizeReminderSettings({ ...current, ...settings })
      const updatedAt = nowIso()
      writeSetting('reminder_settings', JSON.stringify(next), updatedAt)
      if (Object.hasOwn(settings, 'followUpMinutes')) writeSetting('default_follow_up_minutes', String(next.followUpMinutes), updatedAt)
      return next
    },

    async getReminderRuntimeState() {
      return readReminderRuntime()
    },

    async setReminderRuntimeState(state) {
      writeReminderRuntime(state)
    },
  }
  return { methods, clearChangedReminderCycle }
}
