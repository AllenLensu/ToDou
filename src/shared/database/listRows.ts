import type { Database, SqlValue } from '@sqlite.org/sqlite-wasm'
import type { SqlRow } from './types'

/** 每行只从 WASM 取一次字符串，逐行解码，不拼接整份清单。 */
export function listRows(db: Database, sql: string, bind?: Record<string, SqlValue | undefined>): SqlRow[] {
  const statement = db.prepare(sql)
  let columns: string[]
  try {
    columns = statement.getColumnNames([])
  } finally {
    statement.finalize()
  }
  if (new Set(columns.map(name => name.toLowerCase())).size !== columns.length) return db.selectObjects(sql, bind)
  const refs = columns.map(name => 'q."' + name.replaceAll('"', '""') + '"')
  // SQLite 文本、NULL、可精确表示的整数与 JSON 等价；遇到 BLOB、浮点或大整数直接用普通读法。
  const lossless = refs.map(ref => `(typeof(${ref}) IN ('text','null') OR
    (typeof(${ref}) = 'integer' AND ${ref} BETWEEN -9007199254740991 AND 9007199254740991))`).join(' AND ')
  try {
    const rows: SqlRow[] = []
    let supported = true
    db.exec({
      sql: `SELECT CASE WHEN ${lossless} THEN json_array(${refs.join(',')}) END FROM (${sql}) AS q`,
      bind, rowMode: 0,
      callback(value) {
        // 普通读法对每个 SQLite 字符串独立解码，开头的 UTF-8 BOM 不进入应用字段。
        if (typeof value !== 'string' || value.includes('\uFEFF')) { supported = false; return false }
        const values: SqlValue[] = JSON.parse(value)
        const row: SqlRow = Object.create(null)
        for (let i = 0; i < columns.length; i++) row[columns[i]!] = values[i]!
        rows.push(row)
      },
    })
    if (supported) return rows
  } catch {
    // 旧库的超长行或额外列可能超过 JSON 函数上限。原查询保留读取能力和数据库自身的报错。
  }
  return db.selectObjects(sql, bind)
}
