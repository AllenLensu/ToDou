<script setup lang="ts" generic="T extends string">
import AppIcon from '../../shared/ui/AppIcon.vue'
import SegmentedControl from '../../shared/ui/SegmentedControl.vue'

defineProps<{
  titleId: string
  icon: InstanceType<typeof AppIcon>['$props']['name']
  title: string
  label?: string
  options: ReadonlyArray<{ value: T; label: string }>
  singleLine?: boolean
}>()
const model = defineModel<T>({ required: true })
</script>

<template>
  <section class="settings-item" :aria-labelledby="titleId">
    <div class="settings-row settings-preference-row tw:flex-wrap tw:gap-xs" :class="{ 'tw:[container-type:inline-size]': singleLine }">
      <h2 :id="titleId" class="settings-icon-label">
        <AppIcon :name="icon" />
        <span>{{ title }}</span>
      </h2>
      <SegmentedControl v-model="model" :options="options" :label="label ?? title"
        class="tw:ms-auto" size="compact" :single-line="singleLine" />
    </div>
  </section>
</template>
