import { computed, type ComputedRef, type Ref } from 'vue'
import { createInjection } from '../../shared/ui/injection'
import type { Tag } from './taxonomyModel'

export interface TaxonomyLookupContext {
  tagsById: ComputedRef<ReadonlyMap<string, Tag>>
  tagLabel: (tagId: string) => string
}

const taxonomy = createInjection<TaxonomyLookupContext>('taxonomyLookup')
export const useOptionalTaxonomyLookup = taxonomy.optional

export function provideTaxonomyLookup(
  tags: Readonly<Ref<readonly Tag[]>>,
): TaxonomyLookupContext {
  const tagsById = computed<ReadonlyMap<string, Tag>>(() => new Map(tags.value.map(tag => [tag.id, tag])))
  return taxonomy.provide({
    tagsById,
    tagLabel: (tagId: string) => tagsById.value.get(tagId)?.name ?? tagId,
  })
}
