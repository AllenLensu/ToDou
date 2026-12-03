import { t } from '../i18n'

const timestamp = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/i
export const hasDateOffset = (value: string) => /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)

/** Old clients accepted ISO days that Date.parse rolled into the following month.
 * Keep that effective civil day, wall time, fractional seconds and original offset on read. */
export function repairLegacyCalendarDay(value: string): string
export function repairLegacyCalendarDay(value: string | null): string | null
export function repairLegacyCalendarDay(value: string | null): string | null {
  if (!value || !/^\d{4}-(?:02-(?:29|30|31)|(?:04|06|09|11)-31)T/i.test(value)) return value
  const day = timestamp.exec(value)?.[1]
  if (!day || !Number.isFinite(Date.parse(hasDateOffset(value) ? value : value + 'Z'))) return value
  const normalized = new Date(day + 'T00:00:00Z').toISOString().slice(0, 10)
  return normalized === day ? value : normalized + value.slice(10)
}

export function isPersistedDate(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const day = timestamp.exec(value)?.[1]
  if (!day) return false
  const midnight = new Date(day + 'T00:00:00Z')
  return Number.isFinite(+midnight) && midnight.toISOString().slice(0, 10) === day &&
    Number.isFinite(Date.parse(hasDateOffset(value) ? value : value + 'Z'))
}

/** Only a newly entered wall time has a known device zone. Historical values round-trip verbatim. */
export function writtenDateInput(value: string | null | undefined, previous?: string | null) {
  const date = optionalDateInput(value)
  return date && date !== previous && !hasDateOffset(date) ? optionalDateInput(new Date(date).toISOString()) : date
}

export function optionalDateInput(value: string | null | undefined) {
  if (value == null || value === '') return null
  if (!isPersistedDate(value)) throw new Error(t('时间无效，请重新选择。'))
  return value
}

export const taskDateFields = ['dueAt', 'remindAt', 'occurrenceAt'] as const

/** Old clients recorded free text in optional date fields. Keep every other historical value. */
export function projectHistoryDates<T extends object>(snapshot: T): T {
  let result = snapshot
  for (const key of taskDateFields) {
    const value: unknown = Reflect.get(snapshot, key)
    if (typeof value !== 'string') continue
    const repaired = repairLegacyCalendarDay(value)
    const date = isPersistedDate(repaired) ? repaired : null
    if (date !== value) result = { ...result, [key]: date }
  }
  return result
}
