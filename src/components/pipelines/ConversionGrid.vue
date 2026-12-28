<script setup lang="ts">
// The Conversion node's grid: the model's properties, each with the Converters its value goes
// through on this node: any Converter, since this is where text becomes a number or a date. They
// start as the property's Conversions tab has them ("Use the model's").
import { computed } from 'vue'
import type { PropertyType, RecordModel } from '../../api'
import ConverterChips from './ConverterChips.vue'
import { Button, Icon } from '@ternarytech-io/gears-ui'

export interface PropertyConverters { property: string; converters: string[] }

const props = defineProps<{ model: RecordModel | undefined; converters: { name: string; output: PropertyType }[]; readOnly: boolean }>()
const value = defineModel<PropertyConverters[]>({ default: () => [] })

const properties = computed(() => props.model?.properties ?? [])
const of = (name: string) => value.value.find(e => e.property === name)?.converters ?? []
function set(name: string, converters: string[]) {
  const rest = value.value.filter(e => e.property !== name)
  value.value = converters.length ? [...rest, { property: name, converters }] : rest
}
/** What the model's Conversions tab has: each property's Converters (for any source, or this model's own). */
const fromModel = computed(() => properties.value
  .map(p => ({ property: p.name, converters: (p.conversions ?? []).map(c => c.converter) }))
  .filter(e => e.converters.length))
const differs = computed(() => JSON.stringify(fromModel.value.map(e => [e.property, e.converters]).sort())
  !== JSON.stringify(value.value.map(e => [e.property, e.converters]).sort()))
</script>

<template>
  <p v-if="!model" class="text-sm text-muted-foreground">Pick the model first.</p>
  <template v-else>
    <div v-if="!readOnly && fromModel.length && differs" class="flex items-center gap-2 mb-2">
      <span class="text-sm text-muted-foreground">{{ model.name }}'s Conversions tab has Converters for {{ fromModel.length }} {{ fromModel.length === 1 ? 'property' : 'properties' }}.</span>
      <Button variant="outline" size="sm" class="ms-auto" @click="value = fromModel.map(e => ({ ...e, converters: [...e.converters] }))"><Icon name="copy" />Use the model's</Button>
    </div>
    <div class="flex flex-col gap-2">
      <div v-for="p in properties" :key="p.name" class="conversion-row">
        <div class="text-sm"><span class="font-medium">{{ p.name }}</span> <span class="text-muted-foreground">{{ p.type }}</span></div>
        <ConverterChips :model-value="of(p.name)" :converters="converters" :type="null" :read-only="readOnly" :label="p.name"
          @update:model-value="v => set(p.name, v)" />
      </div>
    </div>
  </template>
</template>

<style scoped>
.conversion-row { border-bottom: 1px solid var(--border); padding-bottom: 0.5rem; }
.conversion-row:last-child { border-bottom: 0; }
</style>
