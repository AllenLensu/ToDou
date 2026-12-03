import type { Ref } from 'vue'
import { notice, t } from '../../shared/i18n'

export async function requestNotificationPermission(
  request: () => Promise<NotificationPermission | 'unsupported'>,
  statusNotice: Ref<(() => string) | null>,
  errorMessage: Ref<string>,
) {
  try {
    const permission = await request()
    if (permission === 'granted') { statusNotice.value = notice('[已开启系统提醒]'); errorMessage.value = '' }
    else if (permission === 'denied') errorMessage.value = t('浏览器已拒绝通知权限，请在站点设置中重新开启')
    else if (permission === 'unsupported') errorMessage.value = t('当前环境不支持系统通知')
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error)
  }
}
