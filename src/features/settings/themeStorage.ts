import { t } from '../../shared/i18n'
import type { createStoreHelpers } from '../../shared/database/helpers'
import { UI_THEMES, type UiTheme } from './appearance/themeModel'
import { type TaskStore } from '../../shared/database/types'

export function createThemeStorage(
  { readSetting, writeSetting }: Pick<ReturnType<typeof createStoreHelpers>, 'readSetting' | 'writeSetting'>,
): Pick<TaskStore, 'getUiTheme' | 'setUiTheme'> {
  return {
    async getUiTheme() {
      const value = readSetting('ui_theme')
      return (UI_THEMES as readonly string[]).includes(value ?? '') ? value as UiTheme : 'system'
    },

    async setUiTheme(theme) {
      if (!UI_THEMES.includes(theme)) throw new Error(t('未知主题: {0}', theme))
      writeSetting('ui_theme', theme)
      return theme
    },
  }
}
