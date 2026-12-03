import { t } from '../../../shared/i18n'
import type { TaskHistoryEntry } from './historyModel'

export function historyLabel(operation: TaskHistoryEntry['operation']): string {
  return {
    created: t('创建'),
    updated: t('修改前快照'),
    deleted: t('移入回收站'),
    restored: t('从回收站恢复'),
    history_restored: t('恢复历史版本'),
  }[operation]
}
