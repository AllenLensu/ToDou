<script setup lang="ts">
import { computed, onBeforeUnmount, useTemplateRef, watch } from 'vue'
import { useDisclosureMotion } from '../../shared/ui/useDisclosureMotion'
import type { DeviceSyncControls } from './useDeviceSync'
import type { PendingDetail } from './pendingSyncDetails'
import { getLocale, t } from '../../shared/i18n'

const props = defineProps<{ sync: DeviceSyncControls }>()
const groups = computed(() => {
  const result = new Map<string, { label: string; fields: number; entries: PendingDetail[] }>()
  for (const row of props.sync.details.page?.entries ?? []) {
    const key = JSON.stringify([row.groupKind, row.groupId])
    let group = result.get(key)
    if (!group) {
      group = { label: label(row.groupKind, row.groupTitle, row.groupId), fields: row.groupFields, entries: [] }
      result.set(key, group)
    }
    group.entries.push(row)
  }
  return result
})

const kinds = computed(() => ({
  tasks: t('任务'), checklistItems: t('检查项'), tags: t('标签'), categories: t('旧版分类'),
  relations: t('关联'), history: t('历史'), settings: t('设置'),
}))
function label(kind: PendingDetail['kind'], title: string | null, id: string) {
  if (title) return kind === 'tasks' ? title : kinds.value[kind] + ' · ' + title
  if (id === 'default_completion_strategy') return t('默认父任务完成策略')
  if (id === 'default_follow_up_minutes') return t('全局追提醒间隔（分钟）')
  if (!id) return kinds.value[kind]
  const name = kind === 'tasks' ? t('已删除任务') : kind === 'checklistItems' ? t('已删除检查项') : kinds.value[kind]
  return name + ' · ' + id.slice(0, 8)
}
function memberLabel(row: PendingDetail) {
  return row.groupKind === row.kind && row.groupId === row.id ? kinds.value[row.kind] : label(row.kind, row.title, row.id)
}
const body = useTemplateRef<HTMLElement>('pendingBody')
const summary = useTemplateRef<HTMLElement>('pendingSummary')
const { toggle, resize } = useDisclosureMotion()

// 首次读取可晚于展开动画。Vue 替换加载提示前，保留下方区块当前的位置。
watch(() => props.sync.details.loading && !props.sync.details.page, (loading, wasLoading) => {
  if (wasLoading && !loading && props.sync.details.expanded && body.value && summary.value) {
    resize(summary.value, () => body.value)
  }
})

function togglePending(event: MouseEvent) {
  const expanded = !props.sync.details.expanded
  toggle(event, summary.value!, () => body.value, expanded, () => props.sync.details.setExpanded(expanded))
}

onBeforeUnmount(() => props.sync.details.setExpanded(false))
</script>

<template>
  <div v-if="sync.status" ref="pendingSummary" class="pending-summary">
    <span>{{ t('上次成功 {0} · 待上传 {1} 项字段改动', sync.status.lastSuccess ? new Date(sync.status.lastSuccess).toLocaleString(getLocale()) : t('尚无记录'), sync.status.pending) }}</span>
    <button type="button" class="button button-link" :aria-expanded="sync.details.expanded" :aria-controls="sync.details.expanded ? 'pending-upload-details' : undefined"
      @click="togglePending">
      {{ sync.details.expanded ? t('收起待上传明细') : t('查看待上传明细') }}
    </button>
  </div>
  <section v-if="sync.details.expanded && sync.status" id="pending-upload-details" ref="pendingBody" :aria-label="t('待上传明细')" class="pending-details">
    <template v-if="sync.details.page">
      <p role="status">{{ t('{0} 项字段改动 · 涉及 {1} 个任务', sync.details.page.pending, sync.details.page.taskCount) }}</p>
      <details v-for="[key, group] of groups" :key="key" class="pending-group">
        <summary class="disclosure-summary">{{ group.label }} · {{ t('{0} 项字段改动', group.fields) }}</summary>
        <ul>
          <li v-for="entry in group.entries" :key="JSON.stringify([entry.kind, entry.id])">
            {{ memberLabel(entry) }} · {{ t('{0} 项字段改动', entry.fields) }}
          </li>
        </ul>
      </details>
    </template>
    <p v-if="sync.details.loading" role="status">{{ t('正在读取待上传明细…') }}</p>
    <div v-if="sync.details.failed" class="tw:flex tw:flex-wrap tw:items-center tw:gap-xs">
      <p class="tw:m-0" role="alert">{{ t('无法读取待上传明细。') }}</p>
      <button type="button" class="button button-link" @click="sync.details.retry">{{ t('重试') }}</button>
    </div>
    <button v-else-if="sync.details.page?.nextOffset != null" type="button" class="button button-link" :disabled="sync.details.loading" @click="sync.details.loadMore">{{ t('加载更多明细') }}</button>
  </section>
</template>

<style scoped>
.pending-summary, .pending-details { font-size: var(--type-label); overflow-wrap: anywhere; }
.pending-summary { display: flex; flex-wrap: wrap; gap: 0 var(--space-sm); align-items: center; color: var(--dim); margin-top: var(--space-sm); }
.pending-details { margin-bottom: var(--space-md); }
.pending-group { border-top: 1px solid var(--line); }
.pending-group ul { margin: 0 0 .75rem; padding-inline-start: 1.5rem; }
</style>
