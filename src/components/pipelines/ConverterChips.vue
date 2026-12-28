<script setup lang="ts">
// A property's Converters, in the order they're tried: a chip each (removable), and a select to
// add one of the project's Converters that gives the property's type.
import { computed } from 'vue'
import type { PropertyType } from '../../api'
import { Badge, Icon, SelectMenu } from '@ternarytech-io/gears-ui'

const props = defineProps<{ converters: { name: string; output: PropertyType }[]; type?: PropertyType | null; readOnly: boolean; label: string }>()
const model = defineModel<string[]>({ default: () => [] })

const offered = computed(() => props.converters
  .filter(c => !model.value.includes(c.name) && (!props.type || c.output === props.type))
  .map(c => ({ label: c.name, value: c.name, description: c.output })))
function add(name: unknown) {
  if (typeof name === 'string' && name) model.value = [...model.value, name]
}
function remove(name: string) {
  model.value = model.value.filter(n => n !== name)
}
</script>

<template>
  <div class="flex flex-wrap items-center gap-1">
    <Badge v-for="(name, i) in model" :key="name" variant="secondary" class="pe-1">
      <span v-if="model.length > 1" class="text-muted-foreground">{{ i + 1 }}.</span>{{ name }}
      <button v-if="!readOnly" type="button" class="rounded-full opacity-70 hover:opacity-100" :aria-label="`Remove ${name}`" @click="remove(name)"><Icon name="x" class="size-3" /></button>
    </Badge>
    <SelectMenu v-if="!readOnly && offered.length" :model-value="null" :items="offered" :placeholder="model.length ? 'Then…' : 'Add a Converter'"
      :aria-label="`Add a Converter to ${label}`" class="converter-add" @update:model-value="add" size="sm" />
    <!-- Nothing to add and nothing set (no Converter gives this type): no line at all, rather than the same note under every property. -->
    <span v-else-if="!model.length && readOnly" class="text-sm text-muted-foreground">None</span>
  </div>
</template>

<style scoped>
.converter-add { width: 9.5rem; }
</style>
