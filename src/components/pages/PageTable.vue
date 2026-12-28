<script setup lang="ts" generic="Row extends Record<string, unknown>">
// The rows of a Table component (TableView), on shadcn-vue's Table: headings that sort (up, down,
// off; the caller sorts, v-model:sort), a check box column to choose rows (`selectable`,
// v-model:selected, Shift for a range), clicks on a row (`clickable`: `select`) or on a cell
// (`cellClickable` says which: `cell-click`), and the heading staying in view (`sticky`). Slots:
// `cell` (row, column, value) draws a cell, `{key}-header` (sort, toggleSort) a heading. TableView
// does the paging, filters and tools around it, so it has none of DataTable's.
import { computed, ref } from 'vue'
import { IconArrowDown, IconArrowUp, IconArrowsSort } from '@tabler/icons-vue'
import { Checkbox, Spinner, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@ternarytech-io/gears-ui'

export interface PageTableColumn { key: string; label?: string; sortable?: boolean; align?: 'start' | 'center' | 'end'; width?: string }
type Sort = { key: string; direction: 'asc' | 'desc' } | null

const props = withDefaults(defineProps<{
  columns: PageTableColumn[]
  rows: Row[]
  rowKey?: string
  selectable?: boolean
  clickable?: boolean
  cellClickable?: (row: Row, column: PageTableColumn) => boolean
  loading?: boolean
  empty?: string
  striped?: boolean
  sticky?: boolean
}>(), { rowKey: 'id', empty: 'Nothing to show.' })
const emit = defineEmits<{ select: [row: Row]; cellClick: [row: Row, column: PageTableColumn] }>()
const sort = defineModel<Sort>('sort', { default: null })
const selected = defineModel<(string | number)[]>('selected', { default: () => [] })

const keyOf = (row: Row) => row[props.rowKey] as string | number
const sortOf = (key: string) => (sort.value?.key === key ? sort.value.direction : null)
function toggleSort(key: string) {
  const now = sortOf(key)
  sort.value = now === null ? { key, direction: 'asc' } : now === 'asc' ? { key, direction: 'desc' } : null
}
const alignClass = (column: PageTableColumn) => (column.align === 'end' ? 'text-right' : column.align === 'center' ? 'text-center' : '')

// Choosing rows: one at a time, or with Shift every row from the last one chosen.
const anchor = ref<number | null>(null)
const isSelected = (row: Row) => selected.value.includes(keyOf(row))
const allState = computed(() => (props.rows.length && props.rows.every(isSelected) ? true : props.rows.some(isSelected) ? 'indeterminate' : false))
function toggleAll() {
  const keys = props.rows.map(keyOf)
  selected.value = allState.value === true ? selected.value.filter(k => !keys.includes(k)) : [...new Set([...selected.value, ...keys])]
}
function toggleRow(row: Row, index: number, event: MouseEvent) {
  const on = !isSelected(row)
  const range = event.shiftKey && anchor.value !== null
    ? props.rows.slice(Math.min(anchor.value, index), Math.max(anchor.value, index) + 1).map(keyOf) : [keyOf(row)]
  selected.value = on ? [...new Set([...selected.value, ...range])] : selected.value.filter(k => !range.includes(k))
  anchor.value = index
}
function clickRow(row: Row, index: number, event: MouseEvent) {
  if (props.clickable) emit('select', row)
  else if (props.selectable) toggleRow(row, index, event)
}
function clickCell(row: Row, column: PageTableColumn, event: MouseEvent) {
  if (!props.cellClickable?.(row, column)) return
  event.stopPropagation()
  emit('cellClick', row, column)
}
const span = computed(() => props.columns.length + (props.selectable ? 1 : 0))
</script>

<template>
  <Table :class="['page-rows', striped && '[&_tbody_tr:nth-child(even)]:bg-muted/40']">
    <TableHeader :class="sticky && 'sticky top-0 z-10 bg-card shadow-[0_1px_0_var(--border)]'">
      <TableRow class="hover:bg-transparent">
        <TableHead v-if="selectable" class="w-10 pl-4">
          <Checkbox :model-value="allState" :disabled="!rows.length" aria-label="Select every row" @update:model-value="toggleAll" />
        </TableHead>
        <TableHead v-for="column in columns" :key="column.key" :class="[alignClass(column), 'first:pl-4 last:pr-4']"
          :style="column.width ? { width: column.width } : undefined"
          :aria-sort="sortOf(column.key) ? (sortOf(column.key) === 'asc' ? 'ascending' : 'descending') : undefined">
          <slot :name="`${column.key}-header`" :column="column" :sort="sortOf(column.key)" :toggle-sort="() => toggleSort(column.key)">
            <button v-if="column.sortable" type="button" :class="['inline-flex items-center gap-1 font-medium hover:text-foreground', column.align === 'end' && 'flex-row-reverse']"
              @click="toggleSort(column.key)">
              {{ column.label ?? column.key }}
              <IconArrowUp v-if="sortOf(column.key) === 'asc'" class="size-3.5" />
              <IconArrowDown v-else-if="sortOf(column.key) === 'desc'" class="size-3.5" />
              <IconArrowsSort v-else class="size-3.5 opacity-40" />
            </button>
            <template v-else>{{ column.label ?? column.key }}</template>
          </slot>
        </TableHead>
      </TableRow>
    </TableHeader>
    <TableBody>
      <TableRow v-if="loading && !rows.length" class="hover:bg-transparent">
        <TableCell :colspan="span" class="py-10 text-center text-muted-foreground"><Spinner class="mx-auto" /></TableCell>
      </TableRow>
      <TableRow v-else-if="!rows.length" class="hover:bg-transparent">
        <TableCell :colspan="span" class="py-10 text-center text-muted-foreground">{{ empty }}</TableCell>
      </TableRow>
      <TableRow v-for="(row, index) in rows" v-else :key="keyOf(row)" :data-state="selectable && isSelected(row) ? 'selected' : undefined"
        :class="[(clickable || selectable) && 'cursor-pointer', loading && 'opacity-60']" @click="clickRow(row, index, $event)">
        <TableCell v-if="selectable" class="pl-4" @click.stop>
          <Checkbox :model-value="isSelected(row)" aria-label="Select the row" @click="toggleRow(row, index, $event)" />
        </TableCell>
        <TableCell v-for="column in columns" :key="column.key" :class="[alignClass(column), 'first:pl-4 last:pr-4', cellClickable?.(row, column) && 'cursor-text']"
          @click="clickCell(row, column, $event)">
          <slot name="cell" :row="row" :column="column" :value="row[column.key]">{{ row[column.key] ?? '' }}</slot>
        </TableCell>
      </TableRow>
    </TableBody>
  </Table>
</template>
