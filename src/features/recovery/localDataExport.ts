import type { SyncSnapshot } from '../sync/syncSnapshot'

export interface LocalDataExport {
  format: 'todou-local'
  version: 1
  schemaVersion: number
  exportedAt: string
  snapshot: SyncSnapshot
}
