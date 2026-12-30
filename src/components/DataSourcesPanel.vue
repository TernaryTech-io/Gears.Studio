<script setup lang="ts">
// External Data Sources: the project's data sources from outside its database, listed in the
// section's panel as Models and Datasets list theirs. The one chosen (`?source=`) shows its
// properties in tabs (`?tab=`): a file's own file in the environment selected in the top bar
// (`DataSourceFileInfo`) and its data (`DataSourceData`, the builder's own load of it into memory);
// a database's connection (`DataSourceConnection`) and its tables, read into models in the Models
// draft (`DataSourceTables`). The wizard (`?new=1`, a page of its own) makes one: its
// kind, the kind's options (for a CSV, the Csv library's CsvOptions; for a workbook, its header
// row), then its name, description and file, previewed by the server as the app will read it.
// Finishing adds the data source and its models (one text property per column: a CSV file's one
// model, or a model for each sheet chosen) to the Models draft, uploads the file to the
// environment (it waits there until the data source is saved), and opens the Model Builder on it.
// A database (Database Data Sources) is connected live instead: the wizard takes its provider,
// the environment's connection string (tested from Gears' server, then kept in its Vault) and
// whether it's read-only, and opens its tables after.
// A connector's database kind (`ConnectorDatabaseForm`) connects instead from its settings and
// a Vault credential: the environment's settings are kept in the Vault secret, and the server
// resolves the connection from them (Connectors-Plan.md, C4). An API Data Source (Google Sheets,
// Excel, Supabase) is always one of these, connected live like a database: its tables (a
// spreadsheet's sheets) are picked on its Tables tab. Its connector has to be in the project.
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Alert, AlertAction, AlertDescription, AlertTitle, Badge, Button, Card, CardContent, Checkbox, ChoiceGroup, DataTable, FileUpload, FormField, Icon, Input, InputGroup, InputGroupAddon, InputGroupInput, InputTags, LabeledSeparator, PanelList, SectionLayout, SelectMenu, Spinner, Switch, Textarea, type PanelListItem, type SelectOption, useToast } from '@ternarytech-io/gears-ui'
import Steps from './Steps.vue'
import {
  api, errorText,
  type ConnectionTest, type CsvPreview, type CsvSettings, type DatabaseKind, type DatabaseProvider, type DataSourceFile, type DataSourceKind, type DataSourceLoad,
  type DataSourceModel, type ModelDocument, type RecordModel, type VaultSecret, type XlsxPreview, type XlsxSettings
} from '../api'
import ConnectionStringField from './ConnectionStringField.vue'
import ConnectorDatabaseForm from './ConnectorDatabaseForm.vue'
import DataSourceConnection from './DataSourceConnection.vue'
import DataSourceData from './DataSourceData.vue'
import DataSourceFileInfo from './DataSourceFileInfo.vue'
import DataSourceTables from './DataSourceTables.vue'
import { toIdentifier } from '../casing'
import {
  accessItems, addToProjectDatabase, apiKinds, connectsTo, databaseMissing,
  defaultCsvSettings, defaultSecret, defaultXlsxSettings, draftModel, isSecretName, previewBytes, providerLabels, secretDescription, settingsDescription, sourceIcon, sourceInterface, sourceLabel,
  tablesWord, textProperty, uniqueName
} from '../dataSources'
import { changeDraft, currentDocument, draftVersion } from '../modelDraft'
import { useModelSave } from '../modelSave'
import { environmentName, session } from '../session'
import type { StepItem } from '../steps'
import type { TabItem } from '../tabs'
import EmptyState from './EmptyState.vue'
import NumberInput from './NumberInput.vue'
import TabBar from './TabBar.vue'

const props = defineProps<{ projectId: string; canEdit: boolean }>()
const route = useRoute()
const router = useRouter()
const toast = useToast()

// ---- The list: the Models draft (or the saved model), and the selected environment's files ----
const saved = ref<ModelDocument | null>(null)
const current = ref<ModelDocument | null>(null)
const files = ref<DataSourceFile[]>([])
const loads = ref<DataSourceLoad[]>([])
/** The environment's Vault secrets (names only), for the databases' connection strings. */
const secrets = ref<VaultSecret[]>([])
const vaultMessage = ref<string | null>(null)
const error = ref('')
const uploading = ref<string | null>(null)
/** Read once, or tried: what's missing can be said. */
const listed = ref(false)

async function load() {
  error.value = ''
  try {
    const documents = await currentDocument(props.projectId)
    saved.value = documents.saved
    current.value = documents.current
    files.value = await api.dataSourceFiles(props.projectId, session.environment)
    loads.value = props.canEdit ? await api.dataSourceLoads(props.projectId, session.environment) : []
    await loadSecrets()
  } catch (e) {
    error.value = errorText(e, 'The data sources could not be loaded.')
  } finally {
    listed.value = true
  }
}
onMounted(load)
// Saved or discarded from the footer bar, or changed in another tab.
const { state: modelSave } = useModelSave(props.projectId)
watch([() => session.environment, () => draftVersion(props.projectId), () => modelSave.saved], load)
async function loadSecrets() {
  if (!current.value?.dataSources.some(s => s.kind === 'Database')) return
  const vault = await api.vault(props.projectId, session.environment)
  secrets.value = vault.secrets
  vaultMessage.value = vault.available ? null : vault.message
  if (current.value.dataSources.some(s => s.database?.connector)) await loadDatabaseKinds()
}
/** The connectors' database kinds the environment knows (none when its Worker hasn't described them). */
const databaseKinds = ref<DatabaseKind[]>([])
/** Read once, or tried: a kind that's missing can be said to be. */
const kindsRead = ref(false)
async function loadDatabaseKinds() {
  try {
    const known = await api.connectors(props.projectId, session.environment)
    databaseKinds.value = known.connectors.flatMap(c => c.databases ?? [])
  } catch {
    databaseKinds.value = []
  } finally {
    kindsRead.value = true
  }
}
function databaseKind(key: string | null | undefined) {
  return key ? databaseKinds.value.find(k => k.kind.toLowerCase() === key.toLowerCase()) ?? null : null
}
/** A database's connection string in the environment's Vault: whether it has a value. */
function secretOf(source: DataSourceModel) {
  return source.database ? secrets.value.find(s => s.name.toLowerCase() === source.database!.secret.toLowerCase()) : undefined
}

interface Row { source: DataSourceModel; models: RecordModel[]; saved: boolean; file: DataSourceFile | undefined; loads: DataSourceLoad[] }
const rows = computed<Row[]>(() => (current.value?.dataSources ?? []).map(source => ({
  source,
  models: current.value?.models.filter(m => m.source === source.name) ?? [],
  saved: !!saved.value?.dataSources.some(s => s.name === (source.originalName ?? source.name)),
  file: files.value.find(f => f.source === source.name),
  loads: loads.value.filter(l => l.source === source.name)
})))

// ---- The list, in the panel, and the one chosen: `?source=`, else the first ----
const search = ref('')
const shortLabel = (source: DataSourceModel) => source.kind === 'Database' && source.database
  ? connectsTo(source) : source.kind.toUpperCase()
const items = computed<PanelListItem<string>[]>(() => rows.value
  .filter(r => r.source.name.toLowerCase().includes(search.value.trim().toLowerCase()))
  .map(r => ({ value: r.source.name, label: r.source.name, icon: sourceIcon(r.source), trailing: shortLabel(r.source), title: r.source.description ?? undefined })))
const selected = computed(() => rows.value.find(r => r.source.name === route.query.source) ?? rows.value[0] ?? null)
function select(source: string) {
  router.replace({ query: { ...route.query, source } })
}

// Its tabs (`?tab=`): a file's data and a database's tables are for builders, who load and read them.
const tabs = computed<TabItem[]>(() => {
  const row = selected.value
  if (!row) return []
  if (row.source.kind === 'Database') return [
    { label: 'Connection', value: 'connection' },
    ...(props.canEdit ? [{ label: { sheets: 'Sheets', collections: 'Collections', tables: 'Tables' }[tablesWord(row.source)], value: 'tables', badge: row.models.filter(m => !m.embedded).length || undefined }] : [])
  ]
  return [{ label: 'File', value: 'file' }, ...(props.canEdit ? [{ label: 'Data', value: 'data' }] : [])]
})
const tab = computed({
  get: () => tabs.value.find(t => t.value === route.query.tab)?.value ?? tabs.value[0]?.value,
  set: value => { router.replace({ query: { ...route.query, source: selected.value?.source.name, tab: value } }) }
})
function loaded(load: DataSourceLoad[]) {
  const source = selected.value?.source.name
  loads.value = [...loads.value.filter(l => l.source !== source), ...load]
}

const csvAccept = '.csv,.tsv,.txt,text/csv,text/plain'
const xlsxAccept = '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const picker = ref<HTMLInputElement>()
const pickerAccept = ref(csvAccept)
let pickingFor: string | null = null
function pickFile(source: DataSourceModel) {
  pickingFor = source.name
  pickerAccept.value = source.kind === 'Xlsx' ? xlsxAccept : csvAccept
  // The accept list is bound before the dialog opens.
  setTimeout(() => picker.value?.click())
}
async function upload(event: Event) {
  const input = event.target as HTMLInputElement
  const chosen = input.files?.[0]
  input.value = ''
  if (!chosen || !pickingFor) return
  await uploadFile(pickingFor, chosen)
}
async function uploadFile(source: string, chosen: File) {
  uploading.value = source
  try {
    const result = await api.uploadDataSourceFile(props.projectId, session.environment, source, chosen)
    toast.add({ title: `${result.file.fileName} is uploaded.`, description: `It's in ${environmentName(session.environment)}'s file store.`, color: 'success', icon: 'check' })
    files.value = await api.dataSourceFiles(props.projectId, session.environment)
    if (props.canEdit) loads.value = await api.dataSourceLoads(props.projectId, session.environment)
  } catch (e) {
    error.value = errorText(e, `${chosen.name} couldn't be uploaded.`)
  } finally {
    uploading.value = null
  }
}

async function remove(row: Row) {
  const kept = row.source.kind === 'Database'
    ? `${tablesWord(row.source) === 'sheets' ? 'the spreadsheet' : 'the database'} isn't touched, and its connection ${row.source.database?.connector ? 'settings stay' : 'string stays'} in each environment's Vault (${row.source.database?.secret}).`
    : 'files stay in each environment\'s database.'
  if (!confirm(`Remove ${row.source.name} and its models from the draft? Saving removes them from the project; ${kept}`)) return
  await changeDraft(props.projectId, document => {
    document.dataSources = document.dataSources.filter(s => s.name !== row.source.name)
    document.models = document.models.filter(m => m.source !== row.source.name)
  })
  router.replace({ query: { ...route.query, source: undefined, tab: undefined } })
  await load()
}
// ---- The wizard ----
const creating = computed(() => route.query.new !== undefined)
type Family = 'File' | 'Database' | 'Api'
const family = ref<Family>('File')
/** Connected live (a database or an API), rather than a file uploaded. */
const isLive = computed(() => family.value !== 'File')
const steps = computed<StepItem[]>(() => isLive.value
  ? [
      { title: 'Kind', description: 'Where the data comes from' },
      { title: 'Connection', description: 'How Gears reaches it' },
      { title: 'Details', description: 'Name, description and Vault secret' }
    ]
  : [
      { title: 'Kind', description: 'Where the data comes from' },
      { title: 'Options', description: 'How to read it' },
      { title: 'Details', description: 'Name, description and file' }
    ])
const step = ref(0)
const kind = ref<DataSourceKind>('Csv')
const csv = ref<CsvSettings>(defaultCsvSettings())
const xlsx = ref<XlsxSettings>(defaultXlsxSettings())
const name = ref('')
const description = ref('')
const file = ref<File | null>(null)
const text = ref('')
const truncated = ref(false)
const readError = ref('')
const preview = ref<CsvPreview | null>(null)
const finishing = ref(false)
// A database's connection: a connection string, or a connector's database kind (`through`) with its settings and credential.
const provider = ref<DatabaseProvider>('MsSql')
const through = ref('')
/** The API picked: a connector's kind that gives Gears its tables. */
const apiPicked = ref(apiKinds[0]!.kind)
const throughKind = computed(() => databaseKind(family.value === 'Api' ? apiPicked.value : through.value))
/** What the wizard connects to, by name, and the provider it's read with. */
const target = computed(() => family.value === 'Api'
  ? throughKind.value?.name ?? apiKinds.find(k => k.kind === apiPicked.value)?.name ?? apiPicked.value : providerLabels[provider.value])
const isSpreadsheet = computed(() => family.value === 'Api' && !!apiKinds.find(k => k.kind === apiPicked.value)?.sheets)
const throughSettings = ref<Record<string, unknown>>({})
const throughCredential = ref('')
/** The connectors' database kinds for the provider picked. */
const providerKinds = computed(() => databaseKinds.value.filter(k => !k.api && k.provider === provider.value))
const throughItems = computed<SelectOption<string>[]>(() => [
  { value: '', label: 'A connection string', description: 'Each environment\'s connection string, kept in its Vault.' },
  ...providerKinds.value.map(k => ({ value: k.kind, label: k.name, description: k.description ?? `From the ${k.connector} connector.` }))
])
// Another database's connection string means nothing to this one.
watch(provider, () => {
  if (!providerKinds.value.some(k => k.kind === through.value)) through.value = ''
  connectionString.value = ''
  tested.value = null
})
watch([through, apiPicked, () => family.value === 'Api'], () => { throughSettings.value = {}; throughCredential.value = ''; tested.value = null })
const connectionString = ref('')
const readOnly = ref(true)
const tested = ref<ConnectionTest | null>(null)
const secret = ref('')
const secretEdited = ref(false)
watch([name, () => family.value === 'Api'], ([value, isApi]) => { if (!secretEdited.value) secret.value = defaultSecret(value.trim(), isApi) })
const secretError = computed(() => secret.value.trim() && !isSecretName(secret.value.trim())
  ? 'Start with a letter; use letters, digits, dots, dashes, underscores and colons.' : '')
/** The Vault secret the connection string goes in, when it's there already: its value is replaced. */
const secretTaken = computed(() => secrets.value.find(s => s.name.toLowerCase() === secret.value.trim().toLowerCase()))

function start() {
  router.push({ query: { ...route.query, new: '1' } })
}
function cancel() {
  router.replace({ query: { ...route.query, new: undefined } })
}
// Declared before the watch below, which runs at once when the page opens on the wizard.
/** The models (a CSV's one, by the source's name; a workbook's, by sheet) to add to the Project Database too. */
const copied = ref<string[]>([])
const copiedOne = computed({ get: () => copied.value.includes(''), set: on => { copied.value = on ? [''] : [] } })
function toggleCopy(sheet: string, on: boolean) {
  copied.value = on ? [...copied.value.filter(n => n !== sheet), sheet] : copied.value.filter(n => n !== sheet)
}
watch(creating, open => {
  if (!open) return
  step.value = 0
  family.value = 'File'
  kind.value = 'Csv'
  csv.value = defaultCsvSettings()
  xlsx.value = defaultXlsxSettings()
  name.value = ''
  description.value = ''
  copied.value = []
  file.value = null
  provider.value = 'MsSql'
  through.value = ''
  apiPicked.value = apiKinds[0]!.kind
  throughSettings.value = {}
  throughCredential.value = ''
  connectionString.value = ''
  readOnly.value = true
  tested.value = null
  secret.value = ''
  secretEdited.value = false
  // The wizard warns when the Vault already has the secret it would write.
  api.vault(props.projectId, session.environment).then(v => { secrets.value = v.secrets; vaultMessage.value = v.available ? null : v.message }).catch(() => { /* the save says why */ })
  void loadDatabaseKinds()
}, { immediate: true })

/** The APIs: the ones Gears has connectors for, then any other the project's connectors give. */
const apiItems = computed<SelectOption<string>[]>(() => [
  ...apiKinds.map(k => ({ value: k.kind, label: k.name, icon: k.icon, description: k.description })),
  ...databaseKinds.value.filter(k => k.api && !apiKinds.some(a => a.kind.toLowerCase() === k.kind.toLowerCase()))
    .map(k => ({ value: k.kind, label: k.name, icon: 'api', description: k.description ?? `From the ${k.connector} connector.` }))
])
/** The connector the API picked needs, when the environment doesn't have it. */
const apiLacks = computed(() => family.value === 'Api' && kindsRead.value && !throughKind.value ? apiKinds.find(k => k.kind === apiPicked.value) ?? null : null)

const familyItems: SelectOption<Family>[] = [
  { value: 'File', label: 'File Based', description: 'A file you upload, such as a CSV or a spreadsheet, read as data.' },
  { value: 'Database', label: 'External Database', description: 'A live connection to another database, such as a CRM\'s: read-only, or read and written.' },
  { value: 'Api', label: 'API Data Source', description: 'A live connection to Google Sheets, Excel or Supabase: read-only, or read and written.' }
]
const kindItems: SelectOption<DataSourceKind>[] = [
  { value: 'Csv', label: 'CSV', description: 'Comma-separated (or tab, semicolon, …) text, one row per record.' },
  { value: 'Xlsx', label: 'XLSX', description: 'An Excel workbook: each sheet you choose is a model, one row per record.' }
]

const providerItems: SelectOption<DatabaseProvider>[] = [
  { value: 'MsSql', label: 'SQL Server', description: 'Microsoft SQL Server and Azure SQL.' },
  { value: 'PgSql', label: 'PostgreSQL', description: 'PostgreSQL, and databases that speak it.' },
  { value: 'MySql', label: 'MySQL', description: 'MySQL and MariaDB.' },
  { value: 'Sqlite', label: 'SQLite', description: 'A SQLite file Gears\' server can open.' },
  { value: 'DuckDb', label: 'DuckDB', description: 'A DuckDB file Gears\' server can open, read while no other application is writing it.' },
  { value: 'Snowflake', label: 'Snowflake', description: 'A Snowflake database: its tables and views, through a warehouse.' },
  { value: 'MongoDb', label: 'MongoDB', description: 'A MongoDB database: its collections, read by sampling their documents.' },
  { value: 'LiteDb', label: 'LiteDB', description: 'A LiteDB file Gears\' server can open, shared with the application that uses it.' },
  { value: 'Cosmos', label: 'Azure Cosmos DB', description: 'A Cosmos DB for NoSQL database: its containers, read by sampling their documents.' }
]
const access = computed<'read' | 'write'>({ get: () => readOnly.value ? 'read' : 'write', set: v => { readOnly.value = v === 'read' } })

// ---- CSV options ----
const separatorItems: SelectOption<string>[] = [
  { value: '', label: 'Detect from the header row' },
  { value: ',', label: 'Comma ( , )' },
  { value: ';', label: 'Semicolon ( ; )' },
  { value: '\t', label: 'Tab' },
  { value: '|', label: 'Pipe ( | )' },
  { value: 'other', label: 'Another character…' }
]
const separatorChoice = ref('')
const otherSeparator = ref('')
watch([separatorChoice, otherSeparator], ([choice, other]) => { csv.value.separator = choice === 'other' ? other.slice(0, 1) : choice })
const headerItems: SelectOption<CsvSettings['headerMode']>[] = [
  { value: 'HeaderPresent', label: 'The first row is the header', description: 'Columns are named by their headers.' },
  { value: 'HeaderAbsent', label: 'No header row', description: 'Columns are named Header0, Header1, … by position.' }
]
const newLineItems: SelectOption<CsvSettings['newLine']>[] = [
  { value: '', label: 'The server\'s default' },
  { value: '\r\n', label: 'Windows (CR LF)' },
  { value: '\n', label: 'Unix (LF)' }
]
function addAlias() { csv.value.aliases.push([]) }
function removeAlias(i: number) { csv.value.aliases.splice(i, 1) }

// ---- Details and the file: read by the server, as the app will ----
watch(kind, () => { file.value = null })
watch(file, async chosen => {
  text.value = ''
  readError.value = ''
  preview.value = null
  workbook.value = null
  if (!chosen) return
  if (kind.value === 'Xlsx') {
    if (!name.value.trim()) name.value = chosen.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ')
    return
  }
  try {
    truncated.value = chosen.size > previewBytes
    text.value = await chosen.slice(0, previewBytes).text()
    if (!name.value.trim()) name.value = chosen.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ')
  } catch {
    readError.value = `${chosen.name} couldn't be read.`
  }
})
let previewTimer: ReturnType<typeof setTimeout> | undefined
watch([text, csv], () => {
  clearTimeout(previewTimer)
  if (!text.value) return
  previewTimer = setTimeout(async () => {
    try {
      preview.value = await api.previewCsv(props.projectId, text.value, truncated.value, csv.value)
    } catch (e) {
      readError.value = errorText(e, 'The file couldn\'t be read.')
    }
  }, 250)
}, { deep: true })
const previewColumns = computed(() => (preview.value?.columns ?? []).map((c, i) => ({ key: String(i), label: c })))
const previewRows = computed(() => (preview.value?.rows ?? []).map((r, i) => ({ id: i, ...Object.fromEntries(r.map((v, j) => [String(j), v])) })))

// ---- A workbook: its sheets, read by the server; each one chosen becomes a model ----
const workbook = ref<XlsxPreview | null>(null)
const chosenSheets = ref<string[]>([])
const shownSheet = ref('')
watch([file, () => xlsx.value.headerRow], async () => {
  clearTimeout(previewTimer)
  if (kind.value !== 'Xlsx' || !file.value) return
  const chosen = file.value
  previewTimer = setTimeout(async () => {
    readError.value = ''
    try {
      const read = await api.previewXlsx(props.projectId, chosen, xlsx.value)
      if (file.value !== chosen) return
      const first = !workbook.value
      workbook.value = read
      const named = read.sheets.filter(s => s.columns.length).map(s => s.name)
      chosenSheets.value = first ? named : chosenSheets.value.filter(n => named.includes(n))
      if (!named.includes(shownSheet.value)) shownSheet.value = named[0] ?? ''
    } catch (e) {
      readError.value = errorText(e, 'The workbook couldn\'t be read.')
    }
  }, 250)
})
const sheetTabs = computed<TabItem[]>(() => (workbook.value?.sheets ?? []).filter(s => s.columns.length)
  .map(s => ({ value: s.name, label: s.name, badge: s.rowCount.toLocaleString() })))
const shown = computed(() => workbook.value?.sheets.find(s => s.name === shownSheet.value))
const shownColumns = computed(() => (shown.value?.columns ?? []).map((c, i) => ({ key: String(i), label: c })))
const shownRows = computed(() => (shown.value?.rows ?? []).map((r, i) => ({ id: i, ...Object.fromEntries(r.map((v, j) => [String(j), v])) })))
function toggleSheet(sheet: string, on: boolean) {
  chosenSheets.value = on ? [...chosenSheets.value.filter(n => n !== sheet), sheet] : chosenSheets.value.filter(n => n !== sheet)
}
const emptySheets = computed(() => (workbook.value?.sheets ?? []).filter(s => !s.columns.length).map(s => s.name))

const nameError = computed(() => {
  const value = name.value.trim()
  if (!value) return ''
  if (!/^[\p{L}]/u.test(value)) return 'Start the name with a letter.'
  if (current.value?.dataSources.some(s => s.name.toLowerCase() === value.toLowerCase())) return 'The project already has a data source with that name.'
  return ''
})
/** The connection is filled in: a connection string, or the connector's settings and credential. */
const connectionReady = computed(() => family.value === 'Api' && !throughKind.value ? false : throughKind.value
  ? databaseMissing(throughKind.value, throughSettings.value, throughCredential.value).length === 0 : !!connectionString.value.trim())
const ready = computed(() => !!name.value.trim() && !nameError.value && (isLive.value
  ? connectionReady.value && !!secret.value.trim() && !secretError.value
  : kind.value === 'Xlsx'
  ? !!workbook.value && !workbook.value.error && chosenSheets.value.length > 0
  : !!preview.value?.columns.length && !preview.value.error))

async function finishDatabase() {
  finishing.value = true
  error.value = ''
  const source: DataSourceModel = {
    name: name.value.trim(), originalName: null, description: description.value.trim() || null, kind: 'Database',
    csv: null, fileName: null, columns: [],
    database: {
      provider: family.value === 'Api' ? throughKind.value!.provider : provider.value, readOnly: readOnly.value, secret: secret.value.trim(),
      ...(throughKind.value ? { connector: throughKind.value.kind, credential: throughCredential.value || null } : {})
    }
  }
  try {
    // The connection first: without the environment's Vault there's nothing to connect with.
    if (throughKind.value)
      await api.saveDatabaseLocation(props.projectId, session.environment, source.database!.secret, throughKind.value.kind, throughSettings.value,
        settingsDescription(source.name))
    else
      await api.setSecret(props.projectId, session.environment, source.database!.secret, secretDescription(source.name), connectionString.value.trim())
    await changeDraft(props.projectId, document => { document.dataSources.push(source) })
    toast.add({
      title: `${source.name} is in the Models draft.`, color: 'success', icon: sourceIcon(source),
      description: `Its connection ${throughKind.value ? 'settings are' : 'string is'} in ${environmentName(session.environment)}'s Vault. Save to add it to the project.`
    })
    await load()
    // Straight on to its tables.
    router.replace({ query: { ...route.query, new: undefined, source: source.name, tab: 'tables' } })
  } catch (e) {
    error.value = errorText(e, 'The data source couldn\'t be added.')
  } finally {
    finishing.value = false
  }
}

/** The Vault again, after a credential was added from the wizard. */
async function refreshSecrets() {
  try {
    const vault = await api.vault(props.projectId, session.environment)
    secrets.value = vault.secrets
  } catch { /* the list stays as it was */ }
}

async function finish() {
  if (ready.value && isLive.value) return finishDatabase()
  if (!ready.value || !file.value) return
  finishing.value = true
  error.value = ''
  const isWorkbook = kind.value === 'Xlsx'
  const source: DataSourceModel = {
    name: name.value.trim(), originalName: null, description: description.value.trim() || null, kind: kind.value,
    csv: isWorkbook ? null : JSON.parse(JSON.stringify(csv.value)), fileName: file.value.name, columns: isWorkbook ? [] : preview.value!.columns,
    ...(isWorkbook ? {
      xlsx: { ...xlsx.value },
      sheets: workbook.value!.sheets.filter(s => s.columns.length).map(s => ({ name: s.name, columns: s.columns }))
    } : {})
  }
  try {
    await changeDraft(props.projectId, document => {
      const taken = [...document.models.map(m => m.name), ...document.datasets.map(d => d.name)]
      document.dataSources.push(source)
      if (!isWorkbook) {
        const model = draftModel(source, uniqueName(toIdentifier(source.name) || 'Record', taken), textProperty)
        document.models.push(model)
        if (copied.value.includes('')) addToProjectDatabase(document, model)
        return
      }
      // A model per sheet chosen, in the workbook's order, named after its sheet.
      for (const sheet of source.sheets!.filter(s => chosenSheets.value.includes(s.name))) {
        const model = draftModel(source, uniqueName(toIdentifier(sheet.name) || 'Sheet', taken), textProperty, sheet)
        taken.push(model.name)
        document.models.push(model)
        if (copied.value.includes(sheet.name)) taken.push(addToProjectDatabase(document, model))
      }
    })
    // The file waits in the environment until the data source is saved there.
    await uploadFile(source.name, file.value)
    router.push({ path: `/projects/${props.projectId}/model`, query: { source: source.name } })
  } catch (e) {
    error.value = errorText(e, 'The data source couldn\'t be added.')
  } finally {
    finishing.value = false
  }
}
</script>

<template>
  <input ref="picker" type="file" :accept="pickerAccept" class="hidden" @change="upload">

  <SectionLayout v-if="!creating" title="Data Sources">
    <template #panel-header>
      <div class="flex flex-col gap-2 p-4 border-b">
        <Button size="sm" class="w-full" :disabled="!canEdit" @click="start"><Icon name="plus" />New data source</Button>
        <InputGroup v-if="rows.length" class="h-8"><InputGroupAddon><Icon name="search" /></InputGroupAddon><InputGroupInput v-model="search" placeholder="Search data sources…" aria-label="Search data sources" /></InputGroup>
      </div>
    </template>
    <template #panel>
      <p v-if="!listed" class="p-4 text-sm text-muted-foreground">Loading…</p>
      <p v-else-if="current && !rows.length" class="p-4 text-sm text-muted-foreground">No data sources yet. A data source brings in data from outside the project's database.</p>
      <p v-else-if="current && !items.length" class="p-4 text-sm text-muted-foreground">No data sources match.</p>
      <template v-else-if="current">
        <PanelList :model-value="selected?.source.name" :items="items" @update:model-value="name => name && select(name)" />
        <p class="px-4 pb-4 text-sm text-muted-foreground">Files and connections shown are {{ environmentName(session.environment) }}'s: each environment has its own.</p>
      </template>
    </template>

    <Alert variant="destructive" v-if="error" class="shrink-0"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle><AlertAction><Button variant="ghost" size="icon-xs" aria-label="Dismiss" @click="error = ''"><Icon name="x" /></Button></AlertAction></Alert>

    <section v-if="listed && current" class="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl bg-card text-card-foreground ring-1 ring-foreground/10">
      <EmptyState v-if="!selected" icon="plug-connected" title="No data sources yet" class="mx-auto flex-none"
        description="A data source brings in data from outside the project's database, such as a CSV file, another database or a Google spreadsheet. Its models are built in Models like any other.">
        <Button v-if="canEdit" @click="start"><Icon name="plus" />New data source</Button>
      </EmptyState>
      <template v-else>
        <div class="flex shrink-0 flex-wrap items-start justify-between gap-4 p-6 pb-4">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <h3 class="font-heading text-base font-medium">{{ selected.source.name }}</h3>
              <Badge variant="secondary">{{ sourceLabel(selected.source) }}</Badge>
              <Badge variant="info" v-if="selected.source.database?.readOnly"><Icon name="lock" />Read-only</Badge>
              <Badge variant="warning" v-if="!selected.saved">Not saved</Badge>
            </div>
            <p class="mt-1 text-sm text-muted-foreground">
              <template v-if="selected.source.description">{{ selected.source.description }}</template>
              <template v-else>Its {{ selected.source.kind === 'Csv' ? 'model implements' : 'models implement' }} <code>{{ sourceInterface(selected.source.name) }}</code>.</template>
            </p>
          </div>
          <div class="flex items-center gap-2">
            <!-- A database's is on its Tables tab. -->
            <Button v-if="selected.source.kind !== 'Database'" as-child variant="outline" size="sm"><RouterLink :to="{ path: `/projects/${projectId}/model`, query: { source: selected.source.name } }"><Icon name="triangle-square-circle" />{{ selected.source.kind === 'Csv' ? 'Open its model' : 'Open its models' }}</RouterLink></Button>
            <Button v-if="canEdit" variant="ghost" size="sm" class="text-destructive" @click="remove(selected)"><Icon name="trash" />Remove</Button>
          </div>
        </div>
        <div class="shrink-0 border-b px-6"><TabBar variant="line" v-model="tab" :items="tabs" /></div>
        <div class="min-h-0 flex-1 overflow-y-auto">
          <div :key="selected.source.name" class="p-6">
            <DataSourceFileInfo v-if="tab === 'file'" :source="selected.source" :file="selected.file" :uploading="uploading === selected.source.name" :can-edit="canEdit"
              @upload="pickFile(selected.source)" />
            <DataSourceData v-else-if="tab === 'data'" :project-id="projectId" :source="selected.source" :models="selected.models"
              :file="selected.file" :loads="selected.loads" :can-edit="canEdit" @changed="loaded" />
            <DataSourceConnection v-else-if="tab === 'connection'" :project-id="projectId" :source="selected.source" :secrets="secrets" :vault-message="vaultMessage"
              :kinds="databaseKinds" :can-edit="canEdit" @changed="load" @refresh="loadSecrets" />
            <EmptyState v-else-if="tab === 'tables' && !secretOf(selected.source)?.hasValue" icon="plug-connected-x" :title="`No connection in ${environmentName(session.environment)} yet`"
              description="Its tables are read from the database itself, so set the connection first.">
              <Button @click="tab = 'connection'"><Icon name="settings" />Go to Connection</Button>
            </EmptyState>
            <DataSourceTables v-else-if="tab === 'tables'" :project-id="projectId" :source="selected.source" :document="current" @added="load" />
          </div>
        </div>
      </template>
    </section>
  </SectionLayout>

  <template v-else>
    <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle><AlertAction><Button variant="ghost" size="icon-xs" aria-label="Dismiss" @click="error = ''"><Icon name="x" /></Button></AlertAction></Alert>
    <Card><CardContent>
      <Steps v-model="step" :items="steps" />
    </CardContent></Card>

    <Card><CardContent>
      <div v-if="step === 0" class="flex flex-col gap-6">
        <div>
          <h3 class="mb-1">Kind</h3>
          <p class="text-muted-foreground">Where the data comes from.</p>
        </div>
        <ChoiceGroup v-model="family" :items="familyItems" variant="cards" :columns="3" legend="Data source" />
        <ChoiceGroup v-if="family === 'File'" v-model="kind" :items="kindItems" variant="cards" legend="File type" />
        <template v-else-if="family === 'Database'">
          <ChoiceGroup v-model="provider" :items="providerItems" variant="cards" :columns="2" legend="Database" />
          <ChoiceGroup v-if="providerKinds.length" v-model="through" :items="throughItems" variant="cards" :columns="2" legend="How it connects" />
        </template>
        <template v-else>
          <ChoiceGroup v-model="apiPicked" :items="apiItems" variant="cards" :columns="3" legend="API" />
          <Alert variant="info" v-if="apiLacks"><Icon name="plug" /><AlertTitle>{{ `${apiLacks.name} needs the ${apiLacks.connector} connector.` }}</AlertTitle>
            <AlertDescription>
              This project doesn't have it yet. An administrator installs <code>{{ apiLacks.package }}</code> for this Gears, in Settings › Connectors;
              then add it to the project, in <RouterLink class="link" :to="{ path: `/projects/${projectId}/settings`, query: { tab: 'connectors' } }">Project Settings › Connectors</RouterLink>.
            </AlertDescription></Alert>
        </template>
        <div class="flex justify-between">
          <Button variant="ghost" @click="cancel">Cancel</Button>
          <Button :disabled="family === 'Api' && !throughKind" @click="step = 1">Next<Icon name="arrow-right" /></Button>
        </div>
      </div>

      <div v-else-if="step === 1 && isLive" class="flex flex-col gap-6">
        <div>
          <h3 class="mb-1">Connection</h3>
          <p class="text-muted-foreground">
            <template v-if="family === 'Api'">
              How Gears reaches {{ target }} from {{ environmentName(session.environment) }}. Each environment has its own connection, such as a
              copy to develop with; the others are set from this page when you switch to them.
            </template>
            <template v-else>
              How Gears reaches the {{ target }} database from {{ environmentName(session.environment) }}. Each environment has its own
              connection string; the others are set from this page when you switch to them. Gears never changes the database's tables.
            </template>
          </p>
        </div>
        <ConnectorDatabaseForm v-if="throughKind" v-model:settings="throughSettings" v-model:credential="throughCredential"
          :project-id="projectId" :kind="throughKind" :secrets="secrets" @tested="r => tested = r" @credential-added="refreshSecrets" />
        <ConnectionStringField v-else v-model="connectionString" :project-id="projectId" :provider="provider" @tested="r => tested = r" />
        <ChoiceGroup v-model="access" :items="accessItems" variant="cards" :columns="2" legend="Access" />
        <p v-if="isSpreadsheet && !readOnly" class="text-sm text-muted-foreground">
          The app adds, changes and deletes whole rows. Its columns, and what else is in the spreadsheet, stay as they are.
        </p>
        <p v-else-if="family === 'Database'" class="text-sm text-muted-foreground">
          For a read-only connection, a login that can only read is safest. Seeing the tables needs only a login that reads the database's catalog.
        </p>
        <div class="flex justify-between">
          <Button variant="outline" @click="step = 0"><Icon name="arrow-left" />Back</Button>
          <Button :disabled="!connectionReady" @click="step = 2">{{ tested ? 'Next' : 'Next without testing' }}<Icon name="arrow-right" /></Button>
        </div>
      </div>

      <div v-else-if="step === 1 && kind === 'Xlsx'" class="flex flex-col gap-6">
        <div>
          <h3 class="mb-1">Workbook options</h3>
          <p class="text-muted-foreground">How each sheet is read. The next step lists the workbook's sheets and previews them.</p>
        </div>
        <div class="grid grid-cols-12 gap-4">
          <div class="col-span-12 md:col-span-6">
            <FormField label="Header row" description="The row with the column names. Rows above it, such as a title, are skipped.">
              <NumberInput v-model="xlsx.headerRow" :min="1" style="width: 9rem" />
            </FormField>
          </div>
          <div class="col-span-12 md:col-span-6 text-sm text-muted-foreground">
            <p class="mb-2">A sheet with an Excel Table is read from the table: its own header row and columns, whatever the header row here.</p>
            <p>Columns are read by position from the first header, and empty rows are skipped. Cells keep their types: numbers, dates and yes/no values convert straight to the model's types.</p>
          </div>
        </div>
        <div class="flex justify-between">
          <Button variant="outline" @click="step = 0"><Icon name="arrow-left" />Back</Button>
          <Button :disabled="!(xlsx.headerRow >= 1)" @click="step = 2">Next<Icon name="arrow-right" /></Button>
        </div>
      </div>

      <div v-else-if="step === 1" class="flex flex-col gap-6">
        <div>
          <h3 class="mb-1">CSV options</h3>
          <p class="text-muted-foreground">How the file is read. The defaults suit most files; the next step previews the result.</p>
        </div>
        <ChoiceGroup v-model="csv.headerMode" :items="headerItems" variant="cards" legend="Header row" />
        <div class="grid grid-cols-12 gap-4">
          <div class="col-span-12 md:col-span-6">
            <FormField label="Separator" description="The character between values.">
              <SelectMenu v-model="separatorChoice" :items="separatorItems" />
            </FormField>
            <FormField v-if="separatorChoice === 'other'" label="Separator character" class="mt-2" v-slot="{ attrs }">
              <Input v-bind="attrs" v-model="otherSeparator" maxlength="1" style="width: 5rem" class="font-mono" />
            </FormField>
          </div>
          <div class="col-span-12 md:col-span-6">
            <FormField label="Rows to skip" description="Rows before the header row, such as a title.">
              <NumberInput v-model="csv.rowsToSkip" :min="0" />
            </FormField>
          </div>
        </div>

        <LabeledSeparator label="Values" align="start" />
        <div class="grid grid-cols-12 gap-4">
          <div class="col-span-12 md:col-span-6 flex flex-col gap-2">
            <label class="flex items-start gap-2"><Switch class="mt-0.5" v-model="csv.trimData" /><span>Trim values<span class="block text-sm text-muted-foreground">Remove spaces around each value.</span></span></label>
            <label class="flex items-start gap-2"><Switch class="mt-0.5" v-model="csv.allowEnclosedFieldValues" /><span>Allow quoted values<span class="block text-sm text-muted-foreground">Values can be enclosed in double quotes; otherwise quotes are plain characters.</span></span></label>
            <label class="flex items-start gap-2"><Switch class="mt-0.5" v-model="csv.allowSingleQuoteToEncloseFieldValues" :disabled="!csv.allowEnclosedFieldValues" /><span>Allow single quotes<span class="block text-sm text-muted-foreground">Values can also be enclosed in single quotes.</span></span></label>
            <label class="flex items-start gap-2"><Switch class="mt-0.5" v-model="csv.allowBackSlashToEscapeQuote" :disabled="!csv.allowEnclosedFieldValues" /><span>Allow \&quot; to escape a quote<span class="block text-sm text-muted-foreground">Besides "" (two quotes), the usual escape.</span></span></label>
          </div>
          <div class="col-span-12 md:col-span-6 flex flex-col gap-2">
            <label class="flex items-start gap-2"><Switch class="mt-0.5" v-model="csv.allowNewLineInEnclosedFieldValues" :disabled="!csv.allowEnclosedFieldValues" /><span>Allow new lines in quoted values<span class="block text-sm text-muted-foreground">A quoted value can span lines.</span></span></label>
            <FormField v-if="csv.allowNewLineInEnclosedFieldValues" label="New line" description="Written into values that span lines.">
              <SelectMenu v-model="csv.newLine" :items="newLineItems" />
            </FormField>
          </div>
        </div>

        <LabeledSeparator label="Columns" align="start" />
        <div class="grid grid-cols-12 gap-4">
          <div class="col-span-12 md:col-span-6 flex flex-col gap-2">
            <label class="flex items-start gap-2"><Switch class="mt-0.5" v-model="csv.autoRenameHeaders" /><span>Rename duplicate headers<span class="block text-sm text-muted-foreground">A second Name becomes Name2; an empty header becomes Empty. Off, a duplicate header is an error.</span></span></label>
            <label class="flex items-start gap-2"><Switch class="mt-0.5" v-model="csv.validateColumnCount" /><span>Check the column count<span class="block text-sm text-muted-foreground">Every row must have as many values as the header.</span></span></label>
            <label class="flex items-start gap-2"><Switch class="mt-0.5" v-model="csv.returnEmptyForMissingColumn" /><span>Empty for a missing column<span class="block text-sm text-muted-foreground">A row with fewer values reads the rest as empty, instead of an error.</span></span></label>
          </div>
          <div class="col-span-12 md:col-span-6">
            <div class="text-sm font-medium">Aliases</div>
            <p class="text-sm text-muted-foreground">Other names a column can have, so files from different sources map the same, such as Qty and Quantity.</p>
            <div v-for="(_, i) in csv.aliases" :key="i" class="flex items-start gap-2 mb-2">
              <InputTags v-model="csv.aliases[i]" placeholder="Type a name, then Enter" class="flex-1" :aria-label="`Alias group ${i + 1}`" />
              <Button variant="ghost" size="icon" :aria-label="`Remove alias group ${i + 1}`" @click="removeAlias(i)"><Icon name="x" /></Button>
            </div>
            <Button variant="outline" size="sm" @click="addAlias"><Icon name="plus" />Add aliases</Button>
          </div>
        </div>
        <p class="text-sm text-muted-foreground">Empty rows, and rows starting with #, are always skipped.</p>

        <div class="flex justify-between">
          <Button variant="outline" @click="step = 0"><Icon name="arrow-left" />Back</Button>
          <Button :disabled="separatorChoice === 'other' && !otherSeparator" @click="step = 2">Next<Icon name="arrow-right" /></Button>
        </div>
      </div>

      <div v-else-if="isLive" class="flex flex-col gap-6">
        <div>
          <h3 class="mb-1">Details</h3>
          <p class="text-muted-foreground">
            {{ isSpreadsheet ? 'The sheets you pick next become models in Models.' : 'The tables and views you pick next become models in Models, read from the database itself.' }}
            {{ readOnly ? 'Read-only' : 'Read and write' }}, on {{ target }}.
          </p>
        </div>
        <div class="grid grid-cols-12 gap-4">
          <div class="col-span-12 md:col-span-6">
            <FormField label="Name" required :error="nameError"
              :description="name.trim() && !nameError ? `Its models implement ${sourceInterface(name)}.` : 'Also names the record interface of its models.'" v-slot="{ attrs }">
              <Input v-bind="attrs" v-model="name" required maxlength="60" :placeholder="family === 'Api' ? 'Sales Leads' : 'CRM Database'" />
            </FormField>
          </div>
          <div class="col-span-12 md:col-span-6">
            <FormField label="Description" v-slot="{ attrs }">
              <Textarea v-bind="attrs" v-model="description" :rows="2" placeholder="What the data is, and where it comes from" />
            </FormField>
          </div>
          <div class="col-span-12 md:col-span-6">
            <FormField label="Vault secret" required :error="secretError"
              :description="`Holds each environment's connection ${throughKind ? 'settings' : 'string'}. Every environment uses this name, with its own value.`" v-slot="{ attrs }">
              <Input v-bind="attrs" v-model="secret" class="font-mono" maxlength="100" :placeholder="defaultSecret(family === 'Api' ? 'Sales Leads' : 'CRM Database', family === 'Api')"
                @update:model-value="secretEdited = true" />
            </FormField>
          </div>
          <div class="col-span-12 md:col-span-6 text-sm">
            <Alert variant="warning" v-if="vaultMessage"><Icon name="alert-triangle" /><AlertTitle>{{ `${environmentName(session.environment)}'s Vault can't be written yet.` }}</AlertTitle><AlertDescription>{{ vaultMessage }}</AlertDescription></Alert>
            <Alert variant="warning" v-else-if="secretTaken"><Icon name="alert-triangle" /><AlertTitle>{{ `${environmentName(session.environment)}'s Vault already has ${secretTaken.name}.` }}</AlertTitle><AlertDescription>{{ `Its value is replaced with this connection ${throughKind ? 'settings' : 'string'}. Choose another name to keep it.` }}</AlertDescription></Alert>
          </div>
        </div>
        <div class="flex justify-between">
          <Button variant="outline" @click="step = 1"><Icon name="arrow-left" />Back</Button>
          <Button :disabled="!ready || !!vaultMessage" @click="finish"><Spinner v-if="finishing" /><Icon v-else name="check" />{{ family === 'Api' ? 'Add the data source' : 'Add the database' }}</Button>
        </div>
      </div>

      <div v-else class="flex flex-col gap-6">
        <div>
          <h3 class="mb-1">Details</h3>
          <p class="text-muted-foreground">The file is stored in {{ environmentName(session.environment) }}'s Project Database once the data source is saved; each environment uploads its own.</p>
        </div>
        <FileUpload v-if="kind === 'Xlsx'" v-model="file" :accept="xlsxAccept" label="Drop the workbook here or click to choose"
          description="An .xlsx file, read with the options from the last step." />
        <FileUpload v-else v-model="file" :accept="csvAccept" label="Drop the CSV file here or click to choose"
          description="It's read with the options from the last step." />
        <Alert variant="destructive" v-if="readError"><Icon name="alert-circle" /><AlertTitle>{{ readError }}</AlertTitle></Alert>
        <template v-if="kind === 'Xlsx' && workbook">
          <Alert variant="destructive" v-if="workbook.error"><Icon name="alert-circle" /><AlertTitle>The file can't be read as a workbook.</AlertTitle><AlertDescription>{{ workbook.error }}</AlertDescription></Alert>
          <Alert variant="warning" v-else-if="!sheetTabs.length"><Icon name="alert-circle" /><AlertTitle>No sheet has a header row.</AlertTitle><AlertDescription>Check the header row in the last step, or the workbook.</AlertDescription></Alert>
          <template v-else>
            <div>
              <div class="text-sm font-medium mb-1">Sheets</div>
              <p class="text-sm text-muted-foreground mb-2">Each sheet you choose becomes a model, named after it. You can add the others as models later in Models.</p>
              <div class="flex flex-col gap-1">
                <div v-for="sheet in workbook.sheets.filter(s => s.columns.length)" :key="sheet.name" class="flex items-start gap-4">
                  <label class="flex items-start gap-2"><Checkbox class="mt-0.5" :model-value="chosenSheets.includes(sheet.name)"
                    @update:model-value="on => toggleSheet(sheet.name, on === true)" /><span>{{ sheet.name }}<span class="block text-sm text-muted-foreground">{{ `${sheet.columns.length} columns, ${sheet.rowCount.toLocaleString()} rows${sheet.table ? ` · the Excel Table ${sheet.table}` : ''}` }}</span></span></label>
                  <label v-if="chosenSheets.includes(sheet.name)" class="ms-auto flex items-center gap-2"><Checkbox
                    :model-value="copied.includes(sheet.name)" @update:model-value="on => toggleCopy(sheet.name, on === true)" /><span>Also to the Project Database</span></label>
                </div>
              </div>
              <p class="text-sm text-muted-foreground mt-2">
                A model also added to the Project Database gets a copy there, with its own class and table: pipelines store its records in it.
              </p>
              <p v-if="emptySheets.length" class="text-sm text-muted-foreground mt-2">Not listed, with nothing on their header row: {{ emptySheets.join(', ') }}.</p>
            </div>
            <div>
              <TabBar variant="line" v-model="shownSheet" :items="sheetTabs" class="mb-2" />
              <div class="text-sm text-muted-foreground mb-2">The first rows of {{ shownSheet }}, as the app will read them:</div>
              <div class="overflow-x-auto border rounded-md">
                <DataTable :rows="shownRows" :columns="shownColumns" row-key="id" />
              </div>
            </div>
          </template>
        </template>
        <template v-else-if="preview">
          <Alert variant="destructive" v-if="preview.error"><Icon name="alert-circle" /><AlertTitle>The file can't be read with these options.</AlertTitle><AlertDescription>{{ preview.error }}</AlertDescription></Alert>
          <Alert variant="warning" v-else-if="!preview.columns.length"><Icon name="alert-circle" /><AlertTitle>No columns found.</AlertTitle><AlertDescription>Check the options: rows to skip, the separator and the header row.</AlertDescription></Alert>
          <div v-else>
            <div class="text-sm text-muted-foreground mb-2">
              {{ preview.columns.length }} columns. The first rows, as the app will read them:
            </div>
            <div class="overflow-x-auto border rounded-md">
              <DataTable :rows="previewRows" :columns="previewColumns" row-key="id" />
            </div>
            <label class="mt-4 flex items-start gap-2"><Switch class="mt-0.5" v-model="copiedOne" /><span>Also add its model to the Project Database<span class="block text-sm text-muted-foreground">A copy of the model in the Project Database, with its own class and table: pipelines store the file's records in it.</span></span></label>
          </div>
        </template>
        <div class="grid grid-cols-12 gap-4">
          <div class="col-span-12 md:col-span-6">
            <FormField label="Name" required :error="nameError"
              :description="name.trim() && !nameError ? `Its ${kind === 'Xlsx' ? 'models implement' : 'model implements'} ${sourceInterface(name)}.` : `Also names the record interface of its ${kind === 'Xlsx' ? 'models' : 'model'}.`" v-slot="{ attrs }">
              <Input v-bind="attrs" v-model="name" required maxlength="60" placeholder="Customer List" />
            </FormField>
          </div>
          <div class="col-span-12 md:col-span-6">
            <FormField label="Description" v-slot="{ attrs }">
              <Textarea v-bind="attrs" v-model="description" :rows="2" placeholder="What the data is, and where it comes from" />
            </FormField>
          </div>
        </div>
        <div class="flex justify-between">
          <Button variant="outline" @click="step = 1"><Icon name="arrow-left" />Back</Button>
          <Button
            :disabled="!ready" @click="finish"><Spinner v-if="finishing" /><Icon v-else name="check" />{{ kind === 'Xlsx' && chosenSheets.length > 1 ? 'Create and build the models' : 'Create and build the model' }}</Button>
        </div>
      </div>
    </CardContent></Card>
  </template>
</template>
