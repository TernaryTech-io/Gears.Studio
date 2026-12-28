<script setup lang="ts">
// A profile (Analyze's, decision 38), a property a row: how full it is, how many distinct values,
// the most common, its formats, its range and lengths, and what won't fit the target. Properties
// needing attention come first, marked; a row opens to list its values, formats and misfits.
// Compact (a narrow pane, as the node window's Output): a property a stacked entry instead.
import { ref } from 'vue'
import type { PropertyProfile } from '../../api'
import { Badge, Icon, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@ternarytech-io/gears-ui'

defineProps<{ properties: PropertyProfile[]; target?: string | null; compact?: boolean }>()
const open = ref<string | null>(null)

const filled = (p: PropertyProfile) => p.seen - p.null - p.empty
const percent = (part: number, whole: number) => whole === 0 ? '—' : part === whole ? '100%' : part === 0 ? '0%' : `${Math.max(1, Math.min(99, Math.round(part * 100 / whole)))}%`
const misfits = (p: PropertyProfile) => p.misfits.reduce((sum, m) => sum + m.count, 0)
/** Distinct values: those listed, and "+" when there were more than the list holds. */
const distinct = (p: PropertyProfile) => `${p.distinct.toLocaleString()}${p.others ? '+' : ''}`
const range = (p: PropertyProfile) => p.min === null ? '' : p.min === p.max ? p.min : `${p.min} – ${p.max}`
const lengths = (p: PropertyProfile) => p.minLength === null ? '' : p.minLength === p.maxLength ? `${p.minLength}` : `${p.minLength}–${p.maxLength}`
</script>

<template>
  <div class="profile-table">
    <p v-if="!properties.length" class="text-muted-foreground text-sm p-4">Nothing profiled yet.</p>
    <div v-else-if="compact" class="profile-list" role="list">
      <div v-for="p in properties" :key="p.property" role="listitem" :class="['profile-entry', { 'profile-attention': p.attention.length }]">
        <button type="button" class="profile-entry-head" :aria-expanded="open === p.property" @click="open = open === p.property ? null : p.property">
          <Icon v-if="p.attention.length" name="alert-triangle" class="text-warning shrink-0 size-4" />
          <code class="truncate">{{ p.property }}</code>
          <span class="text-sm text-muted-foreground ms-auto whitespace-nowrap">{{ percent(filled(p), p.seen) }} filled · {{ distinct(p) }} distinct</span>
          <Badge variant="destructive" v-if="misfits(p)">{{ `${misfits(p).toLocaleString()} won't fit` }}</Badge>
          <Icon :name="open === p.property ? 'chevron-up' : 'chevron-down'" class="text-muted-foreground shrink-0 size-4" />
        </button>
        <div class="text-sm text-muted-foreground truncate">
          <template v-if="p.common.length">{{ p.common[0]!.value || '(empty)' }} · {{ p.common[0]!.count.toLocaleString() }}</template>
          <template v-if="p.formats.length"> · <code>{{ p.formats[0]!.value }}</code><template v-if="p.formats.length > 1"> +{{ p.formats.length - 1 }}</template></template>
          <template v-if="range(p)"> · {{ range(p) }}</template>
          <template v-if="lengths(p)"> · length {{ lengths(p) }}</template>
        </div>
        <div v-if="open === p.property" class="profile-entry-detail text-sm">
          <ul v-if="p.attention.length" class="profile-attention-list mb-2">
            <li v-for="a in p.attention" :key="a" class="text-warning">{{ a }}</li>
          </ul>
          <div v-if="p.misfits.length" class="mb-2">
            <div class="font-medium">Won't fit {{ target }}</div>
            <div v-for="m in p.misfits" :key="m.value" class="flex gap-2 text-destructive"><span class="flex-1">{{ m.value }}</span><span>{{ m.count.toLocaleString() }}</span></div>
          </div>
          <div class="font-medium">Most common values</div>
          <div v-for="c in p.common" :key="c.value" class="flex gap-2"><span class="truncate flex-1">{{ c.value || '(empty)' }}</span><span class="text-muted-foreground">{{ c.count.toLocaleString() }}</span></div>
          <div v-if="p.others" class="text-muted-foreground">{{ p.others.toLocaleString() }} more, among too many to list</div>
          <div v-if="p.formats.length" class="font-medium mt-2">Formats <span class="font-normal text-muted-foreground">(9 a digit, A or a a run of letters)</span></div>
          <div v-for="f in p.formats" :key="f.value" class="flex gap-2"><code class="truncate flex-1">{{ f.value }}</code><span class="text-muted-foreground">{{ f.count.toLocaleString() }}</span></div>
          <div class="text-muted-foreground mt-2">{{ p.seen.toLocaleString() }} seen · {{ p.null.toLocaleString() }} missing · {{ p.empty.toLocaleString() }} empty</div>
        </div>
      </div>
    </div>
    <Table v-else class="[&_td]:px-2 [&_td]:py-1.5 [&_th]:h-8 [&_th]:px-2 [&_th]:text-muted-foreground">
      <TableHeader>
        <TableRow>
          <TableHead>Property</TableHead>
          <TableHead class="text-right" title="Not null or empty">Filled</TableHead>
          <TableHead class="text-right">Distinct</TableHead>
          <TableHead>Most common</TableHead>
          <TableHead>Formats</TableHead>
          <TableHead>Range</TableHead>
          <TableHead class="text-right" title="Shortest–longest text">Length</TableHead>
          <TableHead v-if="target" class="text-right">Won't fit {{ target }}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <template v-for="p in properties" :key="p.property">
          <TableRow :class="['profile-row', { 'profile-attention': p.attention.length }]" :aria-expanded="open === p.property"
            @click="open = open === p.property ? null : p.property">
            <TableCell class="font-medium">
              <Icon v-if="p.attention.length" name="alert-triangle" class="text-warning me-1 size-4" />
              <code>{{ p.property }}</code>
            </TableCell>
            <TableCell class="text-right">{{ percent(filled(p), p.seen) }}</TableCell>
            <TableCell class="text-right">{{ distinct(p) }}</TableCell>
            <TableCell class="truncate profile-cell" :title="p.common.map(c => `${c.value} (${c.count})`).join(', ')">
              <template v-if="p.common.length">{{ p.common[0]!.value || '(empty)' }} <span class="text-muted-foreground">· {{ p.common[0]!.count.toLocaleString() }}</span></template>
            </TableCell>
            <TableCell class="truncate profile-cell"><code v-if="p.formats.length">{{ p.formats[0]!.value }}</code><span v-if="p.formats.length > 1" class="text-muted-foreground"> +{{ p.formats.length - 1 }}</span></TableCell>
            <TableCell class="truncate profile-cell" :title="range(p)">{{ range(p) }}</TableCell>
            <TableCell class="text-right">{{ lengths(p) }}</TableCell>
            <TableCell v-if="target" :class="['text-right', { 'text-destructive font-medium': misfits(p) }]">{{ misfits(p) ? misfits(p).toLocaleString() : '' }}</TableCell>
          </TableRow>
          <TableRow v-if="open === p.property" class="profile-detail">
            <TableCell :colspan="target ? 8 : 7">
              <ul v-if="p.attention.length" class="profile-attention-list mb-2">
                <li v-for="a in p.attention" :key="a" class="text-warning">{{ a }}</li>
              </ul>
              <div class="profile-detail-grid">
                <div>
                  <div class="font-medium mb-1">Most common values</div>
                  <div v-for="c in p.common" :key="c.value" class="flex gap-2"><span class="truncate flex-1">{{ c.value || '(empty)' }}</span><span class="text-muted-foreground">{{ c.count.toLocaleString() }}</span></div>
                  <div v-if="p.others" class="text-muted-foreground">{{ p.others.toLocaleString() }} more, among too many to list</div>
                  <div v-if="!p.common.length" class="text-muted-foreground">None</div>
                </div>
                <div>
                  <div class="font-medium mb-1">Formats</div>
                  <div v-for="f in p.formats" :key="f.value" class="flex gap-2"><code class="truncate flex-1">{{ f.value }}</code><span class="text-muted-foreground">{{ f.count.toLocaleString() }}</span></div>
                  <div v-if="!p.formats.length" class="text-muted-foreground">No text</div>
                  <div class="text-muted-foreground mt-1">9 is a digit, A or a a run of letters.</div>
                </div>
                <div>
                  <div class="font-medium mb-1">Counts</div>
                  <div>{{ p.seen.toLocaleString() }} seen · {{ p.null.toLocaleString() }} missing · {{ p.empty.toLocaleString() }} empty</div>
                  <template v-if="p.misfits.length">
                    <div class="font-medium mt-2 mb-1">Won't fit {{ target }}</div>
                    <div v-for="m in p.misfits" :key="m.value" class="flex gap-2 text-destructive"><span class="flex-1">{{ m.value }}</span><span>{{ m.count.toLocaleString() }}</span></div>
                  </template>
                </div>
              </div>
            </TableCell>
          </TableRow>
        </template>
      </TableBody>
    </Table>
  </div>
</template>

<style scoped>
.profile-table { overflow: auto; min-height: 0; }
.profile-row { cursor: pointer; }
.profile-cell { max-width: 12rem; }
.profile-attention td:first-child { box-shadow: inset 3px 0 0 var(--warning); }
.profile-detail td { background: var(--muted); }
.profile-attention-list { padding-left: 1.25rem; }
.profile-entry { display: flex; flex-direction: column; gap: 0.125rem; padding: 0.5rem 0.75rem; border-bottom: 1px solid var(--border); min-width: 0; }
.profile-entry.profile-attention { box-shadow: inset 3px 0 0 var(--warning); }
.profile-entry-head { display: flex; align-items: center; gap: 0.5rem; border: 0; background: none; padding: 0; text-align: start; min-width: 0; color: var(--foreground); }
.profile-entry-detail { padding-top: 0.375rem; }
.profile-detail-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr)); gap: 1rem; }
</style>
