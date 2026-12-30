<script setup lang="ts">
// A database data source's Tables tab: its tables and views, read live with the environment's connection string
// (its Vault secret): pick some, and Gears reads them into models (keys, foreign keys as
// relations, indexes, Title Case labels) and adds them to the Models draft, for review in Models
// before saving. Tables already read show their model. Nothing is written to the database.
// A document database's (MongoDB, LiteDB, Azure Cosmos DB) are its collections, read by sampling their documents:
// their nested objects become embedded models, added with them.
import { computed, ref, watch } from 'vue'
import { api, errorText, type DataSourceModel, type ModelDocument, type SchemaTable } from '../api'
import { changeDraft } from '../modelDraft'
import { connectsTo, isApiSource, isDocumentProvider, tablesWord as wordFor } from '../dataSources'
import { environmentName, session } from '../session'
import { Alert, AlertDescription, AlertTitle, Button, Checkbox, Icon, InputGroup, InputGroupAddon, InputGroupInput, Spinner } from '@ternarytech-io/gears-ui'

const props = defineProps<{ projectId: string; source: DataSourceModel; document: ModelDocument | null }>()
const emit = defineEmits<{ added: [source: string] }>()

const tables = ref<SchemaTable[]>([])
const loading = ref(false)
const error = ref('')
const chosen = ref<string[]>([])
const search = ref('')
const adding = ref(false)
const warnings = ref<string[]>([])
const added = ref<string[]>([])

/** A document database's collections, or a SQL database's tables, in words. */
const documents = computed(() => isDocumentProvider(props.source.database?.provider))
const tablesWord = computed(() => wordFor(props.source))
const isApi = computed(() => isApiSource(props.source))

const keyOf = (schema: string | null | undefined, name: string) => `${(schema ?? '').toLowerCase()}.${name.toLowerCase()}`
const shown = (t: { schema: string | null; name: string }) => t.schema ? `${t.schema}.${t.name}` : t.name
/** The data source's models, by the table or view each reads. */
const modelled = computed(() => new Map((props.document?.models ?? [])
  .filter(m => m.source === props.source.name && m.storedName)
  .map(m => [keyOf(m.schema, m.storedName!), m.name])))

let asked = 0
async function read() {
  if (!props.source.database) return
  const mine = ++asked
  chosen.value = []
  error.value = ''
  loading.value = true
  try {
    const found = await api.schemaTables(props.projectId, session.environment, props.source.database)
    if (mine === asked) tables.value = found
  } catch (e) {
    if (mine !== asked) return
    tables.value = []
    error.value = errorText(e, `Its ${tablesWord.value} couldn't be read.`)
  } finally {
    if (mine === asked) loading.value = false
  }
}
// Read as the tab opens, and again for another data source or environment.
watch([() => props.source.name, () => session.environment], () => {
  search.value = ''
  warnings.value = []
  added.value = []
  void read()
}, { immediate: true })

const visible = computed(() => {
  const term = search.value.trim().toLowerCase()
  return tables.value.filter(t => !term || shown(t).toLowerCase().includes(term) || (t.comment ?? '').toLowerCase().includes(term))
})
const pickable = computed(() => visible.value.filter(t => !modelled.value.has(keyOf(t.schema, t.name))))
function toggle(table: SchemaTable, on: boolean) {
  const key = keyOf(table.schema, table.name)
  chosen.value = on ? [...chosen.value.filter(k => k !== key), key] : chosen.value.filter(k => k !== key)
}
function all(on: boolean) {
  const keys = pickable.value.map(t => keyOf(t.schema, t.name))
  chosen.value = on ? [...new Set([...chosen.value, ...keys])] : chosen.value.filter(k => !keys.includes(k))
}
function describe(t: SchemaTable) {
  const parts = documents.value ? [`${t.columns} fields`, t.view ? 'view' : 'collection'] : [`${t.columns} columns`, t.view ? 'view' : tablesWord.value.slice(0, -1)]
  if (!t.keyed) parts.push('no key: read-only')
  return parts.join(' · ') + (t.comment ? ` — ${t.comment}` : '')
}

async function add() {
  const source = props.source
  if (!source.database || !chosen.value.length) return
  adding.value = true
  error.value = ''
  try {
    const picked = tables.value.filter(t => chosen.value.includes(keyOf(t.schema, t.name))).map(t => ({ schema: t.schema, name: t.name }))
    const document = props.document
    const taken = [...(document?.models ?? []).map(m => m.name), ...(document?.datasets ?? []).map(d => d.name)]
    const existing = (document?.models ?? []).filter(m => m.source === source.name && m.storedName)
      .map(m => ({ schema: m.schema ?? null, table: m.storedName!, model: m.name }))
    const result = await api.schemaModels(props.projectId, session.environment, source.database, picked, taken, existing)
    await changeDraft(props.projectId, draft => {
      for (const model of result.models) draft.models.push({ ...model, source: source.name, originalName: null })
    })
    warnings.value = result.warnings
    // Embedded models come with the collections that embed them.
    added.value = result.models.filter(m => !m.embedded).map(m => m.name)
    chosen.value = []
    emit('added', source.name)
  } catch (e) {
    error.value = errorText(e, 'The tables couldn\'t be read into models.')
  } finally {
    adding.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <p class="text-sm text-muted-foreground">
      Read live from {{ environmentName(session.environment) }}'s {{ connectsTo(source) }}{{ isApi ? '' : ' database' }}.
      <template v-if="documents">
        Each collection you pick becomes a model in the Models draft, read from a sample of its documents: its fields, its key (_id),
        its indexes, and its nested objects as embedded models, for you to review before saving.
      </template>
      <template v-else-if="tablesWord === 'sheets'">Each sheet you pick becomes a model in the Models draft, with a property for each column of its header row, for you to review before saving.</template>
      <template v-else>Each table or view you pick becomes a model in the Models draft, with its keys, foreign keys and indexes, for you to review before saving.</template>
    </p>

    <!-- Stays in view over a long list: what's picked is read from here. -->
    <div class="sticky top-0 z-10 -mx-6 flex flex-wrap items-center gap-2 bg-card px-6 py-2">
      <InputGroup class="h-8 min-w-48 flex-1"><InputGroupAddon><Icon name="search" /></InputGroupAddon><InputGroupInput v-model="search" :placeholder="`Search ${tablesWord}…`" :aria-label="`Search ${tablesWord}`" /></InputGroup>
      <Button variant="ghost" size="sm" :disabled="!pickable.length" @click="all(true)">All</Button>
      <Button variant="ghost" size="sm" :disabled="!chosen.length" @click="all(false)">None</Button>
      <Button variant="ghost" size="icon-sm" :disabled="loading" :aria-label="`Read the ${tablesWord} again`" :title="`Read the ${tablesWord} again`" @click="read"><Icon name="refresh" /></Button>
      <Button as-child variant="outline" size="sm"><RouterLink :to="{ path: `/projects/${projectId}/model`, query: { source: source.name } }"><Icon name="triangle-square-circle" />Open Models</RouterLink></Button>
      <Button size="sm" :disabled="!chosen.length || adding" @click="add"><Spinner v-if="adding" /><Icon v-else name="table-import" />{{ chosen.length ? `Read ${chosen.length} into models` : 'Read into models' }}</Button>
    </div>

    <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
    <template v-if="added.length">
      <Alert variant="success"><Icon name="circle-check" /><AlertTitle>{{ `Added ${added.join(', ')} to the Models draft.` }}</AlertTitle><AlertDescription>Review them in Models, then save to add them to the project.</AlertDescription></Alert>
      <Alert variant="warning" v-if="warnings.length"><Icon name="alert-triangle" /><AlertTitle>{{ documents ? 'Some fields need a look.' : 'Some columns and keys need a look.' }}</AlertTitle><AlertDescription>
        <ul class="text-sm ps-4">
          <li v-for="w in warnings" :key="w">{{ w }}</li>
        </ul>
      </AlertDescription></Alert>
    </template>
    <div v-if="loading" class="flex items-center gap-2 text-muted-foreground text-sm"><Spinner /> Reading the {{ tablesWord }}…</div>
    <template v-else-if="tables.length">
      <div class="flex flex-col gap-1">
        <template v-for="table in visible" :key="keyOf(table.schema, table.name)">
          <div v-if="modelled.has(keyOf(table.schema, table.name))" class="flex items-center gap-2 text-sm">
            <Icon name="circle-check" class="text-success size-4" />
            <span class="font-mono">{{ shown(table) }}</span>
            <span class="text-muted-foreground">is <RouterLink class="link" :to="{ path: `/projects/${projectId}/model`, query: { source: source.name, model: modelled.get(keyOf(table.schema, table.name)) } }">{{ modelled.get(keyOf(table.schema, table.name)) }}</RouterLink></span>
          </div>
          <label v-else class="flex items-start gap-2"><Checkbox class="mt-0.5" :model-value="chosen.includes(keyOf(table.schema, table.name))"
            @update:model-value="on => toggle(table, on === true)" /><span>{{ shown(table) }}<span class="block text-sm text-muted-foreground">{{ describe(table) }}</span></span></label>
        </template>
      </div>
      <p v-if="!visible.length" class="text-sm text-muted-foreground">No {{ tablesWord }} match.</p>
    </template>
    <p v-else-if="!error" class="text-sm text-muted-foreground">{{ tablesWord === 'sheets' ? 'It has no sheets with a header row.' : `The database has no ${documents ? 'collections' : 'tables or views'} this login can see.` }}</p>
  </div>
</template>
