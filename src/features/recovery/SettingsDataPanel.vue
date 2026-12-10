<script setup lang="ts">
import { computed, shallowRef, useTemplateRef, watch } from 'vue'
import { feedbackText, t } from '../../shared/i18n'
import NothingInput from '../../shared/ui/NothingInput.vue'
import type { BackupControls } from './useIndependentBackups'
import type { LocalRecoveryControls } from './useLocalRecovery'
import IndependentBackups from './IndependentBackups.vue'
import LocalRecoveryCopies from './LocalRecoveryCopies.vue'

const props = defineProps<{
  backups: BackupControls
  recovery: LocalRecoveryControls
  isSaving: boolean
  isDatabaseReady: boolean
}>()
const emit = defineEmits<{ exportData: [] }>()

const copies = computed(() => props.recovery.copies.value)
const selectedCopy = computed(() => props.recovery.selectedCopy.value)
const pendingImport = computed(() => props.recovery.pendingImport.value)
const importBusy = computed(() => props.recovery.importBusy.value || props.recovery.busy.value)
const combinedError = computed(() => props.recovery.importError.value || props.recovery.error.value)
const importInput = useTemplateRef<HTMLInputElement>('importInput')
const importReview = useTemplateRef<HTMLElement>('importReview')
const importButton = useTemplateRef<HTMLButtonElement>('importButton')
const selectedTaskId = shallowRef('')
let previewTrigger: HTMLButtonElement | null = null
const taskOptions = computed(() => {
  const tasks = pendingImport.value?.tasks ?? []
  const titles = new Set<string>()
  const duplicates = new Set<string>()
  for (const task of tasks) {
    if (titles.has(task.title)) duplicates.add(task.title)
    titles.add(task.title)
  }
  return tasks.map(task => {
    const title = task.deletedAt ? t('{0}（回收站）', task.title) : task.title
    return { value: task.id, label: duplicates.has(task.title) ? title + ' · ' + task.id : title }
  })
})

watch(pendingImport, (pending, previous) => {
  selectedTaskId.value = ''
  if (pending) importReview.value?.focus()
  else if (previous && !importBusy.value) {
    const trigger = previewTrigger?.isConnected ? previewTrigger : importButton.value
    trigger?.focus()
  }
}, { flush: 'post' })

function previewFile(source: File | (() => Promise<File>), trigger: HTMLButtonElement | null) {
  previewTrigger = trigger
  void props.recovery.previewImport(source)
}

function handleImport() {
  const input = importInput.value
  if (!input) return
  const file = input.files?.[0]
  // 清空文件控件以便再次选择同一文件；预览及确认状态由恢复控制持有。
  input.value = ''
  if (file) previewFile(file, importButton.value)
}

function findCopies(event: Event) {
  if ((event.currentTarget as HTMLDetailsElement).open) void props.recovery.loadCopies()
}
</script>

<template>
  <section class="settings-panel tw:max-w-none tw:mt-section" aria-labelledby="data-transfer-title">
    <h3 id="data-transfer-title" class="tw:mb-md tw:text-text-display tw:text-body tw:font-medium tw:tracking-[-.01em] tw:leading-[1.3]">{{ t('本地数据') }}</h3>
    <div class="reminder-actions settings-actions tw:flex tw:flex-wrap tw:gap-xs tw:justify-end tw:le-820:justify-start">
      <button class="button button-secondary" type="button" :disabled="!isDatabaseReady || importBusy" @click="emit('exportData')">{{ t('导出本地数据') }}</button>
      <button ref="importButton" class="button button-primary button-pointer-feedback tw:border-0" type="button" :disabled="!isDatabaseReady || importBusy" @click="importInput?.click()">{{ importBusy ? t('正在处理…') : t('导入本地数据') }}</button>
      <input ref="importInput" hidden type="file" accept=".todou.json,application/json" @change="handleImport" />
    </div>
    <IndependentBackups :backups="backups" :disabled="!isDatabaseReady || importBusy" @preview="previewFile" />
    <p v-if="combinedError" class="inline-status error tw:min-h-[24px] tw:font-data tw:text-label tw:font-normal tw:leading-[normal] tw:tracking-[.03em] tw:text-accent-text" role="alert">{{ feedbackText(combinedError) }}</p>
    <section v-if="pendingImport" ref="importReview" class="import-review tw:grid tw:gap-[12px] tw:mt-md tw:py-[20px] tw:px-0 tw:border-0 tw:border-y tw:border-solid tw:border-line" tabindex="-1" aria-labelledby="import-review-title">
      <h4 id="import-review-title" class="tw:text-text-display tw:text-body tw:font-medium">{{ t('备份预览') }}</h4>
      <p class="import-file-name tw:[overflow-wrap:anywhere] tw:text-muted tw:[font:var(--type-label)_var(--font-data)]">{{ pendingImport.name }}</p>
      <p>{{ t('{0} 条任务 · {1} 个检查项 · {2} 条历史', pendingImport.summary.tasks, pendingImport.summary.checklistItems, pendingImport.summary.history) }}</p>
      <NothingInput v-if="taskOptions.length" v-model="selectedTaskId" kind="select" :label="t('恢复单条任务')" show-label
        :placeholder="t('选择备份中的任务')" :options="taskOptions" :disabled="importBusy"
        :help="t('复制所选任务和它的直接检查项，提醒默认关闭。')" />
      <div class="reminder-actions tw:flex tw:flex-wrap tw:gap-xs tw:justify-end tw:le-820:justify-start">
        <button class="button button-quiet button-pointer-feedback touch-target" type="button" :disabled="importBusy" @click="recovery.cancelImport()">{{ t('取消导入') }}</button>
        <button v-if="taskOptions.length" class="button button-primary button-pointer-feedback touch-target tw:border-0" type="button"
          :disabled="!selectedTaskId || !recovery.canConfirmTaskImport.value" @click="recovery.confirmTaskImport(pendingImport, selectedTaskId)">{{ t('复制为新任务') }}</button>
      </div>
      <details class="advanced-fields tw:[border-top:1px_solid_var(--line)]">
        <summary class="disclosure-summary">{{ t('替换全部本地数据') }}</summary>
        <p class="field-help tw:text-dim tw:text-label tw:leading-[1.5]">{{ t('{0} 个标签。确认后会保留当前数据库副本，替换本机数据并暂停同步。', pendingImport.summary.tags) }}</p>
        <div class="reminder-actions tw:flex tw:flex-wrap tw:gap-xs tw:justify-end tw:le-820:justify-start">
          <button class="button button-secondary touch-target" type="button" :disabled="!recovery.canConfirmImport.value" @click="recovery.confirmImport()">{{ importBusy ? t('正在导入…') : t('确认替换并导入') }}</button>
        </div>
      </details>
    </section>
    <details class="advanced-fields tw:[border-top:1px_solid_var(--line)]" @toggle="findCopies">
      <summary class="disclosure-summary">{{ t('恢复本地数据库副本') }}</summary>
      <fieldset class="recovery-controls tw:grid tw:gap-sm tw:min-w-0 tw:m-0 tw:pt-xs tw:px-0 tw:pb-0 tw:border-0" :disabled="importBusy || isSaving">
      <legend class="sr-only">{{ t('恢复本地数据库副本') }}</legend>
        <LocalRecoveryCopies :copies="copies" :selected-copy="selectedCopy" :heading-level="4"
          @select-copy="recovery.selectCopy($event)" @recover-copy="recovery.recoverCopy()" />
      </fieldset>
    </details>
  </section>
</template>
