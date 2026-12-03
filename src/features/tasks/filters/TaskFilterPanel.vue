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

const { filters, tags, searchActive } = defineProps<{ filters: TaskFilterPresets; tags: Tag[]; searchActive: boolean }>()
const { conditions, selected, presets, error, invalid, missingTags, active, panelOpen } = filters
const name = shallowRef('')
const panelId = useId()
const toggle = useTemplateRef<HTMLButtonElement>('toggle')
const fields = useTemplateRef<HTMLElement>('fields')
const { change, leavingStyle } = useFilterPanelMotion(panelOpen, toggle, fields)

watch(selected, item => { name.value = item?.name ?? '' }, { immediate: true })
async function togglePanel(event: Event) {
  change(!panelOpen.value, event)
  if (panelOpen.value) {
    await nextTick()
    if (panelOpen.value) fields.value?.querySelector<HTMLInputElement>('input[type="search"]')?.focus()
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
  if (event.key === filterPreferenceKey || event.key === null) filters.reload()
}
onMounted(() => window.addEventListener('storage', onStorage))
onBeforeUnmount(() => {
  window.removeEventListener('storage', onStorage)
  panelOpen.value = false
})
</script>

<template>
  <section class="view-tools filter-presets" :aria-label="t('搜索与筛选')" @keydown.esc="close" @keydown.delete.stop @keydown.x.stop>
    <button id="todou-search-filter-toggle" ref="toggle" type="button" class="filter-toggle action-button"
      :aria-label="active || searchActive ? t('搜索与筛选（已应用）') : t('搜索与筛选')" :title="t('搜索与筛选')"
      :aria-controls="panelOpen ? panelId : undefined" :aria-expanded="panelOpen" @click="togglePanel">
      <AppIcon name="search" />
      <span v-if="active || searchActive" class="filter-active-mark" aria-hidden="true"></span>
    </button>
    <slot name="scopes" />
    <div v-if="panelOpen || leavingStyle" ref="fields" :id="panelId" class="filter-fields" :class="{ 'filter-fields-exiting': !panelOpen }" :inert="!panelOpen" :style="leavingStyle">
      <slot />
      <div v-if="presets.length || active" class="filter-actions filter-saved">
        <button v-for="preset in presets" :key="preset.id" type="button" class="filter-button action-button"
          :aria-pressed="selected?.id === preset.id" @click="filters.apply(preset)">{{ preset.name }}</button>
        <button v-if="active" type="button" class="filter-link action-button is-quiet" @click="filters.clear()">{{ t('清除筛选') }}</button>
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
          <button type="button" class="filter-link action-button" :disabled="!name.trim()" @click="filters.create(name)">{{ t('存为新筛选') }}</button>
          <template v-if="selected">
            <button type="button" class="filter-link action-button" :disabled="!name.trim() || name.trim() === selected.name" @click="filters.rename(name)">{{ t('重命名') }}</button>
            <button type="button" class="filter-link action-button" @click="filters.overwrite()">{{ t('覆盖筛选条件') }}</button>
            <button type="button" class="filter-link action-button is-danger" @click="filters.remove()">{{ t('删除此筛选') }}</button>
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
  grid-template-columns: auto minmax(0, 1fr);
  align-items: start;
  gap: var(--space-sm);
  margin-bottom: var(--space-sm);
}
.filter-toggle { position: relative; z-index: 3; display: grid; place-items: center; width: 48px; height: 48px; padding: 0; }
.filter-active-mark { position: absolute; inset: 6px 6px auto auto; width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
.filter-fields-moving { z-index: 2; transform-origin: 0 0; }
.filter-fields.filter-fields-exiting { position: absolute; inset: 0 auto auto 0; grid-column: auto; pointer-events: none; }
.filter-actions, .filter-tags { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2xs) var(--space-xs); }
.filter-button { max-width: 100%; overflow-wrap: anywhere; }
.filter-fields { grid-column: 1 / -1; min-width: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 8rem), 1fr)); gap: var(--space-sm); padding: var(--space-sm); border: 1px solid var(--control-border); border-radius: var(--space-sm); background: var(--surface); }
.filter-fields > :slotted(.task-search), .filter-saved, .filter-fields > p { grid-column: 1 / -1; min-width: 0; }
.filter-tags, .filter-save { grid-column: 1 / -1; min-width: 0; }
.filter-tags { border: 0; padding: 0; margin: 0; }
.filter-tags legend { padding: 0; color: var(--muted); font: var(--type-label) var(--font-data); }
.filter-tags label { display: inline-flex; align-items: center; min-height: 44px; gap: var(--space-xs); overflow-wrap: anywhere; }
.filter-save { display: grid; gap: var(--space-xs); }
.filter-fields > p { margin-block: var(--space-xs); color: var(--accent-text); font-size: var(--type-label); }
</style>
