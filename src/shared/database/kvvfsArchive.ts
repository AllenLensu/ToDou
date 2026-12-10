import { t } from '../i18n'

export interface CopyArchive {
  list(): Promise<{ name: string; byteLength: number }[]>
  readCopy(name: string): Promise<Uint8Array>
  preserve(name: string, bytes: Uint8Array): Promise<void>
}

/** 恢复副本放入 IndexedDB，避开 kvvfs 使用的较小 Web Storage 配额；等事务完成才确认保存。 */
export function indexedRecoveryCopies(factory: IDBFactory): CopyArchive {
  type Copy = { name: string; image: Blob }
  async function request<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const opening = factory.open('todou-kvvfs-recovery', 1)
      opening.onupgradeneeded = () => opening.result.createObjectStore('copies', { keyPath: 'name' })
      opening.onsuccess = () => resolve(opening.result)
      opening.onerror = () => reject(opening.error)
    })
    try {
      return await new Promise<T>((resolve, reject) => {
        const tx = db.transaction('copies', mode, mode === 'readwrite' ? { durability: 'strict' } : undefined)
        const operation = action(tx.objectStore('copies'))
        tx.oncomplete = () => resolve(operation.result)
        tx.onabort = () => reject(tx.error ?? operation.error ?? new Error(t('恢复副本未保存。')))
      })
    } finally { db.close() }
  }
  return {
    async list() {
      const copies: Copy[] = await request('readonly', store => store.getAll())
      return copies.map(copy => ({ name: copy.name, byteLength: copy.image.size })).sort((a, b) => b.name.localeCompare(a.name))
    },
    async readCopy(name) {
      const copy: Copy | undefined = await request('readonly', store => store.get(name))
      if (!copy) throw new Error(t('找不到该本地恢复副本。'))
      return new Uint8Array(await copy.image.arrayBuffer())
    },
    async preserve(name, bytes) {
      const image = new Blob([new Uint8Array(bytes)])
      await request('readwrite', store => store.add({ name, image }))
    },
  }
}
