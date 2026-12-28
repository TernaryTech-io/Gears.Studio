<script setup lang="ts">
// A chart's fields in the inspector (the Chart property kind), by what its type reads: the X axis
// (a date by year, month or day), a second field (Y, targets, sub-groups), a bubble's size, a split
// into a series per value, and its series, each a field and how it's totaled (a count of rows, a
// sum, an average, the smallest or largest), with a label, a color and, on a mixed chart, how it's
// drawn. Then how many groups are shown, and their order. On a summarizing saved query, the fields
// are its columns and its totals are its own.
import { computed, ref } from 'vue'
import type { ChartAggregate, ChartMapping, ChartSeriesMapping, DateBucket, JsonValue, PageComponent, PropertyDefinition } from '../../../api'
import { useBuilder } from '../builder'
import { bindingOf, fieldsFor, isBound, useDataScope, usePageData } from '../pageData'
import { aggregateLabels, bucketLabels, kindOf, manySeries, mappingOf, seriesName, splits } from './chartData'
import { Button, Icon, Input, SelectMenu, Tooltip, TooltipContent, TooltipTrigger } from '@ternarytech-io/gears-ui'
import NumberInput from '../../NumberInput.vue'

const props = defineProps<{ definition: PropertyDefinition; component: PageComponent; value: JsonValue | undefined; disabled?: boolean }>()
const emit = defineEmits<{ change: [value: JsonValue] }>()
const builder = useBuilder()
const data = usePageData()

const type = computed(() => props.component.type)
const kind = computed(() => kindOf(type.value))
const scope = useDataScope(() => props.component)
const binding = computed(() => bindingOf(builder.prop(props.component, 'data'), scope))
const query = computed(() => (binding.value.query ? data?.schema.value?.queries.find(q => q.id === binding.value.query) ?? null : null))
/** A summarizing query's columns are taken as they are. */
const own = computed(() => !!query.value?.summarizes)
const fields = computed(() => own.value
  ? (query.value?.columns ?? []).map(name => ({ name, type: null as string | null }))
  : fieldsFor(data?.schema.value ?? null, binding.value).map(f => ({ name: f.name, type: f.type as string | null })))
const typeOf = (name: string | null | undefined) => fields.value.find(f => f.name === name)?.type ?? null
const numeric = (t: string | null) => t === 'Integer' || t === 'Decimal' || t === 'Double'
const dated = (t: string | null) => t === 'Date' || t === 'DateTime'

const m = computed(() => mappingOf(props.value))
function set(change: Partial<ChartMapping>) {
  emit('change', { ...m.value, ...change } as unknown as JsonValue)
}

const fieldItems = computed(() => fields.value.map(f => ({ label: f.name, value: f.name, description: f.type ?? undefined })))
const optionalItems = computed(() => [{ label: 'None', value: '' }, ...fieldItems.value])
const bucketItems = [{ label: 'Each date', value: '' }, ...(Object.keys(bucketLabels) as DateBucket[]).map(b => ({ label: bucketLabels[b], value: b }))]

// What this type reads, and what it calls each field.
const labels = computed(() => {
  switch (type.value) {
    case 'pieChart': return { x: 'Slices', y: '' }
    case 'funnelChart': return { x: 'Stages', y: '' }
    case 'waterfallChart': return { x: 'Steps', y: '' }
    case 'heatMap': return { x: 'X axis', y: 'Y axis' }
    case 'sankeyChart': return { x: 'From', y: 'To' }
    case 'treemapChart': return { x: 'Groups', y: 'Sub-groups (optional)' }
    case 'sunburstChart': return { x: 'Inner ring', y: 'Outer ring' }
    case 'scatterChart': case 'bubbleChart': return { x: 'X axis', y: 'Y axis' }
    case 'customChart': return { x: 'X axis (optional)', y: '' }
    default: return { x: 'X axis', y: '' }
  }
})
const points = computed(() => kind.value === 'scatter')
const many = computed(() => manySeries(type.value) && !(splits(type.value) && m.value.splitBy))

// ---- Series ----
const aggregateItems = computed(() => own.value
  ? [{ label: aggregateLabels.None, value: 'None' as ChartAggregate }]
  : (['Count', 'Sum', 'Average', 'Minimum', 'Maximum'] as ChartAggregate[]).map(a => ({ label: aggregateLabels[a], value: a })))
/** A series' field choices: any field to count, numbers to sum or average, numbers, dates and text for the smallest and largest. */
function seriesFields(s: ChartSeriesMapping) {
  if (own.value) return fieldItems.value
  const rows = { label: 'Rows', value: '', description: 'Every row' }
  if (s.aggregate === 'Count') return [rows, ...fieldItems.value]
  return fieldItems.value.filter(f => (s.aggregate === 'Sum' || s.aggregate === 'Average' ? numeric(typeOf(f.value)) : true))
}
function setSeries(index: number, change: Partial<ChartSeriesMapping>) {
  const series = m.value.series.map((s, i) => (i === index ? { ...s, ...change } : s))
  // A sum or average of something that isn't a number falls back to the first number.
  const s = series[index]!
  if ((s.aggregate === 'Sum' || s.aggregate === 'Average') && !numeric(typeOf(s.field))) s.field = fields.value.find(f => numeric(f.type))?.name ?? null
  if (s.aggregate !== 'Count' && s.aggregate !== 'None' && !s.field) s.field = fields.value.find(f => numeric(f.type))?.name ?? fields.value[0]?.name ?? null
  set({ series })
}
function addSeries() {
  const number = fields.value.find(f => numeric(f.type))?.name
  set({ series: [...m.value.series, own.value ? { field: fields.value[1]?.name ?? null, aggregate: 'None' } : number ? { field: number, aggregate: 'Sum' } : { field: null, aggregate: 'Count' }] })
}
const removeSeries = (index: number) => set({ series: m.value.series.filter((_, i) => i !== index) })
const opened = ref<number | null>(null)
const colorItems = [{ label: 'Theme', value: '' }, ...['blue', 'azure', 'indigo', 'purple', 'pink', 'red', 'orange', 'yellow', 'lime', 'green', 'teal', 'cyan']
  .map(c => ({ label: c[0]!.toUpperCase() + c.slice(1), value: c }))]
const typeItems = [{ label: 'Bar', value: 'bar' }, { label: 'Line', value: 'line' }, { label: 'Area', value: 'area' }]

// A summarizing query's series are its columns, its totals its own: switching to one starts them over.
function fixOwn() {
  set({ x: fields.value[0] ? { field: fields.value[0].name } : null, series: fields.value.slice(1, 2).map(f => ({ field: f.name, aggregate: 'None' as const })) })
}
const needsFix = computed(() => own.value ? m.value.series.some(s => s.aggregate !== 'None') : m.value.series.some(s => s.aggregate === 'None'))
function fixModel() {
  set({ series: [{ field: null, aggregate: 'Count' }] })
}

const orderItems = computed(() => [{ label: labels.value.x.replace(' (optional)', ''), value: 'x' }, { label: 'Value', value: 'value' }])
</script>

<template>
  <div class="chart-field flex flex-col gap-2">
    <label class="property-label">{{ definition.label }}
      <Tooltip v-if="definition.help"><TooltipTrigger as-child><Icon name="info-circle" class="text-muted-foreground size-4" /></TooltipTrigger><TooltipContent>{{ definition.help }}</TooltipContent></Tooltip>
    </label>
    <p v-if="!isBound(binding)" class="text-sm text-muted-foreground">Choose its data first.</p>
    <template v-else>
      <div v-if="needsFix" class="text-sm text-warning flex items-center gap-2">
        <span>{{ own ? 'A summarizing query\'s columns are mapped as they are.' : 'These series are from a summarizing query.' }}</span>
        <Button variant="ghost" size="sm" :disabled="disabled" @click="own ? fixOwn() : fixModel()">Start over</Button>
      </div>
      <div class="chart-grid">
        <label>{{ labels.x }}</label>
        <div class="flex gap-1 min-w-0">
          <SelectMenu :model-value="m.x?.field ?? ''" :items="type === 'customChart' ? optionalItems : fieldItems" placeholder="Choose a field"
            :disabled="disabled" aria-label="X axis field" class="flex-1 min-w-0"
            @update:model-value="v => set({ x: v ? { field: v, bucket: dated(typeOf(v)) ? (m.x?.bucket ?? 'Month') : null } : null })" size="sm" />
          <SelectMenu v-if="m.x && dated(typeOf(m.x.field)) && !points && !own" :model-value="m.x.bucket ?? ''" :items="bucketItems"
            :disabled="disabled" aria-label="Group dates" class="chart-bucket"
            @update:model-value="v => set({ x: { field: m.x!.field, bucket: (v || null) as DateBucket | null } })" size="sm" />
        </div>

        <template v-if="labels.y">
          <label>{{ labels.y }}</label>
          <SelectMenu :model-value="m.y ?? ''" :items="labels.y.includes('optional') ? optionalItems : fieldItems" placeholder="Choose a field"
            :disabled="disabled" aria-label="Second field" @update:model-value="v => set({ y: v || null })" size="sm" />
        </template>
        <template v-if="type === 'bubbleChart'">
          <label>Size</label>
          <SelectMenu :model-value="m.size ?? ''" :items="fieldItems.filter(f => numeric(typeOf(f.value)))" placeholder="A number field"
            :disabled="disabled" aria-label="Bubble size" @update:model-value="v => set({ size: v || null })" size="sm" />
        </template>
        <template v-if="splits(type) && !own">
          <label>Split by</label>
          <SelectMenu :model-value="m.splitBy ?? ''" :items="optionalItems" :disabled="disabled" aria-label="Split by"
            @update:model-value="v => set({ splitBy: v || null, series: v && !points ? m.series.slice(0, 1) : m.series })" size="sm" />
        </template>
      </div>

      <template v-if="!points">
        <div class="flex items-center">
          <span class="text-sm font-medium flex-1">{{ many ? 'Series' : 'Value' }}</span>
          <Button v-if="many || !m.series.length" variant="ghost" size="sm" :disabled="disabled || m.series.length >= 20"
            @click="addSeries"><Icon name="plus" />Add series</Button>
        </div>
        <div v-for="(s, i) in (many ? m.series : m.series.slice(0, 1))" :key="i" :class="['series-row', { open: opened === i }]">
          <div class="flex gap-1 items-center">
            <SelectMenu :model-value="s.aggregate" :items="aggregateItems" :disabled="disabled || own" :aria-label="`Series ${i + 1} total`" class="series-aggregate"
              @update:model-value="v => v && setSeries(i, { aggregate: v })" size="sm" />
            <SelectMenu :model-value="s.field ?? ''" :items="seriesFields(s)" :disabled="disabled" :aria-label="`Series ${i + 1} field`" class="flex-1 min-w-0"
              @update:model-value="v => setSeries(i, { field: v || null })" size="sm" />
            <Button variant="ghost" size="icon-sm" :aria-label="`Series ${i + 1} settings`"
              :aria-expanded="opened === i" @click="opened = opened === i ? null : i"><Icon name="adjustments-horizontal" /></Button>
            <Button v-if="many && m.series.length > 1" variant="ghost" size="icon-sm" :aria-label="`Remove series ${i + 1}`"
              :disabled="disabled" @click="removeSeries(i)"><Icon name="x" /></Button>
          </div>
          <div class="text-sm text-muted-foreground truncate">{{ seriesName(s) }}</div>
          <div v-if="opened === i" class="chart-grid">
            <label>Label</label>
            <Input :model-value="s.label ?? ''" :placeholder="seriesName({ ...s, label: null })" :disabled="disabled" :aria-label="`Series ${i + 1} label`"
              @update:model-value="v => setSeries(i, { label: String(v ?? '') || null })" class="h-8" />
            <template v-if="type === 'mixedChart'">
              <label>Drawn as</label>
              <SelectMenu :model-value="s.type ?? (i === 0 ? 'bar' : 'line')" :items="typeItems" :disabled="disabled" :aria-label="`Series ${i + 1} drawn as`"
                @update:model-value="v => setSeries(i, { type: v as ChartSeriesMapping['type'] })" size="sm" />
            </template>
            <template v-if="many">
              <label>Color</label>
              <SelectMenu :model-value="s.color ?? ''" :items="colorItems" :disabled="disabled" :aria-label="`Series ${i + 1} color`"
                @update:model-value="v => setSeries(i, { color: v || null })" size="sm" />
            </template>
          </div>
        </div>
      </template>

      <div class="chart-grid">
        <label>{{ points ? 'Most points' : 'Most groups' }}</label>
        <NumberInput :model-value="m.limit" :min="0" :max="1000" :disabled="disabled" aria-label="Most groups"
          @update:model-value="v => set({ limit: Math.max(0, Math.min(1000, Math.round(v ?? 0))) })" />
        <template v-if="!points && type !== 'customChart'">
          <label>Order by</label>
          <div class="flex gap-1">
            <SelectMenu :model-value="m.order" :items="orderItems" :disabled="disabled" aria-label="Order by" class="flex-1"
              @update:model-value="v => v && set({ order: v as ChartMapping['order'] })" size="sm" />
            <Button variant="ghost" size="icon-sm" :disabled="disabled"
              :aria-label="m.descending ? 'Descending' : 'Ascending'" :title="m.descending ? 'Descending' : 'Ascending'" @click="set({ descending: !m.descending })"><Icon :name="m.descending ? 'sort-descending' : 'sort-ascending'" /></Button>
          </div>
        </template>
      </div>
      <div class="text-sm text-muted-foreground">{{ m.limit ? `The first ${m.limit} ${points ? 'rows' : 'groups'}` : `Up to 1,000 ${points ? 'rows' : 'groups'}` }}{{ points ? '' : ', totaled on the server' }}.</div>
    </template>
  </div>
</template>

<style scoped>
.property-label { display: inline-flex; align-items: center; gap: 0.25rem; font-size: 0.8125rem; color: var(--muted-foreground); margin: 0; }
.chart-grid { display: grid; grid-template-columns: 5.5rem minmax(0, 1fr); align-items: center; gap: 0.35rem 0.5rem; }
.chart-grid > label { font-size: 0.75rem; color: var(--muted-foreground); margin: 0; }
.min-w-0 { min-width: 0; }
.chart-bucket { flex: 0 0 6.5rem; }
.series-aggregate { flex: 0 0 6.25rem; }
.series-row { display: flex; flex-direction: column; gap: 0.3rem; padding: 0.25rem; border: 1px solid var(--border); border-radius: var(--radius); }
.series-row.open { border-color: var(--primary); }
.series-row :deep([data-slot=button]) { flex-shrink: 0; }
</style>
