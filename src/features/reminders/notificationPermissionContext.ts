import { readonly, type Ref } from 'vue'
import { createInjection } from '../../shared/ui/injection'

export interface NotificationPermissionContext {
  permission: Readonly<Ref<NotificationPermission | 'unsupported'>>
  requestPermission: () => void | Promise<void>
}

const notification = createInjection<NotificationPermissionContext>('notificationPermission')
export const useOptionalNotificationPermission = notification.optional

export function provideNotificationPermission(
  permission: Readonly<Ref<NotificationPermission | 'unsupported'>>,
  requestPermission: () => void | Promise<void>,
): NotificationPermissionContext {
  return notification.provide({ permission: readonly(permission), requestPermission })
}
