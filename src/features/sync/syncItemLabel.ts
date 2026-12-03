import { computed, type Ref } from 'vue'
import type { Category, Tag } from '../tags/taxonomyModel'
import type { ChecklistItem } from '../checklists/checklistModel'
import type { Task } from '../tasks/taskModel'
import type { FieldChange } from './fieldMerge'

interface LabelSources {
  tasks: Readonly<Ref<Task[]>>
  deletedTasks: Readonly<Ref<Task[]>>
  checklistItems: Readonly<Ref<ChecklistItem[]>>
  tags: Readonly<Ref<Tag[]>>
  categories: Readonly<Ref<Category[]>>
}

function lookup<T extends { id: string }>(rows: Readonly<Ref<T[]>>) {
  // 从末尾建立映射，重复 ID 与 find 一样保留首项。
  const byId = computed(() => rows.value.reduceRight(
    (index, row) => index.set(row.id, row), new Map<string, T>(),
  ))
  return (id: string, batch: boolean) => batch ? byId.value.get(id) : rows.value.find(row => row.id === id)
}

export function createSyncItemLabel(sources: LabelSources) {
  const active = lookup(sources.tasks)
  const deleted = lookup(sources.deletedTasks)
  const checklist = lookup(sources.checklistItems)
  const tag = lookup(sources.tags)
  const category = lookup(sources.categories)
  return function syncItemLabel({ collection, id }: FieldChange, batch = false): string {
    if (collection === 'tasks') return (active(id, batch) ?? deleted(id, batch))?.title ?? id
    if (collection === 'checklistItems') return checklist(id, batch)?.title ?? id
    if (collection === 'tags') return tag(id, batch)?.name ?? id
    if (collection === 'categories') return category(id, batch)?.name ?? id
    return id
  }
}
