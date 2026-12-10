<script setup lang="ts">
import { t, feedbackText } from '../../shared/i18n'

import { computed, nextTick, shallowRef, useId, useTemplateRef, watch } from 'vue'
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
const selectId = useId()
const deleteButton = useTemplateRef<HTMLButtonElement>('deleteButton')
const keepButton = useTemplateRef<HTMLButtonElement>('keepButton')

async function startDeletion() {
  confirmDeletion.value = true
  await nextTick()
  keepButton.value?.focus?.()
}

async function cancelDeletion() {
  confirmDeletion.value = false
  await nextTick()
  deleteButton.value?.focus?.()
}
watch(selection, () => {
  name.value = initialName.value = tag.value?.name ?? ''
  confirmDeletion.value = false
  message.value = ''
})

async function save(remove = false) {
  if (busy.value) return
  busy.value = true
  message.value = ''
  let removed = false
  try {
    let changed = false
    if (tag.value) {
      const nextName = name.value.trim()
      if (remove || initialName.value !== nextName) {
        await props.editTag(tag.value.id, remove ? null : nextName)
        changed = true
      }
    }
    if (remove) { selection.value = ''; confirmDeletion.value = false; removed = true }
    else {
      name.value = initialName.value = tag.value?.name ?? ''
    }
    if (remove) message.value = t('已删除标签，原任务已保留。')
    else if (changed) message.value = t('已保存修改。')
  } catch (error) { message.value = error instanceof Error ? error.message : t('保存失败，请重试。') }
  finally { busy.value = false }
  if (removed) {
    await nextTick()
    globalThis.document?.getElementById(selectId)?.focus?.()
  } else if (remove && confirmDeletion.value) {
    await nextTick()
    keepButton.value?.focus?.()
  }
}
</script>

<template>
  <details class="taxonomy-editor">
    <summary class="disclosure-summary">{{ t('编辑已有标签') }}</summary>
    <form @submit.prevent="save()">
      <fieldset class="taxonomy-fieldset" :disabled="disabled || busy">
      <legend class="sr-only">{{ t('编辑已有标签') }}</legend>
        <NothingInput :id="selectId" v-model="selection" kind="select" show-label :label="t('选择标签')" :disabled="disabled || busy">
          <option value="">{{ t('请选择') }}</option>
          <option v-for="row in tags" :key="row.id" :value="row.id">{{ row.name }}</option>
        </NothingInput>
        <template v-if="tag">
          <NothingInput v-model="name" :label="t('名称')" show-label required />
          <div v-if="!confirmDeletion" class="actions">
            <button class="button button-primary" type="submit">{{ t('保存修改') }}</button>
            <button ref="deleteButton" class="button button-quiet" type="button" @click="startDeletion">{{ t('删除标签') }}</button>
          </div>
          <template v-else>
            <p>{{ t('删除「{0}」会移除任务上的该标签，任务和历史记录将保留。', tag?.name) }}</p>
            <div class="actions">
              <button ref="keepButton" class="button button-quiet" type="button" @click="cancelDeletion">{{ t('保留标签') }}</button>
              <button class="button button-danger" type="button" @click="save(true)">{{ t('确认删除标签') }}</button>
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
