import { isPersistedDate } from '../../shared/time/persistedDate'
import { isPlanDay } from '../../shared/time/planDay'
import { CHECKLIST_RECURRENCE_MODES } from '../checklists/checklistModel'
import { REMINDER_MODES, REMINDER_STRENGTHS } from '../reminders/reminderModel'
import { PARENT_COMPLETION_STRATEGIES, TASK_PRIORITIES, TASK_STATUSES } from '../tasks/taskModel'

export type Row = Record<string, unknown>
export type DateCheck = (value: unknown) => boolean
type Validator = (value: unknown, checkDate?: DateCheck) => boolean
export const isRow = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v)
export const isId = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0
const nullable = (test: Validator): Validator => (v, checkDate) => v === null || test(v, checkDate)
const oneOf = (options: readonly string[]): Validator => v => typeof v === 'string' && options.includes(v)
const isBool = (v: unknown) => typeof v === 'boolean'
const isClock = (v: unknown) => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v)
const text = (v: unknown) => typeof v === 'string'
const date: Validator = (v, check = isPersistedDate) => check(v)
const optionalText = nullable(text), optionalId = nullable(isId), optionalDate = nullable(date)
const reminderFields = {
  mode: oneOf(REMINDER_MODES), followUpMinutes: nullable(v => typeof v === 'number' && Number.isInteger(v) && v >= 5 && v <= 1440),
  strength: oneOf(REMINDER_STRENGTHS), quietHoursEnabled: isBool, quietStart: isClock, quietEnd: isClock, notifyAfterQuietHours: isBool,
}

export function exactFields(fields: Record<string, Validator>) {
  const entries = Object.entries(fields)
  return (value: unknown): value is Row => isRow(value) && Object.keys(value).length === entries.length &&
    entries.every(([key, test]) => Object.hasOwn(value, key) && test(value[key]))
}

/** Import checks these fields in diagnostic order. The wire format selects them in protocol order. */
export const snapshotRules = {
  ...reminderFields, id: isId, taskId: isId, title: isId, name: isId, value: text,
  notes: optionalText, url: optionalText, recurrenceRule: optionalText, priority: oneOf(TASK_PRIORITIES),
  status: oneOf(TASK_STATUSES), completionStrategy: nullable(oneOf(PARENT_COMPLETION_STRATEGIES)),
  categoryId: optionalId, parentTaskId: optionalId, recurrenceSeriesId: optionalId,
  planDay: nullable(isPlanDay), dueAt: optionalDate, remindAt: optionalDate, occurrenceAt: optionalDate,
  createdAt: date, updatedAt: date, deletedAt: optionalDate,
  completed: isBool, recurrenceMode: oneOf(CHECKLIST_RECURRENCE_MODES), kind: oneOf(['related']),
  reminderSettings: nullable(exactFields(reminderFields)),
  operation: oneOf(['created', 'updated', 'deleted', 'restored', 'history_restored']),
  tagIds: (v: unknown) => Array.isArray(v) && v.every(isId) && new Set(v).size === v.length,
}
export type SnapshotField = keyof typeof snapshotRules

/** Object key order is immaterial. Whole-row snapshots also distinguish SQLite BLOBs from plain records. */
export function sameSnapshotValue(a: unknown, b: unknown, compareBlobs = false): boolean {
  if (Object.is(a, b)) return true
  if (compareBlobs && (a instanceof Uint8Array || b instanceof Uint8Array)) {
    return a instanceof Uint8Array && b instanceof Uint8Array && a.length === b.length &&
      a.every((byte, index) => byte === b[index])
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length &&
      a.every((value, index) => sameSnapshotValue(value, b[index], compareBlobs))
  }
  if (!isRow(a) || !isRow(b)) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length &&
    keys.every(key => Object.hasOwn(b, key) && sameSnapshotValue(a[key], b[key], compareBlobs))
}
