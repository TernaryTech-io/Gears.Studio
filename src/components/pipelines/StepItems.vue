<script setup lang="ts">
// Items as a step gets or gives them, for the node modal's Input and Output: by output when there
// are several, as a table (a column per value, a field needing review marked with its message)
// or as JSON. Long lists show their first rows; the count says how many there are. The JSON is each
// item's values, as {{ }} reads them (Trigger-Models-Plan decision 12); its fields' results are the table's.
import { computed, ref, watch } from 'vue'
import type { StepState } from '../../api'
import { Icon, SelectMenu, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Tooltip, TooltipContent, TooltipTrigger } from '@ternarytech-io/gears-ui'
import Segmented from '../Segmented.vue'

export interface ShownItem { output: string | null; state: StepState }

const props = withDefaults(defineProps<{ items: ShownItem[]; total?: number; empty?: string }>(), { empty: 'No items.' })

const view = ref<'table' | 'json'>('table')
const outputs = computed(() => [...new Set(props.items.map(i => i.output ?? ''))])
const output = ref('')
watch(outputs, list => { if (!list.includes(output.value)) output.value = list[0] ?? '' }, { immediate: true })
const shown = computed(() => props.items.filter(i => (i.output ?? '') === output.value))
const MAX = 100
const columns = computed(() => {
  const names: string[] = []
  for (const item of shown.value.slice(0, MAX))
    for (const key of Object.keys(item.state.values ?? {})) if (!names.includes(key)) names.push(key)
  return names
})
const fieldOf = (item: ShownItem, column: string) => {
  const fields = item.state.fields ?? {}
  const key = Object.keys(fields).find(k => k.toLowerCase() === column.toLowerCase())
  return key ? fields[key] : undefined
}
/** Fields needing review that aren't a column (the whole item, a model it couldn't be stored in). */
const otherProblems = (item: ShownItem) => Object.entries(item.state.fields ?? {})
  .filter(([k, f]) => f.status === 'needsReview' && !columns.value.some(c => c.toLowerCase() === k.toLowerCase()))
const text = (value: unknown) => value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)
const json = computed(() => JSON.stringify(shown.value.slice(0, MAX).map(i => i.state.values ?? {}), null, 2))
</script>

<template>
  <div class="step-items">
    <div v-if="items.length" class="step-items-bar">
      <SelectMenu v-if="outputs.length > 1" v-model="output" aria-label="Output" :items="outputs.map(o => ({ label: o || 'Unconnected', value: o }))" class="step-items-output" size="sm" />
      <span v-else-if="outputs[0]" class="text-sm text-muted-foreground truncate">{{ outputs[0] }}</span>
      <span class="text-sm text-muted-foreground ms-auto whitespace-nowrap">
        {{ shown.length }} {{ shown.length === 1 ? 'item' : 'items' }}<template v-if="total && total > items.length"> (of {{ total }})</template>
      </span>
      <Segmented v-model="view" :items="[{ label: 'Table', value: 'table' }, { label: 'JSON', value: 'json' }]" />
    </div>
    <div class="step-items-body">
      <p v-if="!items.length" class="text-sm text-muted-foreground p-4">{{ empty }}</p>
      <pre v-else-if="view === 'json'" class="step-items-json">{{ json }}</pre>
      <Table v-else class="[&_td]:px-2 [&_td]:py-1.5 [&_th]:h-8 [&_th]:px-2 [&_th]:text-muted-foreground step-items-table">
        <TableHeader>
          <TableRow><TableHead class="text-muted-foreground">#</TableHead><TableHead v-for="c in columns" :key="c">{{ c }}</TableHead></TableRow>
        </TableHeader>
        <TableBody>
          <TableRow v-for="(item, i) in shown.slice(0, MAX)" :key="i">
            <TableCell class="text-muted-foreground">
              {{ i + 1 }}
              <Tooltip v-for="([k, f]) in otherProblems(item)" :key="k"><TooltipTrigger as-child>
                <Icon name="alert-triangle" class="text-warning size-4" />
              </TooltipTrigger><TooltipContent>{{ `${k}: ${f.message ?? 'Needs review.'}` }}</TooltipContent></Tooltip>
            </TableCell>
            <TableCell v-for="c in columns" :key="c" :class="{ 'step-items-review': fieldOf(item, c)?.status === 'needsReview' }"
              :title="fieldOf(item, c)?.status === 'needsReview' ? fieldOf(item, c)?.message ?? 'Needs review.' : undefined">
              <span class="truncate inline-block step-items-cell">{{ text(item.state.values?.[c]) }}</span>
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
      <p v-if="shown.length > MAX" class="text-sm text-muted-foreground px-4 py-2">The first {{ MAX }} are shown.</p>
    </div>
  </div>
</template>

<style scoped>
.step-items { display: flex; flex-direction: column; min-height: 0; height: 100%; }
.step-items-bar { display: flex; align-items: center; gap: 0.5rem; padding: 0.5rem 0.75rem; border-bottom: 1px solid var(--border); }
.step-items-output { max-width: 12rem; }
.step-items-body { flex: 1 1 auto; min-height: 0; overflow: auto; }
.step-items-json { margin: 0; padding: 0.75rem; font-size: 0.75rem; background: none; color: var(--foreground); white-space: pre; }
.step-items-table { font-size: 0.75rem; }
/* The table's own scroller would hold its sticky header: the body scrolls instead. */
.step-items-body :deep([data-slot=table-container]) { overflow: visible; }
.step-items-table th { position: sticky; top: 0; background: var(--card); white-space: nowrap; font-weight: 600; z-index: 1; }
.step-items-cell { max-width: 14rem; vertical-align: bottom; }
.step-items-review { background: color-mix(in srgb, var(--warning) 16%, transparent); box-shadow: inset 2px 0 0 var(--warning); }
</style>
