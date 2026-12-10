import { compareRowTime, rowTimeMillis } from './rowTime'
import { canonicalJson } from '../../shared/data/canonicalJson'
import { t } from '../../shared/i18n'
import { visitParentCycles } from '../tasks/parentCycles'
import { isPersistedDate as isDate, repairLegacyCalendarDay, taskDateFields } from '../../shared/time/persistedDate'
import { isSharedValueSetting, validSharedSettingValue } from './sharedSettingValue'
// 纯字段合并与业务快照投影，不执行网络或持久化；每个字段独立比较修改时间。
import { validateLocalSnapshot } from '../recovery/localDataTransfer'
import { isTagVisibility, tagVisibilityKey, tagVisibilityPrefix } from './tagVisibility'
import { sameReminderTime } from '../reminders/reminderReschedule'
import { applyTaskPurges } from './taskPurge'
import { normalizeReminderRuntimeState } from '../reminders/reminderSettings'
import type { ReminderRuntimeStateMap } from '../reminders/reminderModel'
import { exactFields, isId, isRow, sameSnapshotValue, snapshotRules, type Row, type SnapshotField } from './snapshotRules'
import { type SyncSnapshot } from './syncSnapshot'
import { type TaskHistoryEntry } from '../tasks/history/historyModel'

export type FieldValue = string | number | boolean | null | object
export interface FieldChange {
  collection: keyof SyncSnapshot
  id: string
  field: string
  value: FieldValue
  at: string
}
type Address = Pick<FieldChange, 'collection' | 'id' | 'field'>
/** 每个键只对应一个字段；首项是所有设备共同展示的值，不代表冲突已解决，同刻不同值全部保留。 */
export type FieldState = Map<string, FieldChange[]>
export const fieldKey = ({ collection, id, field }: Address) => JSON.stringify([collection, id, field])

const rowFields = {
  tasks: ['title', 'notes', 'url', 'priority', 'status', 'planDay', 'dueAt', 'remindAt', 'categoryId', 'parentTaskId',
    'recurrenceRule', 'recurrenceSeriesId', 'occurrenceAt', 'completionStrategy', 'reminderSettings', 'createdAt', 'deletedAt'],
  checklistItems: ['taskId', 'title', 'notes', 'completed', 'remindAt', 'recurrenceRule', 'recurrenceMode', 'createdAt', 'deletedAt'],
  relations: ['kind', 'createdAt', 'deletedAt'],
  categories: ['name', 'completionStrategy', 'followUpMinutes', 'createdAt'],
  tags: ['name', 'createdAt'],
} satisfies Record<string, SnapshotField[]>
type MutableCollection = keyof typeof rowFields
const mutableCollections = Object.keys(rowFields) as MutableCollection[]
const historyTaskFields: SnapshotField[] = [...rowFields.tasks, 'id', 'updatedAt', 'tagIds']
const historySnapshot = exactFields(Object.fromEntries(historyTaskFields.map(key => [key, snapshotRules[key]])))
const historyEntry = exactFields({
  id: isId, taskId: isId, operation: snapshotRules.operation, createdAt: isDate,
  snapshot: value => value === null || historySnapshot(value),
})
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0
const instant = (date: string) => {
  const utc = new Date(rowTimeMillis(date)).toISOString()
  if (utc.length !== 24) throw new Error(t('同步字段标识或修改时间无效。'))
  return utc
}

/** 空父任务优先，避免旧循环修复被反转；其余值按与网盘编码一致的规范 JSON 排序。 */
export function orderConflictVersions(versions: FieldChange[]): FieldChange[] {
  const ranked = versions.map(change => ({ change, rank: change.value === null ? '' : canonicalJson(change.value) }))
  return ranked.sort((a, b) => compare(a.rank, b.rank)).map(entry => entry.change)
}
const later = (a: string, b: string) => compareRowTime(a, b) >= 0 ? a : b
const relationId = (taskId: string, relatedTaskId: string) => JSON.stringify([taskId,relatedTaskId].sort(compare))
function relationPair(id: string): [string,string] {
  const parts: unknown = JSON.parse(id)
  if (!Array.isArray(parts) || parts.length !== 2 || !parts.every(isId) || parts[0] >= parts[1] ||
    relationId(parts[0],parts[1]) !== id) throw new Error(t('同步关联标识无效。'))
  return parts as [string,string]
}

const runtimeId = 'reminder_runtime'
const isReminderKey = (key: string) => /^(?:task|checklist):[\s\S]+$/.test(key)

const dateFields = new Set<string>([...taskDateFields, 'createdAt', 'updatedAt', 'deletedAt'])

function projectDateProperties(record: Row, fields: Iterable<string>) {
  let result = record
  for (const field of fields) {
    const value = record[field]
    if (typeof value !== 'string') continue
    const repaired = repairLegacyCalendarDay(value)
    if (repaired !== value) {
      if (result === record) result = { ...record }
      result[field] = repaired
    }
  }
  return result
}

export function projectLegacyFieldValue(collection: unknown, field: string, value: unknown): unknown {
  if (typeof value === 'string' && dateFields.has(field)) return repairLegacyCalendarDay(value)
  if (collection !== 'history' || field !== 'entry' || !isRow(value)) return value
  const entry = projectDateProperties(value, ['createdAt'])
  if (!isRow(entry.snapshot)) return entry
  const snapshot = projectDateProperties(entry.snapshot, dateFields)
  if (!Object.hasOwn(snapshot, 'planDay')) return { ...entry, snapshot: { ...snapshot, planDay: null } }
  return snapshot === entry.snapshot ? entry : { ...entry, snapshot }
}

// Retry frozen packets with their original history keys and date spelling; project legacy values when applying.
export const validateWireFieldChange = (raw: unknown) => readFieldChange(raw, true)
export const validateFieldChange = (raw: unknown) => readFieldChange(raw, false)

function readFieldChange(raw: unknown, preserveWireDate: boolean): FieldChange {
  if (!isRow(raw) || !isId(raw.id) || !isId(raw.field) || !isDate(raw.at) || !/(?:Z|[+-]\d\d:\d\d)$/i.test(raw.at)) {
    throw new Error(t('同步字段标识或修改时间无效。'))
  }
  const { collection, id, field } = raw
  const value = projectLegacyFieldValue(collection, field, raw.value)
  let valid = false
  if (typeof collection === 'string' && Object.hasOwn(rowFields,collection)) {
    if (collection === 'relations') relationPair(id)
    const fields: readonly string[] = rowFields[collection as MutableCollection]
    if (fields.includes(field)) valid = snapshotRules[field as SnapshotField](value)
    else if (collection === 'tasks' && field.startsWith('tag:')) valid = isId(field.slice(4)) && typeof value === 'boolean'
    else if ((collection === 'tags' || collection === 'categories') && field.startsWith('alias:')) {
      const target = field.slice(6)
      valid = isId(target) && target < id && value === true
    }
    if (collection === 'tasks' && field === 'parentTaskId' && value === id) valid = false
  } else if (collection === 'history') {
    valid = field === 'entry' && historyEntry(value) && value.id === id &&
      (!isRow(value.snapshot) || value.snapshot.id === value.taskId)
  } else if (collection === 'settings') {
    valid = (field === 'value' && validSharedSettingValue(id, value)) ||
      (id === runtimeId && field.startsWith('snooze:') && isReminderKey(field.slice(7)) &&
        (value === null || (Number.isSafeInteger(value) && Number(value) > 0)))
  }
  if (!valid) throw new Error(t('同步文件包含不支持的字段或字段值。'))
  const chosen = preserveWireDate ? raw.value : value
  return {
    collection: collection as keyof SyncSnapshot, id, field, at: instant(raw.at),
    value: typeof chosen === 'object' && chosen !== null ? structuredClone(chosen) : chosen as FieldValue,
  }
}

// 先在临时集合中验证整批字段，末项无效也不能让正式状态只应用半批。
export function mergeFieldChanges(state: FieldState, changes: Iterable<FieldChange>): void {
  const touched: FieldState = new Map()
  for (const raw of changes) {
    const change = validateFieldChange(raw)
    const key = fieldKey(change)
    const versions = touched.get(key) ?? state.get(key)
    const current = versions?.[0]
    if (!current || change.at > current.at) touched.set(key,[change])
    else if (change.at === current.at && !versions!.some(v => sameSnapshotValue(v.value,change.value))) {
      touched.set(key, [...versions!, change])
    } else if (versions && versions.length > 1 && !touched.has(key)) {
      // 调用方可以重放较旧的数据；已持有的旧客户端候选也要按相同顺序展示。
      touched.set(key, versions)
    }
  }
  for (const [key, versions] of touched) state.set(key, versions.length > 1 ? orderConflictVersions(versions) : versions)
}

export function nextFieldTime(previous: string, requested = -Infinity) {
  const next = new Date(Math.max(requested, rowTimeMillis(previous) + 1)).toISOString()
  if (next.length !== 24) throw new Error(t('同步字段已达到可表示的最晚时间，无法保存更改。'))
  return next
}

export function resolveField(state: FieldState, key: string, chosen: FieldValue, at: string): FieldChange {
  const versions = state.get(key)
  const match = versions?.find(v => sameSnapshotValue(v.value,chosen))
  if (!match || versions!.length < 2 || !isDate(at)) throw new Error(t('请选择当前冲突中的一个版本。'))
  // 显式选择生成严格晚于冲突的新版本，才能传播“已解决”，而非仅重排首选。
  const resolved = { ...match, at: nextFieldTime(match.at, rowTimeMillis(at)) }
  mergeFieldChanges(state,[resolved])
  return resolved
}

const rowId = (collection: MutableCollection, row: Row) => collection === 'relations'
  ? relationId(row.taskId as string,row.relatedTaskId as string) : row.id as string
const rawRows = (rows: object[]): Row[] => rows as Row[]
function portableHistory(entry: TaskHistoryEntry) {
  // Older history JSON can still carry fields removed from the domain. Send only fields used by ToDou.
  const previous = entry.snapshot
  const snapshot = previous && Object.fromEntries(
    historyTaskFields.map(key => [
      key, key === 'tagIds' ? [...previous.tagIds].sort(compare) : previous[key as keyof typeof previous] ?? null,
    ]),
  )
  return { id:entry.id, taskId:entry.taskId, operation:entry.operation, createdAt:entry.createdAt, snapshot }
}

function runtimeState(raw?: string): ReminderRuntimeStateMap {
  if (!raw) return {}
  try { return normalizeReminderRuntimeState(JSON.parse(raw)) } catch { return {} }
}

export function diffSyncSnapshots(before: SyncSnapshot, after: SyncSnapshot): FieldChange[] {
  const changes: FieldChange[] = []
  const add = (collection: keyof SyncSnapshot, id: string, field: string, value: FieldValue, at: string) => {
    // Fields from the same saved row usually carry the preceding change's canonical timestamp.
    const previous = changes.at(-1)
    changes.push({ collection, id, field, value, at: previous && previous.at === at ? at : instant(at) })
  }
  for (const collection of mutableCollections) {
    const oldRows = new Map(rawRows(before[collection]).map(row => [rowId(collection,row),row]))
    for (const row of rawRows(after[collection])) {
      const id = rowId(collection,row)
      const old = oldRows.get(id)
      const updated = row.updatedAt as string
      for (const field of rowFields[collection]) {
        const value = row[field] ?? null
        if (old && sameSnapshotValue(old[field] ?? null,value)) continue
        let at = updated
        if (field === 'createdAt') at = row.createdAt as string
        // An active task first seen on a device is evidence of creation, not evidence of a recent restore.
        if (field === 'deletedAt' && !old) at = (row.deletedAt ?? row.createdAt) as string
        add(collection,id,field,value as FieldValue,at)
        // Also retire a previous cycle if this device never received its snooze.
        if (field === 'remindAt' && old && !sameReminderTime(old.remindAt as string | null,value as string | null)) {
          const kind = collection === 'tasks' ? 'task' : 'checklist'
          add('settings',runtimeId,'snooze:' + kind + ':' + id,null,updated)
        }
      }
      if (collection === 'tasks') {
        const previous = new Set(old?.tagIds as string[] ?? [])
        const current = new Set(row.tagIds as string[])
        for (const tag of previous) if (!current.has(tag)) add(collection,id,'tag:' + tag,false,updated)
        for (const tag of current) if (!previous.has(tag)) add(collection,id,'tag:' + tag,true,old ? updated : row.createdAt as string)
      }
    }
  }
  const oldHistory = new Map(before.history.map(entry => [entry.id,entry]))
  for (const entry of after.history) {
    if (!sameSnapshotValue(oldHistory.get(entry.id),entry)) add('history',entry.id,'entry',portableHistory(entry),entry.createdAt)
  }
  const oldSettings = new Map(before.settings.map(row => [row.key,row]))
  for (const row of after.settings) {
    const old = oldSettings.get(row.key)
    if (old?.value === row.value) continue
    if (isSharedValueSetting(row.key)) add('settings',row.key,'value',row.value,row.updatedAt)
    if (row.key !== runtimeId) continue
    const previous = runtimeState(old?.value)
    const current = runtimeState(row.value)
    for (const key of new Set([...Object.keys(previous),...Object.keys(current)])) {
      const value = current[key]?.snoozedUntil ?? null
      if (isReminderKey(key) && (previous[key]?.snoozedUntil ?? null) !== value) {
        add('settings',row.key,'snooze:' + key,value,row.updatedAt)
      }
    }
  }
  return changes
}

type Taxonomy = 'tags' | 'categories'

/** A discovered identity survives renames. Peers can learn overlapping pairs
 * in different orders, so unite them before comparing current visible names. */
function taxonomyAliases(collection: Taxonomy, rows: SyncSnapshot[Taxonomy], edges: FieldChange[],
  reportAlias?: (edge: FieldChange) => void) {
  const parents = new Map<string,string>()
  function root(id: string) {
    let next = id
    while (parents.has(next)) next = parents.get(next)!
    if (next !== id) parents.set(id, next)
    return next
  }
  const ids = new Set(rows.map(row => row.id))
  for (const edge of edges) {
    const target = edge.field.slice(6)
    if (!ids.has(edge.id) || !ids.has(target)) throw new Error(t('同步别名引用了不存在的分类或标签。'))
    const a = root(edge.id), b = root(target)
    if (a !== b) parents.set(a > b ? a : b, a > b ? b : a)
  }
  const canonical = new Map<string,{ id: string; createdAt: string }>()
  for (const row of [...rows].sort((a,b) => compare(a.id,b.id))) {
    if (root(row.id) !== row.id) continue
    const name = row.name.replace(/[A-Z]/g, char => char.toLowerCase()) // SQLite NOCASE
    const first = canonical.get(name)
    if (first) {
      parents.set(row.id, first.id)
      reportAlias?.({ collection, id:row.id, field:'alias:' + first.id, value:true,
        at:instant(later(first.createdAt, row.createdAt)) })
    } else canonical.set(name, row)
  }
  return new Map([...parents.keys()].map(id => [id, root(id)]))
}

type ParentCycleEdge = { id: string; parentTaskId: string }


export function materializeFields(
  state: FieldState, local: SyncSnapshot, reportParentCycle?: (edge: ParentCycleEdge) => void,
  reportAlias?: (edge: FieldChange) => void,
  correctPurgedReference?: Parameters<typeof applyTaskPurges>[1],
): SyncSnapshot {
  const result = structuredClone(local)
  const maps = new Map<MutableCollection,Map<string,Row>>()
  for (const collection of mutableCollections) {
    maps.set(collection,new Map(rawRows(result[collection]).map(row => [rowId(collection,row),row])))
  }
  const history = new Map(result.history.map(row => [row.id,row]))
  const settings = new Map(result.settings.map(row => [row.key,row]))
  const runtime = runtimeState(settings.get(runtimeId)?.value)
  let runtimeAt = settings.get(runtimeId)?.updatedAt
  let runtimeChanged = false
  const snoozes: FieldChange[] = []
  const memberships = new Map<string,FieldChange[]>()
  const aliasEdges: Record<Taxonomy,FieldChange[]> = { tags:[], categories:[] }
  // 快照只投影各字段的首选；不裁剪 state 中供用户选择的其余同刻版本。
  for (const versions of state.values()) {
    const change = versions[0]!
    const { collection, id, field, value, at } = change
    if ((collection === 'tags' || collection === 'categories') && field.startsWith('alias:')) {
      aliasEdges[collection].push(change)
    } else if (collection === 'history') {
      history.set(id,structuredClone(value) as TaskHistoryEntry)
    } else if (collection === 'settings') {
      if (id === runtimeId) snoozes.push(change)
      else settings.set(id,{ key:id, value:value as string, updatedAt:at })
    } else {
      const rows = maps.get(collection)!
      let row = rows.get(id)
      if (!row) {
        if (collection === 'relations') {
          const [taskId,relatedTaskId] = relationPair(id)
          row = { taskId,relatedTaskId }
        } else row = collection === 'tasks' ? { id,tagIds:[] } : { id }
        rows.set(id,row)
      }
      if (collection === 'tasks' && field.startsWith('tag:')) {
        const fields = memberships.get(id)
        if (fields) fields.push(change)
        else memberships.set(id,[change])
      } else {
        if (field === 'remindAt' && row.remindAt !== undefined &&
          !sameReminderTime(row.remindAt as string | null,value as string | null)) {
          const key = (collection === 'tasks' ? 'task:' : 'checklist:') + id
          if (runtime[key]) {
            delete runtime[key]
            runtimeChanged = true
            runtimeAt = runtimeAt ? later(runtimeAt,at) : at
          }
        }
        row[field] = value !== null && typeof value === 'object' ? structuredClone(value) : value
      }
      row.updatedAt = row.updatedAt ? later(row.updatedAt as string,at) : at
    }
  }
  for (const collection of mutableCollections) {
    const rows = [...maps.get(collection)!].sort(([a],[b]) => compare(a,b)).map(([,row]) => row)
    Object.assign(result,{ [collection]:rows })
  }
  result.history = [...history.values()].sort((a,b) => compare(a.id,b.id))
  const tagAliases = taxonomyAliases('tags', result.tags, aliasEdges.tags, reportAlias)
  const categoryAliases = taxonomyAliases('categories', result.categories, aliasEdges.categories, reportAlias)
  if (tagAliases.size || categoryAliases.size) {
    result.tags = result.tags.filter(row => !tagAliases.has(row.id))
    result.categories = result.categories.filter(row => !categoryAliases.has(row.id))
    for (const task of [...result.tasks,...result.history.flatMap(entry => entry.snapshot ? [entry.snapshot] : [])]) {
      task.tagIds = [...new Set(task.tagIds.map(id => tagAliases.get(id) ?? id))].sort(compare)
      if (task.categoryId !== null) task.categoryId = categoryAliases.get(task.categoryId) ?? task.categoryId
    }
  }
  // 保留历史记录里的标签引用。已删除的定义不再接受旧客户端晚到的任务标签关联。
  const visibility = new Map<string, { value: string; updatedAt: string }>()
  for (const entry of [...settings.values()]) {
    if (!isTagVisibility(entry.key)) continue
    const id = entry.key.slice(tagVisibilityPrefix.length)
    const canonical = tagAliases.get(id) ?? id
    const previous = visibility.get(canonical)
    const order = previous ? compareRowTime(entry.updatedAt, previous.updatedAt) : 1
    if (order > 0 || (order === 0 && entry.value === 'deleted')) {
      visibility.set(canonical, entry)
    }
  }
  const deletedTags = new Set<string>()
  for (const [id, entry] of visibility) {
    const key = tagVisibilityKey(id)
    settings.set(key, { key, value: entry.value, updatedAt: entry.updatedAt })
    if (entry.value === 'deleted') deletedTags.add(id)
  }
  for (const [id, fields] of memberships) {
    const row = maps.get('tasks')!.get(id)!
    const members = new Set(row.tagIds as string[])
    const latest = new Map<string,FieldChange>()
    for (const change of fields) {
      const rawTag = change.field.slice(4)
      const tag = tagAliases.get(rawTag) ?? rawTag
      const previous = latest.get(tag)
      // Two historical IDs can refer to the same tag. An older alias must not
      // re-add membership after the user explicitly removed the canonical tag.
      if (!previous || change.at > previous.at || (change.at === previous.at && change.value === false)) {
        latest.set(tag,change)
      }
    }
    for (const [tag,change] of latest) {
      const marker = visibility.get(tag)
      if (change.value && (!marker || (marker.value === 'active' && compareRowTime(change.at, marker.updatedAt) >= 0))) members.add(tag)
      else members.delete(tag)
    }
    row.tagIds = [...members].sort(compare)
  }
  if (deletedTags.size) for (const task of result.tasks) task.tagIds = task.tagIds.filter(tag => !deletedTags.has(tag))
  for (const change of snoozes) {
    const key = change.field.slice(7)
    const current = runtime[key] ?? { lastNotifiedAt:null, snoozedUntil:null }
    current.snoozedUntil = change.value as number | null
    if (current.snoozedUntil || current.lastNotifiedAt || current.quietConsumed) runtime[key] = current
    else delete runtime[key]
    runtimeChanged = true
    runtimeAt = runtimeAt ? later(runtimeAt,change.at) : change.at
  }
  if (runtimeChanged && runtimeAt) settings.set(runtimeId,{ key:runtimeId,value:JSON.stringify(runtime),updatedAt:runtimeAt })
  result.settings = [...settings.values()].sort((a,b) => compare(a.key,b.key))
  applyTaskPurges(result, correctPurgedReference)
  if (reportParentCycle) visitParentCycles(result.tasks, task => {
    reportParentCycle({ id: task.id, parentTaskId: task.parentTaskId! })
    task.parentTaskId = null
  })
  return validateLocalSnapshot(result)
}
