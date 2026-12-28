<script setup lang="ts">
// An image grid's own pictures in the inspector (the Images property kind): a list, each picture
// opened to choose its source (as an Image's: with the page, File Storage or a URL), its alt text
// and caption; moved up or down, or removed.
import { computed, ref } from 'vue'
import type { GridImage, JsonValue, PropertyDefinition } from '../../../api'
import { usePageData } from '../pageData'
import MediaSourceField from './MediaSourceField.vue'
import { describe, sourceOf, urlOf } from './media'
import { Button, Icon, Input, Tooltip, TooltipContent, TooltipTrigger } from '@ternarytech-io/gears-ui'

const props = defineProps<{ definition: PropertyDefinition; value: JsonValue | undefined; disabled?: boolean }>()
const emit = defineEmits<{ change: [value: JsonValue] }>()
const data = usePageData()

const images = computed<GridImage[]>(() => (Array.isArray(props.value) ? props.value : [])
  .filter(v => v && typeof v === 'object' && !Array.isArray(v))
  .map(v => {
    const o = v as Record<string, JsonValue>
    return { src: sourceOf(o.src), alt: typeof o.alt === 'string' ? o.alt : '', caption: typeof o.caption === 'string' ? o.caption : '' }
  }))
const save = (next: GridImage[]) => emit('change', next as unknown as JsonValue)
const open = ref<number | null>(null)
function add() {
  save([...images.value, { src: { from: 'page', name: null, url: null }, alt: '', caption: '' }])
  open.value = images.value.length
}
const change = (i: number, c: Partial<GridImage>) => save(images.value.map((im, j) => (j === i ? { ...im, ...c } : im)))
function move(i: number, by: number) {
  const next = [...images.value]
  const [moved] = next.splice(i, 1)
  next.splice(i + by, 0, moved!)
  save(next)
  open.value = i + by
}
function remove(i: number) {
  save(images.value.filter((_, j) => j !== i))
  open.value = null
}
const sourceDefinition = (i: number): PropertyDefinition => ({ ...props.definition, key: `${props.definition.key}.${i}`, kind: 'Image', label: 'Picture', help: null })
const thumb = (im: GridImage) => (data ? urlOf(im.src, data.projectId, 'development') : null)
</script>

<template>
  <div class="images-field flex flex-col gap-1">
    <div class="flex items-center">
      <label class="property-label flex-1">{{ definition.label }}
        <Tooltip v-if="definition.help"><TooltipTrigger as-child><Icon name="info-circle" class="text-muted-foreground size-4" /></TooltipTrigger><TooltipContent>{{ definition.help }}</TooltipContent></Tooltip>
      </label>
      <Button variant="ghost" size="sm" :disabled="disabled || images.length >= 100" @click="add"><Icon name="plus" />Add</Button>
    </div>
    <p v-if="!images.length" class="text-sm text-muted-foreground">No pictures yet.</p>
    <div v-for="(im, i) in images" :key="i" :class="['picture-row', { open: open === i }]">
      <div class="flex items-center gap-1">
        <button type="button" class="picture-head" :aria-expanded="open === i" @click="open = open === i ? null : i">
          <img v-if="thumb(im)" :src="thumb(im)!" alt="" class="picture-thumb">
          <span v-else class="picture-thumb empty"><Icon name="photo" class="size-4" /></span>
          <span class="truncate text-sm">{{ im.caption || im.alt || describe(im.src) || `Picture ${i + 1}` }}</span>
        </button>
        <Button variant="ghost" size="icon-sm" aria-label="Move up" :disabled="disabled || i === 0" @click="move(i, -1)"><Icon name="arrow-up" /></Button>
        <Button variant="ghost" size="icon-sm" aria-label="Move down" :disabled="disabled || i === images.length - 1" @click="move(i, 1)"><Icon name="arrow-down" /></Button>
        <Button variant="ghost" size="icon-sm" :aria-label="`Remove picture ${i + 1}`" :disabled="disabled" @click="remove(i)"><Icon name="x" /></Button>
      </div>
      <div v-if="open === i" class="flex flex-col gap-2 picture-body">
        <MediaSourceField :definition="sourceDefinition(i)" :value="im.src as unknown as JsonValue" :disabled="disabled"
          @change="v => change(i, { src: sourceOf(v) })" />
        <Input :model-value="im.alt ?? ''" placeholder="Alt text: what it shows" :disabled="disabled" :aria-label="`Picture ${i + 1} alt text`"
          @update:model-value="(v: string | number | null | undefined) => change(i, { alt: String(v ?? '') })" class="h-8" />
        <Input :model-value="im.caption ?? ''" placeholder="Caption" :disabled="disabled" :aria-label="`Picture ${i + 1} caption`"
          @update:model-value="(v: string | number | null | undefined) => change(i, { caption: String(v ?? '') })" class="h-8" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.property-label { display: inline-flex; align-items: center; gap: 0.25rem; font-size: 0.8125rem; color: var(--muted-foreground); margin: 0; }
.picture-row { border: 1px solid var(--border); border-radius: var(--radius); padding: 0.25rem; }
.picture-row.open { border-color: var(--primary); }
.picture-head { flex: 1; min-width: 0; display: flex; align-items: center; gap: 0.5rem; padding: 0; border: 0; background: none; color: inherit; text-align: left; }
.picture-thumb { width: 2rem; height: 2rem; object-fit: cover; border-radius: 4px; flex-shrink: 0; }
.picture-thumb.empty { display: grid; place-items: center; background: var(--muted); color: var(--muted-foreground); }
.picture-body { padding: 0.5rem 0.25rem 0.25rem; }
.picture-row :deep([data-slot=button]) { flex-shrink: 0; }
</style>
