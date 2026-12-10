import { queuePostFlushCb, watch, type Ref } from 'vue'
import { collectDisclosureFollowing, useDisclosurePlayer } from '../../../shared/ui/useDisclosureMotion'
import { isMotionReduced } from '../../../shared/ui/useDirectionalViewMotion'
import { stepGlideSpring } from '../../../shared/ui/underdampedSpring'

type PanelRef = Readonly<Ref<HTMLElement | null>>
type PanelBounds = { x: number; y: number; height: number }
type LayoutMode = 'detail' | 'stacked' | 'side-by-side'

const dimensions = ['x', 'y'] as const
const stepLayoutSpring = stepGlideSpring

/** 在布局换挡时，一次性落位目标列宽并仅通过合成层 translate(x, y) 做 FLIP 位移，零每帧宽重排。 */
export function useTaskLayoutMotion(layoutRef: PanelRef, captureRef: PanelRef, resultsRef: PanelRef) {
  const prepareDisclosure = useDisclosurePlayer(panel => {
    const entry = panel.querySelector<HTMLElement>('.quick-add-task, .batch-capture')
    return entry ? collectDisclosureFollowing(entry, '.capture-panel') : []
  })
  let updateCaptureLayout: ((startTop?: number) => void) | undefined

  watch([layoutRef, captureRef, resultsRef], ([layout, capture, results], _, onCleanup) => {
    if (!layout || !capture || !results || typeof ResizeObserver !== 'function') return
    const workspace = layout.closest('.workspace')
    if (!workspace) return

    const panels = [capture, results].map(element => ({
      element,
      axes: {
        x: { position: 0, velocity: 0 },
        y: { position: 0, velocity: 0 },
      },
    }))
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    let previous: { mode: LayoutMode; width: number; height: number; bounds: PanelBounds[] } | undefined
    let frame = 0
    let lastTime = 0

    function clearStyles() {
      for (const panel of panels) {
        panel.element.style.removeProperty('transform')
      }
    }

    function stop() {
      cancelAnimationFrame(frame)
      frame = 0
      clearStyles()
    }

    function readBounds() {
      const origin = layout!.getBoundingClientRect()
      return panels.map(({ element }) => {
        const rect = element.getBoundingClientRect()
        return { x: rect.x - origin.x, y: rect.y - origin.y, height: rect.height }
      })
    }

    function paint() {
      panels.forEach((panel, index) => {
        const target = previous!.bounds[index]!
        const { x, y } = panel.axes
        const dx = x.position - target.x
        const dy = y.position - target.y
        if (dx || dy) panel.element.style.transform = `translate(${dx}px, ${dy}px)`
        else panel.element.style.removeProperty('transform')
      })
    }

    function tick(time: number) {
      const seconds = (time - lastTime) / 1000
      lastTime = time
      let settled = true
      panels.forEach((panel, index) => {
        const target = previous!.bounds[index]!
        for (const dimension of dimensions) {
          const { position, velocity } = panel.axes[dimension]
          const next = stepLayoutSpring(position, velocity, target[dimension], seconds)
          panel.axes[dimension] = next
          if (Math.abs(next.position - target[dimension]) > 0.5 || Math.abs(next.velocity) > 5) settled = false
        }
      })
      if (settled) {
        stop()
        return
      }
      paint()
      frame = requestAnimationFrame(tick)
    }

    const updateLayout = (entries: ResizeObserverEntry[] = [], captureStartTop?: number) => {
      const width = layout.clientWidth
      if (width === 0) {
        stop()
        previous = undefined
        return
      }

      const detailOpen = !workspace.classList.contains('workspace-list-only')
        || workspace.querySelector(':scope > .task-detail-exiting')
      const mode = detailOpen ? 'detail' : capture.offsetTop === results.offsetTop ? 'side-by-side' : 'stacked'
      const height = layout.clientHeight
      const changed = previous && (captureStartTop !== undefined || mode !== previous.mode || (frame !== 0 && (width !== previous.width || height !== previous.height)))
      if (!changed && frame && previous) {
        // 堆叠布局中，录入区换行或展开会推移列表。沿用浏览器刚量好的行高，保留原速度改向。
        const [upper, lower] = previous.bounds
        const blockSize = entries.find(entry => entry.target === capture)?.borderBoxSize[0]?.blockSize
        if (upper && lower && lower.y !== upper.y && blockSize !== undefined && blockSize !== upper.height) {
          lower.y += blockSize - upper.height
          upper.height = blockSize
          paint()
        }
        return
      }

      const from = previous?.bounds
      if (frame) clearStyles()
      previous = { mode, width, height, bounds: readBounds() }
      if (!from || !changed || isMotionReduced()) return

      if (captureStartTop !== undefined && capture.offsetTop !== results.offsetTop) {
        // 草稿状态条可能随这次切换改变网格顶点，以列表原来的视口坐标衔接。
        const start = previous.bounds[1]!.y + captureStartTop - results.getBoundingClientRect().top
        from[1]!.y = start
        if (frame) panels[1]!.axes.y.position = start
      }
      const moved = panels.some((_, index) =>
        Math.abs(from[index]!.x - previous!.bounds[index]!.x) > 0.5
        || Math.abs(from[index]!.y - previous!.bounds[index]!.y) > 0.5)
      if (!frame && !moved) return

      if (!frame) {
        panels.forEach((panel, index) => {
          for (const dimension of dimensions) {
            panel.axes[dimension] = { position: from[index]![dimension], velocity: 0 }
          }
        })
        lastTime = performance.now()
        frame = requestAnimationFrame(tick)
      }
      paint()
    }

    function updateMotionPreference() {
      if (isMotionReduced()) stop()
      updateLayout()
    }

    updateCaptureLayout = startTop => updateLayout([], startTop)
    const observer = new ResizeObserver(entries => updateLayout(entries))
    // 详情退出后才移除保留的列。在下一次绘制前装回弹簧起点，
    // 避免同步量取标题时先看到最终网格、下一帧又看到原来的列宽。
    const workspaceChanges = new MutationObserver(() => updateLayout())
    workspaceChanges.observe(workspace, { attributes: true, attributeFilter: ['class'], childList: true })
    observer.observe(layout)
    observer.observe(capture)
    reducedMotion.addEventListener('change', updateMotionPreference)
    window.addEventListener('todou-motion-change', updateMotionPreference)
    onCleanup(() => {
      updateCaptureLayout = undefined
      window.removeEventListener('todou-motion-change', updateMotionPreference)
      observer.disconnect()
      workspaceChanges.disconnect()
      reducedMotion.removeEventListener('change', updateMotionPreference)
      stop()
    })
  }, { flush: 'post' })

  return function animateCaptureChange(section: 'batch' | 'reminder', expanded: boolean, keyboard: boolean) {
    const panel = captureRef.value
    const results = resultsRef.value
    if (!panel || !results || isMotionReduced()) return
    const startTop = results.getBoundingClientRect().top
    const body = () => section === 'reminder' ? panel.querySelector<HTMLElement>('.quick-add-reminder') : null
    const play = prepareDisclosure(panel, body, expanded, keyboard)
    // 输入和粘贴只会触发普通的尺寸观察。只有明确切换录入状态才启动列表位移。
    const update = updateCaptureLayout
    update?.()
    queuePostFlushCb(() => {
      if (panel !== captureRef.value) return
      if (update === updateCaptureLayout) update?.(startTop)
      play?.()
    })
  }
}
