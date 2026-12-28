<script setup lang="ts">
// One endpoint of the API documentation: its method, path and summary, opening to its parameters,
// the request body and the responses, each with a schema table and an example. A body or response
// that's one of the documented models (or a list of them) links to the model's properties instead
// of listing them again. What it answers when it fails is listed briefly: those are problem
// details, described once at the end.
import { computed } from 'vue'
import type { TableColumn } from '@ternarytech-io/gears-ui'
import DocText from './DocText.vue'
import SchemaTable from './SchemaTable.vue'
import { constraints, modelOf, statusText, typeLabel, type DocOperation, type DocResponse, type OpenApiDocument, type Parameter, type Schema } from '../../openApi'
import { Badge, Button, CodeView, DataTable, Icon, MethodBadge } from '@ternarytech-io/gears-ui'
import { badgeVariant } from '../../badge'

// `models`: the documented models' links (#product), by name.
const props = defineProps<{ doc: OpenApiDocument; operation: DocOperation; models: Record<string, string> }>()
const modelNames = computed(() => new Set(Object.keys(props.models)))
const model = (schema: Schema | undefined) => modelOf(props.doc, schema, modelNames.value)
const shapes = { one: (name: string) => `A ${name}`, list: (name: string) => `A list of ${name} records`, either: (name: string) => `A ${name}, or a list of them` }
const open = defineModel<boolean>('open', { default: false })
defineEmits<{ link: [] }>()

// The path with its parameters ({key}) set apart.
const pathParts = computed(() => props.operation.path.split(/(\{[^}]+\})/).filter(Boolean).map(text => ({ text, param: text.startsWith('{') })))

const parameterColumns: TableColumn<Parameter>[] = [
  { key: 'name', label: 'Name', width: '30%' },
  { key: 'in', label: 'In', width: '12%' },
  { key: 'type', label: 'Type', width: '18%' },
  { key: 'description', label: 'Description' }
]
const problemColumns: TableColumn<DocResponse>[] = [
  { key: 'status', label: 'Status', width: '30%' },
  { key: 'description', label: 'When' }
]
const statusColor = (status: string) => (status.startsWith('2') ? 'success' : status.startsWith('3') ? 'info' : 'error')
const headingId = computed(() => `${props.operation.anchor}-heading`)
</script>

<template>
  <div :id="operation.anchor" class="docs-operation mb-4 overflow-hidden rounded-2xl bg-card text-card-foreground ring-1 ring-foreground/10">
    <div class="docs-operation-head">
      <button type="button" class="docs-operation-toggle" :aria-expanded="open" :aria-controls="`${operation.anchor}-body`" @click="open = !open">
        <MethodBadge :method="operation.method" />
        <span :id="headingId" class="docs-operation-path font-mono">
          <template v-for="(part, i) in pathParts" :key="i"><span :class="{ 'text-primary': part.param }">{{ part.text }}</span></template>
        </span>
        <span class="docs-operation-summary text-muted-foreground">{{ operation.summary }}</span>
        <Icon :name="open ? 'chevron-up' : 'chevron-down'" class="text-muted-foreground shrink-0 ms-auto size-4" />
      </button>
    </div>
    <div v-if="open" :id="`${operation.anchor}-body`" class="p-6 flex flex-col gap-6 border-t" role="region" :aria-labelledby="headingId">
      <div class="flex items-start gap-2">
        <p v-if="operation.description" class="flex-1"><DocText :text="operation.description" /></p>
        <Button variant="ghost" size="sm" as="a" class="ms-auto shrink-0"
          :href="`#${operation.anchor}`" @click="$emit('link')"><Icon name="link" />Link</Button>
      </div>

      <section v-if="operation.parameters.length">
        <h4 class="docs-subheading">Parameters</h4>
        <div class="overflow-x-auto border rounded-md">
          <DataTable :rows="operation.parameters" :columns="parameterColumns" :row-key="p => `${p.in}:${p.name}`" class="[&_td]:py-1.5 [&_th]:h-9">
            <template #name-cell="{ row }">
              <code class="docs-param-name">{{ row.name }}</code>
              <Badge variant="warning" v-if="row.required" class="ms-1">required</Badge>
            </template>
            <template #in-cell="{ row }"><span class="text-sm text-muted-foreground">{{ row.in }}</span></template>
            <template #type-cell="{ row }"><span class="font-mono text-sm">{{ typeLabel(doc, row.schema) }}</span></template>
            <template #description-cell="{ row }">
              <span class="text-sm text-muted-foreground break-words">{{ [row.description, ...constraints(row.schema)].filter(Boolean).join(' ') }}</span>
            </template>
          </DataTable>
        </div>
      </section>

      <section v-if="operation.body">
        <h4 class="docs-subheading">
          Request body
          <span class="font-normal text-muted-foreground text-sm ms-1">{{ operation.body.mediaType }} · {{ typeLabel(doc, operation.body.schema) }}{{ operation.body.required ? '' : ' · optional' }}</span>
        </h4>
        <p v-if="operation.body.description" class="text-sm text-muted-foreground">{{ operation.body.description }}</p>
        <template v-if="model(operation.body.schema)">
          <p class="text-sm mb-2">
            {{ shapes[model(operation.body.schema)!.shape](model(operation.body.schema)!.name) }}: see
            <a class="link" :href="`#${models[model(operation.body.schema)!.name]}`">{{ model(operation.body.schema)!.name }}'s properties</a>.
          </p>
          <CodeView v-if="operation.body.example !== undefined" :value="operation.body.example" title="Example" max-height="20rem" />
        </template>
        <div v-else class="grid grid-cols-12 gap-4">
          <div :class="operation.body.example !== undefined ? 'col-span-12 xl:col-span-7' : 'col-span-12'">
            <div class="border rounded-md">
              <SchemaTable :doc="doc" :schema="operation.body.schema" :label="`${operation.summary}: request body`" />
            </div>
          </div>
          <div v-if="operation.body.example !== undefined" class="col-span-12 xl:col-span-5">
            <CodeView :value="operation.body.example" title="Example" max-height="24rem" />
          </div>
        </div>
      </section>

      <section>
        <h4 class="docs-subheading">Responses</h4>
        <div class="flex flex-col gap-4">
          <div v-for="response in operation.responses" :key="response.status">
            <div class="flex flex-wrap items-center gap-2 mb-2">
              <Badge :variant="badgeVariant(statusColor(response.status))" class="font-mono">{{ response.status }}</Badge>
              <span class="font-medium">{{ statusText(response.status) }}</span>
              <span class="text-muted-foreground text-sm">{{ response.description }}</span>
              <span v-if="response.schema" class="text-muted-foreground text-sm font-mono">{{ typeLabel(doc, response.schema) }}</span>
            </div>
            <template v-if="response.schema && model(response.schema)">
              <p class="text-sm mb-2">
                {{ shapes[model(response.schema)!.shape](model(response.schema)!.name) }}: see
                <a class="link" :href="`#${models[model(response.schema)!.name]}`">{{ model(response.schema)!.name }}'s properties</a>.
              </p>
              <CodeView v-if="response.example !== undefined" :value="response.example" title="Example" max-height="20rem" />
            </template>
            <div v-else-if="response.schema" class="grid grid-cols-12 gap-4">
              <div :class="response.example !== undefined ? 'col-span-12 xl:col-span-7' : 'col-span-12'">
                <div class="border rounded-md">
                  <SchemaTable :doc="doc" :schema="response.schema" :label="`${operation.summary}: ${response.status} response`" />
                </div>
              </div>
              <div v-if="response.example !== undefined" class="col-span-12 xl:col-span-5">
                <CodeView :value="response.example" title="Example" max-height="24rem" />
              </div>
            </div>
          </div>
        </div>
      </section>

      <section v-if="operation.problems.length">
        <h4 class="docs-subheading">When it fails <span class="font-normal text-muted-foreground text-sm ms-1">problem details (<a href="#errors">Errors</a>)</span></h4>
        <div class="overflow-x-auto border rounded-md">
          <DataTable :rows="operation.problems" :columns="problemColumns" row-key="status" class="[&_td]:py-1.5 [&_th]:h-9">
            <template #status-cell="{ row }">
              <Badge :variant="badgeVariant(statusColor(row.status))" class="font-mono me-1">{{ row.status }}</Badge>
              <span class="text-sm">{{ statusText(row.status) }}</span>
            </template>
            <template #description-cell="{ row }"><span class="text-sm text-muted-foreground">{{ row.description }}</span></template>
          </DataTable>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.docs-operation-toggle {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: calc(var(--spacing) * 2) calc(var(--spacing) * 3);
  width: 100%;
  padding: calc(var(--spacing) * 3) calc(var(--spacing) * 4);
  text-align: start;
  color: inherit;
  background: none;
  border: 0;
  border-radius: inherit;
}
.docs-operation-toggle:hover { background: var(--muted); }
.docs-operation-toggle:focus-visible { outline: 2px solid var(--ring); outline-offset: -2px; }
.docs-operation-path { font-size: 0.875rem; font-weight: 500; overflow-wrap: anywhere; min-width: 0; }
.docs-operation-summary { font-size: 0.875rem; }
.docs-subheading { font-size: 0.875rem; font-weight: 600; margin-bottom: calc(var(--spacing) * 2); }
.docs-param-name { background: none; padding: 0; color: var(--foreground); font-weight: 500; }
</style>
