import { canonicalJson } from '../../shared/data/canonicalJson'
import { t } from '../../shared/i18n'
import type { ChangeBatch } from './changeExchange'
import { fieldKey, mergeFieldChanges, validateFieldChange, type FieldChange, type FieldState } from './fieldMerge'
import type { RemoteFiles } from './providers/files'
import { ensureSchema9Fences, requiresSchema9, schema9ChangeFence } from './schema9Fence'
import { activeMarker, changeFence, checkpointName, cleanObjectTransfers, encodedObject, insufficientSpace, invalidCheckpoint,
  legacyRoot, markerBody, matchesObjectBody, missingObjectSlots, objectName, putVerified, readObjectFile,
  removeObjectFile, restoreFence, writeObjectFile } from './checkpointFiles'

interface StateFile {
  legacy: string[]
  changes: FieldChange[]
  replaces?: string[]
}
export interface CheckpointCommit {
  retired: string[]
  receipts: Array<{ name: string; body: string }>
}
export type ReadReceipt = (name: string) => Promise<string | null>
type LegacyExchange = (files: RemoteFiles, names: string[], seen: string[], changes: FieldChange[], repairOnly?: boolean) =>
  Promise<{ incoming: ChangeBatch[]; acknowledged: string[] }>

const batchLimit = 64
const missing = () => new Error(t('网盘目录缺少此前已同步的文件，请核对目录或恢复缺失文件后重试。'))
function decode(body: string, name: string): StateFile {
  const data = JSON.parse(body)
  if (data?.version !== 2 || !Array.isArray(data.changes) || !Array.isArray(data.legacy)
    || !data.legacy.every((key: unknown) => typeof key === 'string' && legacyRoot.test(key))
    || (data.replaces !== undefined && (!checkpointName(name) || !Array.isArray(data.replaces) ||
      !data.replaces.every((key: unknown) => typeof key === 'string' && objectName.test(key))))
    || (!checkpointName(name) && (data.legacy.length || !data.changes.length))) throw invalidCheckpoint()
  return { legacy: data.legacy, changes: data.changes.map(validateFieldChange), replaces: data.replaces }
}
function encode(data: StateFile) {
  return canonicalJson({ version: 2, ...data })
}
function dominates(state: FieldState, change: FieldChange) {
  const versions = state.get(fieldKey(change))
  return !!versions?.length && (versions[0]!.at > change.at ||
    versions[0]!.at === change.at && versions.some(row => canonicalJson(row.value) === canonicalJson(change.value)))
}

/** A local receipt lets an offline peer verify semantic coverage after any number of collections.
 *  Only current publications need receipts. No growing history of v2 packet IDs travels to a new device. */
export async function checkpointExchange(files: RemoteFiles, names: string[], seen: string[], outgoing: FieldChange[],
  readReceipt: ReadReceipt | undefined, legacyExchange: LegacyExchange) {
  const remote = new Set(names)
  const states = names.filter(checkpointName).sort()
  const deltas = names.filter(name => objectName.test(name) && !checkpointName(name)).sort()
  const legacy = names.filter(name => legacyRoot.test(name)).sort()
  const active = remote.has(activeMarker)
  const lowSpace = (files.remainingSlots?.() ?? Infinity) < batchLimit
  for (const name of names) {
    const bare = name.replace(/^(?:tag-state-|task-purge-)/, '')
    if (bare.startsWith('todou-changes-') && name !== changeFence && name !== schema9ChangeFence && !legacyRoot.test(name)) throw invalidCheckpoint()
    if ((name.startsWith('todou-state-') || name.startsWith('todou-delta-')) && !objectName.test(name)) throw invalidCheckpoint()
  }
  if (!active && !states.length && !remote.has(changeFence) && !deltas.length &&
      !seen.some(name => objectName.test(name)) && legacy.length < batchLimit && !(lowSpace && legacy.length)) return null
  if ((active || deltas.length || seen.some(name => objectName.test(name))) && !states.length) throw invalidCheckpoint()
  await cleanObjectTransfers(files, remote)
  const roots = files.rootFiles ?? files
  const rootNames = roots === files ? remote : new Set(await roots.list())
  const markers: [RemoteFiles, string, boolean][] = [[roots, changeFence, rootNames.has(changeFence)],
    [roots, restoreFence, rootNames.has(restoreFence)], [files, activeMarker, active]]
  const activate = markers.some(([, , exists]) => !exists)
  const collect = !states.length || states.length > 1 || legacy.length + deltas.length >= batchLimit ||
    (lowSpace && legacy.length + deltas.length > 0)
  const seenSet = new Set(seen)
  const absent = seen.filter(name => !remote.has(name))
  const merged: FieldState = new Map()
  const coveredLegacy = new Set<string>()
  const replaced = new Set<string>()
  const incoming: ChangeBatch[] = []
  const commit: CheckpointCommit = { retired: [], receipts: [] }

  async function readPublished(name: string, merge: boolean) {
    const body = await readObjectFile(files, name)
    const data = decode(body, name)
    if (merge) {
      mergeFieldChanges(merged, data.changes)
      for (const id of data.legacy) coveredLegacy.add(id)
      for (const id of data.replaces ?? []) replaced.add(id)
    }
    if (!collect && !seenSet.has(name)) {
      incoming.push({ name, changes: data.changes })
      commit.receipts.push({ name, body })
    }
  }
  for (const name of states) {
    if (collect || absent.length || activate || legacy.length || !seenSet.has(name)) await readPublished(name, true)
  }
  // A missing packet can only be excused by a verified checkpoint, never by an uncommitted local edit.
  for (const name of absent) {
    if (coveredLegacy.has(name)) continue
    if (!objectName.test(name)) throw missing()
    const receipt = await readReceipt?.(name)
    if (!receipt || !await matchesObjectBody(name, receipt)) throw missing()
    const previous = decode(receipt, name)
    if (!previous.legacy.every(id => coveredLegacy.has(id)) || !previous.changes.every(change => dominates(merged, change))) throw missing()
  }
  commit.retired.push(...absent)
  for (const name of deltas) {
    if (collect || (!replaced.has(name) && !seenSet.has(name))) await readPublished(name, collect)
  }
  // Old publishers which listed the directory before activation can still finish later.
  const legacyNames = names.filter(name => name !== changeFence && !objectName.test(name))
  if (outgoing.length && legacy.length) await legacyExchange(files, legacyNames, [], outgoing, true)
  const previous = collect ? [] : legacy.filter(name => seenSet.has(name) || coveredLegacy.has(name))
  const old = await legacyExchange(files, legacyNames, previous, [])
  if (collect) {
    for (const batch of old.incoming) {
      mergeFieldChanges(merged, batch.changes)
      coveredLegacy.add(batch.name)
    }
    const changes = [...merged.keys()].sort().flatMap(key => merged.get(key)!)
    const body = encode({ changes, legacy: [...coveredLegacy].sort(), replaces: [...states, ...deltas].sort() })
    const head = await encodedObject('state', body, remote, files)
    const needed = missingObjectSlots(head, remote) + markers.filter(([, , exists]) => !exists).length
    if ((files.remainingSlots?.() ?? Infinity) < needed) throw insufficientSpace()
    if (changes.some(requiresSchema9)) await ensureSchema9Fences(files, needed)
    await writeObjectFile(files, head, remote)
    for (const [directory, name, present] of markers) {
      if (!present) await putVerified(directory, name, markerBody, false)
    }
    const current = new Set(await (files.freshList?.() ?? files.list()))
    if (!current.has(head.name) || !current.has(activeMarker)) throw invalidCheckpoint()
    // Each v2 publication owns its pieces. v1 blocks/parts remain available to in-flight legacy writers.
    for (const name of [...legacy, ...deltas, ...states]) {
      if (name === head.name) continue
      await removeObjectFile(files, name, remote)
      if (seenSet.has(name)) commit.retired.push(name)
    }
    if (!seenSet.has(head.name)) {
      incoming.push({ name: head.name, changes })
      commit.receipts.push(head)
    }
  } else {
    if (activate) {
      if ((files.remainingSlots?.() ?? Infinity) < markers.filter(([, , exists]) => !exists).length) throw insufficientSpace()
      for (const [directory, name, present] of markers) if (!present) await putVerified(directory, name, markerBody, false)
    }
    for (const name of [...legacy.filter(id => coveredLegacy.has(id)), ...deltas.filter(id => replaced.has(id))]) {
      await removeObjectFile(files, name, remote)
      if (seenSet.has(name)) commit.retired.push(name)
    }
    incoming.push(...old.incoming)
  }
  const acknowledged: string[] = []
  if (outgoing.length) {
    const changes = outgoing.map(validateFieldChange)
    const packet = await encodedObject('delta', encode({ changes, legacy: [] }), remote, files)
    const needed = missingObjectSlots(packet, remote)
    if ((files.remainingSlots?.() ?? Infinity) < needed) throw insufficientSpace()
    if (changes.some(requiresSchema9)) await ensureSchema9Fences(files, needed)
    await writeObjectFile(files, packet, remote)
    acknowledged.push(packet.name)
    if (!seenSet.has(packet.name) || commit.retired.includes(packet.name)) commit.receipts.push(packet)
  }
  return { incoming, acknowledged, checkpoint: commit }
}
