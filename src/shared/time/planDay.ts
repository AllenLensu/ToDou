import { t } from '../i18n'

/** A local Gregorian calendar day, independent of a time or UTC offset. */
export function isPlanDay(value: unknown): value is string {
  if (typeof value !== 'string' || value.length !== 10 || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false
  const midnight = new Date(value + 'T00:00:00Z')
  return Number.isFinite(midnight.getTime()) && midnight.toISOString().slice(0, 10) === value
}

export function optionalPlanDay(value: unknown): string | null {
  if (value == null) return null
  if (!isPlanDay(value)) throw new Error(t('计划日期无效，请使用 YYYY-MM-DD。'))
  return value
}
