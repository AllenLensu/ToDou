import { onScopeDispose, shallowRef } from 'vue'

const textEntry = 'textarea:not([readonly]), input:not([readonly]):is(:not([type]), [type=text], [type=search], [type=email], [type=tel], [type=url], [type=password], [type=number])'
// Browser toolbars can also resize the viewport. A docked keyboard occupies a larger band.
const keyboardThreshold = 100

export function useViewportKeyboard() {
  const keyboardOpen = shallowRef(false)
  const viewportHeight = shallowRef<number>()
  const events = new AbortController()
  const options = { signal: events.signal }
  const visual = window.visualViewport
  const compact = window.matchMedia('(max-width: 820px)')
  const touch = window.matchMedia('(any-pointer: coarse)')
  let previousWidth = window.innerWidth
  let restingHeight = window.innerHeight

  function measure() {
    const field = document.activeElement
    const editing = field?.matches(textEntry) || (field && 'isContentEditable' in field && field.isContentEditable === true)
    const layout = window.innerHeight
    if ((!editing && !keyboardOpen.value) || previousWidth !== window.innerWidth) restingHeight = layout
    previousWidth = window.innerWidth

    // Safari and Chrome may shrink only the visual viewport; embedded views can shrink both.
    // Normalize pinch zoom before comparing heights so enlarged text stays enlarged.
    const visible = visual ? Math.round(visual.height * visual.scale) : layout
    const reference = touch.matches ? Math.max(restingHeight, layout) : layout
    keyboardOpen.value = compact.matches && Boolean(editing && reference - visible >= keyboardThreshold)
    viewportHeight.value = keyboardOpen.value ? visible : undefined
  }

  window.addEventListener('resize', measure, options)
  visual?.addEventListener('resize', measure, options)
  document.addEventListener('focusin', measure, options)
  document.addEventListener('focusout', measure, options)
  measure()
  onScopeDispose(() => events.abort())

  return { keyboardOpen, viewportHeight }
}
