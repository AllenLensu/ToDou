<script setup lang="ts">
import { computed, nextTick, shallowRef, useTemplateRef, watch } from 'vue'
import { feedbackText, getLocale, t } from '../../shared/i18n'
import type { DraftSaveState } from '../../features/tasks/editor/taskDraftSession'
import { syncFeedbackText } from '../../features/sync/connectionFeedback'
import type { DeviceSyncControls } from '../../features/sync/useDeviceSync'
import { useOptionalCloudSync } from '../../features/sync/cloudSyncContext'

// 统一常驻全局状态行：本地错误、工作区提示、编辑保存态与可回看的网盘同步失败槽位互不覆盖。
const props = withDefaults(defineProps<{
  errorMessage: string
  statusMessage: string
  /** 当前编辑草稿的保存状态。 */
  saveState?: DraftSaveState
  /** 当前任务详情模式：empty | create | edit。 */
  detailMode?: 'empty' | 'create' | 'edit'
  /** 本地数据库是否正在初始化。 */
  isLoading?: boolean
  /** 重复任务改期尚未选择影响范围。 */
  needsRescheduleScope?: boolean
  /** 快速新建或检查项等非详情表单是否存在未提交草稿。 */
  hasPendingDraft?: boolean
  /** 由父级根据数据库状态和忙碌状态决定是否提供重新打开入口。 */
  canRetry?: boolean
  /** 普通状态旁的可选操作（当前用于删除后撤销）；错误分支不展示它。 */
  actionLabel?: string
  /** 可选同步控制器；未显式传入时从 CloudSyncContext 读取。 */
  sync?: DeviceSyncControls
  /** 当前视图是否展示网盘同步错误槽位（任务、回收站为 true，设置页为 false）。 */
  syncErrorActive?: boolean
  /** 正在响铃时顶栏降红，避免与 ReminderToast 形成双红焦点竞争。 */
  reminding?: boolean
}>(), {
  syncErrorActive: true,
  reminding: false,
})

const emit = defineEmits<{
  retry: []
  action: []
  'open-sync-settings': []
}>()

const cloud = useOptionalCloudSync()
const resolvedSync = computed(() => props.sync ?? cloud?.sync)

/** 以原始错误文本组合追踪错误事件，避免切换界面语言误把已收起的旧错误重新展开。 */
const syncMessages = computed(() => {
  const s = resolvedSync.value
  return s ? [s.message, s.statusError].filter(Boolean) : []
})
const syncErrorKey = computed(() => syncMessages.value.join('\0'))
const syncErrorText = computed(() => syncMessages.value.map(syncFeedbackText).join(getLocale() === 'en' ? ' ' : '；'))
const syncHeadingLabel = computed(() => !resolvedSync.value?.message && resolvedSync.value?.statusError
  ? t('网盘同步状态暂不可读')
  : t('网盘同步未完成'))
const canRetrySync = computed(() => Boolean(resolvedSync.value?.scope && resolvedSync.value?.enabled))
const hasSyncError = computed(() => Boolean(props.syncErrorActive && resolvedSync.value && !resolvedSync.value.busy && syncErrorKey.value))

const syncExpanded = shallowRef(false)
const syncRecallButton = useTemplateRef<HTMLButtonElement>('syncRecallButton')
const syncDismissButton = useTemplateRef<HTMLButtonElement>('syncDismissButton')

watch(
  [syncErrorKey, () => Boolean(resolvedSync.value?.busy), () => props.syncErrorActive],
  ([key, busy, active], previous) => {
    if (!key || !active || busy) {
      syncExpanded.value = false
      return
    }
    // 仅新错误或刚结束的失败尝试自动展开；从设置页返回或收起后保留顶栏回看入口。
    if (key !== previous?.[0] || previous?.[1]) {
      syncExpanded.value = true
    }
  },
  { immediate: true },
)

async function dismissSyncError() {
  syncExpanded.value = false
  await nextTick()
  syncRecallButton.value?.focus?.()
}

async function reopenSyncError() {
  if (!hasSyncError.value) return
  syncExpanded.value = true
  await nextTick()
  syncDismissButton.value?.focus?.()
}

function retrySync() {
  syncExpanded.value = false
  if (canRetrySync.value) void resolvedSync.value?.synchronize()
  else emit('open-sync-settings')
}

function openSyncSettings() {
  syncExpanded.value = false
  emit('open-sync-settings')
}

interface EditIndicator {
  text: string
  tone: 'muted' | 'active' | 'error'
  state: 'idle' | 'pending' | 'saving' | 'saved' | 'failed'
}

const editIndicator = computed<EditIndicator | null>(() => {
  if (props.detailMode && props.detailMode !== 'empty') {
    if (props.saveState === 'failed') return { text: t('[保存失败]'), tone: 'error', state: 'failed' }
    if (props.saveState === 'saving') return { text: t('[保存中…]'), tone: 'active', state: 'saving' }
    if (props.needsRescheduleScope) return { text: t('[待选择改期范围]'), tone: 'active', state: 'pending' }
    if (props.detailMode === 'create' && props.saveState === 'pending') return { text: t('[新任务待创建]'), tone: 'active', state: 'pending' }
    if (props.saveState === 'pending') return { text: t('[待保存]'), tone: 'active', state: 'pending' }
    // 常态「已保存」已由详情标题旁的 #todou-task-save-state 展示，顶栏状态行不再重复占位。
    return null
  }
  if (props.hasPendingDraft) return { text: t('[草稿待提交]'), tone: 'active', state: 'pending' }
  return null
})

const isIdle = computed(() => !props.errorMessage && !props.statusMessage && !props.isLoading && !editIndicator.value && !hasSyncError.value)
const fieldSaveOnly = computed(() => !hasSyncError.value && props.detailMode === 'edit' && !props.statusMessage && !props.isLoading &&
  !props.needsRescheduleScope && (props.saveState === 'pending' || props.saveState === 'saving'))

const primaryText = computed(() => {
  if (props.statusMessage) return props.statusMessage
  if (props.isLoading) return t('[OPENING LOCAL DATABASE]')
  if (editIndicator.value) return editIndicator.value.text
  return t('[就绪]')
})

const primaryTone = computed<'dim' | 'muted' | 'active' | 'error'>(() => {
  if (props.statusMessage) return 'muted'
  if (props.isLoading) return 'muted'
  if (editIndicator.value) return editIndicator.value.tone
  return 'dim'
})

const secondaryEditIndicator = computed<EditIndicator | null>(() => {
  if (!props.statusMessage || !editIndicator.value) return null
  return editIndicator.value.state === 'pending' || editIndicator.value.state === 'saving' || editIndicator.value.state === 'failed'
    ? editIndicator.value
    : null
})
</script>

<template>
  <div
    class="inline-status status-banner tw:flex tw:flex-col tw:gap-xs tw:[font:var(--type-label)_var(--font-data)] tw:tracking-[.03em]"
    :class="errorMessage ? 'error tw:text-accent-text' : primaryTone === 'error' ? 'tw:text-accent-text' : primaryTone === 'active' ? 'tw:text-text' : primaryTone === 'dim' ? 'tw:text-dim' : 'tw:text-muted'"
    :data-status-tone="errorMessage ? 'error' : primaryTone"
    :data-edit-state="editIndicator?.state ?? 'idle'"
    :data-field-save-only="fieldSaveOnly || undefined"
    :data-idle="isIdle ? 'true' : undefined"
    :data-sync-error="hasSyncError ? (syncExpanded ? 'open' : 'collapsed') : undefined"
    :tabindex="errorMessage || (hasSyncError && syncExpanded) ? 0 : undefined"
  >
    <div v-if="errorMessage" class="status-primary-row tw:flex tw:items-center tw:flex-wrap tw:gap-[12px] tw:text-accent-text">
      <span :key="errorMessage" class="status-feedback" role="alert">{{ t('[错误] {0}', feedbackText(errorMessage)) }}</span>
      <button v-if="canRetry" type="button" class="button button-danger status-retry tw:text-accent-text tw:[&:hover]:text-accent-text tw:[&:hover]:opacity-100" @click="$emit('retry')">
        {{ t('重新打开本地数据') }}
      </button>
    </div>
    <div v-else class="status-primary-row tw:flex tw:items-center tw:flex-wrap tw:gap-[12px]">
      <span class="tw:inline-flex tw:items-center tw:flex-wrap tw:gap-[12px]" role="status" aria-live="polite">
        <span :key="statusMessage" :class="{ 'status-feedback': statusMessage }">{{ primaryText }}</span>
        <span v-if="secondaryEditIndicator" class="status-edit-chip" :class="secondaryEditIndicator.tone === 'error' ? 'tw:text-accent-text' : 'tw:text-text'" :data-edit-state="secondaryEditIndicator.state">{{ secondaryEditIndicator.text }}</span>
      </span>
      <button v-if="statusMessage && actionLabel" type="button" class="button button-quiet status-action" @click="$emit('action')">{{ actionLabel }}</button>
    </div>

    <div
      v-if="hasSyncError && syncExpanded"
      class="status-sync-error tw:flex tw:items-start tw:justify-between tw:flex-wrap tw:gap-sm tw:py-xs tw:px-sm tw:border-0 tw:border-l-[2px] tw:border-solid tw:bg-surface tw:text-text"
      :class="reminding ? 'tw:border-l-line-visible' : 'tw:border-l-accent'"
      :aria-label="t('网盘同步错误')"
      @keydown.esc.stop.prevent="dismissSyncError"
    >
      <div class="status-sync-body tw:min-w-0 tw:flex-1" role="alert" aria-live="assertive" aria-atomic="true">
        <span class="status-sync-kicker tw:inline-flex tw:items-center tw:gap-[6px] tw:tracking-[.08em] tw:uppercase" :class="reminding ? 'tw:text-muted' : 'tw:text-accent-text'">
          {{ syncHeadingLabel }}
        </span>
        <p class="status-sync-message tw:mt-[2px] tw:mb-0 tw:text-text tw:font-ui tw:leading-[1.5] tw:[overflow-wrap:anywhere]">{{ syncErrorText }}</p>
      </div>
      <div class="status-sync-actions tw:flex tw:shrink-0 tw:flex-wrap tw:items-center tw:gap-xs">
        <button
          v-if="canRetrySync"
          type="button"
          class="button button-quiet touch-target tw:shrink-0 tw:py-[8px] tw:px-[14px]"
          :disabled="resolvedSync?.busy"
          @click="retrySync"
        >{{ t('重试同步') }}</button>
        <button
          type="button"
          class="button button-link touch-target"
          @click="openSyncSettings"
        >{{ t('同步设置') }}</button>
        <button
          ref="syncDismissButton"
          type="button"
          class="button button-link touch-target"
          :aria-label="t('关闭提示')"
          @click="dismissSyncError"
        >{{ t('关闭同步提示') }}</button>
      </div>
    </div>

    <div
      v-else-if="hasSyncError"
      class="status-sync-collapsed tw:flex tw:items-center tw:flex-wrap tw:gap-xs tw:text-muted"
    >
      <span class="status-sync-collapsed-label">{{ syncHeadingLabel }}</span>
      <button
        ref="syncRecallButton"
        type="button"
        class="button button-link status-sync-recall touch-target"
        :aria-expanded="false"
        @click="reopenSyncError"
      >{{ t('查看同步错误') }}</button>
      <button
        type="button"
        class="button button-link touch-target"
        @click="openSyncSettings"
      >{{ t('同步设置') }}</button>
    </div>
  </div>
</template>
