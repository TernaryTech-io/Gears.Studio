<script setup lang="ts">
// One group of the filter builder: its conditions and nested groups, matching all or any of them.
// Each condition is one line: field, comparison, value; a value still to fill in is marked
// required. A value can be a placeholder (fx): {{ user.email }}, {{ addDays(today, -30) }}, worked
// out on the server for whoever reads the query, each time (Page-Records-Plan step 4); in a node's
// (`onItem`), it's worked out on the item, and a value still to fill in stops the step. Edits the
// group in place.
import type { FieldType, FilterCondition, FilterGroup, FilterOperator, QueryField } from '../api'
import { needsValue } from '../filters'
import { Button, Icon, Input, InputTags, SelectMenu, Toggle } from '@ternarytech-io/gears-ui'

const props = withDefaults(defineProps<{ group: FilterGroup; fields: QueryField[]; depth?: number; onItem?: boolean }>(), { depth: 0, onItem: false })
const emit = defineEmits<{ remove: [] }>()

const MaxDepth = 3
const operatorLabels: Record<FilterOperator, string> = {
  Equals: 'is', NotEquals: 'is not', Contains: 'contains', NotContains: "doesn't contain", StartsWith: 'starts with',
  EndsWith: 'ends with', GreaterThan: 'greater than', GreaterThanOrEqual: 'at least', LessThan: 'less than',
  LessThanOrEqual: 'at most', Between: 'between', In: 'is any of', NotIn: 'is none of', IsEmpty: 'is empty', IsNotEmpty: 'is not empty'
}
const logicItems = [{ label: 'all', value: 'And' as const }, { label: 'any', value: 'Or' as const }]

function field(name: string) { return props.fields.find(f => f.name === name) }
function operators(c: FilterCondition) {
  return (field(c.field)?.operators ?? []).map(op => ({ label: operatorLabels[op], value: op }))
}
function kind(c: FilterCondition): 'none' | 'one' | 'two' | 'many' {
  if (c.operator === 'IsEmpty' || c.operator === 'IsNotEmpty') return 'none'
  if (c.operator === 'Between') return 'two'
  if (c.operator === 'In' || c.operator === 'NotIn') return 'many'
  return 'one'
}
function inputType(type: FieldType | undefined, value?: string | null) {
  // A placeholder is text, whatever the field's type.
  if (value?.includes('{{')) return 'text'
  return type === 'DateTime' ? 'datetime-local' : type === 'Date' ? 'date' : type === 'Time' ? 'time' : 'text'
}
const isPlaceholder = (value: string | null | undefined) => !!value?.includes('{{')
/** fx: the value becomes a placeholder (a date's starts as today, others as the reader's email), or back to a value. */
function togglePlaceholder(c: FilterCondition) {
  if (isPlaceholder(c.value)) c.value = ''
  else if (props.onItem) c.value = ['Date', 'DateTime'].includes(field(c.field)?.type ?? '') ? '{{ addDays(today, -30) }}' : '{{ }}'
  else c.value = ['Date', 'DateTime'].includes(field(c.field)?.type ?? '') ? '{{ today }}' : '{{ user.email }}'
}
function placeholder(type: FieldType | undefined) {
  switch (type) {
    case 'Integer': return 'e.g. 42'
    case 'Decimal': case 'Double': return 'e.g. 19.99'
    case 'Key': return '24 hex digits'
    case 'Guid': return 'e.g. 3f2504e0-4f89-…'
    default: return 'Value'
  }
}

/** The comparison a field starts with: "contains" for text, "is" otherwise. */
function defaultOperator(f: QueryField | undefined): FilterOperator {
  return f?.operators.includes('Contains') ? 'Contains' : f?.operators[0] ?? 'Equals'
}
function newCondition(): FilterCondition {
  const first = props.fields.find(f => f.name !== 'Id') ?? props.fields[0]
  return { kind: 'condition', field: first?.name ?? '', operator: defaultOperator(first), value: first?.type === 'Boolean' ? 'true' : '', values: [] }
}
function addCondition() { props.group.children.push(newCondition()) }
function addGroup() {
  props.group.children.push({ kind: 'group', logic: props.group.logic === 'And' ? 'Or' : 'And', children: [newCondition()] })
}
function removeAt(index: number) { props.group.children.splice(index, 1) }

function setField(c: FilterCondition, name: string) {
  c.field = name
  if (!(field(name)?.operators ?? []).includes(c.operator)) c.operator = defaultOperator(field(name))
  c.value = field(name)?.type === 'Boolean' ? 'true' : ''
  c.values = []
}
function setOperator(c: FilterCondition, op: FilterOperator) {
  c.operator = op
  if (op === 'Between') c.values = [c.value ?? '', '']
  else if (op === 'In' || op === 'NotIn') c.values = c.value ? [c.value] : []
}
function setBetween(c: FilterCondition, index: number, value: string) {
  const values = [...(c.values ?? ['', ''])]
  values[index] = value
  c.values = values
}
</script>

<template>
  <div :class="['flex flex-col gap-2', { 'rounded-xl border bg-muted/40 p-3': depth > 0 }]">
    <div class="flex items-center gap-2 text-sm">
      <span class="text-muted-foreground">Match</span>
      <SelectMenu v-model="group.logic" :items="logicItems" class="w-20" aria-label="Match all or any" size="sm" />
      <span class="text-muted-foreground">of these</span>
      <Button v-if="depth > 0" variant="ghost" size="icon-xs" class="ms-auto" aria-label="Remove group" @click="emit('remove')"><Icon name="x" /></Button>
    </div>

    <template v-for="(child, index) in group.children" :key="index">
      <FilterGroupEditor v-if="child.kind === 'group'" :group="child" :fields="fields" :depth="depth + 1" :on-item="onItem" @remove="removeAt(index)" />
      <div v-else class="condition">
        <SelectMenu :model-value="child.field" :items="fields.map(f => ({ label: f.name, value: f.name, group: f.group }))" aria-label="Field"
          @update:model-value="setField(child, String($event))" size="sm" />
        <SelectMenu :model-value="child.operator" :items="operators(child)" aria-label="Comparison"
          @update:model-value="setOperator(child, $event as FilterOperator)" size="sm" />
        <div :class="['value', { missing: needsValue(child) }]" :title="needsValue(child) ? onItem ? 'Needs a value: the step stops until it has one' : 'Needs a value: left out of the query until it has one' : undefined">
        <template v-if="kind(child) === 'one'">
          <SelectMenu v-if="field(child.field)?.type === 'Boolean'" :model-value="child.value ?? 'true'" :items="['true', 'false']"
            aria-label="Value" @update:model-value="child.value = String($event)" size="sm" />
          <div v-else class="flex items-center gap-1">
            <!-- A new box when its type changes: a date's would drop an expression put in it before it's a text one. -->
            <Input :key="inputType(field(child.field)?.type, child.value)" :model-value="child.value ?? ''" :type="inputType(field(child.field)?.type, child.value)" :placeholder="placeholder(field(child.field)?.type)" class="flex-1 h-8" :class="{ 'font-mono': isPlaceholder(child.value) }" aria-label="Value" @update:model-value="child.value = String($event)" />
            <Toggle size="sm" class="shrink-0 font-mono" :model-value="isPlaceholder(child.value)"
              :title="isPlaceholder(child.value) ? 'Back to a value' : onItem ? 'An expression, worked out on the item: {{ since }}, {{ addDays(today, -30) }}' : 'A placeholder, worked out for whoever reads it: {{ user.email }}, {{ addDays(today, -30) }}'"
              :aria-label="onItem ? 'Expression' : 'Placeholder'" @update:model-value="togglePlaceholder(child)">fx</Toggle>
          </div>
        </template>
        <span v-else-if="kind(child) === 'none'" />
        <div v-else-if="kind(child) === 'two'" class="between flex min-w-0 items-center gap-1">
          <Input :model-value="child.values?.[0] ?? ''" :type="inputType(field(child.field)?.type, child.values?.[0])" class="flex-1 h-8" aria-label="From"
            @update:model-value="setBetween(child, 0, String($event))" />
          <span class="text-sm text-muted-foreground">and</span>
          <Input :model-value="child.values?.[1] ?? ''" :type="inputType(field(child.field)?.type, child.values?.[1])" class="flex-1 h-8" aria-label="To"
            @update:model-value="setBetween(child, 1, String($event))" />
        </div>
        <InputTags v-else-if="kind(child) === 'many'" :model-value="child.values ?? []"
          placeholder="Type, then Enter" aria-label="Values" @update:model-value="child.values = $event" />
        </div>
        <Button variant="ghost" size="icon-sm" aria-label="Remove condition" @click="removeAt(index)"><Icon name="x" /></Button>
      </div>
    </template>

    <div class="flex gap-1">
      <Button variant="ghost" size="xs" @click="addCondition"><Icon name="plus" />Condition</Button>
      <Button v-if="depth + 1 < MaxDepth" variant="ghost" size="xs" @click="addGroup"><Icon name="brackets" />Group</Button>
    </div>
  </div>
</template>

<style scoped>
/* A condition on one line: field, comparison, then the value taking the rest. */
.condition {
  display: grid;
  grid-template-columns: minmax(6rem, 8rem) minmax(7rem, 9rem) minmax(6rem, 1fr) auto;
  align-items: start;
  gap: 0.25rem;
}
.condition > :deep(*) { min-width: 0; }
.between > :deep([data-slot=input]) { flex: 1 1 0; min-width: 0; }
/* A value still to fill in gets the required mark, as a required field's label does. */
.value { position: relative; min-width: 0; }
.value.missing::after {
  content: "*";
  position: absolute;
  top: 0.25rem;
  inset-inline-end: 0.5rem;
  color: var(--destructive);
  font-weight: 600;
  pointer-events: none;
}
.value.missing :deep([data-slot=input]) { padding-inline-end: 1.5rem; }
</style>
