<script setup lang="ts">
import { languageOptions, locale, setLocale, t, feedbackText } from '../../shared/i18n'
import { computed, nextTick, reactive, shallowRef, watch } from 'vue'
import type { UiTheme } from './appearance/themeModel'
import { displaySize, displaySizeChoices, fontSize, fontSizeChoices, setDisplaySize, setFontSize } from './appearance/displaySizePreference'
import { followUpMinutesValue } from '../reminders/reminderSettings'
import { useOptionalNotificationPermission } from '../reminders/notificationPermissionContext'
import { setSingleKeyShortcutsEnabled, singleKeyShortcutsEnabled } from './shortcuts/keyboardShortcutsPreference'
import SettingsPreferenceRow from './SettingsPreferenceRow.vue'
import NothingInput from '../../shared/ui/NothingInput.vue'
import AppIcon from '../../shared/ui/AppIcon.vue'
import { useDisclosureMotion } from '../../shared/ui/useDisclosureMotion'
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
type GroupKey = (typeof groups)[number]['icon']
const openGroups = reactive<Record<GroupKey, boolean>>({
  reminders: false,
  backup: false,
  offline: false,
  cloud: Boolean(props.showCloud),
  tags: false,
})
watch(() => props.showCloud, (open) => {
  if (open) openGroups.cloud = true
})
const { toggle } = useDisclosureMotion()
function toggleGroup(key: GroupKey, event: MouseEvent) {
  const group = (event.currentTarget as HTMLButtonElement).closest<HTMLElement>('.settings-group')!
  const expanded = !openGroups[key]
  toggle(event, group, () => group.querySelector<HTMLElement>('.settings-group-body'), expanded, () => {
    openGroups[key] = expanded
  })
}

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
const permissionContext = useOptionalNotificationPermission()
const notificationPermission = computed(() => permissionContext?.permission.value ?? 'default')
const permissionButton = shallowRef<HTMLButtonElement | null>(null)
const permissionState = shallowRef<HTMLElement | null>(null)

function bindPermissionButton(el: unknown) {
  permissionButton.value = el && typeof el === 'object' ? el as HTMLButtonElement : null
}

function bindPermissionState(el: unknown) {
  permissionState.value = el && typeof el === 'object' ? el as HTMLElement : null
}

async function requestNotificationPermission() {
  const hadFocus = globalThis.document?.activeElement === permissionButton.value
  await permissionContext?.requestPermission()
  if (hadFocus && notificationPermission.value === 'granted') {
    await nextTick()
    permissionState.value?.focus()
  }
}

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

    <section
      v-for="group in groups"
      :key="group.icon"
      class="settings-item settings-group"
      :data-open="openGroups[group.icon] ? 'true' : undefined"
      :aria-labelledby="`settings-group-title-${group.icon}`"
    >
      <h2 :id="`settings-group-title-${group.icon}`" class="settings-group-heading">
        <button
          type="button"
          class="settings-row settings-group-summary settings-icon-label"
          :aria-expanded="openGroups[group.icon]"
          :aria-controls="`settings-group-panel-${group.icon}`"
          @click="toggleGroup(group.icon, $event)"
        >
          <AppIcon :name="group.icon" />
          <span class="settings-group-title">{{ t(group.title) }}</span>
          <span v-if="group.icon === 'cloud'" class="settings-group-meta tw:font-data tw:text-dim tw:text-label">{{ connectionSummaryLabel }}</span>
          <span v-else-if="group.icon === 'reminders'" class="settings-group-meta tw:font-data tw:text-dim tw:text-label">{{ t('每 {0} 分钟追提醒', defaultFollowUpMinutes) }}</span>
          <span v-else-if="group.icon === 'backup'" class="settings-group-meta tw:text-end tw:font-data tw:text-dim tw:text-label">{{ backupSummary }}</span>
          <span v-else-if="group.icon === 'offline'" class="settings-group-meta tw:font-data tw:text-dim tw:text-label">{{ t(offlineStatusLabels[offlineReadiness.status.value]) }}</span>
          <span v-else-if="group.icon === 'tags'" class="settings-group-meta tw:font-data tw:text-dim tw:text-label">{{ t('{0} 个标签', tagCount) }}</span>
          <AppIcon name="disclosure" class="settings-group-chevron" />
        </button>
      </h2>
      <div
        :id="`settings-group-panel-${group.icon}`"
        class="settings-group-body"
        :hidden="!openGroups[group.icon]"
      >
        <section v-if="group.icon === 'reminders'" class="settings-panel settings-group-section tw:max-w-none tw:mt-section" aria-labelledby="reminder-settings-title">
          <h3 id="reminder-settings-title" class="sr-only">{{ t('追提醒间隔') }}</h3>
          <div class="tw:grid tw:gap-xs tw:mb-md">
            <div class="tw:flex tw:flex-wrap tw:items-center tw:gap-sm">
              <button
                v-if="notificationPermission === 'default' || notificationPermission === 'denied'"
                :ref="bindPermissionButton"
                class="button button-secondary setting-permission"
                type="button"
                @click="requestNotificationPermission"
              >
                {{ notificationPermission === 'denied' ? t('重新开启通知权限') : t('允许系统通知') }}
              </button>
              <span
                v-else-if="notificationPermission === 'granted'"
                :ref="bindPermissionState"
                tabindex="-1"
                class="permission-state tw:min-h-[44px] tw:inline-flex tw:items-center tw:text-success tw:font-data tw:text-label tw:font-normal tw:leading-[normal] tw:tracking-[.04em]"
                role="status"
              >{{ t('系统通知已开启') }}</span>
              <span
                v-else
                class="field-help tw:text-dim tw:text-label tw:leading-[1.5]"
                role="status"
              >{{ t('当前环境不支持系统通知。') }}</span>
            </div>
            <small v-if="notificationPermission === 'denied'" class="field-help tw:text-dim tw:text-label tw:leading-[1.5]">{{ t('本机通知已关闭。请在浏览器的站点权限中允许通知。') }}</small>
          </div>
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
      </div>
    </section>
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
.settings-item :deep(.settings-row > h2) {
  margin: 0;
  color: var(--text-display);
  font: 500 var(--type-subheading) / 1.3 var(--font-ui);
  letter-spacing: -.025em;
}
.settings-group-heading { margin: 0; font: 500 var(--type-subheading) / 1.3 var(--font-ui); letter-spacing: -.025em; }
.settings-group-summary {
  width: 100%;
  border: 0;
  padding-inline: 0;
  background: transparent;
  color: var(--text-display);
  text-align: start;
  cursor: pointer;
}
.settings-group-title {
  flex: 1;
  min-width: 0;
  color: var(--text-display);
  font: 500 var(--type-subheading) / 1.3 var(--font-ui);
  letter-spacing: -.025em;
}
.settings-group { container-type: inline-size; }
@container (width < 18em) {
  .settings-group-summary {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    row-gap: var(--space-2xs);
  }
  .settings-group-title { grid-column: 2; overflow-wrap: anywhere; }
  .settings-group-meta { grid-column: 2; grid-row: 2; text-align: start; overflow-wrap: anywhere; }
  .settings-group-chevron { grid-column: 3; grid-row: 1 / 3; }
}
.settings-group-chevron { flex: 0 0 16px; width: 16px; height: 16px; }
.settings-group[data-open='true'] .settings-group-chevron { transform: rotate(90deg); }
.settings-group[data-open='true'] { padding-bottom: 20px; }
.settings-group-body[hidden] { display: none; }
.settings-group-section, .settings-group-body > :slotted(.settings-panel) { margin-top: 12px; }

@media (prefers-reduced-motion: no-preference) {
  .settings-group-chevron { transition: transform var(--motion-base) var(--ease-spring-glide); }
}
</style>
