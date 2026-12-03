import { t } from '../../shared/i18n'
import type { Task, TaskStatus } from './taskModel'

export const statuses: Array<{ value: TaskStatus; label: string }> = [
  { value: 'todo', get label() { return t('待办') } },
  { value: 'in_progress', get label() { return t('进行中') } },
  { value: 'waiting', get label() { return t('等待') } },
  { value: 'paused', get label() { return t('暂停') } },
  { value: 'completed', get label() { return t('已完成') } },
  { value: 'cancelled', get label() { return t('已取消') } },
]

export const priorities = [
  { value: 'none', get label() { return t('无优先级') } },
  { value: 'low', get label() { return t('低') } },
  { value: 'medium', get label() { return t('中') } },
  { value: 'high', get label() { return t('高') } },
] as const

export function statusLabel(status: TaskStatus): string {
  return statuses.find(item => item.value === status)?.label ?? status;
}

export function priorityLabel(priority: Task['priority']): string {
  return priorities.find(item => item.value === priority)?.label ?? priority;
}
