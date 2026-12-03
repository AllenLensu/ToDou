import { t } from '../../shared/i18n'

/** 导航栏顶层视图，仅为会话内界面状态，不持久化。 */
export type AppView = 'tasks' | 'trash' | 'settings'

export const appViews: Array<{ value: AppView; label: string }> = [
  { value: 'tasks', get label() { return t('TASKS') } },
  { value: 'trash', get label() { return t('TRASH') } },
  { value: 'settings', get label() { return t('SETTINGS') } },
]
