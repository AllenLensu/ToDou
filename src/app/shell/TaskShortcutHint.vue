<script setup lang="ts">
import { singleKeyShortcutsEnabled } from '../../features/settings/shortcuts/keyboardShortcutsPreference'
import { t } from '../../shared/i18n'

defineProps<{ showTrash: boolean }>()
</script>

<template>
  <aside class="shortcut-hint" :aria-label="t('快捷键提示')" tabindex="0" @keydown.up.stop @keydown.down.stop>
    <span v-if="!showTrash && singleKeyShortcutsEnabled"><kbd>N</kbd> {{ t('新建') }}</span>
    <span v-if="!showTrash && singleKeyShortcutsEnabled"><kbd>/</kbd> {{ t('搜索任务') }}</span>
    <span><kbd>↑↓</kbd> {{ t('切换') }}</span>
    <span v-if="!showTrash && singleKeyShortcutsEnabled"><kbd>X</kbd> {{ t('完成') }}</span>
    <span v-if="!showTrash"><kbd>DEL</kbd> {{ t('删除') }}</span>
    <span><kbd>ESC</kbd> {{ t('退出') }}</span>
  </aside>
</template>

<style scoped>
.shortcut-hint {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2xs) var(--space-sm);
  padding-block: var(--space-xs);
  max-block-size: max(1.6lh, 12dvh);
  overflow-y: auto;
  color: var(--dim);
  font: var(--type-label) / 1.5 var(--font-data);
  letter-spacing: .04em;
}
.shortcut-hint span { white-space: nowrap; }
kbd {
  margin-inline-end: var(--space-2xs);
  padding-inline: var(--space-2xs);
  border: 1px solid var(--control-border);
  border-radius: 4px;
  color: var(--muted);
  font: inherit;
}
@media (hover: none) {
  .shortcut-hint { display: none; }
}
@media (max-width: 820px) {
  .shortcut-hint { margin-bottom: var(--bottom-nav-clearance); }
  .keyboard-open .shortcut-hint,
  .workspace:not(.workspace-list-only) + .shortcut-hint { display: none; }
}
@media (max-width: 380px) {
  .shortcut-hint { padding-block: 2px; }
}
</style>
