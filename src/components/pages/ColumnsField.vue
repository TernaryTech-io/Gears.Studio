<script setup lang="ts">
// A table's columns in the inspector (the Columns property kind): every field of its model or
// query, in order, each shown or hidden, with its heading; opened, a column's format (auto goes by
// the field's type), alignment, width and the format's options (decimals, currency, date format,
// tag colors). Until a column is changed, the table shows every field but keys; once changed, the
// whole list is kept, and fields added to the model later are shown after it. A column whose field
// is gone is marked, to remove.
import { softColor } from './look'
import { computed, ref } from 'vue'
import type { ColumnFormat, DataColumn, JsonValue, PageComponent, PropertyDefinition } from '../../api'
import { useBuilder } from './builder'
import { dateFormats, formatLabels, formatOf, tagColors } from './cellFormat'
import { bindingOf, columnsOf, fieldsFor, isBound, labelOf, useDataScope, usePageData } from './pageData'
import { Button, Icon, Input, SelectMenu, Toggle, Tooltip, TooltipContent, TooltipTrigger } from '@ternarytech-io/gears-ui'
import NumberInput from '../NumberInput.vue'
import Segmented from '../Segmented.vue'

const props = defineProps<{ definition: PropertyDefinition; component: PageComponent; value: JsonValue | undefined; disabled?: boolean }>()
const emit = defineEmits<{ change: [value: JsonValue] }>()
const builder = useBuilder()
const data = usePageData()

const scope = useDataScope(() => props.component)
const binding = computed(() => bindingOf(builder.prop(props.component, 'data'), scope))
const query = computed(() => (binding.value.query ? data?.schema.value?.queries.find(q => q.id === binding.value.query) ?? null : null))
const fields = computed(() => fieldsFor(data?.schema.value ?? null, binding.value))
const saved = computed(() => columnsOf(props.value))
/** An Editable table's columns can each be edited, or not; Id and keys that aren't a relation's can't. */
const edits = computed(() => props.component.type === 'editableTable' && !!binding.value.model)
const canEdit = (field: { name: string; type: string; relation?: unknown } | null) =>
  !!field && field.name !== 'Id' && (field.type !== 'Key' || !!field.relation)

/** Every column, as the table would show them: the listed ones in order, then the rest (keys hidden). */
const rows = computed(() => {
  const listed = new Set(saved.value.map(c => c.field))
  const byName = new Map(fields.value.map(f => [f.name, f]))
  return [
    ...saved.value.map(c => ({ column: c, field: byName.get(c.field) ?? null, missing: !byName.has(c.field) })),
    ...fields.value.filter(f => !listed.has(f.name)).map(f => ({ column: { field: f.name, hidden: f.type === 'Key' } as DataColumn, field: f, missing: false }))
  ]
})

/** Saves the whole list, leaving out settings at their defaults. */
function save(next: DataColumn[]) {
  emit('change', next.map(c => {
    const kept: Record<string, JsonValue> = { field: c.field }
    if (c.label) kept.label = c.label
    if (c.hidden) kept.hidden = true
    if (c.editable === false) kept.editable = false
    if (c.format && c.format !== 'auto') kept.format = c.format
    if (typeof c.width === 'number') kept.width = c.width
    if (c.align && c.align !== 'auto') kept.align = c.align
    if (typeof c.decimals === 'number') kept.decimals = c.decimals
    if (c.currency) kept.currency = c.currency
    if (c.dateFormat && c.dateFormat !== 'locale') kept.dateFormat = c.dateFormat
    if (c.tagColors && Object.keys(c.tagColors).length) kept.tagColors = c.tagColors
    return kept
  }) as unknown as JsonValue)
}
const list = () => rows.value.map(r => r.column)
function change(index: number, change: Partial<DataColumn>) {
  save(list().map((c, i) => (i === index ? { ...c, ...change } : c)))
}
function move(index: number, by: number) {
  const next = list()
  const [column] = next.splice(index, 1)
  next.splice(index + by, 0, column!)
  save(next)
}
const remove = (index: number) => save(list().filter((_, i) => i !== index))

// ---- A column opened for its settings ----
const open = ref<string | null>(null)
const formatItems = (Object.keys(formatLabels) as ColumnFormat[]).map(f => ({ label: formatLabels[f], value: f }))
const alignItems = [
  { label: 'Auto', value: 'auto' }, { label: 'Left', value: 'left', icon: 'align-left' }, { label: 'Centre', value: 'center', icon: 'align-center' },
  { label: 'Right', value: 'right', icon: 'align-right' }
]
const colorItems = tagColors.map(c => ({ label: c === 'secondary' ? 'Grey' : c[0]!.toUpperCase() + c.slice(1), value: c }))
const formatShown = (row: { column: DataColumn; field: { type: string } | null }) => formatOf(row.column, (row.field?.type ?? null) as never)
// A tag column's colors, as a list to edit.
const colorList = (column: DataColumn) => Object.entries(column.tagColors ?? {})
function setColors(index: number, entries: [string, string][]) {
  change(index, { tagColors: Object.fromEntries(entries.filter(([value]) => value !== '')) })
}
const newTagValue = ref('')
</script>

<template>
  <div class="columns-field flex flex-col gap-1">
    <div class="flex items-center">
      <label class="property-label">{{ definition.label }}
        <Tooltip v-if="definition.help"><TooltipTrigger as-child><Icon name="info-circle" class="text-muted-foreground size-4" /></TooltipTrigger><TooltipContent>{{ definition.help }}</TooltipContent></Tooltip>
      </label>
      <Button v-if="saved.length" variant="ghost" size="sm" type="button" class="ms-auto" :disabled="disabled"
        title="Every field but keys, in the model's order, each as its type shows it" @click="emit('change', [])">Reset</Button>
    </div>
    <p v-if="!isBound(binding)" class="text-sm text-muted-foreground">Choose its data first.</p>
    <p v-else-if="query?.summarizes" class="text-sm text-muted-foreground">A summarizing query's columns are its groups and totals.</p>
    <div v-for="(row, index) in rows" v-else :key="row.column.field" :class="['column-row', { hidden: row.column.hidden, missing: row.missing, open: open === row.column.field }]">
      <div class="flex items-start gap-1">
        <Button variant="ghost" size="icon-sm" type="button" :disabled="disabled || row.missing"
          :aria-label="row.column.hidden ? `Show ${row.column.field}` : `Hide ${row.column.field}`" :title="row.column.hidden ? 'Hidden: show it' : 'Shown: hide it'"
          @click="change(index, { hidden: !row.column.hidden })"><Icon :name="row.column.hidden ? 'eye-off' : 'eye'" /></Button>
        <div class="min-w-0 flex-1">
          <Input :model-value="row.column.label ?? ''" :placeholder="labelOf(row.column.field, row.field?.type)" :disabled="disabled || row.missing"
            :aria-label="`${row.column.field} heading`" @update:model-value="v => change(index, { label: String(v ?? '') || null })" class="h-8" />
          <div class="text-sm truncate" :class="row.missing ? 'text-destructive' : 'text-muted-foreground'">
            {{ row.column.field }}<template v-if="row.missing"> is no longer in {{ binding.model ?? query?.model }}</template><template v-else> · {{ formatLabels[formatShown(row)] }}</template>
          </div>
        </div>
        <Button v-if="row.missing" variant="ghost" size="icon-sm" type="button" :aria-label="`Remove ${row.column.field}`" :disabled="disabled"
          @click="remove(index)"><Icon name="trash" /></Button>
        <template v-else>
          <Toggle v-if="edits" size="sm" :model-value="canEdit(row.field) && row.column.editable !== false" :disabled="disabled || !canEdit(row.field)"
            :aria-label="row.column.editable !== false ? `Don't edit ${row.column.field}` : `Edit ${row.column.field}`"
            :title="!canEdit(row.field) ? 'Can\'t be edited' : row.column.editable !== false ? 'Editable: make it read-only' : 'Read-only: make it editable'"
            @update:model-value="change(index, { editable: row.column.editable === false ? undefined : false })">
            <Icon :name="canEdit(row.field) && row.column.editable !== false ? 'pencil' : 'pencil-off'" />
          </Toggle>
          <Button variant="ghost" size="icon-sm" type="button" :aria-label="`${row.column.field} settings`"
            :aria-expanded="open === row.column.field" title="Format, alignment and width" @click="open = open === row.column.field ? null : row.column.field"><Icon name="adjustments-horizontal" /></Button>
          <Button variant="ghost" size="icon-sm" type="button" aria-label="Move up" :disabled="disabled || index === 0" @click="move(index, -1)"><Icon name="arrow-up" /></Button>
          <Button variant="ghost" size="icon-sm" type="button" aria-label="Move down" :disabled="disabled || index === rows.length - 1" @click="move(index, 1)"><Icon name="arrow-down" /></Button>
        </template>
      </div>

      <div v-if="open === row.column.field && !row.missing" class="column-settings">
        <label>Format</label>
        <SelectMenu :model-value="row.column.format ?? 'auto'" :items="formatItems" :disabled="disabled" :aria-label="`${row.column.field} format`"
          @update:model-value="v => v && change(index, { format: v as ColumnFormat })" size="sm" />
        <template v-if="['number', 'currency', 'percent'].includes(formatShown(row))">
          <label>Decimals</label>
          <NumberInput :model-value="row.column.decimals ?? null" :min="0" :max="10" placeholder="Auto" :disabled="disabled"
            :aria-label="`${row.column.field} decimals`" @update:model-value="v => change(index, { decimals: v ?? null })" />
        </template>
        <template v-if="formatShown(row) === 'currency'">
          <label>Currency</label>
          <Input :model-value="row.column.currency ?? ''" placeholder="USD" maxlength="3" class="font-mono h-8" :disabled="disabled"
            :aria-label="`${row.column.field} currency`" @update:model-value="v => change(index, { currency: /^[A-Za-z]{3}$/.test(String(v ?? '')) ? String(v).toUpperCase() : null })" />
        </template>
        <template v-if="['date', 'dateTime'].includes(formatShown(row))">
          <label>Date format</label>
          <SelectMenu :model-value="row.column.dateFormat ?? 'locale'" :items="dateFormats" :disabled="disabled" :aria-label="`${row.column.field} date format`"
            @update:model-value="v => change(index, { dateFormat: v ?? null })" size="sm" />
        </template>
        <template v-if="formatShown(row) === 'relation' && row.field?.relation">
          <span />
          <div class="text-sm text-muted-foreground">Shows {{ row.field.relation.target }}'s {{ labelOf(row.field.relation.display).toLowerCase() }}.</div>
        </template>
        <template v-if="formatShown(row) === 'tag'">
          <label>Colors</label>
          <div class="flex flex-col gap-1">
            <div v-for="([value, color], c) in colorList(row.column)" :key="value" class="flex gap-1 items-center">
              <span class="tag-sample rounded-md px-1.5 py-0.5 text-xs font-medium" :style="softColor(color)" :title="value">{{ value }}</span>
              <SelectMenu :model-value="color" :items="colorItems" :disabled="disabled" :aria-label="`${value} color`"
                @update:model-value="v => v && setColors(index, colorList(row.column).map((e, i) => (i === c ? [e[0], v] : e)))" size="sm" />
              <Button variant="ghost" size="icon-sm" type="button" :aria-label="`Remove ${value}'s color`" :disabled="disabled"
                @click="setColors(index, colorList(row.column).filter((_, i) => i !== c))"><Icon name="x" /></Button>
            </div>
            <form class="flex gap-1" @submit.prevent="newTagValue.trim() && (setColors(index, [...colorList(row.column), [newTagValue.trim(), 'blue']]), newTagValue = '')">
              <Input v-model="newTagValue" placeholder="A value" :disabled="disabled" aria-label="Value to color" class="h-8" />
              <Button variant="outline" size="icon-sm" type="submit" aria-label="Add a color" :disabled="disabled || !newTagValue.trim()"><Icon name="plus" /></Button>
            </form>
            <div class="text-sm text-muted-foreground">Other values take a color of their own.</div>
          </div>
        </template>
        <label>Alignment</label>
        <Segmented :model-value="row.column.align ?? 'auto'" :items="alignItems.map(a => ({ label: a.label, value: a.value }))"
          :class="{ 'pointer-events-none opacity-50': disabled }" @update:model-value="v => change(index, { align: v as DataColumn['align'] })" />
        <label>Width</label>
        <div class="flex items-center gap-1">
          <NumberInput :model-value="row.column.width ?? null" :min="30" :max="2000" :step="10" placeholder="Auto" :disabled="disabled"
            :aria-label="`${row.column.field} width`" @update:model-value="v => change(index, { width: v ?? null })" />
          <span class="text-sm text-muted-foreground">px</span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.property-label { display: inline-flex; align-items: center; gap: 0.25rem; font-size: 0.8125rem; color: var(--muted-foreground); margin: 0; }
.column-row { display: flex; flex-direction: column; gap: 0.35rem; padding: 0.25rem; border: 1px solid var(--border); border-radius: var(--radius); }
/* The heading and its field shrink (the field's line truncates), so the buttons stay in the panel. */
.column-row .min-w-0 { min-width: 0; }
.column-row > .flex > :deep([data-slot=button]) { flex-shrink: 0; }
.column-row.hidden > .flex .min-w-0 { opacity: 0.55; }
.column-row.missing { border-color: var(--destructive); }
.column-row.open { border-color: var(--primary); }
.column-settings { display: grid; grid-template-columns: 5.5rem minmax(0, 1fr); align-items: center; gap: 0.35rem 0.5rem; padding: 0.25rem 0.25rem 0.25rem 2rem; }
.column-settings > label { font-size: 0.75rem; color: var(--muted-foreground); margin: 0; align-self: start; padding-top: 0.3rem; }
.column-settings :deep([data-slot=toggle-group]) { display: flex; width: 100%; flex-wrap: nowrap; }
.column-settings :deep([data-slot=toggle-group-item]) { flex: 1 1 0; justify-content: center; padding-inline: 0.25rem; white-space: nowrap; font-size: var(--text-xs); min-width: 0; }
.tag-sample { max-width: 6rem; overflow: hidden; text-overflow: ellipsis; flex-shrink: 0; }
</style>
