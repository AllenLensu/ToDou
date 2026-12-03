

/** Interface theme. 'system' follows prefers-color-scheme. Stored as task_settings key 'ui_theme'. */
export const UI_THEMES = ['dark', 'light', 'system'] as const

export type UiTheme = (typeof UI_THEMES)[number]
