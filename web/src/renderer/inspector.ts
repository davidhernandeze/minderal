import type { Element } from '@minderal/core'
import { inject, type InjectionKey } from 'vue'

type Element_ = globalThis.Element

export const elementMapKey: InjectionKey<WeakMap<Element_, Element>> = Symbol('element map')

export function useElementMap(): WeakMap<Element_, Element> | undefined {
  return inject(elementMapKey, undefined)
}
