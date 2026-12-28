<script setup lang="ts">
// An image grid's fields in the inspector (the Gallery property kind), when its pictures are a
// model's rows: the field holding each picture and what it holds (a URL, a File Storage name, or
// a page file's name), the caption field and the alt text field.
import { computed } from 'vue'
import type { GalleryFields, JsonValue, PageComponent, PropertyDefinition } from '../../../api'
import { useBuilder } from '../builder'
import { bindingOf, fieldsFor, isBound, useDataScope, usePageData } from '../pageData'
import { Icon, SelectMenu, Tooltip, TooltipContent, TooltipTrigger } from '@ternarytech-io/gears-ui'

const props = defineProps<{ definition: PropertyDefinition; component: PageComponent; value: JsonValue | undefined; disabled?: boolean }>()
const emit = defineEmits<{ change: [value: JsonValue] }>()
const builder = useBuilder()
const data = usePageData()

const scope = useDataScope(() => props.component)
const binding = computed(() => bindingOf(builder.prop(props.component, 'data'), scope))
const fields = computed(() => fieldsFor(data?.schema.value ?? null, binding.value))
const gallery = computed<GalleryFields>(() => {
  const v = props.value && typeof props.value === 'object' && !Array.isArray(props.value) ? props.value as Record<string, JsonValue> : {}
  const from = v.from === 'storage' || v.from === 'page' ? v.from : 'url'
  const name = (k: string) => (typeof v[k] === 'string' && v[k] ? v[k] as string : null)
  return { image: name('image'), from, caption: name('caption'), alt: name('alt') }
})
const set = (change: Partial<GalleryFields>) => emit('change', { ...gallery.value, ...change } as unknown as JsonValue)
const textItems = computed(() => fields.value.filter(f => f.type === 'Text').map(f => ({ label: f.name, value: f.name })))
const optionalItems = computed(() => [{ label: 'None', value: '' }, ...textItems.value])
const fromItems = [{ label: 'URLs', value: 'url' }, { label: 'File Storage names', value: 'storage' }, { label: 'Page files', value: 'page' }]
</script>

<template>
  <div class="flex flex-col gap-2">
    <label class="property-label">{{ definition.label }}
      <Tooltip v-if="definition.help"><TooltipTrigger as-child><Icon name="info-circle" class="text-muted-foreground size-4" /></TooltipTrigger><TooltipContent>{{ definition.help }}</TooltipContent></Tooltip>
    </label>
    <p v-if="!isBound(binding)" class="text-sm text-muted-foreground">Choose its data first.</p>
    <div v-else class="gallery-grid">
      <label>Image</label>
      <SelectMenu :model-value="gallery.image ?? ''" :items="textItems" placeholder="A text field" :disabled="disabled" aria-label="Image field"
        @update:model-value="(v: string | null | undefined) => set({ image: v || null })" size="sm" />
      <label>It holds</label>
      <SelectMenu :model-value="gallery.from" :items="fromItems" :disabled="disabled" aria-label="What the image field holds"
        @update:model-value="(v: string | null | undefined) => v && set({ from: v as GalleryFields['from'] })" size="sm" />
      <label>Caption</label>
      <SelectMenu :model-value="gallery.caption ?? ''" :items="optionalItems" :disabled="disabled" aria-label="Caption field"
        @update:model-value="(v: string | null | undefined) => set({ caption: v || null })" size="sm" />
      <label>Alt text</label>
      <SelectMenu :model-value="gallery.alt ?? ''" :items="optionalItems" :disabled="disabled" aria-label="Alt text field"
        @update:model-value="(v: string | null | undefined) => set({ alt: v || null })" size="sm" />
    </div>
    <div v-if="isBound(binding) && gallery.from === 'storage'" class="text-sm text-muted-foreground">Each environment shows its own File Storage's file by each name.</div>
  </div>
</template>

<style scoped>
.property-label { display: inline-flex; align-items: center; gap: 0.25rem; font-size: 0.8125rem; color: var(--muted-foreground); margin: 0; }
.gallery-grid { display: grid; grid-template-columns: 4.5rem minmax(0, 1fr); align-items: center; gap: 0.35rem 0.5rem; }
.gallery-grid > label { font-size: 0.75rem; color: var(--muted-foreground); margin: 0; }
</style>
