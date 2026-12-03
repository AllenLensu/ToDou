import { t } from '../../shared/i18n'
import { toValue } from 'vue'
import { runReminderTimeChange } from './reminderReschedule'
import { savePreference, type PreferenceOptions } from '../settings/savePreference'

interface FollowUpPreferenceOptions extends PreferenceOptions {
  reminderLifecycle: { pause: () => Promise<void>; resume: () => Promise<void> }
}

export function useFollowUpPreference(options: FollowUpPreferenceOptions) {
  function updateDefaultFollowUpMinutes(minutes: number) {
    return savePreference(options, '[已保存全局追提醒间隔]', async () => {
      if (!Number.isInteger(minutes) || minutes < 5 || minutes > 1440) throw new Error(t('追提醒间隔须为 5–1440 分钟的整数'))
      await runReminderTimeChange(null, null, () => toValue(options.store)!.setReminderSettings({ followUpMinutes: minutes }), options.reminderLifecycle, true)
    })
  }

  return { updateDefaultFollowUpMinutes }
}
