import type { SqlValue } from '@sqlite.org/sqlite-wasm'

export const textValue = (value: SqlValue | undefined): string | null =>
  value === null || value === undefined ? null : String(value)

/** Decode enum columns from older databases with the caller's compatibility default. */
export function enumReader<T extends string, F extends T | null>(options: readonly T[], fallback: F) {
  return (value: SqlValue | undefined): T | F => {
    const text = textValue(value) as T | null
    return text && options.includes(text) ? text : fallback
  }
}

// 与 SQLite 普通文本绑定一致，在批量 ID 的 JSON 参数中替换孤立 UTF-16 代理项。
export const idsForSql = (ids: string[] | string[][]) => JSON.stringify(ids, (_, value) =>
  typeof value === 'string' ? value.replace(/[\uD800-\uDFFF]/gu, '\uFFFD') : value)

export const newId = () => {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export const nowIso = () => new Date().toISOString()
