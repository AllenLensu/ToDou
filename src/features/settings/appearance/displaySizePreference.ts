import { readonly, shallowRef } from 'vue'

export const displaySizeChoices = [
  { value: 'dense', label: '密集' },
  { value: 'compact', label: '紧凑' },
  { value: 'standard', label: '标准' },
  { value: 'large', label: '大号' },
] as const
export type DisplaySize = (typeof displaySizeChoices)[number]['value']

export const fontSizeChoices = [
  { value: 'extra-small', label: '特小' },
  { value: 'small', label: '小' },
  { value: 'standard', label: '标准' },
  { value: 'medium-large', label: '较大' },
  { value: 'large', label: '大' },
] as const
export type FontSize = (typeof fontSizeChoices)[number]['value']

const displayKey = 'todou.ui.displaySize'
const fontKey = 'todou.ui.fontSize'
const currentSize = shallowRef<DisplaySize>('standard')
const currentFont = shallowRef<FontSize>('standard')

export const displaySize = readonly(currentSize)
export const fontSize = readonly(currentFont)

function readSize(key: string) {
  try {
    return globalThis.localStorage?.getItem(key)
  } catch {
    return null
  }
}

function saveSize(key: string, size: string) {
  try {
    globalThis.localStorage?.setItem(key, size)
  } catch {
    // The selection still applies to the current session.
  }
}

function applyDisplaySize(size: DisplaySize) {
  currentSize.value = size
  document.documentElement.dataset.displaySize = size
}

function applyFontSize(size: FontSize) {
  currentFont.value = size
  document.documentElement.dataset.fontSize = size
}

export function initializeSizePreferences() {
  const layout = readSize(displayKey)
  const font = readSize(fontKey)
  applyDisplaySize(displaySizeChoices.find(choice => choice.value === layout)?.value ?? 'standard')
  if (font == null) {
    // Older versions derived typography from the display size. Preserve it once.
    const legacyFont = layout === 'compact' ? 'small' : layout === 'large' ? 'large' : 'standard'
    setFontSize(legacyFont)
  } else if (font === 'extra-large') {
    setFontSize('large')
  } else {
    applyFontSize(fontSizeChoices.find(choice => choice.value === font)?.value ?? 'standard')
  }
}

export function setDisplaySize(size: DisplaySize) {
  applyDisplaySize(size)
  saveSize(displayKey, size)
}

export function setFontSize(size: FontSize) {
  applyFontSize(size)
  saveSize(fontKey, size)
}
