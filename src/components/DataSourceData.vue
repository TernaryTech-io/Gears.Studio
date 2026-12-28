<script setup lang="ts">
// A data source's file loaded into memory on the Gears server: the builder's own load, read with
// the data source's options and typed by its models as the Models draft has them (saved or
// not), so types and conversions can be checked before saving. A workbook loads every model's
// sheet at once, shown a model at a time. Shows what was read, the values that didn't convert, and
// the rows a page at a time; Reload and Unload act on this builder's load only.
import { computed, ref, watch } from 'vue'
import type { SelectOption, TableColumn } from '@ternarytech-io/gears-ui'
import {
  api, errorText, formatDate,
  type DataSourceFile, type DataSourceLoad, type DataSourceLoadProblem, type DataSourceLoadRows, type DataSourceModel, type RecordModel
} from '../api'
import { staleReasons } from '../dataSources'
import { environmentName, session } from '../session'
import type { TabItem } from '../tabs'
import { Alert, AlertAction, AlertDescription, AlertTitle, Button, Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle, ChoiceGroup, DataList, DataListItem, DataTable, FormField, Icon, LabeledSeparator, Spinner } from '@ternarytech-io/gears-ui'
import EmptyState from './EmptyState.vue'
import NumberInput from './NumberInput.vue'
import TabBar from './TabBar.vue'

const props = defineProps<{
  projectId: string
  source: DataSourceModel
  models: RecordModel[]
  file: DataSourceFile | undefined
  /** The builder's loads of the data source: one per model. */
  loads: DataSourceLoad[]
  canEdit: boolean
}>()
const emit = defineEmits<{ changed: [loads: DataSourceLoad[]]; close: [] }>()

const error = ref('')
const busy = ref(false)
const workbook = computed(() => props.source.kind === 'Xlsx')

// ---- Which model is shown (a workbook's sheets) ----
const shownName = ref('')
const model = computed(() => props.models.find(m => m.name === shownName.value) ?? props.models[0] ?? null)
const load = computed(() => props.loads.find(l => l.model === model.value?.name))
/** The properties read through Converters, with them in the order tried. */
const converted = computed(() => (load.value?.properties ?? []).filter(p => p.converters?.length))
const modelTabs = computed<TabItem[]>(() => props.models.map(m => ({
  value: m.name, label: m.sheet ? `${m.name} · ${m.sheet}` : m.name,
  badge: props.loads.find(l => l.model === m.name)?.rows.toLocaleString()
})))
const unread = computed(() => workbook.value ? props.models.filter(m => !m.sheet).map(m => m.name) : [])

// ---- How much ----
type Amount = 'first' | 'all'
const amount = ref<Amount>('first')
const first = ref(1000)
const amountItems = computed<SelectOption<Amount>[]>(() => [
  { value: 'first', label: 'The first rows', description: `Enough to build the model, queries and processes; quick for large files.${workbook.value ? ' Of each sheet.' : ''}` },
  { value: 'all', label: 'Every row', description: 'The whole file. Large files take a while, and are held in memory until unloaded.' }
])
watch(() => props.loads[0], loaded => {
  if (!loaded) return
  amount.value = loaded.take === null ? 'all' : 'first'
  if (loaded.take !== null) first.value = loaded.take
}, { immediate: true })

async function run() {
  if (!props.models.length || unread.value.length) return
  busy.value = true
  error.value = ''
  try {
    const loads = await api.loadDataSource(props.projectId, session.environment, props.source, props.models,
      amount.value === 'all' ? null : Math.max(1, first.value || 1))
    emit('changed', loads)
    page.value = 1
    await fetchRows()
  } catch (e) {
    error.value = errorText(e, `${props.source.name} couldn't be loaded.`)
  } finally {
    busy.value = false
  }
}
async function unload() {
  busy.value = true
  try {
    await api.unloadDataSource(props.projectId, session.environment, props.source.name)
    rows.value = null
    emit('changed', [])
  } catch (e) {
    error.value = errorText(e, `${props.source.name} couldn't be unloaded.`)
  } finally {
    busy.value = false
  }
}

// ---- Stale: the file, the options or a model changed since it was loaded ----
const stale = computed(() => {
  const environment = environmentName(session.environment)
  const reasons = new Set(props.loads.flatMap(l => staleReasons(l, props.source, props.models.find(m => m.name === l.model) ?? null, environment)))
  if (props.loads.length && props.models.some(m => !props.loads.some(l => l.model === m.name))) reasons.add('A model was added since.')
  return [...reasons]
})

// ---- The values that didn't convert ----
const problemColumns = computed<TableColumn<DataSourceLoadProblem>[]>(() => [
  { key: 'line', label: workbook.value ? 'Row' : 'Line' },
  { key: 'property', label: 'Property' },
  { key: 'value', label: 'Value' },
  { key: 'message', label: 'Problem' }
])

// ---- The rows, a page at a time ----
const pageSize = 25
const page = ref(1)
const rows = ref<DataSourceLoadRows | null>(null)
async function fetchRows() {
  if (!load.value) {
    rows.value = null
    return
  }
  try {
    rows.value = await api.dataSourceLoadRows(props.projectId, session.environment, props.source.name, load.value.model, (page.value - 1) * pageSize, pageSize)
  } catch (e) {
    rows.value = null
    error.value = errorText(e, 'The rows couldn\'t be read.')
  }
}
watch(page, fetchRows)
watch(() => [props.source.name, load.value?.model, load.value?.loadedAt], () => {
  page.value = 1
  fetchRows()
}, { immediate: true })
const rowColumns = computed(() => (rows.value?.columns ?? []).map((c, i) => ({ key: String(i), label: c })))
const rowItems = computed(() => (rows.value?.rows ?? []).map((r, i) => ({ id: i, ...Object.fromEntries(r.map((v, j) => [String(j), show(v)])) })))
function show(value: unknown) {
  return value === null || value === undefined ? '—' : String(value)
}

function size(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
function duration(ms: number) {
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`
}
</script>

<template>
  <Card><CardHeader><CardTitle>{{ `${source.name}: loaded data` }}</CardTitle><CardDescription>{{ `Your own load of ${environmentName(session.environment)}'s file, in memory on the Gears server, typed by ${workbook ? 'the models' : 'the model'} as you have ${workbook ? 'them' : 'it'} now.` }}</CardDescription><CardAction class="flex items-center gap-2">
      <Button variant="ghost" size="icon" aria-label="Close" @click="emit('close')"><Icon name="x" /></Button>
    </CardAction></CardHeader><CardContent>
    
    <div class="flex flex-col gap-4">
      <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle><AlertAction><Button variant="ghost" size="icon-xs" aria-label="Dismiss" @click="error = ''"><Icon name="x" /></Button></AlertAction></Alert>
      <Alert variant="warning" v-if="!file"><Icon name="file-off" /><AlertTitle>{{ `${environmentName(session.environment)} has no file for ${source.name} yet.` }}</AlertTitle><AlertDescription>Upload one from the list to load it.</AlertDescription></Alert>
      <Alert variant="warning" v-else-if="!models.length"><Icon name="alert-circle" /><AlertTitle>{{ `${source.name} has no model.` }}</AlertTitle><AlertDescription>Build it in Models first.</AlertDescription></Alert>
      <Alert variant="warning" v-else-if="unread.length"><Icon name="alert-circle" /><AlertTitle>{{ `${unread.join(', ')} doesn't say which sheet it reads.` }}</AlertTitle><AlertDescription>Choose its sheet in Models first.</AlertDescription></Alert>

      <Alert variant="warning" v-if="loads.length && stale.length"><Icon name="refresh-alert" /><AlertTitle>This load is out of date.</AlertTitle><AlertDescription>{{ stale.join(' ') }}</AlertDescription><AlertAction class="flex items-center gap-1" v-if="canEdit && file && models.length"><Button variant="outline" size="sm" @click="run" class="text-warning"><Spinner v-if="busy" /><Icon v-else name="refresh" />Reload</Button></AlertAction></Alert>

      <div v-if="canEdit && file && models.length" class="grid grid-cols-12 gap-4 items-end">
        <div class="col-span-12 lg:col-span-8">
          <ChoiceGroup v-model="amount" :items="amountItems" variant="cards" :columns="2" legend="Rows to load" />
        </div>
        <div class="col-span-12 lg:col-span-4 flex flex-col gap-2">
          <FormField v-if="amount === 'first'" label="How many">
            <NumberInput v-model="first" :min="1" :step="1000" />
          </FormField>
          <div class="flex gap-2">
            <Button
              :disabled="unread.length > 0" @click="run"><Spinner v-if="busy" /><Icon v-else :name="loads.length ? 'refresh' : 'database-import'" />{{ loads.length ? 'Reload' : 'Load' }}</Button>
            <Button v-if="loads.length" variant="outline" :disabled="busy" @click="unload"><Icon name="database-off" />Unload</Button>
          </div>
        </div>
      </div>

      <TabBar variant="line" v-if="models.length > 1" :model-value="model?.name ?? ''" :items="modelTabs" @update:model-value="v => shownName = String(v)" />

      <template v-if="load">
        <DataList>
          <DataListItem label="File" :value="load.sheet ? `${load.fileName} · sheet ${load.sheet}` : load.fileName" />
          <DataListItem label="Rows read" :value="`${load.rows.toLocaleString()}${load.complete ? ` (the whole ${load.sheet ? 'sheet' : 'file'})` : ` (the first ${load.take?.toLocaleString()})`}`" />
          <DataListItem label="Took" :value="duration(load.milliseconds)" />
          <DataListItem label="Memory (roughly)" :value="size(load.bytes)" />
          <DataListItem label="Loaded" :value="formatDate(load.loadedAt)" />
          <DataListItem label="Values that didn't convert" :value="load.problemCount.toLocaleString()" />
        </DataList>

        <div v-if="converted.length" class="text-sm text-muted-foreground">
          Read with Converters:
          <span v-for="(p, i) in converted" :key="p.name">{{ i ? '; ' : '' }}<strong>{{ p.name }}</strong> ({{ p.converters!.join(', then ') }})</span>.
        </div>

        <div v-if="load.problemCount">
          <LabeledSeparator label="Values that didn't convert" align="start" class="mb-2" />
          <p class="text-sm text-muted-foreground">
            They're left empty. Change the property's type or its Converters in Models, or the file, then reload.
            <template v-if="load.problemCount > load.problems.length">The first {{ load.problems.length.toLocaleString() }} are listed.</template>
          </p>
          <div class="max-h-80 overflow-auto">
            <DataTable sticky :rows="load.problems" :columns="problemColumns" :row-key="(p: DataSourceLoadProblem) => `${p.line}:${p.column}`">
              <template #property-cell="{ row }">{{ row.property }} <span class="text-muted-foreground text-sm">· column {{ row.column + 1 }}</span></template>
              <template #value-cell="{ row }"><code>{{ row.value || '(empty)' }}</code></template>
            </DataTable>
          </div>
        </div>

        <div v-if="rows">
          <LabeledSeparator label="Rows" align="start" class="mb-2" />
          <DataTable v-model:page="page" :rows="rowItems" :columns="rowColumns" row-key="id" manual :total="rows.total" :page-size="pageSize" />
        </div>
      </template>
      <EmptyState v-else-if="file && models.length && !loads.length" icon="database-import" title="Not loaded"
        :description="`Load the file to see its rows typed by ${workbook ? 'the models' : 'the model'}, and any values that don't convert.`" />
      <EmptyState v-else-if="file && model" icon="database-import" :title="`${model.name} isn't loaded`" description="It was added after the load. Reload to read it." />
    </div>
  </CardContent></Card>
</template>
