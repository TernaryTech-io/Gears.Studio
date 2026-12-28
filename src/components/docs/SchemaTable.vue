<script setup lang="ts">
// A schema's properties as a table, for the API documentation: each property's name, type and
// description, marked required, nullable or read only. Properties with properties of their own
// (a record's version, a file's value, a query's filter) open in place, a level deeper.
import { computed, ref } from 'vue'
import type { TableColumn } from '@ternarytech-io/gears-ui'
import { schemaRows, typeLabel, type OpenApiDocument, type Schema, type SchemaRow } from '../../openApi'
import { Badge, Button, DataTable, Icon } from '@ternarytech-io/gears-ui'

const props = defineProps<{ doc: OpenApiDocument; schema?: Schema; label: string }>()

const expanded = ref(new Set<string>())
const rows = computed(() => schemaRows(props.doc, props.schema, expanded.value))

function toggle(row: SchemaRow) {
  const next = new Set(expanded.value)
  if (next.has(row.key)) {
    // Closing a row closes what's open inside it too.
    for (const key of next) if (key === row.key || key.startsWith(`${row.key}.`)) next.delete(key)
  } else next.add(row.key)
  expanded.value = next
}

const columns: TableColumn<SchemaRow>[] = [
  { key: 'name', label: 'Property', width: '30%' },
  { key: 'type', label: 'Type', width: '22%' },
  { key: 'description', label: 'Description' }
]
</script>

<template>
  <div class="overflow-x-auto docs-schema" :aria-label="label" role="region">
    <DataTable :rows="rows" :columns="columns" row-key="key" class="[&_td]:py-1.5 [&_th]:h-9"
      :empty="`${typeLabel(doc, schema)}: no properties.`">
      <template #name-cell="{ row }">
        <div class="flex items-start gap-1" :style="{ paddingInlineStart: `${row.depth * 1.25}rem` }">
          <Button v-if="row.expandable" variant="ghost" size="icon-xs"
            :aria-label="`${row.expanded ? 'Close' : 'Open'} ${row.name}`" :aria-expanded="row.expanded" @click="toggle(row)"><Icon :name="row.expanded ? 'chevron-down' : 'chevron-right'" /></Button>
          <span v-else class="docs-schema-gap" aria-hidden="true" />
          <div class="min-w-0">
            <code class="docs-schema-name">{{ row.name }}</code>
            <div v-if="row.required || row.nullable || row.readOnly" class="flex flex-wrap gap-1 mt-1">
              <Badge variant="warning" v-if="row.required">required</Badge>
              <Badge variant="secondary" v-if="row.nullable">nullable</Badge>
              <Badge variant="info" v-if="row.readOnly">read only</Badge>
            </div>
          </div>
        </div>
      </template>
      <template #type-cell="{ row }">
        <span class="font-mono text-sm break-words">{{ row.type }}</span>
      </template>
      <template #description-cell="{ row }">
        <span class="text-sm text-muted-foreground break-words">{{ row.description }}</span>
      </template>
    </DataTable>
  </div>
</template>

<style scoped>
.docs-schema :deep(td) { vertical-align: top; }
.docs-schema-name { background: none; padding: 0; color: var(--foreground); font-weight: 500; overflow-wrap: anywhere; }
/* The toggle's width, so names line up whether or not they open. */
.docs-schema-gap { display: inline-block; flex-shrink: 0; width: 1.5rem; }
</style>
