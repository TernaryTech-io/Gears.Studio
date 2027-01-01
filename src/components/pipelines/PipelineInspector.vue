<script setup lang="ts">
// The inspector beside the canvas. With a node selected: its name and id (renaming the id moves
// its connections with it), its stage and worker, the settings its node type declares (a form
// from the Worker's catalog; as JSON when the catalog doesn't have the type), how it retries,
// and its connections. With nothing selected: the pipeline's name, description and stages.
// The node modal shows a node's parts apart (`section`): its Parameters (the settings its node
// type declares) and its Settings (name, id, stage, worker, retries, connections), `embedded`
// without the side panel's frame.
import { computed, ref, watch } from 'vue'
import FilterGroupEditor from '../FilterGroupEditor.vue'
import { ExpressionError, hasExpression, read as readExpression } from '../pages/expressions'
import ConversionGrid, { type PropertyConverters } from './ConversionGrid.vue'
import MappingGrid, { type MapEntry } from './MappingGrid.vue'
import NamedRows from './NamedRows.vue'
import RecordFields from './RecordFields.vue'
import FileSearchField from './FileSearchField.vue'
import FlowExpressionInput from './FlowExpressionInput.vue'
import OptionPicker from './OptionPicker.vue'
import { fieldsBefore, fieldShows } from '../../storageForm'
import CodeField from '../pages/CodeField.vue'
import { STRIDE } from './layout'
import { api, type FilterGroup, type NodeSettingField, type NodeTypeInfo, type PipelineChoices, type PipelineDefinition, type PipelineIssue, type PipelineNode, type QuerySource, type RecordModel } from '../../api'
import { Alert, AlertAction, AlertDescription, AlertTitle, Button, Checkbox, FormField, Icon, Input, LabeledSeparator, SelectMenu, Switch, Textarea, Tooltip, TooltipContent, TooltipTrigger } from '@ternarytech-io/gears-ui'
import NumberInput from '../NumberInput.vue'
import Segmented from '../Segmented.vue'

const props = withDefaults(defineProps<{
  pipeline: PipelineDefinition; node: PipelineNode | null; nodeTypes: NodeTypeInfo[]; issues: PipelineIssue[]; readOnly: boolean; choices?: PipelineChoices; projectId?: string
  section?: 'all' | 'parameters' | 'settings'; embedded?: boolean
  /** Which it is: a pipeline (.gears/pipelines) or a workflow (.gears/workflows). */
  kind?: 'pipeline' | 'workflow'
  /** The node's first input item (Trigger-Models-Plan step 8), for its {{ }} fields' completion and preview. */
  sample?: Record<string, unknown> | null
}>(), { section: 'all', embedded: false, kind: 'pipeline', sample: null })
const shows = (part: 'parameters' | 'settings') => props.section === 'all' || props.section === part
const emit = defineEmits<{ remove: [id: string] }>()

const info = computed(() => props.node ? props.nodeTypes.find(t => t.key.toLowerCase() === props.node!.type.toLowerCase()) ?? null : null)
const nodeIssues = computed(() => props.node ? props.issues.filter(i => i.path === `nodes[${props.node!.id}]` || i.path.startsWith(`nodes[${props.node!.id}].`)) : [])
const pipelineIssues = computed(() => props.issues.filter(i => !i.path.startsWith('nodes[') && !i.path.startsWith('connections[')))
const stageItems = computed(() => [{ label: 'No stage', value: '' }, ...props.pipeline.stages.map(s => ({ label: s.name, value: s.id }))])
const namePattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/

// ---- The id, applied when it's valid and free, with the connections following it ----
const id = ref('')
watch(() => props.node?.id, value => { id.value = value ?? '' }, { immediate: true })
const idError = computed(() => !props.node || id.value === props.node.id ? undefined
  : !namePattern.test(id.value) ? 'Letters, digits, - and _ (up to 64), starting with a letter or digit.'
  : props.pipeline.nodes.some(n => n !== props.node && n.id === id.value) ? 'Another node has this id.' : undefined)
function applyId() {
  const node = props.node
  if (!node || id.value === node.id) return
  if (idError.value) { id.value = node.id; return }
  for (const c of props.pipeline.connections) {
    if (c.from === node.id) c.from = id.value
    if (c.to === node.id) c.to = id.value
  }
  node.id = id.value
}

// ---- Pickers: settings that pick a model, a shape, a property, a data source or a file ----
/** A model stored in the Project Database, or a Database Data Source's (not a file's: those are read, not stored). */
const isStored = (m: RecordModel) => !m.shape && !m.source
/** What a setting's `kinds` calls a model, when it takes only some. */
const kindOfModel = (m: RecordModel) => m.shape ? 'Shape' : m.source ? 'External' : m.fileType ? 'FileType' : 'Model'
const modelsFor = (f: NodeSettingField) => (props.choices?.models ?? [])
  .filter(m => m.name && (f.picks === 'anyModel' ? !f.kinds || f.kinds.split(',').includes(kindOfModel(m)) : f.picks === 'model' ? isStored(m) : f.picks === 'shape' ? m.shape
    : f.picks === 'fileType' ? m.fileType : isStored(m) || m.shape))
const modelGroups = ['Models', 'External Data Sources', 'File Types', 'Shapes']
const groupOf = (m: RecordModel) => m.shape ? 'Shapes' : m.source ? 'External Data Sources' : m.fileType ? 'File Types' : 'Models'
/** A picker's items; the value it has stays listed (shown as missing) when it's gone, so it isn't lost unseen. */
function pickItems(f: NodeSettingField) {
  const current = setting(f.name)
  let items: { label: string; value: string; description?: string; icon?: string; group?: string }[]
  if (f.picks === 'property') {
    const owner = f.of ? String(setting(f.of) ?? '') : ''
    const model = (props.choices?.models ?? []).find(m => m.name === owner)
    items = (model?.properties ?? []).map(p => ({ label: p.name, value: p.name, description: p.type }))
    // A record's own key, where that's what's picked unless another is.
    if (f.default === 'Id' && !items.some(i => i.value === 'Id')) items.unshift({ label: 'Id', value: 'Id', description: 'Its key' })
  } else if (f.picks === 'dataSource')
    items = sourcesFor(f).map(s => ({ label: s.name, value: s.name, icon: 'plug-connected', description: s.kind }))
  else if (f.picks === 'file')
    items = (props.choices?.files ?? []).map(name => ({ label: name, value: name, icon: 'file' }))
  else
    // Grouped (Trigger-Models-Plan step 5): Models, External Data Sources, File Types, Shapes.
    items = modelsFor(f)
      .map(m => ({ m, group: modelGroups.indexOf(groupOf(m)) }))
      .sort((a, b) => a.group - b.group)
      .map(({ m }) => ({ label: m.name, value: m.name, icon: m.shape ? 'shape' : m.source ? 'plug-connected' : m.fileType ? 'file-description' : 'table',
        description: m.source ? m.source : undefined, group: groupOf(m) }))
  if (typeof current === 'string' && current && !items.some(i => i.value === current))
    items.unshift({ label: current, value: current, description: 'Not found', icon: 'alert-triangle' })
  // One that has a default always picks something.
  return f.default ? items : [{ label: 'None', value: '' }, ...items]
}
/** The data sources a setting takes: of its kinds, when it names some. */
const sourcesFor = (f: NodeSettingField) => {
  const kinds = (f.kinds ?? '').split(',').map(k => k.trim()).filter(Boolean)
  // With no kinds, every one (Extract Table). An API Data Source is an External API step's; a real database behind an API (Supabase's) is an External Database step's too.
  return (props.choices?.dataSources ?? []).filter(s => !kinds.length || kinds.includes(s.kind) || (!!s.api && kinds.includes('Api')))
}
/** The kinds a data source setting takes, in words: "CSV or XLSX". */
const kindsText = (f: NodeSettingField) => (f.kinds ?? '').split(',').map(k => k.trim().toUpperCase()).filter(Boolean).join(' or ') || 'any'
/** What's missing when a data source setting has none to pick. */
const noSources = (f: NodeSettingField) => f.kinds ? `There's no ${kindsText(f)} data source yet.` : "There's no data source yet."
/** A data source's models (for a setting picking some of them), with where each one's records are stored. */
function sourceModelsFor(f: NodeSettingField) {
  const source = f.of ? String(setting(f.of) ?? '') : ''
  return (props.choices?.models ?? []).filter(m => m.source && m.source === source)
}
function pickedModels(f: NodeSettingField): string[] {
  const value = setting(f.name)
  return Array.isArray(value) ? value.map(String) : typeof value === 'string' && value ? [value] : []
}
function pickModel(f: NodeSettingField, name: string, on: boolean) {
  const picked = pickedModels(f).filter(n => n !== name)
  // In the data source's order, so the outputs are too.
  const order = sourceModelsFor(f).map(m => m.name)
  const next = on ? [...picked, name].sort((a, b) => order.indexOf(a) - order.indexOf(b)) : picked
  setSetting(f.name, next.length ? next : undefined)
}
/** Whether a setting picks one of a data source's models (Extract Table's Model) rather than some of them. */
const picksOneModel = (f: NodeSettingField) => f.picks === 'sourceModels' && f.type !== 'json'
/** One data source model's picker; a value it has that's gone stays listed (as missing), so it isn't lost unseen. */
function sourceModelItems(f: NodeSettingField) {
  const current = setting(f.name)
  const items: { label: string; value: string; icon?: string; description?: string }[] = sourceModelsFor(f).map(m => ({ label: m.name, value: m.name, icon: 'table' }))
  if (typeof current === 'string' && current && !items.some(i => i.value.toLowerCase() === current.toLowerCase()))
    items.unshift({ label: current, value: current, description: 'Not found', icon: 'alert-triangle' })
  return [{ label: 'Pick a model', value: '' }, ...items]
}
const pickedSourceModel = (f: NodeSettingField) => sourceModelsFor(f).find(m => m.name.toLowerCase() === String(setting(f.name) ?? '').toLowerCase())
/** Sets a picker's value; another data source's model replaces the one picked: its only one, or none until it's picked. */
function pickOne(f: NodeSettingField, value: string | undefined) {
  setSetting(f.name, value)
  if (f.picks !== 'dataSource') return
  for (const one of fields.value.filter(x => picksOneModel(x) && x.of === f.name)) {
    const models = sourceModelsFor(one)
    if (!pickedSourceModel(one)) pickSourceModel(one, models.length === 1 ? models[0]!.name : undefined)
  }
}
/** Sets the one model; a filter on the one before goes, as its fields aren't this one's. */
function pickSourceModel(f: NodeSettingField, value: string | undefined) {
  if (String(setting(f.name) ?? '') !== (value ?? ''))
    for (const filter of fields.value.filter(x => x.picks === 'filter' && x.of === f.name)) setSetting(filter.name, undefined)
  setSetting(f.name, value)
}
// ---- Expressions and choices ----
/** Why an expression setting doesn't read (the Studio's reader, the same language as the Worker's); undefined when it does. */
function expressionProblem(text: unknown): string | undefined {
  if (typeof text !== 'string' || !text.trim()) return undefined
  if (!hasExpression(text)) return 'Put the expression in {{ }}: {{ Amount > 0 }}.'
  try {
    readExpression(text)
    return undefined
  } catch (e) {
    return e instanceof ExpressionError ? `It doesn't read: ${e.message}` : undefined
  }
}
/** "needsReview" as "Needs review". */
const choiceLabel = (value: string) => value.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase()).replace(/ ([A-Z])/g, (_, c: string) => ` ${c.toLowerCase()}`)
  .replace(/^Api key$/, 'API key').replace(/^Sha(\d+)$/, 'SHA-$1').replace(/\bjson\b/i, 'JSON').replace(/\bhtml\b/i, 'HTML').replace(/^Google chat$/, 'Google Chat')

// ---- The Conversion and Map grids ----
const modelNamed = (name: unknown) => (props.choices?.models ?? []).find(m => m.name === name)
/** The model another setting (this one's `of`) names. */
const modelOf = (f: NodeSettingField) => f.of ? modelNamed(setting(f.of)) : undefined
/** For the Map grid: the items' model now, the setting picking any model (From). */
const sourceModelFor = () => {
  const from = fields.value.find(x => x.picks === 'anyModel')
  return from ? modelNamed(setting(from.name)) : undefined
}
const listOf = <T,>(f: NodeSettingField) => (Array.isArray(setting(f.name)) ? setting(f.name) : []) as T[]

// ---- Filters: the Query Builder's, one per model another setting picks ----
/** The setting naming the data source: the one the models setting (this one's `of`) is of. */
const filtersSource = (f: NodeSettingField) => {
  const models = fields.value.find(x => x.name === f.of)
  return models?.of ? String(setting(models.of) ?? '') : ''
}
/** The fields of each data source's models, as the Query Builder offers them (Development's schema). */
const schemas = ref<Record<string, QuerySource[]>>({})
async function loadSchema(source: string) {
  if (!source || schemas.value[source] || !props.projectId) return
  schemas.value[source] = []
  try {
    schemas.value[source] = (await api.querySchema(props.projectId, 'development', source)).sources
  } catch { /* not connected in Development: the filters can't be edited here */ }
}
/** The one model a filter is on, and the filter. */
const filteredModel = (f: NodeSettingField) => f.of ? String(setting(f.of) ?? '') : ''
const oneFilter = (f: NodeSettingField) => setting(f.name) as FilterGroup | undefined
function filterFields(f: NodeSettingField, model: string) {
  const source = filtersSource(f)
  void loadSchema(source)
  return schemas.value[source]?.find(s => s.name.toLowerCase() === model.toLowerCase())?.fields ?? []
}
function filtersOf(f: NodeSettingField): Record<string, FilterGroup> {
  const value = setting(f.name)
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, FilterGroup> : {}
}
function filterOf(f: NodeSettingField, model: string): FilterGroup | undefined { return filtersOf(f)[model] }
function addFilter(f: NodeSettingField, model: string) {
  setSetting(f.name, { ...filtersOf(f), [model]: { kind: 'group', logic: 'And', children: [] } })
}
function removeFilter(f: NodeSettingField, model: string) {
  const next = { ...filtersOf(f) }
  delete next[model]
  setSetting(f.name, Object.keys(next).length ? next : undefined)
}
const filterModels = (f: NodeSettingField) => f.of ? pickedModels(fields.value.find(x => x.name === f.of) ?? f) : []

const sourcesLink = computed(() => props.projectId ? `/projects/${props.projectId}/sources` : undefined)
const modelLink = (m: RecordModel) => props.projectId ? { path: `/projects/${props.projectId}/model`, query: { source: m.source ?? undefined, model: m.name } } : undefined
const pickHint = (f: NodeSettingField) => f.picks === 'file'
  ? 'The file\'s name in each environment\'s File Storage. These are Development\'s.'
  : f.picks === 'property' && f.of && !setting(f.of) ? 'Pick the model first.' : undefined

// ---- Settings: a form from the catalog; JSON for fields the catalog doesn't describe ----
const fields = computed(() => info.value?.settings ?? [])
/**
 * Whether a setting shows: always, or while the setting it depends on shows and has one of its
 * values (any set value when it names none). Import's Key shows with Find by, which shows for Update and Upsert.
 */
function showsField(f: NodeSettingField): boolean {
  // A data source's file is asked for only when it's read from one: a database or an API has none.
  if (f.picks === 'file' && f.of) {
    const kind = props.choices?.dataSources.find(s => s.name === setting(f.of!))?.kind
    if ((!kind || kind === 'Database') && !setting(f.name)) return false
  }
  // Whether a text is Fixed is the switch above that text.
  return !fields.value.some(x => x.fixed?.toLowerCase() === f.name.toLowerCase()) && fieldShows(fields.value, f, name => setting(name))
}
/** How many of a group's settings that show are set: said beside its name while it's folded. */
const setIn = (group: string) => fields.value.filter(f => f.group === group && showsField(f) && setting(f.name) !== undefined).length
/** The groups that are open: those with something set when the node was picked, and those opened since. */
const openGroups = ref<string[]>([])
watch(() => [props.node?.id, info.value?.key], () => {
  openGroups.value = [...new Set(fields.value.map(f => f.group).filter((g): g is string => !!g))].filter(g => setIn(g) > 0)
}, { immediate: true })
function toggleGroup(group: string) {
  openGroups.value = openGroups.value.includes(group) ? openGroups.value.filter(g => g !== group) : [...openGroups.value, group]
}
/** The form's rows: the settings that show, each group's after a row that opens it. */
const rows = computed(() => {
  const result: (NodeSettingField & { heads?: string })[] = []
  let group: string | null = null
  for (const f of fields.value.filter(showsField)) {
    if (f.group && f.group !== group) result.push({ name: `group:${f.group}`, type: 'text', label: f.group, description: null, required: false, heads: f.group })
    group = f.group ?? null
    if (!group || openGroups.value.includes(group)) result.push(f)
  }
  return result
})
/** What a {{ }} setting reads, for its completion and preview: a web hook answering when it's done reads the last step's item, which isn't known here. */
const sampleOf = (f: NodeSettingField) => props.node?.type.toLowerCase() === 'webhooktrigger' && f.name === 'responseData' && (setting('reply') ?? 'whenDone') !== 'atOnce' ? null : props.sample
/** Whether a text is sent as JSON when it's written as JSON, so its preview is too. */
const sendsJson = (f: NodeSettingField) => {
  const type = props.node?.type.toLowerCase()
  return (type === 'respond' && setting('respondsWith') === 'json') || (type === 'webhooktrigger' && f.name === 'responseData')
}
/** Why text with {{ }} in it doesn't read; nothing for plain text. */
function templateProblem(text: unknown): string | undefined {
  if (typeof text !== 'string' || !hasExpression(text)) return undefined
  try { readExpression(text); return undefined } catch (e) { return e instanceof ExpressionError ? `It doesn't read: ${e.message}` : undefined }
}
/** Why a message (longer than an expression may be) doesn't read: each {{ }} in it is checked on its own. */
function messageProblem(text: unknown): string | undefined {
  if (typeof text !== 'string' || !hasExpression(text)) return undefined
  if (text.length > 100_000) return 'It can be at most 100,000 characters.'
  for (const part of text.match(/\{\{[\s\S]*?\}\}/g) ?? []) {
    try { readExpression(part) } catch (e) { return e instanceof ExpressionError ? `It doesn't read: ${e.message}` : undefined }
  }
  const open = text.lastIndexOf('{{')
  return open >= 0 && text.indexOf('}}', open) < 0 ? "It doesn't read: an expression isn't closed with }}." : undefined
}
/** An Update Record step: it sets only what's filled in, so nothing is required. */
const updatesOnly = computed(() => props.node?.type.toLowerCase() === 'updaterecord')
const isFixed = (f: NodeSettingField) => !!f.fixed && setting(f.fixed) === true
/** A text's Fixed / Expression switch: Fixed is used as it's typed, so its {{ }} isn't read or worked out. */
const textModes = [{ label: 'Fixed', value: 'fixed' }, { label: 'Expression', value: 'expression' }]
/** The rows a list setting edits, and how they're labelled. */
const rowsOf = (f: NodeSettingField) => ({
  assignments: { field: 'value', name: 'customer.name', value: '{{ Amount * 2 }}', add: 'Add a value', noun: 'Value' },
  cases: { field: 'condition', name: 'Large', value: '{{ total >= 100 }}', add: 'Add a case', noun: 'Case' },
  pairs: { field: 'value', name: 'Name', value: 'Text, or {{ id }}', add: 'Add one', noun: f.label },
  names: { field: null, name: 'Late', value: '', add: 'Add an output', noun: 'Output' }
} as Record<string, { field: string | null; name: string; value: string; add: string; noun: string }>)[f.picks ?? ''] ?? null
/** The Vault secrets to pick from; the one it has stays listed (as missing) when Development has none by that name. */
function secretItems(f: NodeSettingField) {
  const current = setting(f.name)
  const items: { label: string; value: string; icon?: string; description?: string }[] = (props.choices?.secrets ?? []).map(name => ({ label: name, value: name, icon: 'key' }))
  if (typeof current === 'string' && current && !items.some(i => i.value === current))
    items.unshift({ label: current, value: current, description: "Not in Development's Vault", icon: 'alert-triangle' })
  return [{ label: 'None', value: '' }, ...items]
}
/** Development's credentials of the setting's shapes (`kinds`); the one it has stays listed (as missing) when Development has none by that name. */
function credentialItems(f: NodeSettingField) {
  const current = setting(f.name)
  // Narrowed to the engine's shapes when `of` names a search engine setting with one picked.
  const engine = f.of && fields.value.find(x => x.name === f.of)?.picks === 'searchEngine'
    ? (props.choices?.searchEngines ?? []).find(e => e.kind.toLowerCase() === String(setting(f.of!) ?? '').toLowerCase()) : null
  const shapes = (engine?.credentials ?? f.kinds ?? '').split(',').map(k => k.trim().toLowerCase()).filter(Boolean)
  const items: { label: string; value: string; icon?: string; description?: string }[] = (props.choices?.credentials ?? [])
    .filter(c => !shapes.length || shapes.includes(c.shape.toLowerCase()))
    .map(c => ({ label: c.name, value: c.name, icon: 'id-badge-2' }))
  if (typeof current === 'string' && current && !items.some(i => i.value === current))
    items.unshift({ label: current, value: current, description: "Not a credential of this kind in Development's Vault", icon: 'alert-triangle' })
  return [{ label: items.length ? 'Pick a credential' : 'No credential of this kind: add one in the Vault', value: '' }, ...items]
}
/** The search engines the connectors connect (Index for search's Engine); the one it has stays listed when none connects it. */
function searchEngineItems(f: NodeSettingField) {
  const current = setting(f.name)
  const items: { label: string; value: string; icon?: string; description?: string }[] = (props.choices?.searchEngines ?? [])
    .map(e => ({ label: e.name, value: e.kind, icon: 'search', description: e.description ?? undefined }))
  if (typeof current === 'string' && current && !items.some(i => i.value.toLowerCase() === current.toLowerCase()))
    items.unshift({ label: current, value: current, description: 'No connector here connects it', icon: 'alert-triangle' })
  return [{ label: 'Pick an engine', value: '' }, ...items]
}
/** Development's pipelines (Add to pipeline); the value it has stays listed when it's gone. */
function pipelineItems(f: NodeSettingField) {
  const current = setting(f.name)
  const items: { label: string; value: string; icon?: string; description?: string }[] = (props.choices?.pipelines ?? []).map(name => ({ label: name, value: name, icon: 'route-2' }))
  if (typeof current === 'string' && current && !items.some(i => i.value === current))
    items.unshift({ label: current, value: current, description: "Not in Development's pipelines", icon: 'alert-triangle' })
  return [{ label: 'Pick a pipeline', value: '' }, ...items]
}
/** Development's storages (Scan storage), connected ones first; the value it has stays listed when it's gone. */
/** A list setting that picks models, file types or storages (the search nodes'): ticked from a list rather than chosen one at a time. */
const picksList = (f: NodeSettingField) => f.type === 'json' && (f.picks === 'model' || f.picks === 'fileType' || f.picks === 'storage')
/** What a list setting ticks from; a value it has that's gone stays listed (as missing), so it isn't lost unseen. */
function listItems(f: NodeSettingField) {
  const items: { label: string; value: string; missing?: boolean }[] = f.picks === 'storage'
    // App files is the storage with no name.
    ? [{ label: 'App files', value: '' }, ...(props.choices?.storages ?? []).map(s => ({ label: s.name, value: s.name })).sort((a, b) => a.label.localeCompare(b.label))]
    : modelsFor(f).map(m => ({ label: m.name, value: m.name })).sort((a, b) => a.label.localeCompare(b.label))
  for (const v of pickedModels(f))
    if (!items.some(i => i.value.toLowerCase() === v.toLowerCase()))
      items.push({ label: v || 'App files', value: v, missing: true })
  return items
}
function tick(f: NodeSettingField, value: string, on: boolean) {
  const picked = pickedModels(f).filter(v => v.toLowerCase() !== value.toLowerCase())
  const next = on ? [...picked, value] : picked
  setSetting(f.name, next.length ? next : undefined)
}
function storageItems(f: NodeSettingField) {
  const current = setting(f.name)
  const items: { label: string; value: string; icon?: string; description?: string }[] = [...(props.choices?.storages ?? [])]
    .sort((a, b) => Number(a.managed) - Number(b.managed) || a.name.localeCompare(b.name))
    .map(s => ({ label: s.name, value: s.name, icon: 'database', description: `${s.kind}, ${s.managed ? 'managed' : 'connected'}` }))
  if (typeof current === 'string' && current && !items.some(i => i.value === current))
    items.unshift({ label: current, value: current, description: "Not in Development's storages", icon: 'alert-triangle' })
  return [{ label: items.length ? 'Pick a storage' : 'No storage yet: add one on the Storages page', value: '' }, ...items]
}
const extra = computed(() => props.node ? Object.keys(props.node.settings).filter(k => !fields.value.some(f => f.name.toLowerCase() === k.toLowerCase())) : [])
function setting(name: string) {
  const s = props.node?.settings ?? {}
  const key = Object.keys(s).find(k => k.toLowerCase() === name.toLowerCase())
  return key === undefined ? unset(name) : s[key]
}
/** What a setting that isn't set is, when it's more than its default: a Respond node saved before Responds with says it by its content type, as the server reads it. */
function unset(name: string): unknown {
  if (name.toLowerCase() !== 'respondswith' || props.node?.type.toLowerCase() !== 'respond') return undefined
  const type = String(setting('contentType') ?? '').trim()
  return !type || /json/i.test(type) ? 'json' : 'text'
}
function setSetting(name: string, value: unknown) {
  const s = props.node!.settings
  for (const k of Object.keys(s)) if (k.toLowerCase() === name.toLowerCase() && k !== name) delete s[k]
  if (value === undefined || value === null || value === '') delete s[name]
  else s[name] = value
}
const jsonText = ref<Record<string, string>>({})
const jsonError = ref<Record<string, string>>({})
const asJson = (value: unknown) => value === undefined ? '' : JSON.stringify(value, null, 2)
watch(() => props.node?.id, () => { jsonText.value = {}; jsonError.value = {} })
function setJson(name: string, text: string) {
  jsonText.value[name] = text
  if (!text.trim()) { delete jsonError.value[name]; setSetting(name, undefined); return }
  try {
    setSetting(name, JSON.parse(text))
    delete jsonError.value[name]
  } catch {
    jsonError.value[name] = 'This isn\'t JSON yet.'
  }
}
/** All the settings as JSON, for a node type the catalog doesn't have. */
const allJson = ref('')
const allJsonError = ref('')
watch(() => [props.node?.id, info.value], () => { allJson.value = props.node ? JSON.stringify(props.node.settings, null, 2) : ''; allJsonError.value = '' }, { immediate: true })
function setAllJson(text: string) {
  allJson.value = text
  try {
    const value = text.trim() ? JSON.parse(text) : {}
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error()
    props.node!.settings = value
    allJsonError.value = ''
  } catch {
    allJsonError.value = 'The settings are a JSON object: { "name": value }.'
  }
}

const connections = computed(() => props.node ? props.pipeline.connections.filter(c => c.from === props.node!.id || c.to === props.node!.id) : [])
function disconnect(c: PipelineDefinition['connections'][number]) {
  const i = props.pipeline.connections.indexOf(c)
  if (i >= 0) props.pipeline.connections.splice(i, 1)
}

// ---- Stages ----
/** Extract & Analyze to Import to Target. Nodes already naming one (organize, transform) move into it. */
function useStandardStages() {
  props.pipeline.stages = [
    { id: 'extract', name: 'Extract & Analyze' }, { id: 'organize', name: 'Organize' }, { id: 'transform', name: 'Transform & Map' },
    { id: 'validate', name: 'Correction & Validation' }, { id: 'import', name: 'Import to Target' }
  ]
  // Laid out in their lanes again.
  for (const node of props.pipeline.nodes) node.position = null
}
function addStage() {
  let n = props.pipeline.stages.length + 1
  while (props.pipeline.stages.some(s => s.id === `stage-${n}`)) n++
  props.pipeline.stages.push({ id: `stage-${n}`, name: `Stage ${n}` })
}
const stageUsed = (id: string) => props.pipeline.nodes.some(n => n.stage === id)
function removeStage(index: number) {
  props.pipeline.stages.splice(index, 1)
  // Nodes keep their places; those in later lanes move left with the lanes.
  for (const node of props.pipeline.nodes) if (node.position && node.position.x >= (index + 1) * STRIDE) node.position.x -= STRIDE
}
function moveStage(index: number, by: number) {
  const to = index + by
  if (to < 0 || to >= props.pipeline.stages.length) return
  const [stage] = props.pipeline.stages.splice(index, 1)
  props.pipeline.stages.splice(to, 0, stage!)
  // The nodes go with their lanes.
  for (const node of props.pipeline.nodes) {
    if (!node.position) continue
    if (node.stage === stage!.id) node.position.x += by * STRIDE
    else if (node.stage === props.pipeline.stages[index]?.id) node.position.x -= by * STRIDE
  }
}
</script>

<template>
  <aside :class="embedded ? 'pipeline-inspector-embedded' : 'pipeline-inspector'" :aria-label="embedded ? undefined : 'Inspector'">
    <!-- A node -->
    <div v-if="node" :class="['flex flex-col gap-4', embedded ? '' : 'p-4']">
      <div v-if="section === 'all'" class="flex items-start gap-2">
        <div class="flex-1" style="min-width: 0">
          <div class="text-sm text-muted-foreground">{{ info?.category ?? 'Node' }}</div>
          <h3 class="truncate">{{ node.name || info?.name || node.type }}</h3>
        </div>
        <Button v-if="!readOnly" variant="ghost" size="icon-sm" aria-label="Remove the node" @click="emit('remove', node.id)" class="text-destructive"><Icon name="trash" /></Button>
      </div>
      <p v-if="info?.description && section === 'all'" class="text-sm text-muted-foreground">{{ info.description }}</p>
      <Alert variant="warning" v-if="shows('parameters') && !info && nodeTypes.length && !nodeIssues.some(i => i.code === 'node-type')"><Icon name="alert-triangle" /><AlertTitle>{{ `The Worker has no node type ${node.type}.` }}</AlertTitle><AlertDescription>It may have been renamed or removed from the code, or not built yet.</AlertDescription></Alert>
      <Alert v-if="shows('parameters') && info?.replacedBy" variant="info" data-testid="replaced-node"><Icon name="info-circle" /><AlertTitle>{{ `${info.name} is replaced by ${info.replacedBy}.` }}</AlertTitle><AlertDescription>This step still runs as it did. Use the new ones in new steps.</AlertDescription></Alert>
      <Alert v-for="(issue, i) in shows('parameters') ? nodeIssues : []" :key="i" :color="issue.severity === 'Error' ? 'error' : 'warning'"><Icon name="info-circle" /><AlertTitle>{{ issue.message }}</AlertTitle></Alert>

      <template v-if="shows('settings')">
      <FormField label="Name" description="What the canvas shows. The node type's name otherwise." v-slot="{ attrs }">
        <Input v-bind="attrs" :model-value="node.name ?? ''" :placeholder="info?.name ?? node.type" :disabled="readOnly" @update:model-value="v => node!.name = v ? String(v) : null" />
      </FormField>
      <FormField label="Id" description="Work items and runs refer to it." :error="idError" v-slot="{ attrs }">
        <Input v-bind="attrs" v-model="id" :disabled="readOnly" class="font-mono" @blur="applyId" @keydown.enter="applyId" />
      </FormField>
      <FormField label="Stage">
        <SelectMenu :model-value="node.stage ?? ''" :items="stageItems" :disabled="readOnly" aria-label="Stage" @update:model-value="v => node!.stage = (v as string) || null" />
      </FormField>
      <FormField label="Worker" description="The pool of workers that runs it; how many there are is set in each environment's Worker card." v-slot="{ attrs }">
        <Input v-bind="attrs" :model-value="node.worker" :disabled="readOnly" @update:model-value="v => node!.worker = String(v ?? '').trim()" />
      </FormField>
      <div class="text-sm text-muted-foreground">
        Type <code>{{ node.type }}</code>
        <template v-if="info?.gather === 'Run'"> · waits for the whole run</template>
        <template v-else-if="info?.gather === 'Batch'"> · a batch at a time</template>
        <template v-if="info?.changesShape"> · changes the shape</template>
      </div>
      </template>

      <template v-if="shows('parameters')">
      <LabeledSeparator v-if="section === 'all'" label="Settings" align="start" />
      <template v-if="info">
        <p v-if="!fields.length && !extra.length" class="text-sm text-muted-foreground">{{ info.name }} has no settings.</p>
        <template v-for="f in rows" :key="f.name">
          <button v-if="f.heads" type="button" class="flex items-center gap-1 border-t pt-3 text-left font-medium" :aria-expanded="openGroups.includes(f.heads)" @click="toggleGroup(f.heads)">
            <Icon :name="openGroups.includes(f.heads) ? 'chevron-down' : 'chevron-right'" class="size-4" />{{ f.label }}
            <span v-if="setIn(f.heads)" class="text-sm font-normal text-muted-foreground">{{ setIn(f.heads) }} set</span>
          </button>
          <label v-else-if="f.type === 'boolean'" class="flex items-start gap-2"><Switch class="mt-0.5" :model-value="(setting(f.name) ?? f.default) === true" :disabled="readOnly"
            @update:model-value="v => setSetting(f.name, v === (f.default === true) ? undefined : v)" /><span>{{ f.label }}<span class="block text-sm text-muted-foreground">{{ f.description ?? undefined }}</span></span></label>
          <FormField v-else-if="f.picks === 'expression'" :label="f.label" :required="f.required" :error="expressionProblem(setting(f.name))"
            :description="[f.description, 'Worked out for each item, by its values\' names: {{ Amount > 0 }}'].filter(Boolean).join(' ')">
            <FlowExpressionInput :sample="sample" :model-value="(setting(f.name) as string | undefined) ?? ''" :disabled="readOnly" :aria-label="f.label"
              :placeholder="'{{ }}'" @update:model-value="v => setSetting(f.name, v)" />
          </FormField>
          <FormField v-else-if="f.picks === 'template'" :label="f.label" :description="f.description ?? undefined" :required="f.required"
            :error="isFixed(f) ? undefined : f.long ? messageProblem(setting(f.name)) : templateProblem(setting(f.name))">
            <div v-if="f.fixed">
              <Segmented :model-value="isFixed(f) ? 'fixed' : 'expression'" :items="textModes" :disabled="readOnly" :aria-label="`${f.label} is`"
                @update:model-value="v => setSetting(f.fixed!, v === 'fixed' || undefined)" />
            </div>
            <Textarea v-if="isFixed(f)" class="font-mono" :rows="f.long ? 6 : 2" :model-value="(setting(f.name) as string | undefined) ?? ''" :disabled="readOnly" :aria-label="f.label"
              spellcheck="false" @update:model-value="v => setSetting(f.name, v)" />
            <FlowExpressionInput v-else :rows="f.long ? 6 : 2" :json="sendsJson(f)" :sample="sampleOf(f)" :no-sample="sampleOf(f) || !sample ? undefined : 'Its value is worked out on the last step\'s first item, when the run is done.'" :model-value="(setting(f.name) as string | undefined) ?? ''" :disabled="readOnly" :aria-label="f.label"
              @update:model-value="v => setSetting(f.name, v)" />
          </FormField>
          <FileSearchField v-else-if="f.picks === 'fileSearch'" :key="`${node.id}:${f.name}`" :label="f.label" :project-id="projectId" :sample="sample" :read-only="readOnly"
            :model-value="setting(f.name) as Record<string, unknown> | undefined" @update:model-value="v => setSetting(f.name, v)" />
          <FormField v-else-if="f.picks === 'message'" :label="f.label" :description="f.description ?? undefined" :required="f.required" :error="messageProblem(setting(f.name))">
            <FlowExpressionInput message :sample="sample" :model-value="(setting(f.name) as string | undefined) ?? ''" :disabled="readOnly" :aria-label="f.label"
              @update:model-value="v => setSetting(f.name, v)" />
          </FormField>
          <FormField v-else-if="rowsOf(f)" :label="f.label" :description="f.description ?? undefined" :required="f.required">
            <NamedRows :sample="sample" :field="rowsOf(f)!.field" :name-placeholder="rowsOf(f)!.name" :value-placeholder="rowsOf(f)!.value" :add-label="rowsOf(f)!.add" :noun="rowsOf(f)!.noun"
              :read-only="readOnly" :model-value="listOf<Record<string, unknown> | string>(f)" @update:model-value="v => setSetting(f.name, v.length ? v : undefined)" />
          </FormField>
          <FormField v-else-if="f.picks === 'script'" :label="f.label" :description="f.description ?? undefined" :required="f.required">
            <CodeField language="javascript" :label="f.label" :title="`${node.name || info.name}: ${f.label}`" height="14rem" :read-only="readOnly"
              :model-value="(setting(f.name) as string | undefined) ?? (typeof f.default === 'string' ? f.default : '')" @update:model-value="v => setSetting(f.name, v)" />
          </FormField>
          <FormField v-else-if="f.picks === 'code'" :label="f.label" :description="f.description ?? undefined" :required="f.required">
            <CodeField language="csharp" :label="f.label" :title="`${node.name || info.name}: ${f.label}`" height="16rem" :read-only="readOnly"
              :model-value="(setting(f.name) as string | undefined) ?? (typeof f.default === 'string' ? f.default : '')" @update:model-value="v => setSetting(f.name, v)" />
          </FormField>
          <FormField v-else-if="f.picks === 'pipeline'" :label="f.label" :description="f.description ?? undefined" :required="f.required">
            <SelectMenu :model-value="(setting(f.name) as string | undefined) ?? ''" :items="pipelineItems(f)" :disabled="readOnly" :aria-label="f.label"
              @update:model-value="v => setSetting(f.name, v || undefined)" />
          </FormField>
          <FormField v-else-if="picksList(f)" :label="f.label" :description="f.description ?? undefined" :required="f.required">
            <p v-if="!listItems(f).length" class="text-sm text-muted-foreground">{{ f.picks === 'fileType' ? 'The project has no file types yet.' : 'The project has no models yet.' }}</p>
            <!-- Its own id: inside a form field, a checkbox would take the field's, shared by them all. -->
            <label v-for="item in listItems(f)" :key="item.value" class="flex items-center gap-2 mb-1">
              <Checkbox :id="`pick-${node.id}-${f.name}-${item.value || 'app-files'}`" :model-value="pickedModels(f).some(v => v.toLowerCase() === item.value.toLowerCase())" :disabled="readOnly"
                @update:model-value="v => tick(f, item.value, !!v)" />
              <span>{{ item.label }}</span>
              <span v-if="item.missing" class="ms-auto text-sm text-muted-foreground"><Icon name="alert-triangle" /> Not in the project</span>
            </label>
          </FormField>
          <FormField v-else-if="f.picks === 'storage'" :label="f.label" :description="f.description ?? undefined" :required="f.required">
            <SelectMenu :model-value="(setting(f.name) as string | undefined) ?? ''" :items="storageItems(f)" :disabled="readOnly" :aria-label="f.label"
              @update:model-value="v => setSetting(f.name, v || undefined)" />
          </FormField>
          <FormField v-else-if="f.picks === 'secret'" :label="f.label" :description="f.description ?? undefined" :required="f.required">
            <SelectMenu :model-value="(setting(f.name) as string | undefined) ?? ''" :items="secretItems(f)" :disabled="readOnly" :aria-label="f.label"
              @update:model-value="v => setSetting(f.name, v || undefined)" />
          </FormField>
          <FormField v-else-if="f.picks === 'searchEngine'" :label="f.label" :description="f.description ?? undefined" :required="f.required">
            <SelectMenu :model-value="(setting(f.name) as string | undefined) ?? ''" :items="searchEngineItems(f)" :disabled="readOnly" :aria-label="f.label"
              @update:model-value="v => setSetting(f.name, v || undefined)" />
          </FormField>
          <FormField v-else-if="f.picks === 'credential'" :label="f.label" :description="f.description ?? 'A credential in the Vault: each environment has its own.'" :required="f.required">
            <SelectMenu :model-value="(setting(f.name) as string | undefined) ?? ''" :items="credentialItems(f)" :disabled="readOnly" :aria-label="f.label"
              @update:model-value="v => setSetting(f.name, v || undefined)" />
          </FormField>
          <FormField v-else-if="f.picks === 'option' && f.source" :label="f.label" :description="f.description ?? undefined" :required="f.required">
            <OptionPicker :key="`${node?.id}:${f.name}`" :project-id="projectId" :source="f.source" :settings="(node?.settings ?? {}) as Record<string, unknown>" :after="fieldsBefore(fields, f)"
              :model-value="(setting(f.name) as string | undefined) ?? ''" :disabled="readOnly" :label="f.label"
              @update:model-value="v => setSetting(f.name, v || undefined)" />
          </FormField>
          <FormField v-else-if="f.picks === 'conversions'" :label="f.label" :description="f.description ?? undefined">
            <ConversionGrid :model="modelOf(f)" :converters="choices?.converters ?? []" :read-only="readOnly"
              :model-value="listOf<PropertyConverters>(f)" @update:model-value="v => setSetting(f.name, v.length ? v : undefined)" />
          </FormField>
          <FormField v-else-if="f.picks === 'mappings'" :label="f.label" :description="f.description ?? undefined">
            <MappingGrid :target="modelOf(f)" :source="sourceModelFor()" :match-by-name="(setting('matchByName') ?? fields.find(x => x.name === 'matchByName')?.default) !== false"
              :converters="choices?.converters ?? []" :read-only="readOnly"
              :model-value="listOf<MapEntry>(f)" @update:model-value="v => setSetting(f.name, v.length ? v : undefined)" />
          </FormField>
          <FormField v-else-if="f.picks === 'fields'" :label="f.label">
            <RecordFields :key="node.id" :project-id="projectId" :into="f.of ? String(setting(f.of) ?? '') : ''" :updates="updatesOnly" :sample="sample" :read-only="readOnly"
              :model-value="listOf<{ name: string; value: string | null }>(f)" @update:model-value="v => setSetting(f.name, v.length ? v : undefined)" />
          </FormField>
          <FormField v-else-if="f.picks === 'filters'" :label="f.label" :description="f.description ?? undefined">
            <p v-if="!filterModels(f).length" class="text-sm text-muted-foreground">Pick the tables first.</p>
            <div v-for="model in filterModels(f)" :key="model" class="border rounded-md p-2 mb-2">
              <div class="flex items-center gap-2 mb-1">
                <span class="font-medium text-sm">{{ model }}</span>
                <Button v-if="!filterOf(f, model) && !readOnly" variant="ghost" size="sm" class="ms-auto" @click="addFilter(f, model)"><Icon name="filter" />Filter</Button>
                <Button v-else-if="filterOf(f, model) && !readOnly" variant="ghost" size="icon-sm" class="ms-auto" aria-label="Remove the filter" @click="removeFilter(f, model)"><Icon name="x" /></Button>
              </div>
              <p v-if="!filterOf(f, model)" class="text-sm text-muted-foreground">Every record.</p>
              <template v-else>
                <p v-if="!filterFields(f, model).length" class="text-sm text-muted-foreground">Its fields come from Development's connection, which isn't reachable now.</p>
                <FilterGroupEditor v-else :group="filterOf(f, model)!" :fields="filterFields(f, model)" />
              </template>
            </div>
          </FormField>
          <FormField v-else-if="f.picks === 'filter'" :label="f.label" :description="f.description ?? undefined">
            <p v-if="!filteredModel(f)" class="text-sm text-muted-foreground">Pick the model first.</p>
            <div v-else class="border rounded-md p-2" data-testid="row-filter">
              <div class="flex items-center gap-2">
                <span class="text-sm text-muted-foreground">{{ oneFilter(f)?.children?.length ? 'Rows that match' : 'Every row' }}</span>
                <Button v-if="!oneFilter(f) && !readOnly" variant="ghost" size="sm" class="ms-auto" @click="setSetting(f.name, { kind: 'group', logic: 'And', children: [] })"><Icon name="filter" />Filter</Button>
                <Button v-else-if="oneFilter(f) && !readOnly" variant="ghost" size="icon-sm" class="ms-auto" aria-label="Remove the filter" @click="setSetting(f.name, undefined)"><Icon name="x" /></Button>
              </div>
              <template v-if="oneFilter(f)">
                <p v-if="!filterFields(f, filteredModel(f)).length" class="text-sm text-muted-foreground">Its fields couldn't be read, so the filter can't be edited here now.</p>
                <FilterGroupEditor v-else :group="oneFilter(f)!" :fields="filterFields(f, filteredModel(f))" on-item />
              </template>
            </div>
          </FormField>
          <FormField v-else-if="picksOneModel(f)" :label="f.label" :description="f.description ?? undefined" :required="f.required">
            <p v-if="!sourceModelsFor(f).length && !setting(f.name)" class="text-sm text-muted-foreground">{{ f.of && setting(f.of) ? 'It has no models yet.' : 'Pick the data source first.' }}</p>
            <template v-else>
              <SelectMenu :model-value="pickedSourceModel(f)?.name ?? (setting(f.name) as string | undefined) ?? ''" :items="sourceModelItems(f)" :disabled="readOnly" :aria-label="f.label"
                @update:model-value="v => pickSourceModel(f, (v as string) || undefined)" />
              <p v-if="pickedSourceModel(f)" class="mt-1 text-sm text-muted-foreground" data-testid="stored-in">
                <template v-if="pickedSourceModel(f)!.projectModel">Its rows are stored in <code>{{ pickedSourceModel(f)!.projectModel }}</code> first.</template>
                <template v-else>Its rows aren't stored. <RouterLink v-if="modelLink(pickedSourceModel(f)!)" :to="modelLink(pickedSourceModel(f)!)!" class="link">Add it to the Project Database</RouterLink> to store them.</template>
              </p>
            </template>
          </FormField>
          <FormField v-else-if="f.picks === 'sourceModels'" :label="f.label" :description="f.description ?? undefined" :required="f.required">
            <p v-if="!sourceModelsFor(f).length" class="text-sm text-muted-foreground">{{ f.of && setting(f.of) ? 'It has no models yet.' : 'Pick the data source first.' }}</p>
            <div v-for="m in sourceModelsFor(f)" :key="m.name" class="flex items-start gap-2 mb-1">
              <!-- Its own id: inside a form field, a checkbox would take the field's, shared by them all. -->
              <label class="flex items-center gap-2"><Checkbox :id="`pick-${node.id}-${f.name}-${m.name}`" :model-value="pickedModels(f).includes(m.name)" :disabled="readOnly"
                @update:model-value="v => pickModel(f, m.name, !!v)" /><span>{{ m.name }}</span></label>
              <span class="ms-auto text-sm text-right">
                <span v-if="m.projectModel" class="text-muted-foreground">Stored in <code>{{ m.projectModel }}</code></span>
                <RouterLink v-else-if="modelLink(m)" :to="modelLink(m)!" class="link text-sm">Add to the Project Database</RouterLink>
              </span>
            </div>
          </FormField>
          <FormField v-else-if="f.picks" :label="f.label" :description="f.description ?? pickHint(f)" :required="f.required">
            <Alert variant="info" v-if="f.picks === 'dataSource' && !sourcesFor(f).length" class="mb-2"><Icon name="info-circle" /><AlertTitle>{{ noSources(f) }}</AlertTitle><AlertAction class="flex items-center gap-1">
                <Button v-if="sourcesLink" as-child variant="outline" size="sm"><RouterLink :to="sourcesLink"><Icon name="plug-connected" />Set one up</RouterLink></Button>
              </AlertAction></Alert>
            <SelectMenu :model-value="((setting(f.name) ?? f.default) as string | undefined) ?? ''" :items="pickItems(f)" :disabled="readOnly" :aria-label="f.label"
              @update:model-value="v => pickOne(f, v === f.default ? undefined : (v as string) || undefined)" />
          </FormField>
          <FormField v-else :label="f.label" :description="f.description ?? undefined" :required="f.required" :error="jsonError[f.name]" v-slot="{ attrs }">
            <NumberInput v-if="f.type === 'number'" :model-value="typeof setting(f.name) === 'number' ? setting(f.name) as number : typeof f.default === 'number' ? f.default : null" :disabled="readOnly"
              @update:model-value="v => setSetting(f.name, v ?? undefined)" />
            <Input v-bind="attrs" v-else-if="f.type === 'date'" type="datetime-local" :model-value="(setting(f.name) as string | undefined) ?? ''" :disabled="readOnly"
              @update:model-value="v => setSetting(f.name, v)" />
            <Textarea v-bind="attrs" v-else-if="f.type === 'json'" class="font-mono" :rows="4" :model-value="jsonText[f.name] ?? asJson(setting(f.name))" :disabled="readOnly"
              @update:model-value="v => setJson(f.name, String(v ?? ''))" />
            <SelectMenu v-else-if="f.type === 'choice' && f.options?.length" :model-value="String(setting(f.name) ?? f.default ?? '')" :disabled="readOnly" :aria-label="f.label"
              :items="f.options.map((o, i) => ({ label: f.labels?.[i] ?? choiceLabel(o), value: o }))" @update:model-value="v => setSetting(f.name, v === f.default ? undefined : v)" />
            <Input v-bind="attrs" v-else :model-value="setting(f.name) === undefined ? '' : String(setting(f.name))" :disabled="readOnly" @update:model-value="v => setSetting(f.name, v)" />
          </FormField>
        </template>
        <Alert variant="warning" v-if="extra.length"><Icon name="alert-triangle" /><AlertTitle>{{ `${info.name} doesn't read ${extra.join(', ')}.` }}</AlertTitle><AlertDescription>They stay in the file until they're removed.
          <Button v-if="!readOnly" variant="ghost" size="sm" @click="extra.forEach(k => delete node!.settings[k])">Remove them</Button>
        </AlertDescription></Alert>
      </template>
      <FormField v-else label="Settings (JSON)" description="The catalog doesn't describe this node type, so its settings are edited as JSON." :error="allJsonError" v-slot="{ attrs }">
        <Textarea v-bind="attrs" class="font-mono" :rows="5" :model-value="allJson" :disabled="readOnly" @update:model-value="v => setAllJson(String(v ?? ''))" />
      </FormField>
      </template>

      <template v-if="shows('settings')">
      <LabeledSeparator label="Retries" align="start" />
      <p class="text-sm text-muted-foreground">When it throws. A Failure result isn't retried: it's a decision, not an accident.</p>
      <div class="grid grid-cols-12 gap-2">
        <div class="col-span-6">
          <FormField label="Tries">
            <NumberInput :model-value="node.retry.attempts" :min="1" :max="100" :disabled="readOnly" @update:model-value="v => node!.retry.attempts = v ?? 1" />
          </FormField>
        </div>
        <div class="col-span-6">
          <FormField label="First wait (s)" description="Doubles each time.">
            <NumberInput :model-value="node.retry.delaySeconds" :min="0" :disabled="readOnly || node.retry.whenQuiet" @update:model-value="v => node!.retry.delaySeconds = v ?? 0" />
          </FormField>
        </div>
      </div>
      <label class="flex items-start gap-2"><Switch class="mt-0.5" v-model="node.retry.whenQuiet" :disabled="readOnly" /><span>Wait until it's quiet<span class="block text-sm text-muted-foreground">Retry once the node has nothing else queued, instead of after a time.</span></span></label>

      <LabeledSeparator label="Connections" align="start" />
      <p v-if="!connections.length" class="text-sm text-muted-foreground">Drag from an output's handle to another node to connect them.</p>
      <div v-for="(c, i) in connections" :key="i" class="flex items-center gap-2 text-sm">
        <Icon :name="c.from === node.id ? 'arrow-right' : 'arrow-left'" class="text-muted-foreground size-4" />
        <span class="truncate">
          <template v-if="c.from === node.id">{{ c.output }} → <code>{{ c.to }}</code></template>
          <template v-else><code>{{ c.from }}</code> {{ c.output }}</template>
        </span>
        <Button v-if="!readOnly" variant="ghost" size="icon-sm" class="ms-auto" aria-label="Remove the connection" @click="disconnect(c)"><Icon name="x" /></Button>
      </div>
      </template>
    </div>

    <!-- The pipeline -->
    <div v-else class="flex flex-col gap-4 p-4">
      <div>
        <div class="text-sm text-muted-foreground">{{ kind === 'workflow' ? 'Workflow' : 'Pipeline' }}</div>
        <h3 class="truncate">{{ pipeline.name || 'Unnamed' }}</h3>
      </div>
      <Alert v-for="(issue, i) in pipelineIssues" :key="i" :color="issue.severity === 'Error' ? 'error' : 'warning'"><Icon name="info-circle" /><AlertTitle>{{ issue.message }}</AlertTitle></Alert>
      <FormField label="Name" :description="`Its file is .gears/${kind}s/{name}.json. Letters, digits, - and _.`"
        :error="pipeline.name && !namePattern.test(pipeline.name) ? 'Letters, digits, - and _ (up to 64), starting with a letter or digit.' : undefined" v-slot="{ attrs }">
        <Input v-bind="attrs" v-model="pipeline.name" :disabled="readOnly" class="font-mono" />
      </FormField>
      <FormField label="Description" v-slot="{ attrs }">
        <Textarea v-bind="attrs" :model-value="pipeline.description ?? ''" :rows="2" autoresize :disabled="readOnly" @update:model-value="v => pipeline.description = String(v ?? '') || null" />
      </FormField>
      <FormField v-if="kind === 'pipeline'" label="Keep states for (days)"
        description="Once a run is over, the values each item had at each node are deleted after this many days, and with them rerun and roll back. The run, its counts and its history stay. Empty keeps them for good." v-slot="{ attrs }">
        <Input v-bind="attrs" type="number" min="1" :model-value="pipeline.keepStatesDays ?? ''" placeholder="For good" :disabled="readOnly" aria-label="Keep states for (days)"
          @update:model-value="v => pipeline.keepStatesDays = Number(v) > 0 ? Math.floor(Number(v)) : null" />
      </FormField>

      <LabeledSeparator label="Stages" align="start" />
      <p class="text-sm text-muted-foreground">The canvas's lanes, left to right. Moving a node into a lane puts it in that stage.</p>
      <div v-for="(stage, i) in pipeline.stages" :key="i" class="flex items-center gap-1">
        <Input v-model="stage.name" :disabled="readOnly" :aria-label="`Stage ${i + 1}`" class="flex-1 h-8" />
        <template v-if="!readOnly">
          <Button variant="ghost" size="icon-sm" aria-label="Move left" :disabled="i === 0" @click="moveStage(i, -1)"><Icon name="chevron-left" /></Button>
          <Button variant="ghost" size="icon-sm" aria-label="Move right" :disabled="i === pipeline.stages.length - 1" @click="moveStage(i, 1)"><Icon name="chevron-right" /></Button>
          <Tooltip><TooltipTrigger as-child>
            <Button variant="ghost" size="icon-sm" aria-label="Remove the stage" :disabled="stageUsed(stage.id)" @click="removeStage(i)"><Icon name="trash" /></Button>
          </TooltipTrigger><TooltipContent>{{ stageUsed(stage.id) ? 'Nodes are in it: move them first.' : 'Remove the stage' }}</TooltipContent></Tooltip>
        </template>
      </div>
      <div v-if="!readOnly" class="flex flex-wrap gap-1">
        <Button variant="ghost" size="sm" @click="addStage"><Icon name="plus" />Add a stage</Button>
        <Button v-if="!pipeline.stages.length" variant="ghost" size="sm" @click="useStandardStages"><Icon name="columns" />Use the five stages</Button>
      </div>
      <p class="text-sm text-muted-foreground">Double-click a node (or select it and press <kbd>Enter</kbd>) to open it.</p>
      <p v-if="!readOnly" class="text-sm text-muted-foreground">
        <kbd>Delete</kbd> removes the selected node or connection; arrow keys move a node.
        <kbd>Ctrl</kbd>+<kbd>Z</kbd> undoes, <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> redoes, <kbd>Ctrl</kbd>+<kbd>S</kbd> saves.
      </p>
    </div>
  </aside>
</template>

<style scoped>
.pipeline-inspector-embedded { min-width: 0; }
.pipeline-inspector { width: 320px; flex: 0 0 320px; overflow-y: auto; border-inline-start: 1px solid var(--border); background: var(--card); }
@media (max-width: 991.98px) {
  .pipeline-inspector { width: auto; flex: none; overflow: visible; border-inline-start: 0; border-top: 1px solid var(--border); }
}
</style>
