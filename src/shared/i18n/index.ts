import { readonly, shallowRef } from 'vue'
import tasksCaptureMessages from '../../features/tasks/capture/messages'
import commonMessages from './messages'
import tasksSearchMessages from '../../features/tasks/search/messages'
import tasksListMessages from '../../features/tasks/list/messages'
import tasksFiltersMessages from '../../features/tasks/filters/messages'
import tasksMessages from '../../features/tasks/messages'
import checklistsMessages from '../../features/checklists/messages'
import tasksHistoryMessages from '../../features/tasks/history/messages'
import tasksRecurrenceMessages from '../../features/tasks/recurrence/messages'
import tasksEditorMessages from '../../features/tasks/editor/messages'
import tasksRelationsMessages from '../../features/tasks/relations/messages'
import tasksTrashMessages from '../../features/tasks/trash/messages'
import tasksAgendaMessages from '../../features/tasks/agenda/messages'
import templatesMessages from '../../features/templates/messages'
import remindersMessages from '../../features/reminders/messages'
import syncMessages from '../../features/sync/messages'
import recoveryMessages from '../../features/recovery/messages'
import settingsMessages from '../../features/settings/messages'
import tasksStatusMessages from '../../features/tasks/status/messages'
import tagsMessages from '../../features/tags/messages'
import offlineMessages from '../../features/offline/messages'
import tasksSettingsMessages from '../../features/tasks/settings/messages'
import { createFeedbackTranslator } from './feedback'

export type UiLocale = 'zh-CN' | 'en'
const preferenceKey = 'todou.ui.locale'
const messages: Readonly<Record<string, string | readonly string[]>> = {
  ...tasksCaptureMessages,
  ...commonMessages,
  ...tasksSearchMessages,
  ...tasksListMessages,
  ...tasksFiltersMessages,
  ...tasksMessages,
  ...checklistsMessages,
  ...tasksHistoryMessages,
  ...tasksRecurrenceMessages,
  ...tasksEditorMessages,
  ...tasksRelationsMessages,
  ...tasksTrashMessages,
  ...tasksAgendaMessages,
  ...templatesMessages,
  ...remindersMessages,
  ...syncMessages,
  ...recoveryMessages,
  ...settingsMessages,
  ...tasksStatusMessages,
  ...tagsMessages,
  ...offlineMessages,
  ...tasksSettingsMessages,
}

function readPreference(): UiLocale {
  try {
    const saved = globalThis.localStorage?.getItem(preferenceKey)
    if (saved === 'en' || saved === 'zh-CN') return saved
  } catch { /* Use the browser language when storage is unavailable. */ }
  const browser = globalThis.window?.navigator
  const languages = browser?.languages?.length ? browser.languages : [browser?.language ?? '']
  for (const tag of languages) {
    const language = tag.split('-')[0]?.toLowerCase()
    if (language === 'en') return 'en'
    if (language === 'zh') return 'zh-CN'
  }
  return 'zh-CN'
}

const current = shallowRef<UiLocale>(readPreference())
export const locale = readonly(current)
export const getLocale = (): UiLocale => current.value
export const feedbackText = createFeedbackTranslator(messages, getLocale)
export const languageOptions: ReadonlyArray<{ value: UiLocale; label: string }> = [
  { value: 'zh-CN', label: '中文' },
  { value: 'en', label: 'English' },
]

/** Only call with an application message. Interpolated titles, names and notes remain verbatim. */
export function t(source: string, ...values: unknown[]): string {
  const entry = Object.hasOwn(messages, source) ? messages[source] : undefined
  const pattern = typeof entry === 'string' ? (current.value === 'en' ? entry : source)
    : entry?.[current.value === 'en' ? 1 : 0] ?? source
  return values.length ? pattern.replace(/\{(\d+)\}/g, (match, index: string) =>
    Number(index) < values.length ? String(values[Number(index)] ?? '') : match) : pattern
}

/** Capture substitutions now and resolve the interface language when the notice is displayed. */
export const notice = (source: string, ...values: unknown[]) => () => t(source, ...values)

function applyDocumentLocale() {
  document.documentElement.lang = getLocale()
  document.title = t('ToDou · 本地任务台')
  const manifest = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')
  if (manifest) manifest.href = `${import.meta.env.BASE_URL}${getLocale() === 'en' ? 'manifest.en.webmanifest' : 'manifest.webmanifest'}`
}

export function initializeLocale() {
  applyDocumentLocale()
  window.addEventListener('storage', event => {
    if (event.key === preferenceKey || event.key === null) {
      updateLocale(readPreference())
    }
  })
}

function updateLocale(value: UiLocale) {
  if (value === current.value) return
  current.value = value
  if (typeof document !== 'undefined') applyDocumentLocale()
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent('todou:localechange', { detail: value }))
  }
}

export function setLocale(value: UiLocale) {
  if (value !== 'zh-CN' && value !== 'en') return
  try { globalThis.localStorage?.setItem(preferenceKey, value) } catch { /* The choice still applies to this session. */ }
  updateLocale(value)
}
