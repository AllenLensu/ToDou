import { inject, provide, type InjectionKey } from 'vue'

export function createInjection<T extends object>(name: string) {
  const key: InjectionKey<T> = Symbol(name)
  return {
    key,
    provide(value: T) {
      provide(key, value)
      return value
    },
    optional: () => inject(key, undefined),
    required(message: string) {
      const value = inject(key)
      if (!value) throw new Error(message)
      return value
    },
  }
}
