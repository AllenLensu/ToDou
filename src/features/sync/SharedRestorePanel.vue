<script setup lang="ts">
import { computed, useTemplateRef, watch } from 'vue'
import { getLocale, t } from '../../shared/i18n'
import { syncFeedbackText } from './connectionFeedback'
import type { SharedRestoreControls } from './useSharedRestore'
import { useOptionalCloudSync } from './cloudSyncContext'

const props = defineProps<{ restore?: SharedRestoreControls; paused?: boolean; accepted?: string }>()
const cloud = useOptionalCloudSync()
const restore = computed(() => {
  const resolved = props.restore ?? cloud?.sharedRestore
  if (!resolved) throw new Error('SharedRestorePanel requires restore controls or CloudSyncContext')
  return resolved
})
const paused = computed(() => props.paused ?? cloud?.sync.status?.paused === true)
const accepted = computed(() => props.accepted ?? cloud?.sync.status?.restoreId)
const inspectButton = useTemplateRef<HTMLButtonElement>('inspectButton')
const confirmSection = useTemplateRef<HTMLElement>('confirmSection')
let previewTrigger: HTMLButtonElement | null = null
let restoreFocusOnIdle = false

function openPropose(event: MouseEvent) {
  previewTrigger = event.currentTarget as HTMLButtonElement
  void restore.value.propose()
}

function openPreview(id: string, event: MouseEvent) {
  previewTrigger = event.currentTarget as HTMLButtonElement
  void restore.value.preview(id)
}

watch([() => Boolean(restore.value.summary), () => restore.value.busy], ([hasSummary, busy], [hadSummary]) => {
  if (hasSummary && !busy) {
    restoreFocusOnIdle = false
    confirmSection.value?.focus?.()
  } else if (hadSummary && !hasSummary) {
    restoreFocusOnIdle = true
  }
  if (restoreFocusOnIdle && !busy && !hasSummary) {
    restoreFocusOnIdle = false
    const target = previewTrigger && previewTrigger.isConnected !== false && !previewTrigger.disabled
      ? previewTrigger
      : inspectButton.value
    target?.focus?.()
    previewTrigger = null
  }
}, { flush: 'post' })
</script>

<template>
  <details class="shared-restore">
    <summary class="disclosure-summary">{{ t('跨设备整体恢复') }}</summary>
    <fieldset class="restore-stack" :disabled="restore.busy">
      <legend class="sr-only">{{ t('跨设备整体恢复') }}</legend>
      <p class="restore-note">{{ t('旧版应用继续同步旧清单。') }}</p>
      <div class="actions">
        <button ref="inspectButton" class="button button-quiet" type="button" @click="restore.inspect()">{{ t('查看网盘中的恢复版本') }}</button>
        <button v-if="paused" class="button button-quiet" type="button" @click="openPropose($event)">{{ t('预览发布本机恢复结果') }}</button>
      </div>
      <div v-for="id in restore.heads" :key="id" class="actions">
        <span>{{ t('版本 {0} · {1}', Number(id.slice(0,10)), id.slice(11,19)) }}</span>
        <button v-if="id !== accepted || restore.heads.length > 1" class="button button-quiet" type="button" @click="openPreview(id, $event)">{{ t('预览此版本') }}</button>
        <span v-else>{{ t('本机已接受') }}</span>
      </div>
      <section v-if="restore.summary" ref="confirmSection" tabindex="-1" class="restore-stack" :aria-label="t('整体恢复确认')">
        <p class="restore-note">{{ t('快照时间 {0}。包含 {1} 条任务、{2} 个检查项、{3} 条历史和 {4} 个标签。', new Date(restore.summary.at).toLocaleString(getLocale()), restore.summary.tasks, restore.summary.checklistItems, restore.summary.history, restore.summary.tags) }}</p>
        <ul v-if="restore.summary.titles.length" class="restore-titles" :aria-label="t('快照中的前五条任务')">
          <li v-for="(title, index) in restore.summary.titles" :key="index">{{ title }}</li>
        </ul>
        <p v-if="restore.summary.mode === 'receive'" class="restore-note">{{ t('恢复将替换本机清单并暂停同步。快照之后的本机修改保留在副本中。') }}</p>
        <p v-else class="restore-note">{{ t('发布后各设备须单独确认才能使用此快照。已有修改保留在旧版本。') }}</p>
        <div class="actions">
          <button class="button button-quiet" type="button" @click="restore.cancel()">{{ t('取消') }}</button>
          <button class="button button-danger" type="button" @click="restore.confirm()">{{ restore.summary.mode === 'receive' ? t('保留本机副本并替换') : t('确认发布此快照') }}</button>
        </div>
      </section>
    </fieldset>
    <p v-if="restore.message || restore.busy" class="restore-note" role="status">{{ restore.busy ? t('正在处理共享恢复…') : syncFeedbackText(restore.message) }}</p>
  </details>
</template>

<style scoped>
.shared-restore { border-top: 1px solid var(--line); margin-block: 12px; }
.restore-stack { display: grid; gap: 12px; min-width: 0; margin: 0; padding: 0; border: 0; }
.restore-note { color: var(--muted); overflow-wrap: anywhere; }
.restore-titles { margin: 0; padding-inline-start: 1.4em; overflow-wrap: anywhere; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
</style>
