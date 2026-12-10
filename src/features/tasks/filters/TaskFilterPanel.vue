<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, shallowRef, useId, useTemplateRef, watch } from 'vue'
import { t } from '../../../shared/i18n'
import { priorities, statuses } from '../taskLabels'
import type { Tag } from '../../tags/taxonomyModel'
import type { TaskFilterPresets } from './useTaskFilterPresets'
import { filterPreferenceKey } from './taskFilterPresets'
import NothingInput from '../../../shared/ui/NothingInput.vue'
import AppIcon from '../../../shared/ui/AppIcon.vue'
import { useFilterPanelMotion } from './useFilterPanelMotion'

const props = defineProps<{ filters: TaskFilterPresets; tags: Tag[]; searchActive: boolean; narrow?: boolean }>()
const { conditions, selected, presets, error, invalid, missingTags, active, panelOpen } = props.filters
const name = shallowRef('')
const panelId = useId()
const searchSlotId = useId()
const mobileSearchOpen = shallowRef(false)
const toggle = useTemplateRef<HTMLButtonElement>('toggle')
const searchToggle = useTemplateRef<HTMLButtonElement>('searchToggle')
const searchSlot = useTemplateRef<HTMLElement>('searchSlot')
const fields = useTemplateRef<HTMLElement>('fields')
const { change, leavingStyle } = useFilterPanelMotion(panelOpen, toggle, fields)

watch(selected, item => { name.value = item?.name ?? '' }, { immediate: true })
watch(() => props.narrow, (isNarrow) => {
  if (!isNarrow) mobileSearchOpen.value = false
})

async function toggleMobileSearch(event: Event) {
  const next = !mobileSearchOpen.value
  if (next && panelOpen.value) change(false, event)
  mobileSearchOpen.value = next
  if (next) {
    await nextTick()
    if (mobileSearchOpen.value) searchSlot.value?.querySelector<HTMLInputElement>('input[type="search"]')?.focus()
  }
}

function closeMobileSearch(event: KeyboardEvent) {
  if (!props.narrow || !mobileSearchOpen.value || event.defaultPrevented || event.isComposing || event.keyCode === 229) return
  event.stopPropagation()
  event.preventDefault()
  mobileSearchOpen.value = false
  searchToggle.value?.focus()
}

async function togglePanel(event: Event) {
  const next = !panelOpen.value
  if (next && mobileSearchOpen.value) mobileSearchOpen.value = false
  change(next, event)
  if (panelOpen.value) {
    await nextTick()
    if (panelOpen.value) fields.value?.querySelector<HTMLElement>('button, [role="combobox"], input')?.focus()
  }
}

function close(event: KeyboardEvent) {
  if (!panelOpen.value || event.defaultPrevented || event.isComposing || event.keyCode === 229) return
  event.stopPropagation()
  event.preventDefault()
  change(false, event)
  toggle.value?.focus()
}

function onStorage(event: StorageEvent) {
  if (event.key === filterPreferenceKey || event.key === null) props.filters.reload()
}
onMounted(() => window.addEventListener('storage', onStorage))
onBeforeUnmount(() => {
  window.removeEventListener('storage', onStorage)
  panelOpen.value = false
  mobileSearchOpen.value = false
})
</script>

<template>
  <section class="view-tools filter-presets" :class="{ 'is-narrow': narrow }" :aria-label="t('搜索与筛选')" @keydown.esc="close" @keydown.delete.stop @keydown.x.stop>
    <button
      v-if="narrow"
      id="todou-mobile-search-toggle"
      ref="searchToggle"
      type="button"
      class="search-toggle button button-quiet"
      :aria-label="searchActive ? t('搜索任务（已应用）') : t('搜索任务')"
      :title="t('搜索任务')"
      :aria-controls="mobileSearchOpen ? searchSlotId : undefined"
      :aria-expanded="mobileSearchOpen"
      @click="toggleMobileSearch"
    >
      <AppIcon name="search" />
      <span v-if="searchActive" class="filter-active-mark" aria-hidden="true"></span>
    </button>
    <div
      v-if="!narrow || mobileSearchOpen"
      :id="searchSlotId"
      ref="searchSlot"
      class="search-slot"
      :class="{ 'search-slot-mobile': narrow }"
      @keydown.esc="closeMobileSearch"
    >
      <slot />
    </div>
    <button
      id="todou-search-filter-toggle"
      ref="toggle"
      type="button"
      class="filter-toggle button button-quiet"
      :aria-label="active ? t('筛选与预设（已应用）') : t('筛选与预设')"
      :title="t('筛选与预设')"
      :aria-controls="panelOpen ? panelId : undefined"
      :aria-expanded="panelOpen"
      @click="togglePanel"
    >
      <AppIcon name="filter" />
      <span v-if="active" class="filter-active-mark" aria-hidden="true"></span>
    </button>
    <div class="toolbar-scopes">
      <slot name="scopes" />
    </div>
    <div v-if="panelOpen || leavingStyle" ref="fields" :id="panelId" class="filter-fields" :class="{ 'filter-fields-exiting': !panelOpen }" :inert="!panelOpen" :style="leavingStyle">
      <div v-if="presets.length || active" class="filter-actions filter-saved">
        <button v-for="preset in presets" :key="preset.id" type="button" class="filter-button button button-quiet"
          :aria-pressed="selected?.id === preset.id" @click="filters.apply(preset)">{{ preset.name }}</button>
        <button v-if="active" type="button" class="filter-link button button-link" @click="filters.clear()">{{ t('清除筛选') }}</button>
      </div>
      <p v-if="invalid" role="status">{{ t('筛选中的标签已删除，请重新选择。') }}</p>
      <p v-if="error" role="status">{{ error === 'load' ? t('无法读取本机筛选。') : t('未保存到本机，当前筛选仍可使用。') }}</p>
      <NothingInput v-model="conditions.status" kind="select" variant="compact" :label="t('状态')"
        show-label placeholder-mode="raw" :placeholder="t('不限')" :options="[{ value: '', label: t('不限') }, ...statuses]" />
      <NothingInput v-model="conditions.priority" kind="select" variant="compact" :label="t('优先级')"
        show-label placeholder-mode="raw" :placeholder="t('不限')" :options="[{ value: '', label: t('不限') }, ...priorities]" />
      <fieldset v-if="tags.length || missingTags.length" class="filter-tags">
        <legend>{{ t('标签（全部匹配）') }}</legend>
        <label v-for="tag in tags" :key="tag.id"><input v-model="conditions.tagIds" type="checkbox" :value="tag.id" />{{ tag.name }}</label>
        <label v-for="id in missingTags" :key="id"><input v-model="conditions.tagIds" type="checkbox" :value="id" />{{ t('已删除的标签') }}</label>
      </fieldset>
      <div class="filter-save">
        <NothingInput v-model="name" :label="t('筛选名称')" show-label variant="compact" />
        <div class="filter-actions">
          <button type="button" class="filter-link button button-quiet" :disabled="!name.trim()" @click="filters.create(name)">{{ t('存为新筛选') }}</button>
          <template v-if="selected">
            <button type="button" class="filter-link button button-quiet" :disabled="!name.trim() || name.trim() === selected.name" @click="filters.rename(name)">{{ t('重命名') }}</button>
            <button type="button" class="filter-link button button-quiet" @click="filters.overwrite()">{{ t('覆盖筛选条件') }}</button>
            <button type="button" class="filter-link button button-danger" @click="filters.remove()">{{ t('删除此筛选') }}</button>
          </template>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.filter-presets {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: start;
  gap: var(--space-xs) var(--space-sm);
  margin-bottom: var(--space-sm);
}
.search-slot { min-width: 0; }
.toolbar-scopes { grid-column: 1 / -1; min-width: 0; }
.search-toggle,
.filter-toggle { position: relative; z-index: 3; display: grid; place-items: center; width: 48px; height: 48px; padding: 0; }
.filter-active-mark { position: absolute; inset: 6px 6px auto auto; width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
.filter-presets.is-narrow {
  grid-template-columns: auto auto minmax(0, 1fr);
  gap: var(--space-xs);
}
.filter-presets.is-narrow > .search-toggle { grid-column: 1; grid-row: 1; }
.filter-presets.is-narrow > .filter-toggle { grid-column: 2; grid-row: 1; }
.filter-presets.is-narrow > .toolbar-scopes { grid-column: 3; grid-row: 1; }
.search-slot-mobile { grid-column: 1 / -1; grid-row: 2; }
.filter-presets.is-narrow > .filter-fields { grid-row: 2; }
.filter-fields-moving { z-index: 2; transform-origin: 0 0; }
.filter-fields.filter-fields-exiting { position: absolute; inset: 0 auto auto 0; grid-column: auto; pointer-events: none; }
.filter-actions, .filter-tags { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2xs) var(--space-xs); }
.filter-button { max-width: 100%; overflow-wrap: anywhere; }
.filter-fields { grid-column: 1 / -1; min-width: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 8rem), 1fr)); gap: var(--space-sm); padding: var(--space-sm); border: 1px solid var(--control-border); border-radius: min(var(--space-sm), 16px); background: var(--surface); }
.filter-saved, .filter-fields > p { grid-column: 1 / -1; min-width: 0; }
.filter-tags, .filter-save { grid-column: 1 / -1; min-width: 0; }
.filter-tags { border: 0; padding: 0; margin: 0; }
.filter-tags legend { padding: 0; color: var(--muted); font: var(--type-label) var(--font-data); letter-spacing: .06em; }
.filter-tags label { display: inline-flex; align-items: center; min-height: 44px; gap: var(--space-xs); overflow-wrap: anywhere; }
.filter-save { display: grid; gap: var(--space-xs); }
.filter-fields > p { margin-block: var(--space-xs); color: var(--accent-text); font-size: var(--type-label); }
@media (max-width: 500px) {
  .search-toggle,
  .filter-toggle { width: 44px; height: 44px; }
}
@media (max-width: 460px) {
  .filter-presets.is-narrow { grid-template-columns: auto auto 1fr; }
  .filter-presets.is-narrow > .toolbar-scopes { grid-column: 1 / -1; grid-row: 2; }
  .filter-presets.is-narrow > .search-slot-mobile,
  .filter-presets.is-narrow > .filter-fields { grid-row: 3; }
}
</style>
