<script setup lang="ts">
// The query builder's Summarize step: the fields to group by (dates by year, month or day) and the
// totals to work out (count, sum, average, minimum, maximum). With either, the query returns one
// row per group, and sorts by those columns. The database does the work, over every row. `part`
// shows one of the two (the builder's Group By and Total tabs); both by default.
import { computed } from 'vue'
import type { SelectOption } from '@ternarytech-io/gears-ui'
import type { AggregateFunction, DateBucket, FieldType, QueryAggregate, QueryField, QueryGroup } from '../api'
import { Button, Icon, Input, SelectMenu } from '@ternarytech-io/gears-ui'

const props = defineProps<{ fields: QueryField[]; part?: 'groups' | 'totals' }>()
const groupBy = defineModel<QueryGroup[]>('groupBy', { required: true })
const aggregates = defineModel<QueryAggregate[]>('aggregates', { required: true })

const numeric: FieldType[] = ['Integer', 'Decimal', 'Double']
const ordered: FieldType[] = [...numeric, 'DateTime', 'Date', 'Time', 'Text']
const isDate = (name: string) => ['DateTime', 'Date'].includes(props.fields.find(f => f.name === name)?.type ?? '')

const functionItems: SelectOption<AggregateFunction>[] = [
  { label: 'Count', value: 'Count' }, { label: 'Sum', value: 'Sum' }, { label: 'Average', value: 'Average' },
  { label: 'Minimum', value: 'Minimum' }, { label: 'Maximum', value: 'Maximum' }
]
const bucketItems: SelectOption<DateBucket | null>[] = [
  { label: 'Value', value: null }, { label: 'Year', value: 'Year' }, { label: 'Month', value: 'Month' }, { label: 'Day', value: 'Day' }
]
// Listed under their model or join, when the query joins.
const groupItems = computed<SelectOption<string>[]>(() => props.fields.filter(f => f.type !== 'Key' || f.name !== 'Id')
  .map(f => ({ label: f.name, value: f.name, group: f.group })))

/** The fields a function can total: any for a count (or none, for the rows), numbers for sums and averages. */
function fieldItems(fn: AggregateFunction): SelectOption<string | null>[] {
  const allowed = fn === 'Count' ? props.fields : props.fields.filter(f => (fn === 'Sum' || fn === 'Average' ? numeric : ordered).includes(f.type))
  return [...(fn === 'Count' ? [{ label: 'Rows', value: null }] : []), ...allowed.map(f => ({ label: f.name, value: f.name, group: f.group }))]
}

function addGroup() {
  const used = new Set(groupBy.value.map(g => g.field))
  const next = groupItems.value.map(i => i.value).find(f => !used.has(f))
  if (next) groupBy.value.push({ field: next, bucket: isDate(next) ? 'Month' : null })
}
function setGroupField(group: QueryGroup, field: string) {
  group.field = field
  group.bucket = isDate(field) ? group.bucket ?? 'Month' : null
}

function addTotal() {
  aggregates.value.push({ function: 'Count', field: null, name: null })
}
function setFunction(aggregate: QueryAggregate, fn: AggregateFunction) {
  aggregate.function = fn
  // A field the new function can't total gives way to the first it can.
  if (!fieldItems(fn).some(i => i.value === aggregate.field)) aggregate.field = fieldItems(fn)[0]?.value ?? null
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <div v-if="part !== 'totals'">
      <div v-if="!part" class="text-sm text-muted-foreground mb-1">Group by</div>
      <div class="flex flex-col gap-1">
        <div v-for="(g, i) in groupBy" :key="i" class="flex items-center gap-1">
          <SelectMenu :model-value="g.field" :items="groupItems" class="flex-1" aria-label="Group by field"
            @update:model-value="v => setGroupField(g, v as string)" size="sm" />
          <SelectMenu v-if="isDate(g.field)" v-model="g.bucket" :items="bucketItems" style="width: 6.5rem" aria-label="Group dates by" size="sm" />
          <Button variant="ghost" size="icon-sm" aria-label="Remove group" @click="groupBy.splice(i, 1)"><Icon name="x" /></Button>
        </div>
        <div><Button variant="ghost" size="xs" :disabled="groupBy.length >= groupItems.length" @click="addGroup"><Icon name="plus" />Group by</Button></div>
      </div>
    </div>

    <div v-if="part !== 'groups'">
      <div v-if="!part" class="text-sm text-muted-foreground mb-1">Totals</div>
      <div class="flex flex-col gap-1">
        <div v-for="(a, i) in aggregates" :key="i" class="total">
          <SelectMenu :model-value="a.function" :items="functionItems" aria-label="Total"
            @update:model-value="v => setFunction(a, v as AggregateFunction)" size="sm" />
          <SelectMenu v-model="a.field" :items="fieldItems(a.function)" aria-label="Of" size="sm" />
          <Button variant="ghost" size="icon-sm" aria-label="Remove total" @click="aggregates.splice(i, 1)"><Icon name="x" /></Button>
          <div class="total-name"><Input :model-value="a.name ?? ''" :placeholder="`Column: ${a.field ? `${a.function} of ${a.field}` : 'Count'}`"
            aria-label="Column name" @update:model-value="v => a.name = String(v ?? '').trim() || null" class="h-8" /></div>
        </div>
        <div><Button variant="ghost" size="xs" @click="addTotal"><Icon name="plus" />Total</Button></div>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* A total: the function and its field side by side, then the column's name under them. */
.total { display: grid; grid-template-columns: minmax(6rem, 1fr) minmax(0, 2fr) auto; gap: 0.25rem; }
.total + .total { margin-top: 0.5rem; }
.total-name { grid-column: 1 / 3; }
</style>
