<script setup lang="ts">
import { languageOptions, locale, setLocale, t, feedbackText } from '../../shared/i18n'
import { computed, shallowRef } from 'vue'
import type { UiTheme } from './appearance/themeModel'
import { displaySize, displaySizeChoices, fontSize, fontSizeChoices, setDisplaySize, setFontSize } from './appearance/displaySizePreference'
import { followUpMinutesValue } from '../reminders/reminderSettings'
import { setSingleKeyShortcutsEnabled, singleKeyShortcutsEnabled } from './shortcuts/keyboardShortcutsPreference'
import SettingsPreferenceRow from './SettingsPreferenceRow.vue'
import NothingInput from '../../shared/ui/NothingInput.vue'
import AppIcon from '../../shared/ui/AppIcon.vue'
import OfflineReadinessPanel from '../offline/OfflineReadinessPanel.vue'
import { offlineReadiness } from '../offline/offlineReadiness'
import DeviceConnectionPanel from '../sync/DeviceConnectionPanel.vue'
import { useDeviceConnection } from '../sync/useDeviceConnection'
import { useCloudSync } from '../sync/cloudSyncContext'
import SharedRestorePanel from '../sync/SharedRestorePanel.vue'
import DeviceSyncPanel from '../sync/DeviceSyncPanel.vue'

const { connected, unreadable } = useDeviceConnection()
const { sync } = useCloudSync()
defineSlots<{ dataBackup(): unknown; tags(): unknown }>()
const props = defineProps<{
  showCloud?: boolean
  uiTheme: UiTheme
  tagCount: number
  defaultFollowUpMinutes: number
  lastBackupAt: number | null
  isSaving: boolean
  isDatabaseReady: boolean
}>()

const emit = defineEmits<{
  'update-default-follow-up': [minutes: number]
  'update-theme': [theme: UiTheme]
}>()

const themeOptions = computed<ReadonlyArray<{ value: UiTheme; label: string }>>(() => [
  { value: 'dark', label: t('DARK') },
  { value: 'light', label: t('LIGHT') },
  { value: 'system', label: t('SYSTEM') },
])
const displaySizeOptions = computed(() => displaySizeChoices.map(({ value, label }) => ({ value, label: t(label) })))
const fontSizeOptions = computed(() => fontSizeChoices.map(({ value, label }) => ({ value, label: t(label) })))
const shortcutOptions = computed<ReadonlyArray<{ value: 'on' | 'off'; label: string }>>(() => [
  { value: 'on', label: t('开启') },
  { value: 'off', label: t('关闭') },
])
const groups = [
  { icon: 'reminders', title: '本机提醒' },
  { icon: 'backup', title: '数据与备份' },
  { icon: 'offline', title: '离线启动' },
  { icon: 'cloud', title: '网盘同步' },
  { icon: 'tags', title: '标签与完成策略' },
] as const
const connectionSummaryLabel = computed(() => unreadable.value ? t('需要重新连接') : connected.value ? t('已连接') : t('未连接'))
const backupSummary = computed(() => props.lastBackupAt
  ? t('上次备份 {0}', new Intl.DateTimeFormat(locale.value, { dateStyle: 'short', timeStyle: 'short' }).format(props.lastBackupAt))
  : t('暂无备份记录'))
const offlineStatusLabels = {
  development: '未启用',
  unsupported: '不支持',
  ready: '可离线',
  unverified: '未就绪',
  retrying: '重试中',
  downloading: '下载中',
  checking: '检查中',
} as const

const defaultFollowUpDraft = shallowRef<string | number | null>(null)
const defaultFollowUpError = shallowRef('')

function updateDefaultFollowUp(value: string | number) {
  const minutes = followUpMinutesValue(Number(value))
  defaultFollowUpError.value = minutes === null ? t('请输入 5–1440 分钟的整数，尚未保存') : ''
  if (minutes !== null) { defaultFollowUpDraft.value = null; emit('update-default-follow-up', minutes) }
}
</script>

<template>
  <section class="settings-view tw:relative tw:pt-sm tw:ge-1041:w-[min(100%,clamp(50vw,880px,70vw))] tw:ge-1041:mx-auto" :aria-label="t('设置')">
    <SettingsPreferenceRow title-id="language-settings-title" icon="language" :title="t('语言')" :label="t('界面语言')"
      :model-value="locale" :options="languageOptions" @update:model-value="setLocale" />

    <SettingsPreferenceRow title-id="theme-settings-title" icon="theme" :title="t('主题')" :label="t('界面主题')"
      :model-value="uiTheme" :options="themeOptions" @update:model-value="emit('update-theme', $event)" />

    <SettingsPreferenceRow title-id="display-size-settings-title" icon="displaySize" :title="t('显示大小')" single-line
      :model-value="displaySize" :options="displaySizeOptions" @update:model-value="setDisplaySize" />

    <SettingsPreferenceRow title-id="font-size-settings-title" icon="fontSize" :title="t('字体大小')" single-line
      :model-value="fontSize" :options="fontSizeOptions" @update:model-value="setFontSize" />

    <SettingsPreferenceRow title-id="shortcuts-settings-title" icon="shortcuts" :title="t('单键快捷键')"
      :model-value="singleKeyShortcutsEnabled ? 'on' : 'off'" :options="shortcutOptions" @update:model-value="setSingleKeyShortcutsEnabled($event === 'on')" />

    <details v-for="group in groups" :key="group.icon" class="settings-item settings-group" :open="group.icon === 'cloud' ? showCloud : undefined">
      <summary class="settings-row settings-group-summary settings-icon-label">
        <AppIcon :name="group.icon" />
        <h2 class="settings-group-title">{{ t(group.title) }}</h2>
        <span v-if="group.icon === 'cloud'" class="tw:font-data tw:text-dim tw:text-label">{{ connectionSummaryLabel }}</span>
        <span v-else-if="group.icon === 'reminders'" class="tw:font-data tw:text-dim tw:text-label">{{ t('每 {0} 分钟追提醒', defaultFollowUpMinutes) }}</span>
        <span v-else-if="group.icon === 'backup'" class="tw:text-end tw:font-data tw:text-dim tw:text-label">{{ backupSummary }}</span>
        <span v-else-if="group.icon === 'offline'" class="tw:font-data tw:text-dim tw:text-label">{{ t(offlineStatusLabels[offlineReadiness.status.value]) }}</span>
        <span v-else-if="group.icon === 'tags'" class="tw:font-data tw:text-dim tw:text-label">{{ t('{0} 个标签', tagCount) }}</span>
        <AppIcon name="disclosure" class="settings-group-chevron" />
      </summary>
      <section v-if="group.icon === 'reminders'" class="settings-panel settings-group-section tw:max-w-none tw:mt-section" aria-labelledby="reminder-settings-title">
        <h3 id="reminder-settings-title" class="sr-only">{{ t('追提醒间隔') }}</h3>
        <div class="field tw:grid tw:gap-xs tw:mb-md">
          <NothingInput :model-value="defaultFollowUpDraft ?? defaultFollowUpMinutes" @update:model-value="defaultFollowUpDraft = $event; defaultFollowUpError = ''" :label="t('全局追提醒间隔（分钟）')" :show-label="true" type="number" min="5" max="1440" step="5" :error="feedbackText(defaultFollowUpError)" :disabled="!isDatabaseReady || isSaving" @change="updateDefaultFollowUp" :help="t('5–1440 分钟')" />
        </div>
      </section>
      <slot v-else-if="group.icon === 'backup'" name="dataBackup" />
      <OfflineReadinessPanel v-else-if="group.icon === 'offline'" embedded />
      <template v-else-if="group.icon === 'cloud'">
        <DeviceConnectionPanel class="settings-group-section" />
        <DeviceSyncPanel v-if="sync.scope" class="settings-group-section" />
        <SharedRestorePanel v-if="sync.scope" />
      </template>
      <slot v-else name="tags" />
    </details>
  </section>
</template>

<style scoped>
.settings-item { border-bottom: 1px solid var(--line); }
.settings-item :deep(.settings-row) {
  display: flex;
  align-items: center;
  min-height: var(--space-2xl);
  padding-block: var(--space-xs);
}
.settings-item :deep(.settings-row > h2) { margin: 0; color: var(--text-display); font: 400 var(--type-body)/1.25 var(--font-ui); }
.settings-group-summary { cursor: pointer; list-style: none; }
.settings-group-summary::-webkit-details-marker { display: none; }
.settings-group-title { flex: 1; min-width: 0; }
.settings-group { container-type: inline-size; }
@container (width < 18em) {
  .settings-group-summary {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    row-gap: var(--space-2xs);
  }
  .settings-group-title { grid-column: 2; overflow-wrap: anywhere; }
  .settings-group-summary > span { grid-column: 2; grid-row: 2; text-align: start; overflow-wrap: anywhere; }
  .settings-group-summary > .settings-group-chevron { grid-column: 3; grid-row: 1 / 3; }
}
.settings-group-chevron { flex: 0 0 16px; width: 16px; height: 16px; }
.settings-group[open] > .settings-group-summary > .settings-group-chevron { transform: rotate(90deg); }
.settings-group[open] { padding-bottom: 20px; }
.settings-group-section, .settings-group > :slotted(.settings-panel) { margin-top: 12px; }

@media (prefers-reduced-motion: no-preference) {
  .settings-group {
    --settings-motion-duration: var(--motion-base);
    --settings-motion-easing: var(--ease-out);
  }

  @supports (transition-timing-function: linear(0, 1)) {
    .settings-group {
      --settings-motion-duration: 460ms;
      /* Sampled from createUnderdampedSpring(420, 35, 1) at rest, over 460 ms. */
      --settings-motion-easing: linear(
        0, 0.00922 1.5%, 0.03404 3%, 0.07067 4.5%, 0.11591 6%, 0.18514 8%,
        0.33668 12%, 0.44915 15%, 0.51974 17%, 0.58544 19%, 0.64562 21%,
        0.69998 23%, 0.74846 25%, 0.79121 27%, 0.84525 30%, 0.88834 33%,
        0.93133 37%, 0.96102 41%, 0.98432 46%, 0.99874 52%, 1.00492 59%,
        1.00577 64%, 1.00406 75%, 1.00174 87%, 1
      );
    }
  }

  .settings-group-chevron { transition: transform var(--settings-motion-duration) var(--settings-motion-easing); }

  @supports selector(::details-content) and (interpolate-size: allow-keywords) and (transition-behavior: allow-discrete) {
    .settings-group { transition: padding-bottom var(--settings-motion-duration) var(--settings-motion-easing); }

    .settings-group::details-content {
      /* Keep margins inside the animated box without trapping open dropdowns. */
      display: flow-root;
      interpolate-size: allow-keywords;
      block-size: 0;
      overflow-y: clip;
      --settings-overflow-ease: step-start;
      transition:
        block-size var(--settings-motion-duration) var(--settings-motion-easing),
        content-visibility var(--settings-motion-duration) allow-discrete,
        overflow-y var(--settings-motion-duration) var(--settings-overflow-ease) allow-discrete;
    }

    .settings-group[open]::details-content {
      block-size: auto;
      overflow-y: visible;
      --settings-overflow-ease: step-end;
    }
  }
}
</style>
