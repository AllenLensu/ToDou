import { t } from '../../shared/i18n'
import { isPersistedDate, repairLegacyCalendarDay } from '../../shared/time/persistedDate'
import { isSharedValueSetting, validSharedSettingValue } from '../sync/sharedSettingValue'
import { visitParentCycles } from '../tasks/parentCycles'
import { decodeTemplate } from '../templates/taskTemplate'
// 本地 JSON 导入的格式与引用校验；可补齐旧格式字段，但不触碰现有数据库。
import { isId, isRow, snapshotRules, type DateCheck, type Row, type SnapshotField } from '../sync/snapshotRules'
import { type LocalDataExport } from './localDataExport'
import { type SyncSnapshot } from '../sync/syncSnapshot'

const fail = (path: string): never => { throw new Error(t('导入数据不完整或无效：{0}', path)) }
const record = (value: unknown, path: string): Row => isRow(value) ? value : fail(path)

// 导入先检查序列标识的类型，之后按引用诊断空串或未知标识。网盘字段要求非空标识。
const importRules = { ...snapshotRules, recurrenceSeriesId: snapshotRules.recurrenceRule }
const legacyDateKeys = new Set(['dueAt', 'remindAt', 'occurrenceAt', 'createdAt', 'updatedAt', 'deletedAt'])
function repairDate(row: Row, key: string) {
  const value = row[key]
  if (typeof value !== 'string') return
  const repaired = repairLegacyCalendarDay(value)
  if (repaired !== value) row[key] = repaired
}
function checkFields(...fields: SnapshotField[]) {
  const checks = fields.map(key => [key, importRules[key], legacyDateKeys.has(key)] as const)
  return (row: Row, path: string, checkDate?: DateCheck) => {
    for (const [key, valid, date] of checks) {
      if (date) repairDate(row, key)
      if (!valid(row[key], checkDate)) fail(`${path}.${key}`)
    }
  }
}

const taskDetails = checkFields('id', 'title', 'notes', 'url', 'recurrenceRule', 'recurrenceSeriesId',
  'priority', 'status', 'completionStrategy', 'planDay', 'dueAt', 'remindAt', 'occurrenceAt', 'createdAt', 'updatedAt', 'deletedAt')
const reminders = checkFields('mode', 'strength', 'followUpMinutes', 'quietHoursEnabled', 'notifyAfterQuietHours', 'quietStart', 'quietEnd')
const categoryDetails = checkFields('name', 'completionStrategy')
const categoryTimes = checkFields('followUpMinutes', 'createdAt', 'updatedAt')
const tagDetails = checkFields('name', 'createdAt', 'updatedAt')
const checklistDetails = checkFields('title', 'notes', 'recurrenceRule', 'completed', 'remindAt', 'recurrenceMode', 'createdAt', 'updatedAt', 'deletedAt')
const relationDetails = checkFields('kind', 'createdAt', 'updatedAt', 'deletedAt')
const historyDetails = checkFields('operation', 'createdAt')

/** 替换事务删除旧数据前，先校验全部记录、引用及父子关系，避免部分有效数据被静默导入。 */
export const validateLocalSnapshot = (value: unknown, schemaVersion?: number): SyncSnapshot => {
  // A task and its history images often share timestamps. Keep the cache within this validation.
  let lastDate: string | undefined
  const checkDate = (value: unknown) => {
    if (lastDate !== undefined && value === lastDate) return true
    if (!isPersistedDate(value)) return false
    lastDate = value
    return true
  }
  const snapshot = record(value, 'snapshot')
  const arrays = ['tasks', 'checklistItems', 'relations', 'categories', 'tags', 'history', 'settings'] as const
  if (arrays.some((key) => !Array.isArray(snapshot[key]))) throw new Error(t('导入文件缺少完整的数据集合'))
  const rows = snapshot as Record<typeof arrays[number], Row[]>
  for (const key of arrays) rows[key].forEach((row, index) => { if (!isRow(row)) fail(`${key}[${index}]`) })
  const unique = (items: Row[], key: string, path: string) => {
    const ids = new Set<string>()
    items.forEach((row, index) => {
      const id = row[key]
      if (!isId(id)) return fail(`${path}[${index}].${key}`)
      if (ids.has(id)) fail(t('{0} 包含重复标识 {1}', path, id))
      ids.add(id)
    })
    return ids
  }
  const taskIds = unique(rows.tasks, 'id', 'tasks')
  const categoryIds = unique(rows.categories, 'id', 'categories')
  const tagIds = unique(rows.tags, 'id', 'tags')
  unique(rows.checklistItems, 'id', 'checklistItems')
  unique(rows.history, 'id', 'history')
  unique(rows.settings, 'key', 'settings')
  const reference = (id: unknown, ids: Set<string>, path: string, field: string, nullable = false) => {
    if (nullable && id === null) return
    if (typeof id !== 'string' || !ids.has(id)) fail(t('{0} 引用不存在', `${path}.${field}`))
  }
  const validateTask = (row: Row, path: string, historical = false) => {
    if (schemaVersion !== 9 && !Object.hasOwn(row, 'planDay')) row.planDay = null
    taskDetails(row, path, checkDate)
    reference(row.categoryId, categoryIds, path, 'categoryId', true)
    reference(row.parentTaskId, taskIds, path, 'parentTaskId', true)
    reference(row.recurrenceSeriesId, taskIds, path, 'recurrenceSeriesId', true)
    if (!historical && row.parentTaskId === row.id) fail(t('{0}.parentTaskId 自引用', path))
    if (!Array.isArray(row.tagIds)) fail(`${path}.tagIds`)
    const tags = row.tagIds as unknown[]
    if (new Set(tags).size !== tags.length) fail(t('{0}.tagIds 重复', path))
    tags.forEach((id) => reference(id, tagIds, path, 'tagIds'))
    // 格式 6 尚无逐任务提醒设置；只为该旧格式补上“跟随默认值”。
    if (schemaVersion === 6 && !('reminderSettings' in row)) row.reminderSettings = null
    if (row.reminderSettings !== null) reminders(record(row.reminderSettings, `${path}.reminderSettings`), `${path}.reminderSettings`)
  }
  rows.categories.forEach((row, index) => {
    const path = `categories[${index}]`
    categoryDetails(row, path)
    if (!('followUpMinutes' in row)) row.followUpMinutes = null
    categoryTimes(row, path, checkDate)
  })
  rows.tags.forEach((row, index) => tagDetails(row, `tags[${index}]`, checkDate))
  const folded = (name: unknown) => (name as string).replace(/[A-Z]/g, (char) => char.toLowerCase())
  for (const key of ['categories', 'tags'] as const) {
    const names = rows[key].map((row) => folded(row.name))
    if (new Set(names).size !== names.length) fail(t('{0} 名称重复', key))
  }
  rows.tasks.forEach((row, index) => validateTask(row, `tasks[${index}]`))
  visitParentCycles(rows.tasks as unknown as SyncSnapshot['tasks'], () => fail(t('tasks 父子关系形成循环')))
  rows.checklistItems.forEach((row, index) => {
    const path = `checklistItems[${index}]`
    reference(row.taskId, taskIds, path, 'taskId')
    checklistDetails(row, path, checkDate)
  })
  const relationIds = new Set<string>()
  rows.relations.forEach((row, index) => {
    const path = `relations[${index}]`
    reference(row.taskId, taskIds, path, 'taskId')
    reference(row.relatedTaskId, taskIds, path, 'relatedTaskId')
    if (row.taskId === row.relatedTaskId) fail(t('{0} 自引用', path))
    relationDetails(row, path, checkDate)
    const key = JSON.stringify([row.taskId, row.relatedTaskId].sort())
    if (relationIds.has(key)) fail(t('{0} 关联重复', path))
    relationIds.add(key)
  })
  rows.history.forEach((row, index) => {
    const path = `history[${index}]`
    reference(row.taskId, taskIds, path, 'taskId')
    historyDetails(row, path, checkDate)
    if (row.snapshot !== null) {
      const previous = record(row.snapshot, `${path}.snapshot`)
      validateTask(previous, `${path}.snapshot`, true)
      if (previous.id !== row.taskId) fail(t('{0}.snapshot.id 不匹配', path))
    }
  })
  rows.settings.forEach((row, index) => {
    if (!snapshotRules.value(row.value)) fail(`settings[${index}].value`)
    if (typeof row.key === 'string' && row.key.startsWith('task_template.')) decodeTemplate(String(row.value), row.key)
    if (typeof row.key === 'string' && isSharedValueSetting(row.key) && !validSharedSettingValue(row.key, row.value)) fail(`settings[${index}].value`)
    repairDate(row, 'updatedAt')
    if (!checkDate(row.updatedAt)) fail(`settings[${index}].updatedAt`)
  })
  return snapshot as unknown as SyncSnapshot
}

export const parseLocalDataExport = (raw: string): LocalDataExport => {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error(t('导入文件不是有效的 JSON'))
  }
  if (!isRow(parsed) || parsed.format !== 'todou-local' || parsed.version !== 1) {
    throw new Error(t('导入文件不是受支持的 ToDou 本地数据格式'))
  }
  const candidate = parsed as Record<string, unknown>
  if (candidate.schemaVersion !== 6 && candidate.schemaVersion !== 7 && candidate.schemaVersion !== 8 && candidate.schemaVersion !== 9) {
    throw new Error(t('导入文件的数据库版本不受支持，请先使用当前版本重新导出'))
  }
  repairDate(candidate, 'exportedAt')
  if (!isPersistedDate(candidate.exportedAt)) fail('exportedAt')
  candidate.snapshot = validateLocalSnapshot(candidate.snapshot, candidate.schemaVersion)
  return parsed as unknown as LocalDataExport
}

export const localDataSummary = (data: LocalDataExport) => ({
  tasks: data.snapshot.tasks.length,
  checklistItems: data.snapshot.checklistItems.length,
  categories: data.snapshot.categories.length,
  tags: data.snapshot.tags.length,
  history: data.snapshot.history.length,
})

export function downloadLocalDataExport(data: LocalDataExport, now = new Date()) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `todou-local-${now.toISOString().slice(0, 10)}.todou.json`
  document.body.append(link)
  link.click()
  link.remove()
  // Chromium may start reading the Blob after the click handler returns.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
