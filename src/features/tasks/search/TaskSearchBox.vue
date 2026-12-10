<script setup lang="ts">
import { t } from '../../../shared/i18n'
import { nextTick, shallowRef } from 'vue'
import { singleKeyShortcutsEnabled } from '../../settings/shortcuts/keyboardShortcutsPreference'
import AppIcon from '../../../shared/ui/AppIcon.vue'
import NothingInput from '../../../shared/ui/NothingInput.vue'

defineProps<{ narrow?: boolean; active: boolean; resultCount: number; scopeLabel: string }>()
const query = defineModel<string>({ required: true })
const emit = defineEmits<{ 'open-first': [target: 'list' | 'detail'] }>()
// 搜索组词状态：确认中文候选时不能误触发打开结果。
const composing = shallowRef(false)

function openFirstResult(event: KeyboardEvent) {
  // IME 确认候选的 Enter 不能误开任务；兼容仍报告 229 的输入法。
  if (event.isComposing || event.keyCode === 229 || composing.value) return
  if (!['Enter', 'ArrowDown'].includes(event.key)) return
  event.preventDefault()
  emit('open-first', event.key === 'Enter' ? 'detail' : 'list')
}
async function clearSearch() {
  query.value = ''
  await nextTick()
  globalThis.document?.getElementById('todou-task-search')?.focus?.()
}
</script>

<template>
  <div class="task-search" role="search" :aria-label="t('搜索任务')">
    <div class="search-controls tw:flex tw:items-center tw:gap-xs tw:[&>.nothing-input]:flex-1" :class="{ 'has-query': query }">
      <AppIcon class="search-icon" name="search" />
      <NothingInput
        id="todou-task-search"
        v-model="query"
        type="search"
        :label="t('搜索任务')"
        placeholder-mode="raw"
        :placeholder="narrow ? t('搜索任务') : t('搜索标题、备注、检查项或标签')"
        :title="narrow ? t('搜索标题、备注、检查项或标签') : undefined"
        autocomplete="off"
        :aria-keyshortcuts="singleKeyShortcutsEnabled ? '/' : undefined"
        aria-describedby="todou-search-status"
        @keydown="openFirstResult"
        @compositionstart="composing = true"
        @compositionend="composing = false"
      />
      <button v-if="query" class="search-clear button button-quiet button-pointer-feedback touch-target tw:shrink-0" type="button" :aria-label="t('清除搜索')" @click="clearSearch">
        <span class="search-clear-label">{{ t('清除搜索') }}</span><span class="search-clear-icon" aria-hidden="true">×</span>
      </button>
    </div>
    <p id="todou-search-status" class="search-summary tw:mt-xs tw:text-muted tw:text-label tw:leading-[1.5]" :class="{ 'sr-only': !active }" role="status" aria-live="polite" aria-atomic="true">
      {{ active ? t('{0} · {1} 条结果', scopeLabel, resultCount) : '' }}
    </p>
  </div>
</template>

<style scoped>
.search-controls { position: relative; grid-row: 1; }
.search-summary { grid-row: 2; }
.search-icon { position: absolute; inset-inline-start: 12px; z-index: 2; color: var(--muted); pointer-events: none; }
.search-controls :deep(input[type='search']) { padding-inline-start: 42px; }
.search-controls :deep(input::-webkit-search-cancel-button) { appearance: none; }
.search-clear-icon { display: none; }
@media (max-width: 500px) {
  .search-icon { inset-inline-start: 8px; }
  .search-controls :deep(input[type='search']) { padding-inline-start: 34px; }
  .search-controls.has-query :deep(input[type='search']) { padding-inline-end: 44px; }
  .search-clear { position: absolute; z-index: 2; inset-inline-end: 2px; width: 44px; padding: 0; border-color: transparent; }
  .search-clear-label { display: none; }
  .search-clear-icon { display: block; font-size: 22px; line-height: 1; }
}
</style>
