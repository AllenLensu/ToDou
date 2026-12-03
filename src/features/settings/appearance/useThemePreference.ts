import { readonly, shallowRef } from 'vue'
import { applyTheme, cacheTheme, readCachedTheme } from './theme'
import type { UiTheme } from './themeModel'
import { savePreference, type PreferenceOptions } from '../savePreference'

export function useThemePreference(options: PreferenceOptions) {
  const uiTheme = shallowRef<UiTheme>(readCachedTheme())

  function applyLoadedTheme(theme: UiTheme) {
    uiTheme.value = theme
    applyTheme(theme)
    cacheTheme(theme)
  }

  async function saveUiTheme(theme: UiTheme) {
    applyLoadedTheme(theme)
    await savePreference(options, '[已保存主题]', db => db.setUiTheme(theme))
  }

  return { uiTheme: readonly(uiTheme), applyLoadedTheme, saveUiTheme }
}
