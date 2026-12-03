<script setup lang="ts">
import { t, feedbackText } from '../../shared/i18n'

import { computed, shallowRef, watch } from 'vue'
import NothingInput from '../../shared/ui/NothingInput.vue'
import type { Tag } from './taxonomyModel'

const props = defineProps<{
  tags: Tag[]
  disabled: boolean
  editTag: (id: string, name: string | null) => Promise<void>
}>()
const selection = shallowRef('')
const tag = computed(() => props.tags.find(row => selection.value === row.id))
const name = shallowRef('')
const initialName = shallowRef('')
const confirmDeletion = shallowRef(false)
const busy = shallowRef(false)
const message = shallowRef('')
watch(selection, () => {
  name.value = initialName.value = tag.value?.name ?? ''
  confirmDeletion.value = false
  message.value = ''
})

async function save(remove = false) {
  if (busy.value) return
  busy.value = true
  message.value = ''
  try {
    let changed = false
    if (tag.value) {
      const nextName = name.value.trim()
      if (remove || initialName.value !== nextName) {
        await props.editTag(tag.value.id, remove ? null : nextName)
        changed = true
      }
    }
    if (remove) { selection.value = ''; confirmDeletion.value = false }
    else {
      name.value = initialName.value = tag.value?.name ?? ''
    }
    if (remove) message.value = t('已删除标签，原任务已保留。')
    else if (changed) message.value = t('已保存修改。')
  } catch (error) { message.value = error instanceof Error ? error.message : t('保存失败，请重试。') }
  finally { busy.value = false }
}
</script>

<template>
  <details class="taxonomy-editor">
    <summary class="disclosure-summary">{{ t('编辑已有标签') }}</summary>
    <form @submit.prevent="save()">
      <fieldset class="taxonomy-fieldset" :disabled="disabled || busy">
      <legend class="sr-only">{{ t('编辑已有标签') }}</legend>
        <NothingInput v-model="selection" kind="select" show-label :label="t('选择标签')" :disabled="disabled || busy">
          <option value="">{{ t('请选择') }}</option>
          <option v-for="row in tags" :key="row.id" :value="row.id">{{ row.name }}</option>
        </NothingInput>
        <template v-if="tag">
          <NothingInput v-model="name" :label="t('名称')" show-label required />
          <div v-if="!confirmDeletion" class="actions">
            <button class="action-button is-primary" type="submit">{{ t('保存修改') }}</button>
            <button class="action-button" type="button" @click="confirmDeletion = true">{{ t('删除标签') }}</button>
          </div>
          <template v-else>
            <p>{{ t('删除「{0}」会移除任务上的该标签，任务和历史记录将保留。', tag?.name) }}</p>
            <div class="actions">
              <button class="action-button" type="button" @click="confirmDeletion = false">{{ t('保留标签') }}</button>
              <button class="action-button is-danger" type="button" @click="save(true)">{{ t('确认删除标签') }}</button>
            </div>
          </template>
        </template>
      </fieldset>
      <p v-if="message" role="status">{{ feedbackText(message) }}</p>
    </form>
  </details>
</template>

<style scoped>
.taxonomy-editor { border-top: 1px solid var(--line); margin-block: 12px; }
.taxonomy-fieldset { display: grid; gap: 12px; min-width: 0; padding: 0; margin: 0; border: 0; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; }
</style>
