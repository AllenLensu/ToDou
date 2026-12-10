import { sha256Hex } from '../../shared/data/contentDigest'
import { t } from '../../shared/i18n'
import type { RemoteFiles } from './providers/files'

export const changeFence = 'todou-changes-v2-checkpoint.json'
export const restoreFence = 'todou-restore-v2-checkpoint.json'
export const activeMarker = 'todou-checkpoint-v2-active.json'
export const markerBody = '{"version":2}'
export const legacyRoot = /^(?:(?:tag-state|task-purge)-)?todou-changes-v1-[a-f0-9]{64}\.json$/
export const objectName = /^todou-(state|delta)-v2-([a-f0-9]{64})-([a-f0-9]{24})-([1-9a-z][0-9a-z]{0,3})\.json$/
export const checkpointName = (name: string) => name.startsWith('todou-state-v2-') && objectName.test(name)
export const invalidCheckpoint = () => new Error(t('同步检查点缺失或校验失败，本机改动已保留。'))
export const insufficientSpace = () => new Error(t('同步目录可用空间不足以安全发布检查点，请腾出目录空间后重试。'))

const limit = 1024 * 1024
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { ignoreBOM: true })
const pieceName = /^todou-p2-(s|d)-([a-f0-9]{64}-[a-f0-9]{24}-[1-9a-z][0-9a-z]{0,3})-([0-9a-z]{1,4})\.txt$/
const sourceName = /^todou-q2-(s|d)-([a-f0-9]{64}-[a-f0-9]{24}-[1-9a-z][0-9a-z]{0,3})\.txt$/
const retired = '\u0000ToDou v2 retired\u0000'
type Kind = 'state' | 'delta'
interface EncodedObject { name: string; body: string }
interface Upload { chunks: string[]; resume: boolean; announced: boolean; prepared: boolean }
const uploads = new WeakMap<EncodedObject, Upload>()

// Only an origin which owns this journal entry may resume its unannounced writes.
// Without shared browser locks, isolate attempts to this runtime. Other renderers keep distinct IDs.
const memory = new Map<string, string>()
const journalPrefix = 'todou.sync.v2.transfer.'
let durable: Storage | null | undefined
function journal(name: string, value?: string | null): string | undefined {
  if (durable === undefined) {
    try {
      durable = globalThis.navigator?.locks ? globalThis.localStorage ?? null : null
      durable?.getItem(journalPrefix)
    } catch { durable = null }
  }
  if (durable && !memory.has(name)) {
    const key = journalPrefix + name
    const previous = durable.getItem(key)
    if (value === undefined) return previous ?? undefined
    if (value === null) { durable.removeItem(key); return }
    // If this intent already exists on disk, a failure to change its phase must stop
    // publication. Otherwise another renderer could mistake a retired ID for an unfinished upload.
    try { durable.setItem(key, value); return value }
    catch (error) { if (previous !== null) throw error }
  }
  if (value === null) memory.delete(name)
  else if (value) memory.set(name, value)
  return memory.get(name)
}
const localLocks = new Map<string, Promise<unknown>>()
function exclusive<T>(name: string, work: () => Promise<T>): Promise<T> {
  if (globalThis.navigator?.locks) return navigator.locks.request(journalPrefix + name, work)
  const previous = localLocks.get(name) ?? Promise.resolve()
  const result = previous.catch(() => {}).then(work)
  localLocks.set(name, result)
  return result.finally(() => { if (localLocks.get(name) === result) localLocks.delete(name) })
}

function uniqueId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), byte => byte.toString(16).padStart(2, '0')).join('')
}
function piece(root: RegExpExecArray, index: number) {
  return 'todou-p2-' + root[1]![0] + '-' + root[2] + '-' + root[3] + '-' + root[4] + '-' + index.toString(36) + '.txt'
}
function pieceOwner(name: string) {
  const match = pieceName.exec(name)
  return match && 'todou-' + (match[1] === 's' ? 'state' : 'delta') + '-v2-' + match[2] + '.json'
}
function moveSource(owner: string) {
  const root = objectName.exec(owner)!
  return 'todou-q2-' + root[1]![0] + '-' + root.slice(2).join('-') + '.txt'
}
function moveOwner(name: string) {
  const match = sourceName.exec(name)
  return match && 'todou-' + (match[1] === 's' ? 'state' : 'delta') + '-v2-' + match[2] + '.json'
}
function moving(phase?: string) { return phase === 'preparing' || phase === 'moving' }
const unresolved = () => new Error(t('上次同步发布的结果尚未确认，已保留分片和本机改动。请核对网盘目录后重试。'))
function splitBody(bytes: Uint8Array) {
  const chunks: string[] = []
  for (let start = 0; start < bytes.length;) {
    let end = Math.min(start + limit, bytes.length)
    while (end < bytes.length && (bytes[end]! & 0xc0) === 0x80) end--
    chunks.push(decoder.decode(bytes.subarray(start, end)))
    start = end
  }
  if (!chunks.length || chunks.length > 65535) throw invalidCheckpoint()
  return chunks
}
export async function matchesObjectBody(name: string, body: string) {
  const match = objectName.exec(name)
  return !!match && await sha256Hex(body) === match[2]
}
export async function encodedObject(kind: Kind, body: string, names = new Set<string>(), files?: RemoteFiles) {
  const bytes = encoder.encode(body)
  const prefix = 'todou-' + kind + '-v2-' + await sha256Hex(bytes)
  if (files) await prepareTransfers(files, kind, prefix, names)
  for (const name of names) {
    if (name.startsWith(prefix) && objectName.test(name)) return { name, body }
  }
  const chunks = splitBody(bytes)
  const count = chunks.length.toString(36)
  let resumed: string | undefined
  for (const name of names) {
    const owner = pieceOwner(name)
    if (!owner?.startsWith(prefix + '-') || !owner.endsWith('-' + count + '.json')) continue
    const phase = journal(owner)
    if (phase === 'staging' || (moving(phase) && names.has(moveSource(owner)))) {
      resumed = owner
      break
    }
  }
  const starting = journal('first-' + kind)
  if (!resumed && starting?.startsWith(prefix + '-') && starting.endsWith('-' + count + '.json')
    && objectName.test(starting) && !journal(starting)) resumed = starting
  const object = { name: resumed ?? prefix + '-' + uniqueId() + '-' + count + '.json', body }
  uploads.set(object, { chunks, resume: !!resumed, announced: false, prepared: !!files })
  return object
}
export function missingObjectSlots(object: EncodedObject, names: ReadonlySet<string>) {
  if (names.has(object.name)) return 0
  const root = objectName.exec(object.name)!
  const count = parseInt(root[4]!, 36)
  let slots = names.has(moveSource(object.name)) ? 0 : 1
  for (let i = 0; i < count; i++) if (!names.has(piece(root, i))) slots++
  return slots
}
export async function readObjectFile(files: RemoteFiles, name: string) {
  const root = objectName.exec(name)
  if (!root) throw invalidCheckpoint()
  const marker = await files.read(name)
  if (marker === null) throw invalidCheckpoint()
  const count = parseInt(root[4]!, 36)
  if (count > 65535) throw invalidCheckpoint()
  const chunks: string[] = []
  for (let i = 0; i < count; i++) {
    const chunk = await files.read(piece(root, i))
    if (!chunk || encoder.encode(chunk).length > limit) throw invalidCheckpoint()
    chunks.push(chunk)
  }
  const body = chunks.join('')
  if (!await matchesObjectBody(name, body)) throw invalidCheckpoint()
  return body
}
export async function putVerified(files: RemoteFiles, name: string, body: string, present: boolean) {
  if (present && await files.read(name) === body) return
  await files.write(name, body)
  if (await files.read(name) !== body) throw invalidCheckpoint()
}
export async function writeObjectFile(files: RemoteFiles, object: EncodedObject, names: Set<string>) {
  const { name, body } = object
  const root = objectName.exec(name)!
  const upload = uploads.get(object)
  if (upload && !upload.prepared) await prepareTransfers(files, root[1] as Kind, name, names)
  await exclusive(name, async () => {
    // Never re-announce a physical name. A verified successor might already have retired it.
    const starting = 'first-' + root[1]
    const state = journal(name)
    const owned = state === 'staging' || moving(state) || (!state && journal(starting) === name)
    if (!upload || upload.announced || (upload.resume && !owned) ||
        (state === 'moving' && await files.read(name) !== null)) {
      if (await readObjectFile(files, name) !== body) throw invalidCheckpoint()
      names.add(name)
      if (state === 'announcing' || moving(state)) journal(name, null)
      return
    }
    // Until the first piece is confirmed, repeated network failures occupy just one local slot per kind.
    upload.resume = true
    if (!moving(state)) {
      if (state !== 'staging') journal(starting, name)
      for (const [index, chunk] of upload.chunks.entries()) {
        const path = piece(root, index)
        await putVerified(files, path, chunk, names.has(path))
        names.add(path)
        if (index === 0) {
          journal(name, 'staging')
          if (journal(starting) === name) journal(starting, null)
        }
      }
    }
    if (files.publishOnce) {
      const source = moveSource(name)
      if (!moving(state)) {
        // Exactly one PUT may ever create this source. A delayed duplicate PUT
        // after a successful MOVE would otherwise give a delayed MOVE a new source.
        journal(name, 'preparing')
        await files.write(source, markerBody)
        names.add(source)
      } else {
        // These pieces may have been prepared in an earlier session. Verify
        // them again before the server makes the publication visible.
        for (const [index, chunk] of upload.chunks.entries()) {
          if (await files.read(piece(root, index)) !== chunk) {
            await cancelMove(files, name, names)
            throw invalidCheckpoint()
          }
        }
      }
      if (await files.read(source) !== markerBody) throw invalidCheckpoint()
      journal(name, 'moving')
      await files.publishOnce(source, name)
      names.delete(source)
    } else {
      if (moving(state)) throw unresolved()
      journal(name, 'announcing')
      upload.announced = true
      await files.write(name, markerBody)
    }
    if (await files.read(name) === null) throw invalidCheckpoint()
    names.add(name)
    journal(name, null)
  })
}
async function prepareTransfers(files: RemoteFiles, kind: Kind, keep: string, names: Set<string>) {
  const owners = new Set([...names].map(name => pieceOwner(name) || moveOwner(name)))
  const published = [...names].some(name => name.startsWith(keep) && objectName.test(name))
  const starting = 'first-' + kind
  let retained = published
  for (const owner of owners) {
    if (!owner || !owner.startsWith('todou-' + kind + '-') || names.has(owner) ||
        (!journal(owner) && journal(starting) !== owner)) continue
    await exclusive(owner, async () => {
      const phase = journal(owner)
      if (phase === 'announcing') {
        if (await files.read(owner) === null) {
          if (!published) throw unresolved()
          return
        }
        await readObjectFile(files, owner)
        names.add(owner)
        journal(owner, null)
        return
      }
      const firstPending = !phase && journal(starting) === owner
      if (!firstPending && phase !== 'staging' && !moving(phase)) return
      const source = moveSource(owner)
      if (!retained && owner.startsWith(keep) && (firstPending || phase === 'staging' ||
          (files.publishOnce && names.has(source) && await files.read(source) === markerBody))) {
        retained = true
        return
      }
      if (moving(phase)) {
        await cancelMove(files, owner, names)
        return
      }
      await discardPieces(files, owner, names)
      if (journal(starting) === owner) journal(starting, null)
      journal(owner, null)
    })
  }
}
async function cancelMove(files: RemoteFiles, owner: string, names: Set<string>) {
  // DELETE races the one-shot rename on the server. Once DELETE returns,
  // an earlier MOVE either published the root or can never publish it.
  const source = moveSource(owner)
  await files.remove(source)
  names.delete(source)
  if (await files.read(owner) !== null) {
    await readObjectFile(files, owner)
    names.add(owner)
  } else {
    // All pieces preceded the one-shot source. Another renderer's snapshot
    // may have been taken earlier, so remove even pieces missing from that list.
    const root = objectName.exec(owner)!
    for (let index = parseInt(root[4]!, 36) - 1; index >= 0; index--) {
      const path = piece(root, index)
      await files.remove(path)
      names.delete(path)
    }
  }
  journal(owner, null)
}
async function discardPieces(files: RemoteFiles, name: string, names: Set<string>) {
  for (const path of [...names].reverse()) {
    if (pieceOwner(path) !== name) continue
    await files.remove(path)
    names.delete(path)
  }
}
export async function removeObjectFile(files: RemoteFiles, name: string, names: Set<string>) {
  const root = objectName.exec(name)
  if (!root) {
    if (!legacyRoot.test(name)) throw invalidCheckpoint()
    await files.remove(name)
    names.delete(name)
    return
  }
  await exclusive(name, async () => {
    journal(name, 'retiring')
    await files.remove(name)
    names.delete(name)
    const first = piece(root, 0)
    // The first piece doubles as a retirement record after the root is gone. No extra slot is required.
    await putVerified(files, first, retired, false)
    names.add(first)
    for (const path of [...names]) {
      if (path === first || pieceOwner(path) !== name) continue
      await files.remove(path)
      names.delete(path)
    }
    await files.remove(first)
    names.delete(first)
    journal(name, null)
  })
}
export async function cleanObjectTransfers(files: RemoteFiles, names: Set<string>) {
  for (const name of names) {
    const owner = moveOwner(name)
    if (!owner) continue
    // The source is created only after piece zero is confirmed, and is never
    // recreated. A delayed source PUT after abandonment has no published data.
    const first = piece(objectName.exec(owner)!, 0)
    if (!names.has(first) && await files.read(first) === null) {
      await files.remove(name)
      names.delete(name)
    }
  }
  const owners = new Set([...names].map(pieceOwner))
  for (const owner of owners) {
    if (!owner) continue
    if (names.has(owner)) {
      if (journal(owner) === 'announcing' || moving(journal(owner))) journal(owner, null)
      continue
    }
    // An absent root can be a live writer. Only a retirement certificate or our own
    // previously committed deletion proves that these particular files can be collected.
    const first = piece(objectName.exec(owner)!, 0)
    if (journal(owner) === 'retiring' || (names.has(first) && await files.read(first) === retired)) {
      await removeObjectFile(files, owner, names)
    }
  }
}
