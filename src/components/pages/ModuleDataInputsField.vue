<script setup lang="ts">
// A Module component's data inputs, in the inspector: for each, the page's data item it's given (one
// of the same kind and model), a new one, or none (it reads nothing). Placing a module gives each the
// page's one item that suits it, or a new one when there's none. Items given to inputs the module no
// longer has, or that no longer suit, are marked, to remove.
import { computed } from 'vue'
import type { DataItem, JsonValue, PageComponent, PropertyDefinition } from '../../api'
import { useBuilder } from './builder'
import { inputLabel } from './pageData'
import { Button, FormField, SelectMenu } from '@ternarytech-io/gears-ui'

const props = defineProps<{ definition: PropertyDefinition; value: JsonValue | undefined; component: PageComponent; disabled?: boolean }>()
const builder = useBuilder()
const module = computed(() => builder.moduleNamed(props.component.props?.module))
const inputs = computed(() => (module.value?.data ?? []).filter(i => i.input))
const given = computed(() => (props.value && typeof props.value === 'object' && !Array.isArray(props.value) ? props.value as Record<string, JsonValue> : {}))
const NEW = '\u0000new'
function choices(input: DataItem) {
  return [
    { label: 'None', value: null as string | null },
    ...builder.itemsGivable(input).map(i => ({ label: i.name, value: i.name })),
    { label: `New ${input.model ?? 'item'} ${input.kind === 'record' ? 'Record item' : 'Model item'}`, value: NEW }
  ]
}
/** What's wrong with what an input is given; null when it suits. */
function problem(input: DataItem): string | null {
  const name = given.value[input.name]
  if (typeof name !== 'string' || !name) return null
  const item = (builder.page.value.data ?? []).find(i => i.name === name)
  if (!item) return `The page has no data item ${name}.`
  return builder.suits(item, input) ? null : `${name} is ${inputLabel(item)}: it takes ${inputLabel(input)}.`
}
const stale = computed(() => Object.keys(given.value).filter(k => !inputs.value.some(i => i.name === k)))
function set(input: DataItem, value: string | number | null | undefined) {
  builder.setDataInput(props.component.id, input, value === NEW ? 'new' : typeof value === 'string' && value ? value : null)
}
function forget(name: string) {
  const next = { ...given.value }
  delete next[name]
  builder.setProp(props.component.id, props.definition.key, next)
}
</script>

<template>
  <div v-if="module && (inputs.length || stale.length)" class="flex flex-col gap-2">
    <label class="property-label">{{ definition.label }}</label>
    <FormField v-for="input in inputs" :key="input.name" :label="input.name" :description="`Takes ${inputLabel(input)}. None: it reads nothing.`"
      :error="problem(input) ?? undefined">
      <SelectMenu :model-value="typeof given[input.name] === 'string' ? given[input.name] as string : null" :items="choices(input)"
        :placeholder="typeof given[input.name] === 'string' ? given[input.name] as string : undefined" :disabled="disabled" :aria-label="`Data input ${input.name}`" @update:model-value="v => set(input, v)" size="sm" />
    </FormField>
    <div v-for="name in stale" :key="name" class="text-sm text-destructive">
      {{ module.name }} has no data input {{ name }}. <Button variant="link" size="sm" :disabled="disabled" @click="forget(name)">Remove it</Button>
    </div>
  </div>
</template>

<style scoped>
.property-label { font-size: 0.8125rem; color: var(--muted-foreground); margin: 0; }
</style>
