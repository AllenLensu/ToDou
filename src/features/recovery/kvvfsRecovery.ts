import { newId } from '../../shared/database/transform'
import { t } from '../../shared/i18n'
import type { Sqlite3Static } from '@sqlite.org/sqlite-wasm'
import { restoreSerializedDatabase } from '../../shared/database/database'
import type { RecoveryStorage } from './recovery'
import type { CopyArchive } from '../../shared/database/kvvfsArchive'

/** 调用方须持有应用锁、排空并关闭工作区，传入已校验镜像；此处不负责完整内容校验。 */
export function createKvvfsRecoveryStorage(sqlite: Sqlite3Static, copies: CopyArchive): RecoveryStorage {
  return {
    list: () => copies.list(),
    readCopy: name => copies.readCopy(name),
    async replace(bytes) {
      const source = restoreSerializedDatabase(sqlite, bytes)
      const api = sqlite.capi
      try {
        const destination = new sqlite.oo1.JsStorageDb('local')
        try {
          const previous = api.sqlite3_js_db_export(destination)
          const preservedCopy = previous.length ? `todou.before-recovery-${Date.now()}-${newId()}.sqlite3` : null
          // 原镜像进入独立的副本归档后才允许修改 kvvfs；归档失败会直接退出，不尝试替换。
          if (preservedCopy) await copies.preserve(preservedCopy, previous)
          // 经 SQLite backup 写入 JsStorageDb 的 Web Storage，而非把镜像当作单个存储键覆盖。
          const backup = api.sqlite3_backup_init(destination, 'main', source, 'main')
          if (!backup) throw new Error(t('无法开始替换本地数据库：{0}', api.sqlite3_errmsg(destination)))
          let step, finished
          try { step = api.sqlite3_backup_step(backup, -1) }
          finally { finished = api.sqlite3_backup_finish(backup) }
          if (step !== api.SQLITE_DONE || finished !== api.SQLITE_OK) {
            throw new Error(t('替换本地数据库失败：{0}', api.sqlite3_errmsg(destination)))
          }
          return { preservedCopy }
        } finally { destination.close() }
      } finally { source.close() }
    },
  }
}
