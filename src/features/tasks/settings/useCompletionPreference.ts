import { shallowRef } from 'vue'
import type { ParentCompletionStrategy } from '../taskModel'
import { savePreference, type PreferenceOptions } from '../../settings/savePreference'

export function useCompletionPreference(options: PreferenceOptions) {
  const defaultCompletionStrategy = shallowRef<ParentCompletionStrategy | ''>('')

  function setDefaultStrategyFromSnapshot(strategy: ParentCompletionStrategy | null) {
    defaultCompletionStrategy.value = strategy ?? ''
  }

  async function updateDefaultCompletionStrategy(strategy: ParentCompletionStrategy | '') {
    defaultCompletionStrategy.value = strategy
    if (strategy) await savePreference(options, '[已保存全局完成策略]', db => db.setDefaultCompletionStrategy(strategy))
  }

  return { defaultCompletionStrategy, setDefaultStrategyFromSnapshot, updateDefaultCompletionStrategy }
}
