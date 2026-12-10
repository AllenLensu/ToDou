<script setup lang="ts">
import { onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch } from 'vue'
import { t } from '../../../shared/i18n'
import { isMotionReduced } from '../../../shared/ui/useDirectionalViewMotion'
import { createDetailCreateMotion } from './useDetailCreateMotion'

/**
 * 当前任务的详情壳层：empty 不渲染，create 只展示表单，edit 且非回收站才展示检查项和历史。
 * 窄屏由父层展开状态配合列表组件隐藏列表；共享 ID 供焦点编排使用，本组件不自行移动焦点。
 * 返回只发出 close，由工作区先提交已有任务草稿；新任务有未保存修改或保存失败时保留草稿并等待离开确认。
 */
import { DETAIL_HEADING_ID, WORKSPACE_DETAIL_ID, focusVisible } from '../../../app/workspace/useWorkspaceFocus'

const checklistTitleId = 'todou-checklist-title'
const compactActions = useTemplateRef<HTMLDivElement>('compactActions')
const singleColumn = shallowRef(false)
let widthQuery: MediaQueryList | undefined
function updateColumnLayout() {
  singleColumn.value = widthQuery?.matches ?? false
}
const props = defineProps<{
  mode: 'empty' | 'create' | 'edit'
  inTrash: boolean
  taskTitle?: string
  formId: string
  busy: boolean
  saving: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

const createMotion = createDetailCreateMotion()
let lastActiveMode: 'create' | 'edit' | null = props.mode === 'empty' ? null : props.mode
let createEntering = false
let leaveFrame = 0

watch(() => props.mode, (next, previous) => {
  if (previous === 'empty' && next === 'create') {
    createMotion.captureOrigin()
    createEntering = true
  } else if (next !== 'create') {
    createEntering = false
    if (previous === 'create' && next === 'edit') createMotion.stop()
  }
  if (next !== 'empty') lastActiveMode = next
}, { flush: 'pre' })

onMounted(() => {
  createMotion.mount()
  widthQuery = window.matchMedia('(max-width: 820px)')
  updateColumnLayout()
  widthQuery.addEventListener('change', updateColumnLayout)
})
let leaveTimer = 0
let leaveWaiter: AbortController | undefined

function stopLeaveWait() {
  cancelAnimationFrame(leaveFrame)
  leaveFrame = 0
  clearTimeout(leaveTimer)
  leaveTimer = 0
  leaveWaiter?.abort()
  leaveWaiter = undefined
}

onBeforeUnmount(() => {
  stopLeaveWait()
  createMotion.unmount()
  widthQuery?.removeEventListener('change', updateColumnLayout)
})

function handleBeforeEnter(panel: Element) {
  if (isMotionReduced()) return
  if (createEntering) {
    panel.setAttribute('data-create-motion', 'enter')
  } else if (props.mode === 'edit' && singleColumn.value) {
    panel.setAttribute('data-surface-motion', 'enter')
  }
}

function handleEnter(panel: Element) {
  if (!createEntering) return
  createEntering = false
  createMotion.playEnter(panel)
}

function handleLeave(panel: Element, done: () => void) {
  stopLeaveWait()
  if (lastActiveMode === 'create') {
    lastActiveMode = null
    createMotion.playLeave(panel, done)
    return
  }
  lastActiveMode = null
  if (isMotionReduced() || typeof panel.getAnimations !== 'function') {
    done()
    return
  }
  let finished = false
  const complete = () => {
    if (finished) return
    finished = true
    stopLeaveWait()
    done()
  }
  leaveFrame = requestAnimationFrame(() => {
    leaveFrame = 0
    if (panel.getAttribute('data-surface-motion') === 'leave') {
      leaveWaiter = new AbortController()
      panel.addEventListener('todou-detail-leave-done', complete, { once: true, signal: leaveWaiter.signal })
      leaveTimer = window.setTimeout(complete, 520)
      return
    }
    const cssAnimations = panel.getAnimations().filter(animation => animation.playState === 'running')
    if (!cssAnimations.length) {
      complete()
      return
    }
    void Promise.allSettled(cssAnimations.map(animation => animation.finished)).then(complete)
  })
}

function handleEnterCancelled() {
  createEntering = false
  createMotion.stop()
}

function handleLeaveCancelled() {
  stopLeaveWait()
  createMotion.stop()
  finishLeave()
}

function focusChecklist() {
  focusVisible(document.getElementById(checklistTitleId))
}

let leaveListener: AbortController | undefined
function finishLeave() {
  leaveListener?.abort()
  leaveListener = undefined
}
onBeforeUnmount(finishLeave)

function prepareLeave(panel: Element) {
  finishLeave()
  panel.setAttribute('inert', '')
  // 淡出期间保留详情位置，让焦点先回到列表。
  const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
  if (preference.matches) return
  if (lastActiveMode === 'create') panel.setAttribute('data-create-motion', 'leave')
  else if (lastActiveMode === 'edit' && singleColumn.value) panel.setAttribute('data-surface-motion', 'leave')
  panel.classList.add('task-detail-exiting')
  leaveListener = new AbortController()
  preference.addEventListener('change', () => panel.classList.remove('task-detail-exiting'), { signal: leaveListener.signal })
}
</script>

<template>
  <Transition name="task-detail" @before-enter="handleBeforeEnter" @enter="handleEnter" @enter-cancelled="handleEnterCancelled" @before-leave="prepareLeave" @leave="handleLeave" @after-leave="finishLeave" @leave-cancelled="handleLeaveCancelled">
    <section v-if="mode !== 'empty'" :id="WORKSPACE_DETAIL_ID" class="editor-column task-detail tw:flex tw:flex-col tw:min-h-0 tw:pt-lg tw:le-820:pt-sm" :aria-labelledby="DETAIL_HEADING_ID">
      <div class="section-heading editor-heading tw:flex tw:shrink-0 tw:justify-between tw:items-baseline tw:gap-md tw:mb-xs tw:le-820:flex-col tw:le-820:items-stretch tw:le-820:gap-xs">
        <h2 :id="DETAIL_HEADING_ID" class="tw:min-w-0 tw:text-text-display tw:text-subheading tw:font-medium tw:tracking-[-.025em] tw:leading-[1.3]" tabindex="-1">
          <template v-if="mode === 'edit' && taskTitle">
            <span class="editor-heading-short tw:le-820:hidden">{{ t('编辑任务') }}</span>
            <span class="editor-heading-full tw:hidden tw:le-820:line-clamp-2 tw:[overflow-wrap:anywhere]" :title="taskTitle">{{ inTrash ? t('回收站 · {0}', '') : t('编辑任务 · {0}', '') }}<span data-detail-title-label>{{ taskTitle }}</span></span>
          </template>
          <template v-else>{{ mode === 'create' ? t('新任务') : t('编辑任务') }}</template>
        </h2>
        <div class="tw:flex tw:shrink-0 tw:flex-wrap tw:items-center tw:gap-xs">
          <div ref="compactActions" class="tw:contents"></div>
          <button v-if="mode === 'edit' && !inTrash && !singleColumn" type="button" :aria-controls="checklistTitleId"
            class="button button-link touch-target tw:whitespace-nowrap"
            @click="focusChecklist">{{ t('添加检查项') }}</button>
          <button class="button button-quiet touch-target" type="button" :aria-label="t('关闭任务详情，返回列表')" :title="t('返回列表（Esc）')" @click="emit('close')">{{ t('返回') }}</button>
        </div>
      </div>
      <div class="task-detail-body tw:flex-1 tw:min-h-0 tw:overflow-y-auto tw:pt-md tw:le-820:pt-xs">
        <slot />
        <slot v-if="mode === 'edit' && !inTrash" name="extras" />
      </div>
      <Teleport :to="compactActions" :disabled="!singleColumn || !compactActions">
        <div class="form-actions tw:flex tw:shrink-0 tw:flex-wrap tw:gap-xs tw:pt-sm tw:le-820:contents">
          <button v-if="!inTrash" class="button button-primary" type="submit" :form="formId" :disabled="busy || saving">
            {{ saving ? t('保存中…') : mode === 'create' ? t('创建任务') : t('立即保存') }}
          </button>
          <button class="button button-quiet touch-target tw:le-820:hidden" type="button" :disabled="busy" @click="emit('close')">
            {{ mode === 'create' ? t('取消') : t('关闭详情') }}
          </button>
        </div>
      </Teleport>
    </section>
  </Transition>
</template>

<style scoped>
@media (max-width: 820px) {
  .editor-heading .button,
  .task-detail :deep(.nothing-input-label),
  .task-detail :deep(.field-label),
  .task-detail :deep(.draft-save-state) {
    font-size: var(--type-caption);
  }

  .keyboard-open .editor-heading {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
  }
  .keyboard-open .editor-heading-short { display: inline; }
  .keyboard-open .editor-heading-full { display: none; }
}
</style>
