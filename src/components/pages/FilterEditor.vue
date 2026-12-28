<script setup lang="ts">
// One of a component's filters: a field, a comparison, and a value that's fixed (one, two for
// Between, or a list), another component's, or an expression's, such as {{ project.record.Id }}. While a component's or an expression's value
// is empty, the filter is skipped, matches nothing, or matches an empty field, as When empty says.
// A dataset's field (StatusId) takes the dataset's values, chosen from its list: Gears turns them
// into each environment's record ids when the rows are read (AI-Build-Quality-Plan step 1).
import { computed } from 'vue'
import type { DataFilter, FilterOperator, PageComponent, PageDataField } from '../../api'
import { useBuilder } from './builder'
import ExpressionInput from './ExpressionInput.vue'
import { listValues, noValue, operatorLabels, twoValues } from './pageData'
import { Button, Checkbox, Icon, Input, InputTags, SelectMenu } from '@ternarytech-io/gears-ui'
import Segmented from '../Segmented.vue'

const props = defineProps<{
  filter: DataFilter; fields: PageDataField[]; disabled?: boolean
  /** The component the filter is on, which can't take its own value. */
  self?: string | null
  label?: string
  /** A data item's filter can take an expression's value; `from` is where its item is (the page's when null). */
  expressions?: boolean
  from?: PageComponent | null
}>()
const emit = defineEmits<{ change: [filter: DataFilter]; remove: [] }>()
const builder = useBuilder()

const fieldItems = computed(() => props.fields.map(f => ({ label: f.name, value: f.name, description: f.type })))
const field = computed(() => props.fields.find(f => f.name === props.filter.field) ?? null)
const operatorItems = computed(() => (field.value?.operators ?? []).map(o => ({ label: operatorLabels[o], value: o })))
const set = (change: Partial<DataFilter>) => emit('change', { ...props.filter, ...change })
function chooseField(name: string | null | undefined) {
  const next = props.fields.find(f => f.name === name)
  if (next) set({ field: next.name, operator: next.operators.includes(props.filter.operator) ? props.filter.operator : next.operators[0]! })
}
const fromComponent = computed(() => props.filter.component != null)
const fromExpression = computed(() => props.filter.expression != null)
const source = computed(() => (fromExpression.value ? 'expression' : fromComponent.value ? 'component' : 'fixed'))
const sourceItems = computed(() => [
  { label: 'Fixed value', value: 'fixed' }, { label: 'A component', value: 'component' },
  ...(props.expressions ? [{ label: 'An expression', value: 'expression' }] : [])
])
function chooseValueSource(value: string | number | undefined) {
  set(value === 'component' ? { component: '', expression: null, value: null, values: null, whenEmpty: null }
    : value === 'expression' ? { component: null, expression: '', value: null, values: null, whenEmpty: null }
      : { component: null, expression: null, value: '', values: null, whenEmpty: null })
}
const whenEmptyItems = [
  { label: 'Skip this filter', value: 'Skip' }, { label: 'Show no rows', value: 'None' }, { label: 'Rows where it\'s empty', value: 'Empty' }
]
// The page's inputs (components with a change event), other than the one it's on.
const componentItems = computed(() => [...builder.all()]
  .map(l => l.component)
  .filter(c => c.id !== props.self && builder.types.get(c.type)?.events.some(e => e.name === 'change'))
  .map(c => ({ label: c.name, value: c.name, description: builder.types.get(c.type)?.label })))
// A dataset's values to choose from; one saved before (a record id, or a value since removed) stays listed.
const datasetValues = computed(() => (field.value?.relation?.dataset ? field.value.relation.values ?? null : null))
const datasetItems = computed(() => {
  const items = (datasetValues.value ?? []).map(v => ({ label: v.name && v.name !== v.key ? `${v.name} (${v.key})` : v.key, value: v.key }))
  const given = [props.filter.value, ...(props.filter.values ?? [])].filter((v): v is string => !!v && !items.some(i => i.value === v))
  return [...items, ...given.map(v => ({ label: `${v} (not one of its values)`, value: v }))]
})
function toggleValue(value: string, on: boolean) {
  const now = props.filter.values ?? []
  set({ values: on ? [...now.filter(v => v !== value), value] : now.filter(v => v !== value) })
}
const placeholder = computed(() => {
  switch (field.value?.type) {
    case 'Date': return 'YYYY-MM-DD'
    case 'DateTime': return 'YYYY-MM-DDTHH:MM'
    case 'Time': return 'HH:MM'
    case 'Integer': case 'Decimal': case 'Double': return '0'
    default: return 'Value'
  }
})
</script>

<template>
  <div class="data-box">
    <div class="flex items-center gap-1">
      <span class="text-sm font-medium flex-1">{{ label ?? 'Filter' }}</span>
      <Button variant="ghost" size="icon-sm" aria-label="Remove the filter" :disabled="disabled" @click="emit('remove')"><Icon name="trash" /></Button>
    </div>
    <SelectMenu :model-value="filter.field" :items="fieldItems" :disabled="disabled" :invalid="!field" aria-label="Filter field"
      @update:model-value="chooseField" size="sm" />
    <SelectMenu :model-value="filter.operator" :items="operatorItems" :disabled="disabled || !field" aria-label="Comparison"
      @update:model-value="v => v && set({ operator: v as FilterOperator, values: listValues(v as FilterOperator) || twoValues(v as FilterOperator) ? [] : null })" size="sm" />
    <template v-if="!noValue(filter.operator)">
      <Segmented :model-value="source" :items="sourceItems" :class="{ 'pointer-events-none opacity-50': disabled }" aria-label="Its value"
        @update:model-value="chooseValueSource" />
      <template v-if="fromExpression || fromComponent">
        <ExpressionInput v-if="fromExpression" :model-value="filter.expression ?? ''" :from="from ?? null" whole placeholder="{{ project.record.Id }}"
          aria-label="Filter expression" :disabled="disabled" @update:model-value="v => set({ expression: v })" />
        <SelectMenu v-else :model-value="filter.component || null" :items="componentItems" placeholder="Choose an input" :disabled="disabled"
          aria-label="Component" @update:model-value="v => v && set({ component: v })" size="sm" />
        <div class="flex items-center gap-2">
          <span class="text-sm text-muted-foreground whitespace-nowrap">When it's empty</span>
          <SelectMenu :model-value="filter.whenEmpty ?? 'Skip'" :items="whenEmptyItems" :disabled="disabled" aria-label="When it's empty" class="flex-1"
            @update:model-value="v => set({ whenEmpty: v === 'Skip' ? null : v as DataFilter['whenEmpty'] })" size="sm" />
        </div>
        <div class="text-sm text-muted-foreground">Its value filters the rows as it changes.</div>
      </template>
      <div v-else-if="datasetValues && listValues(filter.operator)" class="flex flex-col gap-1" role="group" aria-label="Values">
        <label v-for="item in datasetItems" :key="item.value" class="flex items-center gap-2"><Checkbox :model-value="(filter.values ?? []).includes(item.value)"
          :disabled="disabled" @update:model-value="on => toggleValue(item.value, on === true)" /><span>{{ item.label }}</span></label>
      </div>
      <SelectMenu v-else-if="datasetValues" :model-value="filter.value || null" :items="datasetItems" placeholder="Choose a value" :disabled="disabled"
        aria-label="Value" @update:model-value="v => set({ value: v ?? null })" size="sm" />
      <InputTags v-else-if="listValues(filter.operator)" :model-value="filter.values ?? []" placeholder="Add a value…" :disabled="disabled"
        aria-label="Values" @update:model-value="(v: string[]) => set({ values: v })" />
      <div v-else-if="twoValues(filter.operator)" class="flex items-center gap-1">
        <Input :model-value="filter.values?.[0] ?? ''" :placeholder="placeholder" :disabled="disabled" aria-label="From"
          @update:model-value="v => set({ values: [String(v ?? ''), filter.values?.[1] ?? ''] })" class="h-8" />
        <span class="text-sm text-muted-foreground">and</span>
        <Input :model-value="filter.values?.[1] ?? ''" :placeholder="placeholder" :disabled="disabled" aria-label="To"
          @update:model-value="v => set({ values: [filter.values?.[0] ?? '', String(v ?? '')] })" class="h-8" />
      </div>
      <SelectMenu v-else-if="field?.type === 'Boolean'" :model-value="filter.value ?? null" :items="[{ label: 'Yes', value: 'true' }, { label: 'No', value: 'false' }]" :disabled="disabled" aria-label="Value" @update:model-value="v => set({ value: v ?? null })" size="sm" />
      <Input v-else :model-value="filter.value ?? ''" :placeholder="placeholder" :disabled="disabled" aria-label="Value"
        @update:model-value="v => set({ value: String(v ?? '') })" class="h-8" />
    </template>
  </div>
</template>

<style scoped>
.data-box { display: flex; flex-direction: column; gap: 0.35rem; padding: 0.5rem; border: 1px solid var(--border); border-radius: var(--radius); }
.data-box :deep([data-slot=toggle-group]) { display: flex; width: 100%; flex-wrap: nowrap; }
.data-box :deep([data-slot=toggle-group-item]) { flex: 1 1 0; justify-content: center; padding-inline: 0.25rem; white-space: nowrap; font-size: var(--text-xs); min-width: 0; }
</style>
