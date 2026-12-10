<script setup lang="ts">
import { t } from '../shared/i18n'

// 根组件只装配顶层布局、作用域上下文与跨栏焦点协议；草稿提交、持久化与同步由工作区协调。
import AppHeader from './shell/AppHeader.vue'
import { useViewportKeyboard } from './shell/useViewportKeyboard'
import AppNav from './shell/AppNav.vue'
import { appViews } from './shell/appViews'
import { useDirectionalViewMotion } from '../shared/ui/useDirectionalViewMotion'
import { useDetailsMotion } from '../shared/ui/useDisclosureMotion'
import TaskShortcutHint from './shell/TaskShortcutHint.vue'
import DraftLeaveGuard from '../features/tasks/editor/DraftLeaveGuard.vue'
import ChecklistPanel from '../features/checklists/ChecklistPanel.vue'
import HistoryPanel from '../features/tasks/history/HistoryPanel.vue'
import StatusBanner from './shell/StatusBanner.vue'
import TaskDetailPanel from '../features/tasks/editor/TaskDetailPanel.vue'
import { useTaskTitleMotion } from '../features/tasks/editor/useTaskTitleMotion'
import TaskTemplates from '../features/templates/TaskTemplates.vue'
import TaskEditorForm from '../features/tasks/editor/TaskEditorForm.vue'
import TaskListPanel from '../features/tasks/list/TaskListPanel.vue'
import AuthorizationReturnLoading from '../features/sync/AuthorizationReturnLoading.vue'
import SettingsView from '../features/settings/SettingsView.vue'
import CategorySettings from '../features/tags/CategorySettings.vue'
import SettingsDataPanel from '../features/recovery/SettingsDataPanel.vue'
import ReminderToast from '../features/reminders/ReminderToast.vue'
import LocalRecoveryPanel from '../features/recovery/LocalRecoveryPanel.vue'
import { useAutoHideScrollbars } from '../shared/ui/useAutoHideScrollbars'
import { useKeyboardShortcuts } from '../features/settings/shortcuts/useKeyboardShortcuts'
import { useDeviceConnection } from '../features/sync/useDeviceConnection'
import { usePwaShortcutHash } from '../features/launch/usePwaShortcutHash'
import { useTaskWorkspace } from './workspace/useTaskWorkspace'
import { provideChecklistActions } from '../features/checklists/checklistContext'
import { provideQuickCapture } from '../features/tasks/capture/quickCaptureContext'
import { provideCloudSync } from '../features/sync/cloudSyncContext'
import { provideNotificationPermission } from '../features/reminders/notificationPermissionContext'
import { provideTaxonomyLookup } from '../features/tags/taxonomyContext'
import { authorizationReturnPhase } from '../features/sync/authorizationReturnLoading'
import { focusExistingTaskDetail, focusVisible, focusWorkspaceList, useWorkspaceFocus } from './workspace/useWorkspaceFocus'
import type { Task } from '../features/tasks/taskModel'
import { computed, nextTick, provide, proxyRefs, shallowRef, useId, useTemplateRef } from 'vue'
import { checklistPreviewKey, quickReminderPreviewKey, reminderRuntimeKey, useReminderQueuePosition } from '../features/reminders/useReminderDisplay'

const props = defineProps<{ returnedFromLogin?: boolean }>()
const workspaceRefs = useTaskWorkspace(props.returnedFromLogin ? 'settings' : 'tasks')
const workspace = proxyRefs(workspaceRefs)
defineExpose({
  prepareWindowHandoff: workspace.prepareWindowHandoff,
  resumeWindowWorkspace: workspace.resumeWindowWorkspace,
})

const reminderPosition = useReminderQueuePosition(workspaceRefs.reminderQueue)
provide(reminderRuntimeKey, workspaceRefs.reminderRuntime)
provide(checklistPreviewKey, workspace.previewChecklist)
provide(quickReminderPreviewKey, workspace.previewQuickReminder)
provideNotificationPermission(workspaceRefs.notificationPermission, workspace.requestNotifications)
provideTaxonomyLookup(workspaceRefs.tags)
provideQuickCapture(workspace.quickCapture, workspaceRefs.isDatabaseReady)
provideChecklistActions({
  addItem: workspace.addChecklistItem,
  saveItem: workspace.saveChecklistItem,
  toggleItem: workspace.toggleChecklist,
  removeItem: workspace.removeChecklist,
})
provideCloudSync({
  sync: workspace.deviceSync,
  sharedRestore: workspace.sharedRestore,
  syncItemLabel: workspace.syncItemLabel,
})

usePwaShortcutHash({
  ready: () => !workspace.windowSuspended && workspace.isDatabaseReady && !workspace.isLoading && !workspace.isNavigating &&
    !workspace.isMutating && !workspace.quickAddBusy && !workspace.recoveryRequired,
  onShortcut: workspace.openShortcut,
})

let lastDraftField: HTMLElement | null = null
function rememberDraftField(event: FocusEvent) {
  const target = event.target
  if (target instanceof HTMLElement && target.matches('input, textarea, select, [role="radio"], [role="combobox"], .nothing-picker-trigger') &&
      target.closest('.task-detail-body, .capture-panel')) lastDraftField = target
}

async function resumeDraftEditing() {
  workspace.continueEditing()
  await nextTick()
  if (!focusVisible(lastDraftField)) {
    focusVisible(document.getElementById('todou-task-title')) || focusVisible(document.getElementById('todou-quick-add'))
  }
}

const openSyncSettings = shallowRef(false)
function openView(next: typeof workspace.view, cloud = false) {
  openSyncSettings.value = cloud
  return workspace.changeView(next)
}

const { busy: connectionBusy, failed: connectionFailed, message: connectionMessage, returnedToOneDrive } = useDeviceConnection()
const connectionPanelVisible = computed(() => workspace.view === 'settings' && !workspace.recoveryRequired &&
  (workspace.isDatabaseReady || workspace.windowSuspended))
const returnPhase = computed(() => (connectionPanelVisible.value || workspace.view !== 'settings')
  ? 'idle'
  : authorizationReturnPhase(returnedToOneDrive.value, connectionBusy.value, connectionMessage.value))
const canRetryDatabase = computed(() => !workspace.windowSuspended && (!workspace.isDatabaseReady || workspace.recoveryRequired) && !workspace.isLoading)
const templatesBusy = computed(() => workspace.isMutating || workspace.isNavigating || !workspace.isDatabaseReady)
const editorBusy = computed(() => workspace.isLoading || workspace.isNavigating || workspace.isMutating)
const taskFormId = useId()
const hasTaskDetail = computed(() => workspace.view !== 'settings' && workspace.detailMode !== 'empty')
const { keyboardOpen, viewportHeight } = useViewportKeyboard()
const detailTaskTitle = computed(() => {
  const savedTitle = workspace.selectedTask?.title
  return workspace.showTrash ? savedTitle : workspace.draft.title.trim() || savedTitle
})
const canRestoreHistory = computed(() => workspace.saveState === 'saved' && !workspace.isNavigating && !workspace.isMutating && !workspace.needsRescheduleScope)
const hasPendingWorkspaceDraft = computed(() => workspace.hasUnsavedDrafts())

const mainContent = useTemplateRef<HTMLElement>('mainContent')
useDetailsMotion(mainContent)
useAutoHideScrollbars()
useDirectionalViewMotion({
  resolveTarget: () => mainContent.value?.querySelector<HTMLElement>(
    workspace.view === 'settings' ? ':scope > .settings-view' : ':scope > .workspace',
  ) ?? null,
  active: () => workspace.view,
  order: appViews.map(item => item.value),
  offsetPx: 14,
  desktopDurationMs: 200,
  narrowDurationMs: 260,
  keyboardDurationMs: 120,
  startOpacity: 0.72,
})
useTaskTitleMotion(workspaceRefs.view, workspaceRefs.detailMode, workspaceRefs.selectedId, workspaceRefs.pendingNavigation)
useWorkspaceFocus({
  view: workspaceRefs.view,
  entries: workspaceRefs.visibleEntries,
  selectedId: workspaceRefs.selectedId,
  detailMode: workspaceRefs.detailMode,
  isBusy: () => workspace.isNavigating || workspace.isMutating,
})

useKeyboardShortcuts({
  suspended: workspaceRefs.windowSuspended,
  view: workspaceRefs.view,
  entries: workspaceRefs.visibleEntries,
  selectedId: workspaceRefs.selectedId,
  isEditing: () => workspace.detailMode !== 'empty',
  select: workspace.selectTask,
  toggleComplete: (task) => workspace.setStatus(task, task.status === 'completed' ? 'todo' : 'completed'),
  remove: workspace.removeTask,
  close: workspace.resetDraft,
  save: workspace.saveTask,
})

async function openSearchResult(task: Task, target: 'list' | 'detail') {
  await workspace.selectTask(task)
  // selectTask 完成不代表导航成功；草稿保护或异步失效后，须先核对实际选中项和待处理导航。
  if (workspace.selectedId !== task.id || workspace.pendingNavigation) return
  // 等待详情及虚拟列表目标行挂载，避免焦点查询命中旧 DOM。
  await nextTick()
  // 窄屏打开详情后列表会隐藏，即使从方向键进入也不能把焦点留在列表。
  if (target === 'detail' || window.matchMedia('(max-width: 820px)').matches) {
    focusExistingTaskDetail()
  } else focusWorkspaceList(workspace.visibleEntries.map(({ task }) => task.id), task.id)
}
</script>

<template>
  <div class="app-shell tw:flex tw:flex-col tw:h-[100vh] tw:supports-[height:100dvh]:h-dvh tw:max-w-[1360px] tw:my-0 tw:mx-auto tw:pt-[calc(var(--space-lg)+env(safe-area-inset-top))] tw:px-[56px] tw:pb-lg tw:le-1040:ge-821:px-lg tw:le-820:pt-[calc(var(--space-sm)+env(safe-area-inset-top))] tw:le-820:px-[22px] tw:le-820:pb-0 tw:le-500:[&&]:px-sm"
    :class="{ 'has-task-detail': hasTaskDetail, 'keyboard-open': keyboardOpen }"
    :style="{ '--editor-viewport-height': viewportHeight ? viewportHeight + 'px' : undefined }">
    <a href="#todou-main-content" class="skip-link">{{ t('跳至主要内容') }}</a>
    <AppHeader :counts="workspace.headerCounts" :next-reminder="workspace.nextReminder" :now="workspace.now" :reminding="Boolean(workspace.activeReminder)" />
    <AppNav :current-view="workspace.view" :trash-count="workspace.deletedTasks.length" @select-view="openView" />
    <StatusBanner
      :error-message="workspace.errorMessage"
      :status-message="workspace.statusMessage"
      :save-state="workspace.saveState"
      :detail-mode="workspace.detailMode"
      :is-loading="workspace.isLoading"
      :needs-reschedule-scope="workspace.needsRescheduleScope"
      :has-pending-draft="hasPendingWorkspaceDraft"
      :can-retry="canRetryDatabase"
      :action-label="workspace.undoAvailable ? t('撤销') : ''"
      :sync-error-active="workspace.isDatabaseReady && workspace.view !== 'settings'"
      :reminding="Boolean(workspace.activeReminder)"
      @retry="workspace.retryInitialization"
      @action="workspace.undoRemove"
      @open-sync-settings="openView('settings', true)"
    />
    <main id="todou-main-content" ref="mainContent" @focusin="rememberDraftField" class="app-main tw:flex tw:flex-col tw:flex-1 tw:min-h-0" tabindex="-1">
    <LocalRecoveryPanel v-if="canRetryDatabase" :recovery="workspace.localRecovery" :saving="workspace.isSaving" />
    <DraftLeaveGuard :open="Boolean(workspace.pendingNavigation)" @continue-editing="resumeDraftEditing" @discard="workspace.discardChanges" />
    <ReminderToast :event="workspace.activeReminder" :position="reminderPosition" :busy="workspace.reminderActionBusy" :notification-error="workspace.notificationError" @snooze="workspace.snoozeReminder" @snooze-until="workspace.snoozeReminderUntil" @dismiss="workspace.dismissReminder" @complete="workspace.completeReminder" />

    <AuthorizationReturnLoading v-if="returnPhase === 'loading'" class="tw:mt-lg" />
    <p v-else-if="returnPhase === 'result'" class="inline-status tw:mt-lg tw:min-h-[24px] tw:font-data tw:text-label tw:font-normal tw:leading-[normal] tw:tracking-[.03em] tw:[overflow-wrap:anywhere]" :class="connectionFailed ? 'error tw:text-accent-text' : 'tw:text-muted'" :role="connectionFailed ? 'alert' : 'status'">{{ connectionMessage }}</p>
    <SettingsView
      v-if="connectionPanelVisible"
      :show-cloud="openSyncSettings || returnedToOneDrive"
      :ui-theme="workspace.uiTheme"
      :tag-count="workspace.tags.length"
      :default-follow-up-minutes="workspace.reminderSettings.followUpMinutes"
      :last-backup-at="workspace.backups.lastBackupAt.value"
      :is-saving="workspace.isSaving"
      :is-database-ready="workspace.isDatabaseReady"
      @update-theme="workspace.saveUiTheme"
      @update-default-follow-up="workspace.updateDefaultFollowUpMinutes"
    >
      <template #dataBackup>
        <SettingsDataPanel
          :backups="workspace.backups"
          :recovery="workspace.localRecovery"
          :is-saving="workspace.isSaving"
          :is-database-ready="workspace.isDatabaseReady"
          @export-data="workspace.exportLocalData"
        />
      </template>
      <template #tags>
        <CategorySettings
          :tags="workspace.tags"
          :default-completion-strategy="workspace.defaultCompletionStrategy"
          :disabled="workspace.isSaving || !workspace.isDatabaseReady"
          :edit-tag="workspace.editTag"
          @update-default-strategy="workspace.updateDefaultCompletionStrategy"
        />
      </template>
    </SettingsView>

    <section v-else-if="workspace.view !== 'settings'" class="workspace tw:grid tw:grid-cols-[minmax(300px,.8fr)_minmax(420px,1.2fr)] tw:gap-x-2xl tw:le-1040:grid-cols-[minmax(280px,.85fr)_minmax(360px,1.15fr)] tw:le-1040:gap-x-xl tw:[&.workspace-list-only:not(:has(>.task-detail-exiting))]:grid-cols-[minmax(0,1fr)] tw:le-820:block" :class="{ 'workspace-list-only': workspace.detailMode === 'empty' }" :aria-label="t('本地任务工作区')">
      <TaskListPanel
        :search-query="workspace.searchQuery"
        :list-filter="workspace.listFilter"
        :search-tokens="workspace.searchTokens"
        :search-active="workspace.searchActive"
        :filters="workspace.filterPresets"
        :tags="workspace.tags"
        :search-index="workspace.searchIndex"
        :now="workspace.now"
        :entries="workspace.visibleEntries"
        :list-tasks="workspace.tasks"
        :deleted-tasks="workspace.deletedTasks"
        :visible-checklist-items="workspace.visibleChecklistItems"
        :selected-id="workspace.selectedId"
        :show-trash="workspace.showTrash"
        :is-loading="workspace.isLoading"
        :covered-by-detail="hasTaskDetail"
        @update:search-query="workspace.setSearchQuery"
        @select-filter="workspace.changeListFilter"
        @new-task="workspace.startNewTask"
        @select-task="workspace.selectTask"
        @open-search-result="openSearchResult"
        @set-status="workspace.setStatus"
        @restore-task="workspace.restoreTask"
        @permanently-delete-task="workspace.permanentlyDeleteTask"
        @remove-task="workspace.removeTask"
      >
        <template #templates>
          <TaskTemplates :templates="workspace.templates" :busy="templatesBusy" @apply="workspace.applyTemplate" @remove="workspace.deleteTemplate" />
        </template>
      </TaskListPanel>

      <TaskDetailPanel :mode="workspace.detailMode" :in-trash="workspace.showTrash" :task-title="detailTaskTitle"
        :form-id="taskFormId" :busy="editorBusy" :saving="workspace.isSaving" @close="workspace.resetDraft">
        <TaskEditorForm
          :id="taskFormId"
          v-model:related-task-ids="workspace.relatedTaskIds"
          :draft="workspace.draft"
          :selected-id="workspace.selectedId"
          :tags="workspace.tags"
          :available-related-tasks="workspace.availableRelatedTasks"
          :saved-task="workspace.selectedTask"
          :runtime="workspace.selectedId ? workspace.reminderRuntime['task:' + workspace.selectedId] : undefined"
          :now="workspace.now"
          :add-tag="workspace.addTag"
          :save-state="workspace.saveState"
          :reschedule-scope="workspace.rescheduleScope"
          :needs-reschedule-scope="workspace.needsRescheduleScope"
          :is-loading="editorBusy || workspace.showTrash"
          :inherited-follow-up-minutes="workspace.inheritedFollowUpMinutes"
          @update:reschedule-scope="workspace.chooseRescheduleScope"
          @open-related-task="workspace.selectTask"
          @submit="workspace.saveTask"
          @create-occurrence="workspace.createOccurrence"
        />

        <template #extras>
          <TaskTemplates v-if="workspace.selectedTask" :templates="workspace.templates" :source="workspace.selectedTask" :busy="workspace.isMutating || workspace.isNavigating || workspace.isSaving" @save="workspace.saveTemplate" />
          <ChecklistPanel
            :key="workspace.selectedId ?? undefined"
            :selected-id="workspace.selectedId"
            :items="workspace.checklistItems"
            :parent-status="workspace.selectedTask?.status"
          />

          <HistoryPanel
            :entries="workspace.history"
            :current="workspace.selectedTask"
            :other-tasks="workspace.availableRelatedTasks"
            :categories="workspace.categories"
            :tags="workspace.tags"
            :can-restore="canRestoreHistory"
            :can-restore-field="!editorBusy && !workspace.recoveryRequired"
            @restore="workspace.restoreHistory"
          />
        </template>
      </TaskDetailPanel>
    </section>
    <TaskShortcutHint v-if="workspace.view !== 'settings' && !workspace.isLoading && workspace.visibleEntries.length" :show-trash="workspace.showTrash" />
    </main>
  </div>
</template>
