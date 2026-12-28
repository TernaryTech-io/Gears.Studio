<script setup lang="ts">
// External Data Sources: the project's data sources from outside its database, with each one's
// file in the environment selected in the top bar, and the wizard that makes one (`?new=1`): its
// kind, the kind's options (for a CSV, the Csv library's CsvOptions; for a workbook, its header
// row), then its name, description and file, previewed by the server as the app will read it.
// Finishing adds the data source and its models (one text property per column: a CSV file's one
// model, or a model for each sheet chosen) to the Models draft, uploads the file to the
// environment (it waits there until the data source is saved), and opens the Model Builder on it.
// "Data" on a row opens the builder's own load of the file into memory (`DataSourceLoadCard`).
// A database (Database Data Sources) is connected live instead: the wizard takes its provider,
// the environment's connection string (tested from Gears' server, then kept in its Vault) and
// whether it's read-only. "Tables" on its row (`?tables=`, opened after the wizard too) reads
// the tables and views picked into models in the Models draft (`DatabaseTablesModal`).
// A connector's database kind (`ConnectorDatabaseForm`) connects instead from its settings and
// a Vault credential: the environment's settings are kept in the Vault secret, and the server
// resolves the connection from them (Connectors-Plan.md, C4).
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Alert, AlertAction, AlertDescription, AlertTitle, Badge, Button, Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle, Checkbox, ChoiceGroup, DataTable, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, FileUpload, FormField, Icon, Input, InputTags, LabeledSeparator, SelectMenu, Spinner, Switch, Textarea, type SelectOption, type TableColumn, useToast } from '@ternarytech-io/gears-ui'
import Steps from './Steps.vue'
import {
  api, errorText, formatDate,
  type ConnectionTest, type CsvPreview, type CsvSettings, type DatabaseKind, type DatabaseProvider, type DataSourceFile, type DataSourceKind, type DataSourceLoad,
  type DataSourceModel, type ModelDocument, type RecordModel, type VaultSecret, type XlsxPreview, type XlsxSettings
} from '../api'
import ConnectionStringField from './ConnectionStringField.vue'
import ConnectorDatabaseForm from './ConnectorDatabaseForm.vue'
import DataSourceLoadCard from './DataSourceLoadCard.vue'
import DatabaseTablesModal from './DatabaseTablesModal.vue'
import { toIdentifier } from '../casing'
import {
  addToProjectDatabase, databaseMissing,
  defaultCsvSettings, defaultSecret, defaultXlsxSettings, draftModel, isSecretName, previewBytes, providerLabels, sourceInterface, sourceLabel,
  textProperty, uniqueName
} from '../dataSources'
import { changeDraft, currentDocument } from '../modelDraft'
import { environmentName, session } from '../session'
import type { StepItem } from '../steps'
import type { TabItem } from '../tabs'
import EmptyState from './EmptyState.vue'
import NumberInput from './NumberInput.vue'
import TabBar from './TabBar.vue'
import SkeletonLines from './SkeletonLines.vue'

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
  }
}
onMounted(load)
watch(() => session.environment, load)
async function loadSecrets() {
  if (!current.value?.dataSources.some(s => s.kind === 'Database')) return
  const vault = await api.vault(props.projectId, session.environment)
  secrets.value = vault.secrets
  vaultMessage.value = vault.available ? null : vault.message
  if (current.value.dataSources.some(s => s.database?.connector)) await loadDatabaseKinds()
}
/** The connectors' database kinds the environment knows (none when its Worker hasn't described them). */
const databaseKinds = ref<DatabaseKind[]>([])
async function loadDatabaseKinds() {
  try {
    const known = await api.connectors(props.projectId, session.environment)
    databaseKinds.value = known.connectors.flatMap(c => c.databases ?? [])
  } catch {
    databaseKinds.value = []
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
function modelLabel(row: Row) {
  return row.models.length > 1 ? `${row.models.length} models` : row.models[0]?.name ?? 'Model'
}
function loadedRows(row: Row) {
  return row.loads.reduce((sum, l) => sum + l.rows, 0)
}

// ---- The selected data source's load (`?data=`) ----
const selected = computed(() => rows.value.find(r => r.source.name === route.query.data))
function openData(source: string | undefined) {
  router.replace({ query: { ...route.query, data: source } })
}
function loaded(load: DataSourceLoad[]) {
  const source = selected.value?.source.name
  loads.value = [...loads.value.filter(l => l.source !== source), ...load]
}
const unsaved = computed(() => rows.value.some(r => !r.saved) || (saved.value?.dataSources.length ?? 0) > rows.value.length)
const columns: TableColumn<Row>[] = [
  { key: 'name', label: 'Name' },
  { key: 'kind', label: 'Kind' },
  { key: 'file', label: 'File or connection' },
  { key: 'actions', label: '', align: 'end' }
]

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

// ---- A database's tables (`?tables=`): read into models ----
const tablesFor = computed(() => typeof route.query.tables === 'string'
  ? current.value?.dataSources.find(s => s.name === route.query.tables && s.kind === 'Database') ?? null : null)
const tablesOpen = computed({
  get: () => !!tablesFor.value,
  set: value => { if (!value) router.replace({ query: { ...route.query, tables: undefined } }) }
})
function openTables(source: DataSourceModel) {
  router.replace({ query: { ...route.query, tables: source.name } })
}

const testingSource = ref<string | null>(null)
async function testSaved(source: DataSourceModel) {
  if (!source.database) return
  testingSource.value = source.name
  try {
    const result = await api.testDatabase(props.projectId, session.environment, source.database)
    toast.add({
      title: `${source.name} connects${result.database ? ` to ${result.database}` : ''}.`, color: 'success', icon: 'plug-connected',
      description: `${environmentName(session.environment)}, in ${result.milliseconds} ms${result.serverVersion ? ` · ${providerLabels[source.database.provider]} ${result.serverVersion}` : ''}.`
    })
  } catch (e) {
    toast.add({ title: `${source.name} doesn't connect.`, description: errorText(e, 'The connection couldn\'t be tested.'), color: 'error', icon: 'plug-connected-x' })
  } finally {
    testingSource.value = null
  }
}

// "Connection" on a database's row: its connection string in this environment's Vault, and
// whether it's read-only (a change to the draft, saved in Models).
const editing = ref<DataSourceModel | null>(null)
const editOpen = ref(false)
const editString = ref('')
const editReadOnly = ref(true)
const editSaving = ref(false)
const editError = ref('')
const editAccess = computed<'read' | 'write'>({ get: () => editReadOnly.value ? 'read' : 'write', set: v => { editReadOnly.value = v === 'read' } })
// A connector's database: its settings in this environment, and its credential (a change to the draft).
const editKind = computed(() => databaseKind(editing.value?.database?.connector))
const editSettings = ref<Record<string, unknown>>({})
const editCredential = ref('')
const editLoading = ref(false)
async function editConnection(source: DataSourceModel) {
  editing.value = source
  editString.value = ''
  editReadOnly.value = source.database?.readOnly ?? true
  editError.value = ''
  editSettings.value = {}
  editCredential.value = source.database?.credential ?? ''
  editOpen.value = true
  if (!source.database?.connector) return
  editLoading.value = true
  try {
    if (!databaseKinds.value.length) await loadDatabaseKinds()
    const location = await api.databaseLocation(props.projectId, session.environment, source.database.secret)
    editSettings.value = location.connector ? { ...location.settings } : {}
  } catch (e) {
    editError.value = errorText(e, 'The connection\'s settings couldn\'t be read.')
  } finally {
    editLoading.value = false
  }
}
async function saveConnection() {
  const source = editing.value
  if (!source?.database) return
  editSaving.value = true
  editError.value = ''
  try {
    const credential = editCredential.value || null
    if (source.database.connector)
      await api.saveDatabaseLocation(props.projectId, session.environment, source.database.secret, source.database.connector, editSettings.value,
        settingsDescription(source.name))
    else if (editString.value.trim())
      await api.setSecret(props.projectId, session.environment, source.database.secret, secretDescription(source.name), editString.value.trim())
    if (editReadOnly.value !== source.database.readOnly || (source.database.connector && credential !== (source.database.credential ?? null)))
      await changeDraft(props.projectId, document => {
        const found = document.dataSources.find(s => s.name === source.name)
        if (!found?.database) return
        found.database.readOnly = editReadOnly.value
        if (found.database.connector) found.database.credential = credential
      })
    editOpen.value = false
    await load()
  } catch (e) {
    editError.value = errorText(e, 'The connection couldn\'t be saved.')
  } finally {
    editSaving.value = false
  }
}
function secretDescription(name: string) {
  return `The connection string of the ${name} data source.`
}
function settingsDescription(name: string) {
  return `The connection settings of the ${name} data source.`
}

async function remove(row: Row) {
  const kept = row.source.kind === 'Database'
    ? `the database isn't touched, and its connection ${row.source.database?.connector ? 'settings stay' : 'string stays'} in each environment's Vault (${row.source.database?.secret}).`
    : 'files stay in each environment\'s database.'
  if (!confirm(`Remove ${row.source.name} and its models from the draft? Saving in Models removes them from the project; ${kept}`)) return
  await changeDraft(props.projectId, document => {
    document.dataSources = document.dataSources.filter(s => s.name !== row.source.name)
    document.models = document.models.filter(m => m.source !== row.source.name)
  })
  await load()
}
function size(bytes: number) {
  return bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

// ---- The wizard ----
const creating = computed(() => route.query.new !== undefined)
type Family = 'File' | 'Database' | 'Api'
const family = ref<Family>('File')
const steps = computed<StepItem[]>(() => family.value === 'Database'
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
const throughKind = computed(() => databaseKind(through.value))
const throughSettings = ref<Record<string, unknown>>({})
const throughCredential = ref('')
/** The connectors' database kinds for the provider picked. */
const providerKinds = computed(() => databaseKinds.value.filter(k => k.provider === provider.value))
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
watch(through, () => { throughSettings.value = {}; tested.value = null })
const connectionString = ref('')
const readOnly = ref(true)
const tested = ref<ConnectionTest | null>(null)
const secret = ref('')
const secretEdited = ref(false)
watch(name, value => { if (!secretEdited.value) secret.value = defaultSecret(value.trim()) })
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

const familyItems: SelectOption<Family>[] = [
  { value: 'File', label: 'File Based', description: 'A file you upload, such as a CSV or a spreadsheet, read as data.' },
  { value: 'Database', label: 'External Database', description: 'A live connection to another database, such as a CRM\'s: read-only, or read and written.' },
  { value: 'Api', label: 'API Data Source', description: 'Coming soon: another application\'s API.', disabled: true }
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
const accessItems: SelectOption<'read' | 'write'>[] = [
  { value: 'read', label: 'Read-only', description: 'The project only reads it: no creates, updates or deletes, in the API, forms or the app\'s code.' },
  { value: 'write', label: 'Read and write', description: 'The app can create, update and delete its records, through their models. Gears never changes its tables.' }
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
const connectionReady = computed(() => throughKind.value
  ? databaseMissing(throughKind.value, throughSettings.value, throughCredential.value).length === 0 : !!connectionString.value.trim())
const ready = computed(() => !!name.value.trim() && !nameError.value && (family.value === 'Database'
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
      provider: provider.value, readOnly: readOnly.value, secret: secret.value.trim(),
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
      title: `${source.name} is in the Models draft.`, color: 'success', icon: 'database-share',
      description: `Its connection ${throughKind.value ? 'settings are' : 'string is'} in ${environmentName(session.environment)}'s Vault. Save in Models to add it to the project.`
    })
    await load()
    // Straight on to its tables.
    router.replace({ query: { ...route.query, new: undefined, tables: source.name } })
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
  if (ready.value && family.value === 'Database') return finishDatabase()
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
  <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle><AlertAction><Button variant="ghost" size="icon-xs" aria-label="Dismiss" @click="error = ''"><Icon name="x" /></Button></AlertAction></Alert>
  <input ref="picker" type="file" :accept="pickerAccept" class="hidden" @change="upload">

  <template v-if="!creating">
    <Alert variant="info" v-if="unsaved"><Icon name="info-circle" /><AlertTitle>Some changes to data sources aren't saved yet.</AlertTitle><AlertDescription>They're in the Models draft: save and build there to add them to the project.
      <template #actions>
        <Button as-child variant="outline" size="sm"><RouterLink :to="`/projects/${projectId}/model`"><Icon name="triangle-square-circle" />Open Models</RouterLink></Button>
      </template>
    </AlertDescription></Alert>
    <Card class="gap-0 pb-0"><CardHeader class="border-b"><CardTitle>Data sources</CardTitle><CardDescription>{{ `Files shown are ${environmentName(session.environment)}'s: each environment has its own.` }}</CardDescription><CardAction class="flex items-center gap-2">
        <Button :disabled="!canEdit" @click="start"><Icon name="plus" />New data source</Button>
      </CardAction></CardHeader>
      
      <EmptyState v-if="current && !rows.length" icon="plug-connected" title="No data sources yet"
        description="A data source brings in data from outside the project's database, such as a CSV file or another database. Its models are built in Models like any other.">
        <Button v-if="canEdit" @click="start"><Icon name="plus" />New data source</Button>
      </EmptyState>
      <DataTable v-else :rows="rows" :columns="columns" :row-key="(r: Row) => r.source.name" flush>
        <template #name-cell="{ row }">
          <div class="flex items-center gap-2">
            <span class="font-medium">{{ row.source.name }}</span>
            <Badge variant="warning" v-if="!row.saved">Not saved</Badge>
          </div>
          <div class="text-sm text-muted-foreground">{{ row.source.description || sourceInterface(row.source.name) }}</div>
        </template>
        <template #kind-cell="{ row }">
          <div class="flex flex-wrap gap-1">
            <Badge variant="secondary">{{ sourceLabel(row.source) }}</Badge>
            <Badge variant="info" v-if="row.source.database?.readOnly"><Icon name="lock" />Read-only</Badge>
          </div>
        </template>
        <template #file-cell="{ row }">
          <template v-if="row.source.kind === 'Database'">
            <div class="text-sm font-mono">{{ row.source.database?.secret }}</div>
            <div v-if="row.source.database?.connector" class="text-sm text-muted-foreground">
              Through {{ databaseKind(row.source.database.connector)?.name ?? row.source.database.connector }}<template v-if="row.source.database.credential">,
              signed in with <code>{{ row.source.database.credential }}</code></template>
            </div>
            <div v-if="vaultMessage" class="text-sm text-muted-foreground">{{ vaultMessage }}</div>
            <div v-else-if="secretOf(row.source)?.hasValue" class="text-sm text-muted-foreground">Set in {{ environmentName(session.environment) }}'s Vault</div>
            <div v-else class="text-sm text-warning">No connection {{ row.source.database?.connector ? 'settings' : 'string' }} in {{ environmentName(session.environment) }}'s Vault yet</div>
          </template>
          <template v-else-if="row.file">
            <div class="text-sm">{{ row.file.fileName }} <span class="text-muted-foreground">· {{ size(row.file.size) }}</span></div>
            <div class="text-sm text-muted-foreground">Uploaded {{ formatDate(row.file.uploadedAt) }}</div>
          </template>
          <span v-else class="text-sm text-muted-foreground">No file in {{ environmentName(session.environment) }} yet</span>
          <div v-if="row.loads.length" class="text-sm" :class="row.loads.some(l => l.fileChanged) ? 'text-warning' : 'text-muted-foreground'">
            You've loaded {{ loadedRows(row).toLocaleString() }} rows{{ row.loads.length > 1 ? ` from ${row.loads.length} sheets` : '' }}{{ row.loads.some(l => l.fileChanged) ? ' from an earlier file' : '' }}
          </div>
        </template>
        <template #actions-cell="{ row }">
          <div class="flex justify-end gap-1">
            <template v-if="row.source.kind === 'Database'">
              <Button v-if="canEdit" variant="ghost" size="sm"
                :disabled="!secretOf(row.source)?.hasValue" @click="testSaved(row.source)"><Spinner v-if="testingSource === row.source.name" /><Icon v-else name="plug-connected" />Test</Button>
              <Button v-if="canEdit" variant="ghost" size="sm"
                :disabled="!secretOf(row.source)?.hasValue" title="Read its tables and views into models" @click="openTables(row.source)"><Icon name="table-import" />Tables</Button>
              <Button v-if="canEdit" variant="ghost" size="sm" @click="editConnection(row.source)"><Icon name="settings" />Connection</Button>
            </template>
            <template v-else>
              <Button v-if="canEdit" variant="ghost" size="sm" @click="pickFile(row.source)"><Spinner v-if="uploading === row.source.name" /><Icon v-else name="upload" />{{ row.file ? 'Replace file' : 'Upload file' }}</Button>
              <Button v-if="canEdit" size="sm" :variant="selected === row ? 'secondary' : 'ghost'" :aria-pressed="selected === row"
                @click="openData(selected === row ? undefined : row.source.name)"><Icon name="table" />Data</Button>
            </template>
            <Button as-child variant="ghost" size="sm"><RouterLink :to="{ path: `/projects/${projectId}/model`, query: { source: row.source.name } }"><Icon name="triangle-square-circle" />{{ modelLabel(row) }}</RouterLink></Button>
            <Button v-if="canEdit" variant="ghost" size="icon-sm" aria-label="Remove" @click="remove(row)" class="text-destructive"><Icon name="trash" /></Button>
          </div>
        </template>
      </DataTable>
    </Card>
    <DatabaseTablesModal v-if="canEdit" v-model:open="tablesOpen" :project-id="projectId" :source="tablesFor" :document="current" @added="load" />
    <Dialog v-model:open="editOpen"><DialogContent class="sm:max-w-2xl"><DialogHeader><DialogTitle>{{ `${editing?.name}'s connection` }}</DialogTitle></DialogHeader>
      <div v-if="editing?.database" class="flex flex-col gap-4">
        <template v-if="editing.database.connector">
          <SkeletonLines v-if="editLoading" :lines="3" />
          <Alert variant="warning" v-else-if="!editKind"><Icon name="alert-triangle" /><AlertTitle>{{ `${environmentName(session.environment)} doesn't know the ${editing.database.connector} database kind.` }}</AlertTitle><AlertDescription>Is its connector added and built? The connection's form comes from it.</AlertDescription></Alert>
          <ConnectorDatabaseForm v-else v-model:settings="editSettings" v-model:credential="editCredential" :project-id="projectId"
            :kind="editKind" :secrets="secrets" @credential-added="loadSecrets" />
          <p v-if="editKind && editCredential !== (editing.database.credential ?? '')" class="text-sm text-muted-foreground">
            The credential is part of the model: it changes in the Models draft, and takes effect when you save there.
          </p>
        </template>
        <ConnectionStringField v-else v-model="editString" :project-id="projectId" :provider="editing.database.provider"
          :secret="secretOf(editing)?.hasValue ? editing.database.secret : null" label="New connection"
          :description="`Replaces ${environmentName(session.environment)}'s value of the Vault secret ${editing.database.secret}. Leave it blank to keep it; Test then tries the one saved.`" />
        <ChoiceGroup v-model="editAccess" :items="accessItems" variant="cards" :columns="2" legend="Access" />
        <p v-if="editReadOnly !== editing.database.readOnly" class="text-sm text-muted-foreground">
          The access is part of the model: it changes in the Models draft, and takes effect when you save there.
        </p>
        <Alert variant="destructive" v-if="editError"><Icon name="alert-circle" /><AlertTitle>{{ editError }}</AlertTitle></Alert>
      </div>
      
    <DialogFooter>
        <Button variant="outline" @click="editOpen = false">Cancel</Button>
        <Button
          :disabled="editing?.database?.connector
            ? !editKind || editLoading || databaseMissing(editKind, editSettings, editCredential).length > 0
            : !editString.trim() && editReadOnly === editing?.database?.readOnly" @click="saveConnection"><Spinner v-if="editSaving" /><Icon v-else name="check" />Save</Button>
      </DialogFooter></DialogContent></Dialog>
    <DataSourceLoadCard v-if="selected && canEdit" :project-id="projectId" :source="selected.source" :models="selected.models"
      :file="selected.file" :loads="selected.loads" :can-edit="canEdit" @changed="loaded" @close="openData(undefined)" />
  </template>

  <template v-else>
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
        <div class="flex justify-between">
          <Button variant="ghost" @click="cancel">Cancel</Button>
          <Button :disabled="family === 'Api'" @click="step = 1">Next<Icon name="arrow-right" /></Button>
        </div>
      </div>

      <div v-else-if="step === 1 && family === 'Database'" class="flex flex-col gap-6">
        <div>
          <h3 class="mb-1">Connection</h3>
          <p class="text-muted-foreground">
            How Gears reaches the {{ providerLabels[provider] }} database from {{ environmentName(session.environment) }}. Each environment has its own
            connection string; the others are set from this page when you switch to them. Gears never changes the database's tables.
          </p>
        </div>
        <ConnectorDatabaseForm v-if="throughKind" v-model:settings="throughSettings" v-model:credential="throughCredential"
          :project-id="projectId" :kind="throughKind" :secrets="secrets" @tested="r => tested = r" @credential-added="refreshSecrets" />
        <ConnectionStringField v-else v-model="connectionString" :project-id="projectId" :provider="provider" @tested="r => tested = r" />
        <ChoiceGroup v-model="access" :items="accessItems" variant="cards" :columns="2" legend="Access" />
        <p class="text-sm text-muted-foreground">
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

      <div v-else-if="family === 'Database'" class="flex flex-col gap-6">
        <div>
          <h3 class="mb-1">Details</h3>
          <p class="text-muted-foreground">
            Its tables and views become models in Models, read from the database itself. {{ readOnly ? 'Read-only' : 'Read and write' }},
            on {{ providerLabels[provider] }}.
          </p>
        </div>
        <div class="grid grid-cols-12 gap-4">
          <div class="col-span-12 md:col-span-6">
            <FormField label="Name" required :error="nameError"
              :description="name.trim() && !nameError ? `Its models implement ${sourceInterface(name)}.` : 'Also names the record interface of its models.'" v-slot="{ attrs }">
              <Input v-bind="attrs" v-model="name" required maxlength="60" placeholder="CRM Database" />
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
              <Input v-bind="attrs" v-model="secret" class="font-mono" maxlength="100" placeholder="CrmDatabase.ConnectionString"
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
          <Button :disabled="!ready || !!vaultMessage" @click="finish"><Spinner v-if="finishing" /><Icon v-else name="check" />Add the database</Button>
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
