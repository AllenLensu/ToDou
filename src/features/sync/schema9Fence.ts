import { insufficientSpace, invalidCheckpoint, putVerified } from './checkpointFiles'
import type { FieldChange } from './fieldMerge'
import type { RemoteFiles } from './providers/files'
import { isRow } from './snapshotRules'

export const schema9ChangeFence = 'todou-changes-v3-schema9.json'
export const schema9RestoreFence = 'todou-restore-v3-schema9.json'
const fences = [schema9RestoreFence, schema9ChangeFence]
const body = '{"schemaVersion":9}'

export function requiresSchema9({ collection, field, value }: FieldChange) {
  return (collection === 'tasks' && field === 'planDay') ||
    (collection === 'history' && field === 'entry' && isRow(value) && isRow(value.snapshot) && Object.hasOwn(value.snapshot, 'planDay'))
}

/** Even changes in a bound restore generation must stop v8 at its root directory check. */
export async function ensureSchema9Fences(files: RemoteFiles, publicationSlots: number) {
  const root = files.rootFiles ?? files
  const list = () => root.freshList?.() ?? root.list()
  const names = new Set(await list())
  const missing = fences.filter(name => !names.has(name))
  if ((root.remainingSlots?.() ?? Infinity) < missing.length + publicationSlots) throw insufficientSpace()
  for (const name of fences) await putVerified(root, name, body, names.has(name))
  if (missing.length) {
    const visible = await list()
    if (!fences.every(name => visible.includes(name))) throw invalidCheckpoint()
  }
}
