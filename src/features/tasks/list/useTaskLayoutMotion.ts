import { watch, type Ref } from 'vue'
import { createUnderdampedSpring } from '../../../shared/ui/underdampedSpring'

type PanelRef = Readonly<Ref<HTMLElement | null>>
type PanelBounds = { x: number; y: number; width: number; height: number }
type LayoutMode = 'detail' | 'stacked' | 'side-by-side'

const dimensions = ['x', 'y', 'width'] as const
const stepLayoutSpring = createUnderdampedSpring(420, 35)

/** 在布局换挡时，让录入区和列表以连续的位置及速度移向新网格。 */
export function useTaskLayoutMotion(layoutRef: PanelRef, captureRef: PanelRef, resultsRef: PanelRef) {
  if (typeof ResizeObserver !== 'function') return

  watch([layoutRef, captureRef, resultsRef], ([layout, capture, results], _, onCleanup) => {
    if (!layout || !capture || !results) return
    const workspace = layout.closest('.workspace')
    if (!workspace) return

    const panels = [capture, results].map(element => ({
      element,
      axes: {
        x: { position: 0, velocity: 0 },
        y: { position: 0, velocity: 0 },
        width: { position: 0, velocity: 0 },
      },
    }))
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    let previous: { mode: LayoutMode; width: number; height: number; bounds: PanelBounds[] } | undefined
    let frame = 0
    let lastTime = 0

    function clearStyles() {
      for (const panel of panels) {
        panel.element.style.removeProperty('width')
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
        return { x: rect.x - origin.x, y: rect.y - origin.y, width: rect.width, height: rect.height }
      })
    }

    function paint() {
      panels.forEach((panel, index) => {
        const target = previous!.bounds[index]!
        const { x, y, width } = panel.axes
        panel.element.style.width = `${Math.max(0, width.position)}px`
        panel.element.style.transform = `translate(${x.position - target.x}px, ${y.position - target.y}px)`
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

    const updateLayout = (entries: ResizeObserverEntry[] = []) => {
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
      const changed = previous && (mode !== previous.mode || (frame !== 0 && (width !== previous.width || height !== previous.height)))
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
      if (!from || !changed || reducedMotion.matches) return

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
      if (reducedMotion.matches) stop()
      updateLayout()
    }

    const observer = new ResizeObserver(updateLayout)
    // 详情退出后才移除保留的列。在下一次绘制前装回弹簧起点，
    // 避免同步量取标题时先看到最终网格、下一帧又看到原来的列宽。
    const workspaceChanges = new MutationObserver(() => updateLayout())
    workspaceChanges.observe(workspace, { attributes: true, attributeFilter: ['class'], childList: true })
    observer.observe(layout)
    observer.observe(capture)
    reducedMotion.addEventListener('change', updateMotionPreference)
    onCleanup(() => {
      observer.disconnect()
      workspaceChanges.disconnect()
      reducedMotion.removeEventListener('change', updateMotionPreference)
      stop()
    })
  }, { flush: 'post' })
}
