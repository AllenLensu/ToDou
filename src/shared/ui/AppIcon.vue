<script setup lang="ts">
import { Bell, ChevronRight, Cloud, DatabaseBackup, HardDriveDownload, Keyboard, Languages, ListChecks, Maximize, Palette, Plus, Search, Settings, SlidersHorizontal, Tags, Trash2, Type } from 'lucide'
import { MorphIcon } from 'morphicons/vue'

const icons = {
  new: Plus,
  search: Search,
  filter: SlidersHorizontal,
  tasks: ListChecks,
  settings: Settings,
  trash: Trash2,
  offline: HardDriveDownload,
  language: Languages,
  theme: Palette,
  displaySize: Maximize,
  fontSize: Type,
  shortcuts: Keyboard,
  reminders: Bell,
  backup: DatabaseBackup,
  cloud: Cloud,
  tags: Tags,
  disclosure: ChevronRight,
}
defineProps<{ name: keyof typeof icons }>()
</script>

<template>
  <MorphIcon
    :icon="icons[name]" :size="20" :stroke-width="1.5" absolute-stroke-width
    reduced-motion="always" aria-hidden="true" focusable="false"
  />
</template>
