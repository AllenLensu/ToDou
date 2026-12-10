import { newId } from '../../../shared/database/transform'
import { t } from '../../../shared/i18n'
import { computed, onBeforeUnmount, reactive, readonly, shallowRef, watch } from 'vue'
import { TaskDraftSession, type DraftSaveState } from './taskDraftSession'
import { fromLocalDateTime, toLocalDateTime } from '../../../shared/time/localDateTime'
import { parseRecurrenceRule } from '../recurrence/recurrence'
import { emptyDraft, type Draft } from './taskDraftModel'
import type { ReminderSettings } from '../../reminders/reminderModel'
import type { Task, TaskInput } from '../taskModel'

interface DraftSnapshot { draft: Draft; relatedTaskIds: string[] }

const sameValues = (current: readonly unknown[], copy: readonly unknown[]) =>
  current.length === copy.length && copy.every((value, index) => value === current[index])

export interface PreparedDraftSave {
  input: TaskInput
  relatedTaskIds: string[]
  editBatchId: string
  scope: 'this' | 'future' | undefined
  original: Task | undefined
}

interface TaskDraftOptions {
  /** 新草稿和未单独设置提醒的任务所沿用的全局提醒设置。 */
  defaults: ReminderSettings
  /** 当前打开任务的已保存版本；新建时为 undefined。 */
  saved: () => Task | undefined
  ensureReady: () => void
  onBeforePersist: () => void
  persist: (prepared: PreparedDraftSave) => Promise<void>
  onError: (error: unknown) => void
  onInvalid: (message: string) => void
  /** 回收站详情只读，修改不进入保存会话。 */
  editable: () => boolean
}

/** 详情编辑缓冲：程序回填不记为未保存修改，每次载入已保存任务都开始新的编辑批次。 */
export function useTaskDraft(options: TaskDraftOptions) {
  const draft = reactive<Draft>(emptyDraft())
  const relatedTaskIds = shallowRef<string[]>([])
  const saveState = shallowRef<DraftSaveState>('saved')
  const isSaving = shallowRef(false)
  const rescheduleScope = shallowRef<'this' | 'future' | ''>('')
  const needsRescheduleScope = computed(() => {
    const original = options.saved()
    return Boolean(original && (original.recurrenceSeriesId || parseRecurrenceRule(original.recurrenceRule))
      && (draft.dueAt !== toLocalDateTime(original.dueAt) || draft.remindAt !== toLocalDateTime(original.remindAt)))
  })
  let batchId = newId()
  const loading = shallowRef(false)
  let inheritedSettings = JSON.stringify(draft.reminderSettings)

  function toInput(editing: Draft, original: Task | undefined): TaskInput {
    // 存储会添加系列模板；配置未变时原样传回，避免标题等编辑丢失模板元数据。
    let recurrenceRule = editing.recurrenceRule || null
    const previousRule = parseRecurrenceRule(original?.recurrenceRule ?? null)
    const nextRule = parseRecurrenceRule(recurrenceRule)
    if (previousRule && nextRule && JSON.stringify(previousRule) === JSON.stringify(nextRule)) recurrenceRule = original!.recurrenceRule
    return {
      title: editing.title.trim(),
      notes: editing.notes.trim(),
      url: original?.url ?? null,
      priority: editing.priority,
      status: editing.status,
      planDay: editing.planDay || null,
      dueAt: fromLocalDateTime(editing.dueAt, original?.dueAt),
      remindAt: fromLocalDateTime(editing.remindAt, original?.remindAt),
      parentTaskId: editing.parentTaskId || null,
      recurrenceRule,
      recurrenceSeriesId: editing.recurrenceSeriesId.trim() || original?.recurrenceSeriesId || null,
      completionStrategy: editing.completionStrategy || null,
      categoryId: original?.categoryId ?? null,
      tagIds: editing.tagIds,
      reminderSettings: !original?.reminderSettings && JSON.stringify(editing.reminderSettings) === inheritedSettings
        ? null : { ...editing.reminderSettings },
    }
  }

  async function persistSnapshot(snapshot: DraftSnapshot) {
    options.ensureReady()
    const editing = snapshot.draft
    if (!editing.title.trim()) {
      throw new Error(t('标题不能为空，草稿已保留'))
    }
    options.onBeforePersist()
    const scope = rescheduleScope.value || undefined
    if (needsRescheduleScope.value && !scope) {
      throw new Error(t('请先选择本次改期适用于“仅此次”还是“此次及以后”'))
    }
    const original = options.saved()
    const input = toInput(editing, original)
    await options.persist({
      input,
      relatedTaskIds: snapshot.relatedTaskIds,
      editBatchId: batchId,
      scope,
      original,
    })
    // 保存期间改期未再变化时，已用过的改期范围随保存成功清除。
    if (draft.dueAt === editing.dueAt && draft.remindAt === editing.remindAt) {
      rescheduleScope.value = ''
    }
  }

  // 浅引用的关联数组可能由调用方原地修改；复用快照前核对内容，保存时仍从独立 JSON 创建副本。
  let last: { fields: unknown[]; tags: string[]; related: string[]; json: string } | undefined
  function serialize() {
    const fields = [...Object.values(draft), JSON.stringify(draft.reminderSettings)]
    const related = relatedTaskIds.value
    if (!last || !sameValues(fields, last.fields) || !sameValues(draft.tagIds, last.tags) || !sameValues(related, last.related)) {
      last = { fields, tags: [...draft.tagIds], related: [...related], json: JSON.stringify({ draft, relatedTaskIds: related }) }
    }
    return last.json
  }

  const session = new TaskDraftSession<DraftSnapshot>({
    serialize,
    save: persistSnapshot,
    onState: (state) => { saveState.value = state; isSaving.value = state === 'saving' },
    onError: options.onError,
    canSave: () => !needsRescheduleScope.value || Boolean(rescheduleScope.value),
  })
  session.reset(false)

  function quietly(write: () => void) {
    if (loading.value) return write()
    loading.value = true
    try { write() }
    finally { loading.value = false }
  }

  /** 回填后才切换编辑批次，并从最终内容建立基线。 */
  function reset(write: () => void, existing = true) {
    quietly(write)
    batchId = newId()
    session.reset(existing)
  }

  function load(task: Task | undefined, related?: string[]) {
    reset(() => {
      rescheduleScope.value = ''
      Object.assign(draft, task ? {
        title: task.title,
        notes: task.notes ?? '',
        priority: task.priority,
        status: task.status,
        planDay: task.planDay ?? '',
        dueAt: toLocalDateTime(task.dueAt),
        remindAt: toLocalDateTime(task.remindAt),
        parentTaskId: task.parentTaskId ?? '',
        recurrenceRule: task.recurrenceRule ?? '',
        recurrenceSeriesId: task.recurrenceSeriesId ?? '',
        completionStrategy: task.completionStrategy ?? '',
        tagIds: [...task.tagIds],
        reminderSettings: task.reminderSettings ? { ...task.reminderSettings } : { ...options.defaults, followUpMinutes: null },
      } : emptyDraft(options.defaults))
      inheritedSettings = JSON.stringify(draft.reminderSettings)
      if (related) relatedTaskIds.value = related
    }, Boolean(task))
  }

  function chooseRescheduleScope(scope: 'this' | 'future') {
    rescheduleScope.value = scope
    session.changed()
  }

  async function save() {
    if (needsRescheduleScope.value && !rescheduleScope.value) {
      options.onInvalid(t('请先选择本次改期适用于“仅此次”还是“此次及以后”'))
      return false
    }
    if (!draft.title.trim()) {
      saveState.value = 'failed'
      options.onInvalid(t('标题不能为空，草稿已保留'))
      return false
    }
    return session.flush(true)
  }

  watch(() => [draft.dueAt, draft.remindAt], () => {
    if (!loading.value) rescheduleScope.value = ''
  }, { flush: 'sync' })

  // 回填期间只订阅 loading，重新订阅草稿时跳过这次程序变更。
  watch(() => loading.value ? undefined : serialize(), (serialized, previous) => {
    if (serialized !== undefined && previous !== undefined && options.editable()) session.changed(serialized)
  }, { flush: 'sync' })

  onBeforeUnmount(() => session.dispose())

  return {
    draft,
    relatedTaskIds,
    saveState: readonly(saveState),
    isSaving: readonly(isSaving),
    rescheduleScope: readonly(rescheduleScope),
    needsRescheduleScope,
    isDirty: () => session.dirty,
    awaitingReview: () => session.awaitingReview,
    flush: () => session.flush(),
    holdForReview: (existing: boolean) => session.holdForReview(existing),
    load,
    acceptSaved: reset,
    clear: () => load(undefined, []),
    quietly,
    chooseRescheduleScope,
    save,
  }
}
