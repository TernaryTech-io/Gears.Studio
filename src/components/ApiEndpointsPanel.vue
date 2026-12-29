<script setup lang="ts">
// The API Builder's Api Endpoints: every model of the project (the Project Database's, its
// datasets, and the External Data Sources'), whether the app's API offers it to service and user
// keys, and what they may do with it (Create, Read, Update, Delete, and Search, which needs Read and
// follows it until it's turned off: POST …/{model}/search, Search-Plan SR1). The app's own pages aren't
// limited by these. External models can only be read. Builders change them; saved to
// .gears/api.json at the head of Development, and promoted with the project's files. The list
// can be narrowed to one data source (the Project Database, with its datasets, or an External
// Data Source) and searched. "Publish documentation" (Builders) publishes the API documentation:
// a commit to .gears/api.json like the rest, so Development has it at once and the others when
// they're promoted. The address shown is the selected environment's, once it's published there.
import { computed, ref, watch } from 'vue'
import { Alert, AlertAction, AlertDescription, AlertTitle, Badge, Button, Card, CardContent, Checkbox, CopyButton, DataTable, Icon, InputGroup, InputGroupAddon, InputGroupInput, SelectMenu, Switch, Tooltip, TooltipContent, TooltipTrigger, useToast, type TableColumn } from '@ternarytech-io/gears-ui'
import { api, errorText, type ApiDocs, type ApiEndpoint, type ApiModelKind } from '../api'
import { environmentName, session } from '../session'
import SaveBuildGroup from './SaveBuildGroup.vue'
import SectionActions from './SectionActions.vue'
import DraftNotice from './DraftNotice.vue'
import { draftKey, useEditorDraft } from '../editorDraft'
import { projectSaved } from '../projectBuild'
import { badgeVariant } from '../badge'

const props = defineProps<{ projectId: string; canEdit: boolean }>()
const toast = useToast()

const loaded = ref<ApiEndpoint[]>([])
const rows = ref<ApiEndpoint[]>([])
const loading = ref(false)
const saving = ref(false)
const error = ref('')

async function load() {
  loading.value = true
  error.value = ''
  try {
    const state = await api.apiBuilder(props.projectId)
    loaded.value = state.endpoints
    rows.value = state.endpoints.map(e => ({ ...e }))
    documentation.value = state.documentation
    ready.value = true
    draft.check()
  } catch (e) {
    error.value = errorText(e, 'The API\'s endpoints couldn\'t be read.')
  } finally {
    loading.value = false
  }
}
watch(() => props.projectId, load, { immediate: true })

// ---- The API documentation ----
const documentation = ref(false)
const savingDocs = ref(false)
const docs = ref<ApiDocs | null>(null)
async function loadDocs() {
  docs.value = await api.apiDocs(props.projectId, session.environment).catch(() => null)
}
watch(() => [props.projectId, session.environment], loadDocs, { immediate: true })
const docsAddress = computed(() => (docs.value?.published ? `${window.location.origin}${docs.value.address}` : ''))
const docsTo = computed(() => ({ name: 'project', params: { id: props.projectId, section: 'api-docs' } }))

async function setDocumentation(enabled: boolean) {
  savingDocs.value = true
  error.value = ''
  try {
    documentation.value = (await api.setApiDocumentation(props.projectId, enabled)).documentation
    toast.add({ title: enabled ? 'The API documentation is published.' : 'The API documentation isn\'t published any more.', color: 'success' })
    await loadDocs()
  } catch (e) {
    error.value = errorText(e, 'The documentation setting couldn\'t be saved.')
  } finally {
    savingDocs.value = false
  }
}

type Operation = 'create' | 'read' | 'update' | 'delete'
const operations: { key: Operation; label: string }[] = [
  { key: 'create', label: 'Create' }, { key: 'read', label: 'Read' }, { key: 'update', label: 'Update' }, { key: 'delete', label: 'Delete' }
]
// A file's models, and a read-only connection's, can only be read.
const readOnly = (row: ApiEndpoint) => row.kind === 'External' || (row.kind === 'Database' && !row.writable)
/** An External Data Source's model (a file's or a database's): left out and read only by default. */
const externalKind = (row: ApiEndpoint) => row.kind === 'External' || row.kind === 'Database'
/** Whether keys may search it (Search-Plan SR1): only with Read; on unless it's turned off. */
const searches = (row: ApiEndpoint) => row.read && row.search !== false
const sameAs = (a: ApiEndpoint, b: ApiEndpoint) => a.include === b.include && operations.every(o => a[o.key] === b[o.key]) && searches(a) === searches(b)
/** The rows changed since they were loaded. */
const dirty = computed(() => rows.value.filter(r => {
  const was = loaded.value.find(l => l.model === r.model)
  return !was || !sameAs(was, r)
}))

// What a row's defaults are (as the server's ApiSettings.Default): external models off and read only.
function reset(row: ApiEndpoint) {
  const external = externalKind(row)
  row.include = !external
  row.create = !external
  row.read = true
  row.update = !external
  row.delete = !external
  row.search = true
}
// Unsaved changes kept in this browser while you move around (editorDraft.ts), once the saved ones are read.
const ready = ref(false)
const draft = useEditorDraft<ApiEndpoint[]>(() => props.canEdit && ready.value ? draftKey(props.projectId, 'api-endpoints') : null,
  () => rows.value, () => ready.value ? JSON.stringify(loaded.value) : null, () => dirty.value.length > 0,
  // A draft's rows for the models there are now: one since removed is dropped, a new one stays as saved.
  value => { rows.value = loaded.value.map(l => ({ ...l, ...(value.find(v => v.model === l.model) ?? {}) })) })

const isDefault = (row: ApiEndpoint) => searches(row) && (externalKind(row)
  ? !row.include && row.read && !row.create && !row.update && !row.delete
  : row.include && operations.every(o => row[o.key]))

async function save() {
  saving.value = true
  error.value = ''
  try {
    const state = await api.saveApiEndpoints(props.projectId, dirty.value.map(r => ({
      model: r.model, include: r.include, create: r.create, read: r.read, update: r.update, delete: r.delete,
      // Search needs Read: without it, nothing to say.
      ...(r.read ? { search: searches(r) } : {})
    })))
    loaded.value = state.endpoints
    rows.value = state.endpoints.map(e => ({ ...e }))
    draft.clear()
    toast.add({ title: 'Saved the API\'s endpoints.', color: 'success' })
    void projectSaved(props.projectId)
  } catch (e) {
    error.value = errorText(e, 'The API\'s endpoints couldn\'t be saved.')
  } finally {
    saving.value = false
  }
}
const discard = () => {
  draft.clear()
  rows.value = loaded.value.map(e => ({ ...e }))
}

const search = ref('')
// The data source shown: every one, the Project Database (its models and datasets), or an
// External Data Source by name. A select treats an empty value as no choice, hence the markers.
const allSources = '@all'
const projectDatabase = '@project'
const source = ref(allSources)
const sourceOf = (row: ApiEndpoint) => row.source ?? projectDatabase
const sourceItems = computed(() => {
  const count = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'model' : 'models'}`
  const external = [...new Set(rows.value.map(r => r.source).filter((s): s is string => !!s))].sort((a, b) => a.localeCompare(b))
  return [
    { value: allSources, label: 'All data sources', description: count(rows.value.length) },
    { value: projectDatabase, label: 'Project Database', description: count(rows.value.filter(r => !r.source).length), icon: 'database' },
    ...external.map(name => {
      const of = rows.value.filter(r => r.source === name)
      return { value: name, label: name, description: `${of[0]?.kind === 'Database' ? 'Database' : 'File'} · ${count(of.length)}`, icon: of[0]?.kind === 'Database' ? 'database-share' : 'file-spreadsheet' }
    })
  ]
})
// A data source that's gone (renamed or removed, then reloaded) shows them all again.
watch(sourceItems, items => { if (!items.some(i => i.value === source.value)) source.value = allSources })
/** The rows of the data source chosen. */
const inSource = computed(() => source.value === allSources ? rows.value : rows.value.filter(r => sourceOf(r) === source.value))
const shown = computed(() => {
  const text = search.value.trim().toLowerCase()
  return inSource.value.filter(r => !text || r.model.toLowerCase().includes(text) || (r.source ?? '').toLowerCase().includes(text))
})
const included = computed(() => inSource.value.filter(r => r.include).length)

const kinds: Record<ApiModelKind, { label: string; color: 'neutral' | 'primary' | 'info' }> = {
  Model: { label: 'Project Database', color: 'primary' },
  Dataset: { label: 'Dataset', color: 'neutral' },
  External: { label: 'External', color: 'info' },
  Database: { label: 'Database', color: 'info' }
}

const columns: TableColumn<ApiEndpoint>[] = [
  { key: 'model', label: 'Model' },
  { key: 'include', label: 'Include in API' },
  { key: 'operations', label: 'Operations' },
  { key: 'actions', label: '', align: 'end' }
]
</script>

<template>
  <div class="flex flex-col gap-4">
    <SectionActions v-if="canEdit" :status="ready ? (dirty.length ? `${dirty.length} unsaved ${dirty.length === 1 ? 'change' : 'changes'}` : 'Saved') : undefined">
      <SaveBuildGroup :project-id="projectId" :dirty="dirty.length > 0" :busy="saving" @save="save" @discard="discard" />
    </SectionActions>
    <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle><AlertAction><Button variant="ghost" size="icon-xs" aria-label="Dismiss" @click="error = ''"><Icon name="x" /></Button></AlertAction></Alert>
    <DraftNotice :draft="draft" what="the API's endpoints" @discard="discard" />

    <Alert variant="info"><Icon name="info-circle" /><AlertTitle>These settings limit service and user keys.</AlertTitle><AlertDescription>The app's own pages keep every model and operation, within each user's role. Keys are made in Api Keys.</AlertDescription></Alert>

    <Card><CardContent>
      <div class="flex flex-wrap items-start gap-4">
        <div class="min-w-64 flex-1">
          <label class="mb-1 flex items-center gap-2"><Switch :model-value="documentation" :disabled="!canEdit || savingDocs || loading"
            @update:model-value="setDocumentation" /><span>Publish documentation</span></label>
          <p class="text-sm text-muted-foreground">
            Anyone with its address can read what keys may do here (OpenAPI, as JSON or YAML). Members can read it either way.
            Saved with these settings: Development has it at once, other environments when they're promoted.
          </p>
          <div v-if="docsAddress" class="flex items-center gap-2 mt-2 min-w-0">
            <span class="text-sm text-muted-foreground shrink-0">{{ environmentName(session.environment) }}:</span>
            <code class="min-w-0 text-sm break-all">{{ docsAddress }}</code>
            <CopyButton variant="ghost" size="sm" :text="docsAddress" icon-only label="Copy the address" />
          </div>
        </div>
        <Button as-child variant="ghost"><RouterLink :to="docsTo"><Icon name="file-description" />Documentation</RouterLink></Button>
      </div>
    </CardContent></Card>

    <Card class="gap-0 py-0">
      <div class="flex flex-wrap items-center gap-2 p-4">
        <SelectMenu v-model="source" :items="sourceItems" aria-label="Data source" style="width: 16rem" />
        <InputGroup style="max-width: 22rem"><InputGroupAddon><Icon name="search" /></InputGroupAddon><InputGroupInput v-model="search" placeholder="Search models" /></InputGroup>
        <span class="text-sm text-muted-foreground">
          {{ included.toLocaleString() }} of {{ inSource.length.toLocaleString() }} {{ inSource.length === 1 ? 'model' : 'models' }} in the API
        </span>
      </div>
      <div class="overflow-x-auto border-t">
        <DataTable :rows="shown" :columns="columns" row-key="model" :loading="loading" flush
          :empty="search ? 'No models match.' : source !== allSources && rows.length ? 'This data source has no models yet.' : 'The project has no models yet. Add them in Models.'">
          <template #model-cell="{ row }">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="font-medium">{{ row.model }}</span>
              <Badge :variant="badgeVariant(kinds[row.kind].color)">{{ kinds[row.kind].label }}</Badge>
            </div>
            <div v-if="row.source" class="text-sm text-muted-foreground">From {{ row.source }}</div>
          </template>
          <template #include-cell="{ row }">
            <Switch v-model="row.include" :disabled="!canEdit" :aria-label="`Include ${row.model} in the API`" />
          </template>
          <template #operations-cell="{ row }">
            <div v-if="row.include" class="flex flex-wrap gap-4">
              <template v-for="op in operations" :key="op.key">
                <label v-if="!readOnly(row) || op.key === 'read'" class="flex items-center gap-2"><Checkbox v-model="row[op.key]" :disabled="!canEdit" /><span>{{ op.label }}</span></label>
                <Tooltip v-else><TooltipTrigger as-child>
                  <label class="flex items-center gap-2"><Checkbox :model-value="false" disabled /><span>{{ op.label }}</span></label>
                </TooltipTrigger><TooltipContent>{{ row.kind === 'Database' ? 'Its database is on a read-only connection, so it can only be read.' : 'A file can only be read.' }}</TooltipContent></Tooltip>
              </template>
              <label class="flex items-center gap-2" :title="row.read ? 'Find its records with POST …/search' : 'Searching needs Read'">
                <Checkbox :model-value="searches(row)" :disabled="!canEdit || !row.read" @update:model-value="row.search = $event === true" /><span>Search</span>
              </label>
            </div>
            <span v-else class="text-sm text-muted-foreground">Not offered to keys</span>
          </template>
          <template #actions-cell="{ row }">
            <Button v-if="canEdit && !isDefault(row)" variant="ghost" size="sm"
              :title="externalKind(row) ? 'Left out of the API, read only' : 'In the API, every operation'" @click="reset(row)"><Icon name="arrow-back-up" />Default</Button>
            <span v-else aria-hidden="true">&nbsp;</span>
          </template>
        </DataTable>
      </div>
    </Card>
  </div>
</template>
