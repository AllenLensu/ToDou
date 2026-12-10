<script setup lang="ts">
import { t } from '../../shared/i18n'
import { computed } from 'vue'
import type { ParentCompletionStrategy } from '../tasks/taskModel'
import type { Tag } from './taxonomyModel'
import NothingInput from '../../shared/ui/NothingInput.vue'
import TaxonomyEditor from './TaxonomyEditor.vue'

defineProps<{
  tags: Tag[]
  defaultCompletionStrategy: ParentCompletionStrategy | ''
  disabled: boolean
  editTag: (id: string, name: string | null) => Promise<void>
}>()

const emit = defineEmits<{
  'update-default-strategy': [strategy: ParentCompletionStrategy | '']
}>()

const strategyLabels = computed<Record<ParentCompletionStrategy, string>>(() => ({
  require_children: t('先完成全部子项'),
  complete_parent_only: t('仅完成父任务'),
  complete_all_children: t('父子项一并完成'),
}))

function strategyValue(value: string | number) {
  return String(value) as ParentCompletionStrategy | ''
}

</script>

<template>
  <div>
    <div class="field tw:grid tw:gap-xs tw:mb-md">
      <NothingInput
        :model-value="defaultCompletionStrategy"
        :label="t('全局父任务完成策略')"
        kind="select"
        show-label
        :disabled="disabled"
        @update:model-value="emit('update-default-strategy', strategyValue($event))">
        <option value="">{{ t('尚未设置') }}</option>
        <option v-for="(label, value) in strategyLabels" :key="value" :value="value">{{ label }}</option>
      </NothingInput>
    </div>

    <TaxonomyEditor :tags="tags" :edit-tag="editTag" :disabled="disabled" />
  </div>
</template>
