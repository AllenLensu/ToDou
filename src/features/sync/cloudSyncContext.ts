import { createInjection } from '../../shared/ui/injection'
import type { FieldChange } from './fieldMerge'
import type { DeviceSyncControls } from './useDeviceSync'
import type { SharedRestoreControls } from './useSharedRestore'

export interface CloudSyncContext {
  sync: DeviceSyncControls
  sharedRestore: SharedRestoreControls
  syncItemLabel: (change: FieldChange, batch?: boolean) => string
}

const cloud = createInjection<CloudSyncContext>('cloudSync')
export const provideCloudSync = cloud.provide
export const useOptionalCloudSync = cloud.optional
export const useCloudSync = () => cloud.required('useCloudSync requires a CloudSync provider')
