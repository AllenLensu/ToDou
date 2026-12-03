<script setup lang="ts">
import { computed } from 'vue'
import { getLocale, t } from '../../../shared/i18n'
import type { AgendaDay } from './taskAgenda'

defineProps<{ days: readonly AgendaDay[] }>()
const emit = defineEmits<{ jump: [day: AgendaDay] }>()
const shortDate = computed(() => new Intl.DateTimeFormat(getLocale(), { month: 'numeric', day: 'numeric' }))
const fullDate = computed(() => new Intl.DateTimeFormat(getLocale(), { dateStyle: 'full' }))
</script>

<template>
  <div class="agenda-week-container">
    <div class="agenda-week" role="group" :aria-label="t('未来七天')">
      <button v-for="day in days" :key="day.date.getTime()" type="button" :disabled="!day.count"
        :aria-label="t('{0}，共 {1} 项', fullDate.format(day.date), day.count)" @click="emit('jump', day)">
        <span>{{ shortDate.format(day.date) }}</span>
        <strong>{{ day.count }}</strong>
      </button>
    </div>
  </div>
</template>

<style scoped>
.agenda-week-container { container: agenda-week / inline-size; margin-bottom: var(--space-sm); font: var(--type-label) var(--font-data); }
.agenda-week {
  display: grid;
  /* Five characters fit a date such as 12/12, including enlarged system text. */
  grid-template-columns: repeat(auto-fit, minmax(min(100%, max(5ch, var(--agenda-day-width, 44px), var(--agenda-row-share, 0px))), 1fr));
  gap: 2px;
}
.agenda-week button { display: grid; place-content: center; gap: 2px; min-height: var(--agenda-day-height, 50px); min-width: 0; padding: 4px 0; border: 0; border-radius: 0; border-bottom: 1px solid var(--control-border); color: var(--text); background: var(--surface); font-family: var(--font-data); }
.agenda-week button:enabled:hover, .agenda-week button:focus-visible { background: var(--surface-raised); border-bottom-color: var(--text); }
.agenda-week span { color: var(--muted); font-size: var(--type-label); }
.agenda-week strong { font-size: var(--type-body); font-variant-numeric: tabular-nums; }
.agenda-week button:disabled { color: var(--muted); background: transparent; }
:global(:root[data-display-size='large'] .agenda-week) { --agenda-day-width: 48px; --agenda-day-height: 54px; }
@container agenda-week (width < 348px) {
  :global(:root[data-display-size='large'] .agenda-week) { --agenda-row-share: calc((100% - 6px) / 4); }
}
@container agenda-week (width < 320px) or (width < calc(35ch + 12px)) {
  .agenda-week { --agenda-row-share: calc((100% - 6px) / 4); }
}
</style>
