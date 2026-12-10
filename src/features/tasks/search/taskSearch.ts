import { t } from '../../../shared/i18n'
// 纯内存规范化索引与命中线索；不用 SQLite FTS 以免改动库结构与中文子串语义，匹配不改原文。
import type { ChecklistItem } from '../../checklists/checklistModel'
import type { Tag } from '../../tags/taxonomyModel'
import type { Task } from '../taskModel'

export type SearchSource = { tasks: readonly Task[]; checklistItems: readonly ChecklistItem[]; tags: readonly Tag[] }
type SearchField = { label: string; text: string; normalized: string; checklistTitle?: string }
export type SearchDocument = { fields: SearchField[]; text: string }
export type SearchPart = { text: string; match: boolean }
export type SearchEvidence = { label: string; parts: SearchPart[] }
const normalize = (text: string) => text.normalize('NFKC').toLowerCase().replaceAll('ς', 'σ')

export function searchTokens(query: string): string[] {
  return [...new Set(normalize(query).split(/\s+/u).filter(Boolean))]
}

/** 随已保存数据的版本建立索引，查询本身不读写 SQLite。 */
export function buildSearchIndex(source: SearchSource, previous?: ReadonlyMap<string, SearchDocument>): Map<string, SearchDocument> {
  const tags = new Map(source.tags.map((item) => [item.id, item.name]))
  const index = new Map<string, SearchDocument>()
  const titleLabel = t('任务标题'), notesLabel = t('任务备注'), tagLabel = t('标签')
  const add = (fields: SearchField[], old: SearchDocument | undefined, label: string, text: string | null | undefined, checklistTitle?: string) => {
    if (!text) return
    const saved = old?.fields[fields.length]
    fields.push(saved?.text === text && saved.label === label && saved.checklistTitle === checklistTitle
      ? saved : { label, text, normalized: normalize(text), checklistTitle })
  }
  for (const task of source.tasks) {
    if (task.deletedAt) continue
    const fields: SearchField[] = []
    const old = previous?.get(task.id)
    add(fields, old, titleLabel, task.title)
    add(fields, old, notesLabel, task.notes)
    for (const id of task.tagIds) add(fields, old, tagLabel, tags.get(id))
    index.set(task.id, { fields, text: '' })
  }
  for (const item of source.checklistItems) {
    const doc = index.get(item.taskId)
    if (!doc || item.deletedAt) continue
    const old = previous?.get(item.taskId)
    add(doc.fields, old, '检查项「{0}」标题', item.title, item.title)
    add(doc.fields, old, '检查项「{0}」备注', item.notes, item.title)
  }
  // 换行分隔字段，避免一个词跨字段边界拼接命中。
  for (const [id, doc] of index) {
    const old = previous?.get(id)
    if (old && old.fields.length === doc.fields.length && doc.fields.every((field, i) => field === old.fields[i])) index.set(id, old)
    else doc.text = doc.fields.map(field => field.normalized).join('\n')
  }
  return index
}

/** 接收 searchTokens 产生的规范化词；所有词都须命中同一任务，但可分布在不同字段，空词组匹配全部。 */
export function searchTaskIds(index: ReadonlyMap<string, SearchDocument>, tokens: readonly string[]): Set<string> {
  const ids = new Set<string>()
  for (const [id, doc] of index) if (tokens.every((token) => doc.text.includes(token))) ids.add(id)
  return ids
}

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

type Range = { start: number; end: number }

const graphemeMaps = new WeakMap<SearchField, ReturnType<typeof graphemeOffsets>>()
function graphemeOffsets(field: SearchField) {
  // 兼容字符可能跨原始字素组合（ㄱ + ㅏ → 가）；先 NFKD 分解并保留原文 UTF-16 范围，再重新分字素。
  let decomposed = ''
  const sourceStarts: number[] = []
  const sourceEnds: number[] = []
  for (const part of segmenter.segment(field.text)) {
    const text = part.segment.normalize('NFKD')
    decomposed += text
    for (let i = 0; i < text.length; i++) { sourceStarts.push(part.index); sourceEnds.push(part.index + part.segment.length) }
  }
  const starts = new Uint32Array(field.normalized.length)
  const ends = new Uint32Array(starts.length)
  let offset = 0
  // 为规范化结果的每个 UTF-16 位置记录完整原始字素范围，与 includes/indexOf 的偏移单位一致。
  for (const part of segmenter.segment(decomposed)) {
    const length = normalize(part.segment).length
    starts.fill(sourceStarts[part.index]!, offset, offset + length)
    ends.fill(sourceEnds[part.index + part.segment.length - 1]!, offset, offset + length)
    offset += length
  }
  const map = { starts, ends }
  graphemeMaps.set(field, map)
  return map
}

/** 每词只呈现首次命中；兼容分解、组合音标或多码元字素通过原文映射定位。 */
function originalRanges(field: SearchField, tokens: readonly string[]) {
  const ranges: Range[] = []
  for (const token of tokens) {
    const at = field.normalized.indexOf(token)
    if (at >= 0) ranges.push({ start: at, end: at + token.length })
  }
  if (!ranges.length) return ranges
  // ASCII、基本汉字、顿句号和全角 ASCII 逐字占一个码元。回车走字素映射，以保留完整 CRLF。
  // 包含命中后的一个码元，以识别末字后面的组合符。后续键入复用同一索引字段的字素映射。
  const end = ranges.reduce((last, range) => Math.max(last, range.end), 0)
  if (/[^\x00-\x0c\x0e-\x7f、。\u4e00-\u9fff\uff01-\uff5e]/u.test(field.text.slice(0, end + 1))) {
    const { starts, ends } = graphemeMaps.get(field) ?? graphemeOffsets(field)
    for (const range of ranges) {
      range.start = starts[range.start]!
      range.end = ends[range.end - 1]!
    }
  }
  ranges.sort((a, b) => a.start - b.start || a.end - b.end)
  const merged: typeof ranges = []
  for (const range of ranges) {
    const last = merged.at(-1)
    if (last && range.start <= last.end) last.end = Math.max(last.end, range.end)
    else merged.push(range)
  }
  return merged
}

/** 分散的查询词各自保留上下文；返回文本片段供 Vue 转义显示，不生成 HTML。 */
export function searchEvidence(doc: SearchDocument, tokens: readonly string[]): SearchEvidence[] {
  if (!tokens.length) return []
  const result: SearchEvidence[] = []
  const uncovered = new Set(tokens)
  for (const field of doc.fields) {
    // 按字段顺序补足各查询词的线索，裁剪窗口重叠时合并上下文。
    const ranges = originalRanges(field, tokens)
    if (!ranges.length) continue
    const label = field.checklistTitle === undefined ? field.label : t(field.label, field.checklistTitle)
    for (let i = 0; i < ranges.length; i++) {
      const range = ranges[i]!
      const start = Math.max(0, range.start - 18)
      let end = Math.min(field.text.length, range.end + 24)
      const hits = [range]
      while (ranges[i + 1] && ranges[i + 1]!.start <= end) {
        hits.push(ranges[++i]!)
        end = Math.min(field.text.length, ranges[i]!.end + 24)
      }
      const parts: SearchPart[] = []
      let cursor = start
      if (start > 0) parts.push({ text: '…', match: false })
      for (const hit of hits) {
        if (hit.start > cursor) parts.push({ text: field.text.slice(cursor, hit.start), match: false })
        parts.push({ text: field.text.slice(hit.start, hit.end), match: true })
        cursor = hit.end
      }
      if (cursor < end) parts.push({ text: field.text.slice(cursor, end), match: false })
      if (end < field.text.length) parts.push({ text: '…', match: false })
      result.push({ label, parts })
    }
    for (const token of tokens) if (field.normalized.includes(token)) uncovered.delete(token)
    // 至少三个片段且所有词都有线索后才停止；三个是停止门槛，不是结果数硬上限。
    if (result.length >= 3 && !uncovered.size) break
  }
  return result
}
