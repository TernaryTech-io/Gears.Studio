<script setup lang="ts">
// A table, on the builder's canvas and in the app: a page of rows from its data (a model or a saved
// query, PageDataService on the server), its columns in their formats (cellFormat.ts; a relation's
// key as its record's name), headings to sort by (on the server), row selection (one, by clicking;
// several, by checkboxes), and a footer with how many rows match, the pages and Refresh. Without
// pages, it shows the first rows up to the environment's result limit. Its look: row height,
// border, stripes, scrollbars, and a fixed height or one that grows with its rows. On the canvas
// (`preview`), it reads Development's data and takes no clicks. A filter on another component's
// value follows it; setFilter and clearFilter replace or switch off its filter.
// An Advanced table (advancedTable) adds its users' tools (tableTools.ts), each on the server: a
// search box over its text columns, a filter on each heading, a column chooser the browser
// remembers, and downloading every row matching as CSV, up to the result limit.
// An Editable table (editableTable) is an Advanced table whose cells are edited in place (CellEditor,
// by the field's type), rows added and deleted, and the changes saved together through the
// environment's app (tableEdits.ts), or discarded. Only a Project Database model, by those who can
// edit (Editor and up), while the app runs.
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import {
  IconAlertCircle, IconArrowDown, IconArrowUp, IconArrowsSort, IconColumns3, IconDeviceFloppy, IconDownload, IconFilter, IconFilterCheck, IconFilterOff,
  IconLock, IconPlus, IconRefresh, IconSearch, IconTable, IconTrash, IconX
} from '@tabler/icons-vue'
import {
  Alert, AlertTitle, Button, DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator,
  DropdownMenuTrigger, Input, InputGroup, InputGroupAddon, InputGroupInput, SelectMenu, Spinner
} from '@ternarytech-io/gears-ui'
import type { EnvironmentSlug, FieldType, FilterGroup, JsonValue, PageComponent, PageDataChoices, PageDataResult, RuntimeModel } from '../../api'
import { api, errorText } from '../../api'
import CellEditor from './CellEditor.vue'
import { filesIn } from '../../files'
import { editFields, useTableEdits } from './tableEdits'
import { alignOf, cellView, formatOf } from './cellFormat'
import TableCell from './TableCell.vue'
import PagePager from './PagePager.vue'
import PageTable from './PageTable.vue'
import { bindingKey, bindingOf, columnsOf, filterOf, isBound, listValues, loadPage, loadUpTo, shownColumns, sortOf, twoValues, useDataScope } from './pageData'
import { combine, headingGroup, headingOperatorLabels, headingOperators, headingValueReady, saveFile, searchGroup, toCsv, useHiddenColumns, type HeadingFilter } from './tableTools'

const props = defineProps<{
  component: PageComponent
  prop: (key: string) => JsonValue | undefined
  projectId: string
  environment: EnvironmentSlug
  resultLimit: number
  /** Another component's value, by name, for a filter that takes it. */
  valueOf: (name: string) => JsonValue | undefined
  preview?: boolean
  /** The environment's models (an Editable table edits one, through its route). */
  models?: RuntimeModel[]
  /** Why its rows can't be changed here (a Viewer, the app not running); null when they can. */
  readOnly?: string | null
}>()
/** What others can read of it (phase 2's expressions): the selected rows, the page and the rows shown. */
export interface TableState { selectedRow: Record<string, unknown> | null; selectedRows: Record<string, unknown>[]; page: number; total: number; rows: Record<string, unknown>[] }
const emit = defineEmits<{
  rowClick: [row: Record<string, unknown>]; selectionChange: []; sortChange: []; pageChange: []; load: []; error: []; state: [state: TableState]
  search: []; filterChange: []
  change: []; save: []; saveError: []
}>()

const scope = useDataScope(() => props.component)
const binding = computed(() => bindingOf(props.prop('data'), scope))
const columnSettings = computed(() => columnsOf(props.prop('columns')))
const selection = computed(() => (props.preview ? 'none' : String(props.prop('selection') ?? 'none')))
const sortable = computed(() => props.prop('sortable') !== false)

// The filters: the binding's, unless setFilter gave the first another value or clearFilter switched them off (its containers' stay).
const override = ref<{ value: string } | 'off' | null>(null)
const filter = computed(() => {
  const own = binding.value
  if (override.value === 'off') return filterOf({ ...own, filters: [] }, props.valueOf)
  const first = own.filters[0]
  if (override.value && first) {
    const value = override.value.value
    const values = listValues(first.operator) || twoValues(first.operator) ? value.split(',').map(v => v.trim()).filter(Boolean) : null
    return filterOf({ ...own, filters: [{ ...first, component: null, expression: null, value, values }, ...own.filters.slice(1)] }, props.valueOf)
  }
  return filterOf(own, props.valueOf)
})
const chosenSort = ref<{ field: string; descending: boolean } | null>(null)
const page = ref(1)

const result = ref<PageDataResult | null>(null)
const loading = ref(false)
const error = ref('')

const paged = computed(() => binding.value.pageSize > 0)

// ---- The Advanced table's tools ----
const editing = computed(() => props.component.type === 'editableTable')
const advanced = computed(() => props.component.type === 'advancedTable' || editing.value)
const tool = (key: string) => advanced.value && props.prop(key) !== false
/** The columns its users hid, remembered by the browser for this table. */
const userHidden = useHiddenColumns(`gears.table.${props.projectId}.${props.component.id}.hidden`)
const search = ref('')
// A Search component's criteria (Set criteria, Search-Plan SR2), beside its own filter.
const criteria = ref<FilterGroup | null>(null)
const headingFilters = ref<Record<string, HeadingFilter>>({})
const openFilters = ref<string[]>([])

/** Every column its settings show; `columns`, less those its users hid. */
const allColumns = computed(() => shownColumns(result.value?.columns ?? [], columnSettings.value).filter(c => !c.missing))
const columns = computed(() => (tool('columnChooser') ? allColumns.value.filter(c => !userHidden.value.includes(c.field)) : allColumns.value))
const searched = computed(() => (tool('searchable') ? searchGroup(search.value, columns.value) : null))
const headed = computed(() => (tool('headingFilters') ? headingGroup(headingFilters.value, columns.value) : null))
const typeOf = (field: string) => columns.value.find(c => c.field === field)?.type ?? null
/** A heading filter with a whole value (one being typed, but not whole yet, doesn't filter). */
const applied = (field: string) => { const f = headingFilters.value[field]; return !!f && headingValueReady(typeOf(field), f.value) }
/** One typed, but not whole yet: its box says so, and it waits. */
const partial = (field: string) => { const f = headingFilters.value[field]; return !!f?.value.trim() && !applied(field) }
const activeFilters = computed(() => Object.keys(headingFilters.value).filter(applied).length + (search.value.trim() ? 1 : 0))
/** Everything that filters the rows: its own filter, the search and the headings'. */
const allFilters = computed(() => combine(filter.value, criteria.value, searched.value, headed.value))
/** A search's criteria: a filter group (as an object, or JSON text); anything else takes them off. */
function setCriteria(value: unknown) {
  let parsed = value
  if (typeof value === 'string') {
    try { parsed = value.trim() ? JSON.parse(value) : null } catch { parsed = null }
  }
  const group = parsed as FilterGroup | null
  criteria.value = group && typeof group === 'object' && Array.isArray(group.children) && group.children.length
    ? { kind: 'group', logic: group.logic === 'Or' ? 'Or' : 'And', children: group.children } as FilterGroup : null
}

/** What a heading filter's box asks for. */
const placeholderOf = (type: FieldType | null) =>
  type === 'Date' ? 'YYYY-MM-DD' : type === 'DateTime' ? 'YYYY-MM-DD HH:MM' : type === 'Time' ? 'HH:MM'
    : type === 'Integer' || type === 'Decimal' || type === 'Double' ? 'Number' : 'Value'
/** A heading filter's comparisons, for its select. */
const operatorItems = (type: FieldType | null) => headingOperators(type).map(o => ({ label: headingOperatorLabels[o] ?? o, value: o }))
function toggleFilter(field: string) {
  if (openFilters.value.includes(field)) openFilters.value = openFilters.value.filter(f => f !== field)
  else {
    openFilters.value = [...openFilters.value, field]
    const type = columns.value.find(c => c.field === field)?.type ?? null
    if (!headingFilters.value[field]) headingFilters.value = { ...headingFilters.value, [field]: { operator: headingOperators(type)[0]!, value: '' } }
  }
}
function setHeadingFilter(field: string, change: Partial<HeadingFilter>) {
  headingFilters.value = { ...headingFilters.value, [field]: { ...headingFilters.value[field]!, ...change } }
}
function clearHeadingFilter(field: string) {
  const { [field]: _, ...rest } = headingFilters.value
  headingFilters.value = rest
  openFilters.value = openFilters.value.filter(f => f !== field)
}
function clearFilters() {
  search.value = ''
  headingFilters.value = {}
  openFilters.value = []
}
function toggleColumn(field: string) {
  userHidden.value = userHidden.value.includes(field) ? userHidden.value.filter(f => f !== field) : [...userHidden.value, field]
}
watch(() => JSON.stringify(search.value), () => emit('search'))
// Only when what filters changes (not for each key of a value that isn't whole yet).
watch(() => JSON.stringify(headed.value), () => emit('filterChange'))

/** Every row matching (up to the result limit) as a CSV file, its columns as shown. */
const downloading = ref(false)
async function download() {
  if (!isBound(binding.value) || props.preview) return
  downloading.value = true
  try {
    const rowsAll = await loadUpTo(props.projectId, props.environment, binding.value, allFilters.value, sortOf(binding.value, chosenSort.value), props.resultLimit, relatedColumns())
    const name = `${props.component.name || 'table'}.csv`
    saveFile(name, toCsv(columns.value, rowsAll))
  } catch (e) {
    error.value = errorText(e, 'The rows could not be downloaded.')
  } finally {
    downloading.value = false
  }
}
const tableColumns = computed(() => columns.value.map(c => ({
  key: c.field, label: c.label, sortable: sortable.value,
  align: alignOf(c.settings, formatOf(c.settings, c.type)),
  width: typeof c.settings.width === 'number' ? `${c.settings.width}px` : undefined
})))
// Each row by its Id when it has one, else by its place.
const rows = computed(() => {
  const r = result.value
  if (!r) return []
  const id = r.columns.findIndex(c => c.name === 'Id')
  const first = paged.value ? (page.value - 1) * binding.value.pageSize : 0
  return r.rows.map((row, index) => {
    const record: Record<string, unknown> = { __key: id >= 0 && row[id] != null ? String(row[id]) : `#${first + index + 1}` }
    r.columns.forEach((c, i) => { record[c.name] = row[i] })
    return record
  })
})
const total = computed(() => result.value?.total ?? rows.value.length)

// ---- Editing (the Editable table) ----
const runtimeModel = computed(() => (binding.value.model ? props.models?.find(m => m.name === binding.value.model) ?? null : null))
const fieldTypes = computed(() => Object.fromEntries(allColumns.value.map(c => [c.field, c.type])))
// A File property isn't edited in a cell: its file is chosen in a form's File input.
const editable = computed(() => new Map([...editFields(runtimeModel.value, fieldTypes.value)].filter(([, f]) => !f.property?.file)))
/** Why this table's rows can't be changed now; null when they can (or it isn't an Editable table). */
const readOnlyReason = computed(() => {
  if (!editing.value || props.preview || !isBound(binding.value)) return null
  if (binding.value.query) return 'Saved queries are read-only.'
  if (props.readOnly) return props.readOnly
  // A read-write database's models are in the runtime's list; files' and read-only connections' aren't.
  if (binding.value.source && !runtimeModel.value) return "External Data Sources' files and read-only databases are read-only."
  return runtimeModel.value ? null : `${binding.value.model} isn't in this environment's app yet.`
})
const canEdit = computed(() => editing.value && !props.preview && isBound(binding.value) && !readOnlyReason.value)
// A child item's key pointing back to its parent isn't edited: a row changed there would leave the table.
const editableColumn = (field: string) => canEdit.value && editable.value.has(field) && settingsOf(field)?.settings.editable !== false
  && !(binding.value.parent && field === keptTo.value?.targetKey)
/** The rows as they were loaded, kept for each row being changed (to tell what someone else changed). */
const loadedRows = new Map<string, Record<string, unknown>>()
const original = (key: string) => loadedRows.get(key) ?? (() => {
  const row = rows.value.find(r => r.__key === key)
  return row ? plain(row) : null
})()
// Deleted rows' files go too (File Storage keeps them, hidden, until a Builder purges them).
const changes = useTableEdits(editable, original, deletedRows => {
  for (const row of deletedRows)
    for (const id of filesIn(row, runtimeModel.value))
      void api.deleteFile(props.projectId, props.environment, id).catch(() => undefined)
})
function setCell(key: string, field: string, value: unknown) {
  if (!changes.isNew(key) && !loadedRows.has(key)) {
    const row = original(key)
    if (row) loadedRows.set(key, row)
  }
  changes.set(key, field, value)
  emit('change')
}
/** The cell being edited. */
const editingCell = ref<{ key: string; field: string } | null>(null)
const choices = ref<Record<string, PageDataChoices | null>>({})
async function loadChoices(field: string) {
  if (field in choices.value || !binding.value.model) return
  choices.value = { ...choices.value, [field]: null }
  try {
    choices.value = { ...choices.value, [field]: await api.pageDataChoices(props.projectId, props.environment, binding.value.model, field) }
  } catch (e) {
    choices.value = { ...choices.value, [field]: { choices: [], more: false } }
    error.value = errorText(e, `${field}'s choices could not be loaded.`)
  }
}
const cellClickable = (row: Record<string, unknown>, column: { key: string }) =>
  editableColumn(column.key) && !changes.deleted.value.includes(row.__key as string)
function clickCell(row: Record<string, unknown>, column: { key: string }) {
  const key = row.__key as string
  const field = editable.value.get(column.key)
  if (!field) return
  if (field.type === 'Boolean') {
    const now = changes.valueOf(key, column.key, row[column.key])
    setCell(key, column.key, !(now === true || now === 'true'))
    return
  }
  if (field.relation) void loadChoices(column.key)
  editingCell.value = { key, field: column.key }
}
function finishEdit(value: unknown) {
  const cell = editingCell.value
  editingCell.value = null
  if (cell) setCell(cell.key, cell.field, value)
}
function addRow() {
  if (!canEdit.value || addBlocked.value) return
  const key = changes.addRow()
  emit('change')
  const first = columns.value.find(c => editableColumn(c.field) && editable.value.get(c.field)?.type !== 'Boolean')
  if (first) {
    if (editable.value.get(first.field)?.relation) void loadChoices(first.field)
    editingCell.value = { key, field: first.field }
  }
}
function deleteSelected() {
  if (!canEdit.value || !selected.value.length) return
  changes.remove(selected.value)
  select([])
  emit('change')
}
/**
 * A child item's: what keeps a row under its parent's record (its key, which new rows take), as its
 * read said. Without a parent record there's nothing to add to (decision 7): adding says why.
 */
const keptTo = computed(() => (binding.value.parent ? result.value?.child ?? null : null))
const addBlocked = computed(() => binding.value.parent && !(keptTo.value?.many && keptTo.value.value !== null)
  ? `There's no ${binding.value.parent.name} to add to: a new ${binding.value.model} belongs to one.`
  : null)
/** Required fields a new row can't be given here (not an editable column, nor its parent's key), so adding rows waits for them. */
const missingRequired = computed(() => [...editable.value.values()]
  .filter(f => f.required && f.property?.default == null && f.name !== keptTo.value?.targetKey && !columns.value.some(c => c.field === f.name && editableColumn(c.field)))
  .map(f => f.name))
async function saveChanges(): Promise<boolean> {
  if (!canEdit.value || !runtimeModel.value || !changes.count.value) return false
  editingCell.value = null
  const deleting = changes.deleted.value.length
  if (deleting && !confirm(`Delete ${deleting === 1 ? 'a row' : `${deleting} rows`}? This can't be undone.`)) return false
  const kept = keptTo.value
  const saved = await changes.save({
    projectId: props.projectId, environment: props.environment, route: runtimeModel.value.route,
    ...(kept?.many && kept.value !== null ? { fixed: { [kept.targetKey]: kept.value } } : {})
  })
  if (saved) {
    loadedRows.clear()
    emit('save')
  } else emit('saveError')
  void load()
  return saved
}
function discard() {
  editingCell.value = null
  loadedRows.clear()
  changes.discard()
  emit('change')
}
// Leaving the page with changes not saved asks first.
function beforeUnload(event: BeforeUnloadEvent) {
  if (changes.count.value) event.preventDefault()
}
watch(() => changes.count.value > 0, dirty => (dirty ? window.addEventListener('beforeunload', beforeUnload) : window.removeEventListener('beforeunload', beforeUnload)))
onBeforeUnmount(() => window.removeEventListener('beforeunload', beforeUnload))
/** The rows the table draws: new rows first (Editable table), then the page, each cell as changed. */
const tableRows = computed(() => {
  if (!editing.value) return rows.value
  const added = changes.added.value.map(r => ({ ...r.values, __key: r.key }))
  const edited = rows.value.map(r => {
    const own = changes.edits.value[r.__key as string]
    return own ? { ...r, ...own } : r
  })
  return [...added, ...edited]
})
const problemOfCell = (key: string, field: string) => changes.problems.value[key]?.[field] ?? null
const settingsOf = (key: string) => columns.value.find(c => c.field === key)
/** Where a File property's file downloads from (in the app; the builder only names it). */
const fileHref = computed(() => (props.preview ? undefined : (id: string) => api.fileContentUrl(props.projectId, props.environment, id)))
/** What a cell shows, by its column's settings and type, with a relation key's record name. */
const viewOf = (key: string, value: unknown) => {
  const column = settingsOf(key)
  const chosen = choices.value[key]?.choices
  const related = chosen ? { ...(result.value?.related?.[key] ?? {}), ...Object.fromEntries(chosen.map(c => [c.key, c.name])) } : result.value?.related?.[key]
  return cellView(value, column?.settings ?? { field: key }, column?.type ?? null, related)
}

// ---- Selection ----
const selected = ref<string[]>([])
function plain(row: Record<string, unknown>) {
  const record: Record<string, unknown> = {}
  for (const key of Object.keys(row)) if (!key.startsWith('__')) record[key] = row[key]
  return record
}
const selectedRows = computed(() => rows.value.filter(r => selected.value.includes(r.__key as string)).map(plain))
function select(keys: string[]) {
  if (JSON.stringify(keys) === JSON.stringify(selected.value)) return
  selected.value = keys
  emit('selectionChange')
}
function clickRow(row: Record<string, unknown>) {
  if (props.preview) return
  // The row clicked is the selected row, so a Row click handler reads it ({{ table.selectedRow.Id }}), whether or
  // not the table shows a selection; only Single shows it chosen.
  if (selection.value !== 'multiple') select([row.__key as string])
  // Said at once, so the Row click's handlers read the row (a watcher would say it after them).
  publish()
  emit('rowClick', plain(row))
}
const multiple = computed({
  get: () => selected.value as (string | number)[],
  set: keys => select(keys.map(String))
})

// ---- Sorting by a heading ----
const sort = computed({
  get: () => (chosenSort.value ? { key: chosenSort.value.field, direction: chosenSort.value.descending ? 'desc' as const : 'asc' as const } : null),
  set: next => {
    chosenSort.value = next ? { field: next.key, descending: next.direction === 'desc' } : null
    page.value = 1
    emit('sortChange')
  }
})

/**
 * Relations' keys shown (listed and not hidden; unlisted keys aren't) are named by the server,
 * unless they're shown as plain text; it leaves out columns that aren't relations' keys.
 */
function relatedColumns() {
  return columnSettings.value
    .filter(c => !c.hidden && c.field !== 'Id' && c.field.endsWith('Id') && ['auto', 'relation', 'tag', undefined].includes(c.format))
    .map(c => c.field)
}

let requested = 0
async function load() {
  if (!isBound(binding.value)) {
    result.value = null
    error.value = ''
    return
  }
  const at = ++requested
  loading.value = true
  // Its data items are being read (their state and load or error events in the app).
  const done = scope.reading([binding.value], props.component.id)
  let failed: string | undefined
  try {
    const order = sortOf(binding.value, chosenSort.value)
    const related = relatedColumns()
    const next = paged.value
      ? await loadPage(props.projectId, props.environment, binding.value, allFilters.value, order, (page.value - 1) * binding.value.pageSize, binding.value.pageSize, related)
      : await loadUpTo(props.projectId, props.environment, binding.value, allFilters.value, order, props.resultLimit, related)
    if (at !== requested) return
    result.value = next
    error.value = ''
    emit('load')
  } catch (e) {
    failed = errorText(e, 'The rows could not be loaded.')
    if (at !== requested) return
    error.value = errorText(e, 'The rows could not be loaded.')
    emit('error')
  } finally {
    if (at === requested) loading.value = false
    done(failed)
  }
}

// What's loaded: the data and its filter (a component's value is waited on while it's typed), the order and the page.
let timer: ReturnType<typeof setTimeout> | undefined
watch(() => JSON.stringify([bindingKey(binding.value), props.resultLimit]), () => {
  page.value = 1
  chosenSort.value = null
  override.value = null
  load()
}, { immediate: true })
// Columns shown as names need them asked for.
watch(() => JSON.stringify(columnSettings.value.map(c => [c.field, c.format, c.hidden])), (_, before) => { if (before !== undefined) load() })
function filterNow() {
  clearTimeout(timer)
  page.value = 1
  load()
}
watch(() => JSON.stringify([allFilters.value, binding.value.values]), () => {
  clearTimeout(timer)
  timer = setTimeout(filterNow, 500)
})
watch(chosenSort, () => load())
watch(() => binding.value.version, (now, before) => { if (before !== undefined && now !== before) load() })
watch(page, () => {
  load()
  emit('pageChange')
})
onBeforeUnmount(() => clearTimeout(timer))

// What others read of it.
function publish() {
  emit('state', { selectedRow: selectedRows.value[0] ?? null, selectedRows: selectedRows.value, page: page.value, total: total.value, rows: rows.value.map(plain) })
}
watch(() => [selected.value, rows.value, page.value, total.value], publish, { immediate: true })

const summary = computed(() => {
  if (!result.value) return ''
  const count = total.value
  const chosen = selected.value.length && selection.value === 'multiple' ? ` · ${selected.value.length} selected` : ''
  if (!paged.value && count > rows.value.length) return `First ${rows.value.length.toLocaleString()} of ${count.toLocaleString()}${chosen}`
  return `${count.toLocaleString()} ${count === 1 ? 'result' : 'results'}${chosen}`
})

const look = computed(() => ({
  // The density's row heights: Row height picks the step, the theme's density its size.
  '--page-table-row': ({ small: 'calc(var(--spacing) * 8)', large: 'calc(var(--spacing) * 12)' } as Record<string, string>)[String(props.prop('rowHeight') ?? 'medium')] ?? 'calc(var(--spacing) * 10)'
}))
const grows = computed(() => props.prop('height') === 'auto')

// Placeholder rows while it isn't bound.
const placeholderColumns = [{ key: 'a', label: 'Name' }, { key: 'b', label: 'Status' }, { key: 'c', label: 'Updated' }]
const placeholderRows = [1, 2, 3].map(n => ({ id: n, a: '—', b: '—', c: '—' }))

defineExpose({
  refresh: load,
  setPage: (n: number) => { page.value = Math.max(1, Math.round(n) || 1) },
  /** Selects a row by its Id, or its place on the page (from 1). */
  selectRow: (row: string) => {
    const place = /^\d+$/.test(row) ? rows.value[Number(row) - 1] : rows.value.find(r => r.__key === row)
    if (place) select(selection.value === 'multiple' ? [...new Set([...selected.value, place.__key as string])] : [place.__key as string])
  },
  clearSelection: () => select([]),
  setSort: (field: string, descending: boolean) => { sort.value = { key: field, direction: descending ? 'desc' : 'asc' } },
  setFilter: (value: string) => { override.value = { value } },
  clearFilter: () => { override.value = 'off' },
  setSearch: (text: string) => { search.value = text },
  setCriteria,
  clearCriteria: () => { criteria.value = null },
  clearFilters,
  download,
  save: saveChanges,
  discard,
  addRow,
  hasEdits: () => changes.count.value > 0
})
</script>

<template>
  <div :class="['page-table page-card', { 'no-border': prop('showBorder') === false, grows, scrollbars: prop('alwaysShowScrollbars') === true }]" :style="look">
    <!-- The Advanced table's tools: search, clearing filters, choosing columns, downloading. -->
    <div v-if="advanced && isBound(binding) && (editing || tool('searchable') || tool('columnChooser') || tool('download') || activeFilters)" class="page-table-tools">
      <template v-if="editing">
        <Button v-if="prop('allowAdd') !== false" size="sm" variant="outline" :disabled="!canEdit || missingRequired.length > 0 || !!addBlocked"
          :title="addBlocked ?? (missingRequired.length ? `New rows need ${missingRequired.join(', ')}, which isn't an editable column` : undefined)" @click="addRow">
          <IconPlus />Add row
        </Button>
        <Button v-if="prop('allowDelete') !== false && selection === 'multiple'" size="sm" variant="destructive" :disabled="!canEdit || !selected.length"
          title="Deletes the selected rows when you save" @click="deleteSelected">
          <IconTrash />{{ selected.length ? `Delete (${selected.length})` : 'Delete' }}
        </Button>
      </template>
      <InputGroup v-if="tool('searchable')" class="page-table-search h-8">
        <InputGroupAddon><IconSearch /></InputGroupAddon>
        <InputGroupInput v-model="search" :placeholder="String(prop('searchPlaceholder') ?? 'Search…')" aria-label="Search the table" @keydown.enter="filterNow" />
      </InputGroup>
      <span class="ml-auto" />
      <Button v-if="activeFilters" size="sm" variant="ghost" @click="clearFilters"><IconFilterOff />Clear filters ({{ activeFilters }})</Button>
      <DropdownMenu v-if="tool('columnChooser')">
        <DropdownMenuTrigger as-child>
          <Button size="icon-sm" variant="ghost" aria-label="Choose columns" title="Choose columns"><IconColumns3 /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" class="max-h-72 min-w-48 overflow-y-auto">
          <DropdownMenuLabel>Columns shown</DropdownMenuLabel>
          <DropdownMenuCheckboxItem v-for="c in allColumns" :key="c.field" :model-value="!userHidden.includes(c.field)"
            @update:model-value="toggleColumn(c.field)" @select.prevent>{{ c.label }}</DropdownMenuCheckboxItem>
          <template v-if="userHidden.length">
            <DropdownMenuSeparator />
            <DropdownMenuItem @select="userHidden = []">Show every column</DropdownMenuItem>
          </template>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button v-if="tool('download')" size="icon-sm" variant="ghost" :disabled="downloading" aria-label="Download as CSV"
        :title="`Download as CSV (up to ${resultLimit.toLocaleString()} rows)`" @click="download">
        <Spinner v-if="downloading" /><IconDownload v-else />
      </Button>
    </div>
    <div class="page-table-body">
      <template v-if="!isBound(binding)">
        <PageTable :columns="placeholderColumns" :rows="placeholderRows" class="opacity-50" />
        <div class="page-table-note">
          <IconTable class="size-4" />
          <span>{{ preview ? 'Choose its data in Content › Data.' : 'This table has no data yet.' }}</span>
        </div>
      </template>
      <Alert v-else-if="error && !result" variant="destructive" class="page-table-alert"><IconAlertCircle /><AlertTitle>{{ error }}</AlertTitle></Alert>
      <Alert v-if="error && result" variant="destructive" class="page-table-alert"><IconAlertCircle /><AlertTitle>{{ error }}</AlertTitle></Alert>
      <Alert v-if="changes.saveError.value" variant="destructive" class="page-table-alert"><IconAlertCircle /><AlertTitle>{{ changes.saveError.value }}</AlertTitle></Alert>
      <PageTable v-if="result || !error" v-model:sort="sort" v-model:selected="multiple" :columns="tableColumns" :rows="tableRows" row-key="__key" :sticky="!grows"
        :striped="prop('striped') === true" :clickable="!preview && selection !== 'multiple'" :selectable="selection === 'multiple'"
        :cell-clickable="canEdit ? cellClickable : undefined"
        :loading="loading && !result" :empty="String(prop('emptyText') ?? 'No rows found')" @select="clickRow" @cell-click="clickCell">
        <template #cell="{ row, column, value }">
          <CellEditor v-if="editingCell && editingCell.key === row.__key && editingCell.field === column.key" :field="editable.get(column.key)!" :value="value"
            :label="column.label ?? column.key" :choices="choices[column.key]?.choices ?? null" :more="choices[column.key]?.more"
            @done="finishEdit" @cancel="editingCell = null" />
          <div v-else-if="editing" :class="['page-table-cell', {
            editable: cellClickable(row, column), changed: changes.changed(String(row.__key), column.key), added: changes.isNew(String(row.__key)),
            deleted: changes.deleted.value.includes(String(row.__key)), invalid: !!problemOfCell(String(row.__key), column.key),
            conflict: changes.conflicts.value[String(row.__key)]?.includes(column.key) }]"
            :title="problemOfCell(String(row.__key), column.key) ?? undefined">
            <TableCell :view="viewOf(column.key, value)" :file-href="fileHref" :chosen="selection === 'single' && selected.includes(String(row.__key))" />
          </div>
          <TableCell v-else :view="viewOf(column.key, value)" :file-href="fileHref" :chosen="selection === 'single' && selected.includes(String(row.__key))" />
        </template>
        <!-- A heading with its filter (the Advanced table's): the comparison, the value and Clear, under the heading. -->
        <template v-for="c in tool('headingFilters') ? columns : []" :key="c.field" #[`${c.field}-header`]="{ sort: by, toggleSort }">
          <div :class="['page-table-heading', { end: tableColumns.find(t => t.key === c.field)?.align === 'end' }]">
            <button v-if="sortable" type="button" class="inline-flex items-center gap-1 font-medium" @click="toggleSort">
              {{ c.label }}
              <IconArrowUp v-if="by === 'asc'" class="size-3.5" />
              <IconArrowDown v-else-if="by === 'desc'" class="size-3.5" />
              <IconArrowsSort v-else class="size-3.5 opacity-40" />
            </button>
            <span v-else>{{ c.label }}</span>
            <Button v-if="headingOperators(c.type).length" size="icon-xs" variant="ghost" :class="['page-table-filter-toggle', applied(c.field) && 'text-(color:--page-primary-text) applied']"
              :aria-label="`Filter by ${c.label}`" :aria-expanded="openFilters.includes(c.field)" @click="toggleFilter(c.field)">
              <IconFilterCheck v-if="applied(c.field)" /><IconFilter v-else />
            </Button>
            <!-- The filter floats under its heading, so opening it doesn't widen the column. -->
            <div v-if="openFilters.includes(c.field)" class="page-table-filter" role="group" :aria-label="`${c.label} filter`">
              <SelectMenu v-if="headingOperators(c.type).length > 1" :model-value="headingFilters[c.field]?.operator" size="sm" :aria-label="`How to compare ${c.label}`"
                :items="operatorItems(c.type)"
                @update:model-value="v => v && setHeadingFilter(c.field, { operator: v as never })" />
              <SelectMenu v-if="c.type === 'Boolean'" :model-value="headingFilters[c.field]?.value || null" size="sm" placeholder="Yes or no"
                :items="[{ label: 'Yes', value: 'true' }, { label: 'No', value: 'false' }]" :aria-label="`Filter value for ${c.label}`"
                @update:model-value="v => setHeadingFilter(c.field, { value: (v as string | null) ?? '' })" />
              <Input v-else :model-value="headingFilters[c.field]?.value ?? ''" autofocus :aria-label="`Filter value for ${c.label}`"
                :placeholder="placeholderOf(c.type)" :title="partial(c.field) ? `Keep typing: ${placeholderOf(c.type)}` : undefined"
                :class="['h-8', { 'page-table-filter-partial': partial(c.field) }]"
                @update:model-value="v => setHeadingFilter(c.field, { value: String(v ?? '') })"
                @keydown.enter="filterNow" @keydown.esc="clearHeadingFilter(c.field)" />
              <Button size="icon-xs" variant="ghost" :aria-label="`Clear the ${c.label} filter`" @click="clearHeadingFilter(c.field)"><IconX /></Button>
            </div>
          </div>
        </template>
      </PageTable>
    </div>
    <div v-if="isBound(binding)" class="page-table-footer">
      <span class="whitespace-nowrap text-sm text-muted-foreground">{{ summary }}</span>
      <span v-if="readOnlyReason" class="flex min-w-0 items-center gap-1 text-sm text-muted-foreground" :title="readOnlyReason">
        <IconLock class="size-3.5 shrink-0" /><span class="truncate">{{ readOnlyReason }}</span>
      </span>
      <template v-if="editing && changes.count.value">
        <span class="page-table-pending whitespace-nowrap text-sm">{{ changes.count.value === 1 ? '1 row changed' : `${changes.count.value} rows changed` }}</span>
        <span v-if="changes.problemCount.value" class="whitespace-nowrap text-sm text-destructive">
          {{ changes.problemCount.value === 1 ? '1 cell to fix' : `${changes.problemCount.value} cells to fix` }}
        </span>
      </template>
      <PagePager v-if="paged && total > binding.pageSize" v-model:page="page" :total="total" :items-per-page="binding.pageSize" class="mx-auto" />
      <span v-else class="mx-auto" />
      <template v-if="editing && changes.count.value">
        <Button size="sm" variant="ghost" :disabled="changes.saving.value" @click="discard">Discard</Button>
        <Button size="sm" :disabled="changes.problemCount.value > 0 || changes.saving.value" @click="saveChanges">
          <Spinner v-if="changes.saving.value" /><IconDeviceFloppy v-else />Save
        </Button>
      </template>
      <Button size="icon-sm" variant="ghost" :disabled="loading" aria-label="Refresh" title="Refresh" @click="load">
        <Spinner v-if="loading" /><IconRefresh v-else />
      </Button>
    </div>
  </div>
</template>

<style scoped>
.page-table { height: 100%; display: flex; flex-direction: column; overflow: hidden; margin: 0; }
.page-table-alert { margin: calc(var(--spacing) * 2); width: auto; }
.page-table.grows { height: auto; }
.page-table.no-border { border: 0; box-shadow: none; }
.page-table-body { position: relative; flex: 1; min-height: 0; overflow: auto; }
.page-table.grows .page-table-body { overflow: visible; }
.page-table.scrollbars .page-table-body { overflow: scroll; }
.page-table-body :deep([data-slot=table-container]) { overflow: visible; }
.page-table-body :deep(tbody td) { height: var(--page-table-row); padding-top: 0; padding-bottom: 0; }
/* One row selected by clicking: its cells carry a mark, and the row is shaded. */
.page-table-body :deep(tbody tr:has(.page-table-chosen)) { background: var(--accent); box-shadow: inset 3px 0 0 var(--primary); }
.page-table-body :deep(.page-table-chosen) { display: none; }
.page-table-note {
  position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; gap: calc(var(--spacing) * 2);
  color: var(--muted-foreground); font-size: var(--text-sm); background: color-mix(in srgb, var(--card) 40%, transparent);
}
.page-table-footer { display: flex; align-items: center; gap: calc(var(--spacing) * 2); padding: calc(var(--spacing) * 1) calc(var(--spacing) * 2) calc(var(--spacing) * 1) calc(var(--spacing) * 3); border-top: 1px solid var(--border); }
.page-table-tools { display: flex; align-items: center; gap: calc(var(--spacing) * 1); padding: calc(var(--spacing) * 2); border-bottom: 1px solid var(--border); }
.page-table-search { max-width: 18rem; flex: 1 1 12rem; }
.page-table-heading { position: relative; display: flex; align-items: center; gap: calc(calc(var(--spacing) * 1) / 2); white-space: nowrap; }
.page-table-heading.end { justify-content: flex-end; }
.page-table-filter-toggle { opacity: 0.6; }
.page-table-heading:hover .page-table-filter-toggle, .page-table-filter-toggle[aria-expanded="true"], .page-table-filter-toggle.applied { opacity: 1; }
.page-table-filter {
  position: absolute; top: calc(100% + calc(var(--spacing) * 2)); left: 0; z-index: 6; display: flex; align-items: center; gap: calc(var(--spacing) * 1); width: 18rem; padding: calc(var(--spacing) * 2);
  background: var(--card); border: 1px solid var(--border); border-radius: var(--radius); box-shadow: 0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1);
  text-transform: none; letter-spacing: normal; font-weight: normal;
}
.page-table-heading.end .page-table-filter { left: auto; right: 0; }
.page-table-filter > :first-child:not(:last-child) { flex: 0 0 7rem; }
.page-table-filter > * { flex: 0 0 auto; }
.page-table-filter > div, .page-table-filter > select { min-width: 0; }
.page-table-filter > div { flex: 1 1 0; }
.page-table-filter > :last-child { flex: none; }
/* The Editable table's cells: editable ones show it on hover; changed, new, invalid and deleted ones are marked until saved. */
.page-table-cell { margin: 0 calc(-1 * calc(var(--spacing) * 2)); padding: 0 calc(var(--spacing) * 2); min-height: calc(var(--page-table-row) - 2 * calc(var(--spacing) * 1)); display: flex; align-items: center; border-radius: 4px; }
.page-table-cell.editable { cursor: text; }
.page-table-cell.editable:hover { box-shadow: inset 0 0 0 1px var(--ring); }
.page-table-body :deep(td:has(> .page-table-cell.changed)), .page-table-body :deep(td:has(> .page-table-cell.added)) { background: color-mix(in oklab, var(--warning) 15%, transparent); }
.page-table-body :deep(td:has(> .page-table-cell.invalid)) { box-shadow: inset 0 0 0 2px var(--destructive); }
.page-table-body :deep(td:has(> .page-table-cell.conflict)) { box-shadow: inset 0 0 0 2px oklch(0.705 0.213 47.604); }
.page-table-body :deep(tr:has(.page-table-cell.deleted)) { text-decoration: line-through; opacity: 0.55; }
.page-table-pending { color: var(--warning); font-weight: 500; }
/* A value typed but not whole yet: a quiet border, no error. */
.page-table-filter :deep(.page-table-filter-partial) { border-color: var(--warning); }
</style>
