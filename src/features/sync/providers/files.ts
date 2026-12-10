import { newId } from '../../../shared/database/transform'
import { t } from '../../../shared/i18n'
// 限定同步目录内的文本文件接口；具体网盘负责鉴权、目录约束和 HTTP 状态处理。
export interface RemoteFiles {
  remainingSlots?(): number
  freshList?(): Promise<string[]>
  rootFiles?: RemoteFiles
  list(): Promise<string[]>
  read(name: string): Promise<string | null>
  write(name: string, content: string): Promise<void>
  /** Consume the source by atomically renaming it to an absent destination in the same directory. */
  publishOnce?(source: string, destination: string): Promise<void>
  remove(name: string): Promise<void>
}

export function guardedFiles(files: RemoteFiles, check: () => void): RemoteFiles {
  return {
    remainingSlots: files.remainingSlots,
    list() { check(); return files.list() },
    read(name) { check(); return files.read(name) },
    write(name, data) { check(); return files.write(name, data) },
    publishOnce: files.publishOnce && ((source, destination) => { check(); return files.publishOnce!(source, destination) }),
    remove(name) { check(); return files.remove(name) },
  }
}

/** 一次目录清单用于整轮交换；恢复代次和扩展协议按前缀隔离文件。 */
export function listedFiles(files: RemoteFiles, names: string[], prefix = ''): RemoteFiles {
  return {
    remainingSlots: files.remainingSlots,
    rootFiles: files.rootFiles ?? files,
    freshList: async () => {
      const latest = await (files.freshList?.() ?? files.list())
      return prefix ? latest.filter(name => name.startsWith(prefix)).map(name => name.slice(prefix.length)) : latest
    },
    list: async () => prefix ? names.filter(name => name.startsWith(prefix)).map(name => name.slice(prefix.length)) : names,
    read: name => files.read(prefix + name),
    write: (name, data) => files.write(prefix + name, data),
    publishOnce: files.publishOnce && ((source, destination) => files.publishOnce!(prefix + source, prefix + destination)),
    remove: name => files.remove(prefix + name),
  }
}

// 只接受单层文件名，不接收路径或 URL；这里只校验名称字符，协议版本由交换层判断。
export const validName = (name: string) => /^[a-z0-9][a-z0-9._-]{0,199}$/i.test(name)

export function fileName(name: string) {
  if (!validName(name)) throw new Error(t('同步文件名无效。'))
  return name
}

// 会创建、读回、列出并删除临时文件；只证明目录读写能力，不代表完整同步已验收。
export async function probeFiles(files: RemoteFiles) {
  const name = 'todou-probe-' + newId() + '.json'
  const contents = JSON.stringify({ test: 'ToDou 读写检查', nonce: newId() })
  await files.write(name, contents)
  try {
    if (await files.read(name) !== contents) throw new Error(t('网盘返回的测试文件内容与写入内容不同。'))
    if (!(await files.list()).includes(name)) throw new Error(t('网盘目录列表没有包含刚写入的测试文件。'))
  } catch (primaryError) {
    try {
      await files.remove(name)
    } catch (cleanupError) {
      if (primaryError instanceof Error && cleanupError instanceof Error) {
        throw new Error(t('{0} 临时文件清理也失败。{1}', primaryError.message, cleanupError.message), { cause: primaryError })
      }
    }
    throw primaryError
  }
  await files.remove(name)
}
