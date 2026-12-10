import { t } from '../../shared/i18n'
import { exchangeChangeBatches, prepareChangeBatches } from './changeExchange'
import type { FieldChange } from './fieldMerge'
import { listedFiles, type RemoteFiles } from './providers/files'
import { isTagVisibility } from './tagVisibility'
import { isPurgeKey } from './taskPurge'
import { checkpointExchange, type CheckpointCommit, type ReadReceipt } from './syncCheckpoint'

// 1.0 只读取 todou-changes-*。标签删除状态单独打包，旧端仍可交换它支持的全部字段。
const extensions = [
  { prefix: 'tag-state-', accepts: isTagVisibility, error: '标签状态文件包含不支持的内容。' },
  { prefix: 'task-purge-', accepts: isPurgeKey, error: '同步文件包含不支持的字段或字段值。' },
]

export async function exchangeTaskFields(files: RemoteFiles, seen: string[], changes: FieldChange[], readReceipt?: ReadReceipt):
  Promise<{ incoming: { name: string; changes: FieldChange[] }[]; acknowledged: string[]; checkpoint?: CheckpointCommit }> {
  const names = await files.list()
  const checkpoint = await checkpointExchange(files, names, seen, changes, readReceipt, exchangeLegacyFields)
  if (checkpoint) return checkpoint
  return exchangeLegacyFields(files, names, seen, changes)
}

async function exchangeLegacyFields(files: RemoteFiles, names: string[], seen: string[], changes: FieldChange[], repairOnly = false) {
  const ordinary = await exchangeChangeBatches(listedFiles(files, names),
    new Set(seen.filter(name => !extensions.some(ext => name.startsWith(ext.prefix)))),
    await prepareChangeBatches(changes.filter(field => field.collection !== 'settings' || !extensions.some(ext => ext.accepts(field.id)))), repairOnly)
  for (const { prefix, accepts, error } of extensions) {
    const matches = (field: FieldChange) => field.collection === 'settings' && accepts(field.id)
    const outgoing = changes.filter(matches)
    const extSeen = seen.filter(name => name.startsWith(prefix)).map(name => name.slice(prefix.length))
    if (!outgoing.length && !extSeen.length && !names.some(name => name.startsWith(prefix))) continue
    const extended = await exchangeChangeBatches(listedFiles(files, names, prefix), new Set(extSeen), await prepareChangeBatches(outgoing), repairOnly)
    for (const batch of extended.incoming) {
      if (!batch.changes.every(matches)) throw new Error(t(error))
      ordinary.incoming.push({ name: prefix + batch.name, changes: batch.changes })
    }
    ordinary.acknowledged.push(...extended.acknowledged.map(name => prefix + name))
  }
  return ordinary
}
