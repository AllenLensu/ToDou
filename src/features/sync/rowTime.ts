import { hasDateOffset } from '../../shared/time/persistedDate'

// Legacy row clocks have no device zone. Use UTC on every replica; due/reminder wall times keep their own semantics.
export function rowTimeMillis(clock: string): number {
  return Date.parse(hasDateOffset(clock) ? clock : clock + 'Z')
}

export function compareRowTime(left: string, right: string): number {
  const leftTime = rowTimeMillis(left)
  const rightTime = rowTimeMillis(right)
  return Number.isFinite(leftTime) && Number.isFinite(rightTime)
    ? leftTime - rightTime
    : left < right ? -1 : left > right ? 1 : 0
}
