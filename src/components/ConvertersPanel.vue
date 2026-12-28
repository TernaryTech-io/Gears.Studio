<script setup lang="ts">
// Schema › Converters: the project's Converters, which turn an incoming value into a property's
// type (see Gears-Plan.md, "Converters"). A Simple Converter is built from options: what it gives
// (its output), characters removed or replaced first, the incoming value's culture, then its
// output's options (number styles; date styles, exact formats and a date pattern; for text, a
// pattern to extract and a casing). Properties use them on their Conversions tab. Builders change
// them; saved together to .gears/converters.json at the head of Development, and promoted with
// the project's files. The Advanced path (a script) comes later. Under its name, its steps are tabs:
// Prepare the value, Read the value (with a text output's format) and Test the value, which runs the Converter
// as it's being edited (saved or not) on sample values, one per line, on the server's engine, and
// shows each value's result or why it failed, and the steps it went through.
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Alert, AlertAction, AlertTitle, Badge, Button, Card, Checkbox, FormField, Icon, Input, InputTags, SelectMenu, Spinner, Textarea, useToast, type SelectOption } from '@ternarytech-io/gears-ui'
import {
  api, ApiError, errorText,
  type ConverterCasing, type ConverterDefinition, type ConverterIssue, type ConverterOptions, type ConverterTestResult, type ConverterUse, type PropertyType
} from '../api'
import SaveBuildGroup from './SaveBuildGroup.vue'
import DraftNotice from './DraftNotice.vue'
import { draftKey, useEditorDraft } from '../editorDraft'
import { projectSaved } from '../projectBuild'
import EmptyState from './EmptyState.vue'
import TabBar from './TabBar.vue'

const props = defineProps<{ projectId: string; canEdit: boolean }>()
const toast = useToast()

const loaded = ref<ConverterDefinition[]>([])
const rows = ref<ConverterDefinition[]>([])
const selected = ref<number | null>(null)
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const issues = ref<ConverterIssue[]>([])
const options = ref<ConverterOptions | null>(null)
/** The properties that use the saved Converters (their Conversions tabs). */
const uses = ref<ConverterUse[]>([])

/** Copies for editing, each with the name it was read with, so a rename keeps its properties' uses. */
const copy = (list: ConverterDefinition[]) => list.map(c => ({ ...JSON.parse(JSON.stringify(c)), originalName: c.name }) as ConverterDefinition)
/** The properties using a Converter, by its saved name: "Order.Total". */
const usedBy = (c: ConverterDefinition) => c.originalName
  ? uses.value.filter(u => u.converters.some(x => x.converter === c.originalName)).map(u => `${u.model}.${u.property}`)
  : []

async function load() {
  loading.value = true
  error.value = ''
  try {
    const [state, choices] = await Promise.all([api.converters(props.projectId), options.value ? Promise.resolve(options.value) : api.converterOptions()])
    options.value = choices
    loaded.value = state.converters
    uses.value = state.uses ?? []
    rows.value = copy(state.converters)
    selected.value = rows.value.length ? 0 : null
    issues.value = []
    ready.value = true
    draft.check()
  } catch (e) {
    error.value = errorText(e, 'The Converters couldn\'t be read.')
  } finally {
    loading.value = false
  }
}
watch(() => props.projectId, load, { immediate: true })

const dirty = computed(() => JSON.stringify(rows.value) !== JSON.stringify(copy(loaded.value)))
// Unsaved changes kept in this browser while you move around (editorDraft.ts), once the saved ones are read.
const ready = ref(false)
const draft = useEditorDraft<ConverterDefinition[]>(() => props.canEdit && ready.value ? draftKey(props.projectId, 'converters') : null,
  () => rows.value, () => ready.value ? JSON.stringify(copy(loaded.value)) : null, () => dirty.value,
  value => {
    rows.value = value
    if (selected.value !== null && selected.value >= rows.value.length) selected.value = rows.value.length ? 0 : null
  })
const converter = computed(() => (selected.value === null ? null : rows.value[selected.value] ?? null))
const path = computed(() => `converters[${selected.value}]`)
/** What's wrong with a setting of the selected Converter (the server's, after a save). */
const issue = (key: string) => issues.value.find(i => i.path === `${path.value}.${key}` || i.path.startsWith(`${path.value}.${key}[`))?.message
const hasIssues = (index: number) => issues.value.some(i => i.path === `converters[${index}]` || i.path.startsWith(`converters[${index}].`))

// ---- The selected Converter's steps, a tab each: prepare the value, read it, test it ----
type StepTab = 'prepare' | 'read' | 'test'
const tab = ref<StepTab>('prepare')
// Which tab each setting is on, so a tab says how many problems it holds after a save.
const tabKeys: Record<Exclude<StepTab, 'test'>, string[]> = {
  prepare: ['replace', 'trim'],
  read: ['culture', 'numberStyles', 'dateStyles', 'dateFormats', 'datePattern', 'extract', 'casing']
}
const issuesOn = (step: Exclude<StepTab, 'test'>) => tabKeys[step].filter(key => issues.value.some(i =>
  i.path === `${path.value}.${key}` || i.path.startsWith(`${path.value}.${key}[`) || i.path.startsWith(`${path.value}.${key}.`))).length
const stepTabs = computed(() => {
  const count = (n: number) => n || undefined
  const failed = tested.value?.filter(r => !r.success).length ?? 0
  return [
    { label: 'Prepare the value', value: 'prepare', badge: count(issuesOn('prepare')) },
    { label: 'Read the value', value: 'read', badge: count(issuesOn('read')) },
    { label: 'Test the value', value: 'test', badge: failed ? `${failed} failed` : undefined }
  ]
})

async function save() {
  saving.value = true
  error.value = ''
  try {
    const state = await api.saveConverters(props.projectId, rows.value)
    loaded.value = state.converters
    uses.value = state.uses ?? []
    rows.value = copy(state.converters)
    if (selected.value !== null && selected.value >= rows.value.length) selected.value = rows.value.length ? rows.value.length - 1 : null
    issues.value = []
    draft.clear()
    toast.add({ title: 'Saved the Converters.', color: 'success' })
    void projectSaved(props.projectId)
  } catch (e) {
    if (e instanceof ApiError && Array.isArray(e.body?.issues)) {
      issues.value = e.body.issues as ConverterIssue[]
      const first = issues.value.map(i => /^converters\[(\d+)\]/.exec(i.path)?.[1]).find(Boolean)
      if (first !== undefined) {
        selected.value = Number(first)
        // The tab with the first of its problems.
        if (issuesOn('prepare')) tab.value = 'prepare'
        else if (issuesOn('read')) tab.value = 'read'
      }
      error.value = 'Some Converters have problems. Nothing was saved.'
    } else error.value = errorText(e, 'The Converters couldn\'t be saved.')
  } finally {
    saving.value = false
  }
}
function discard() {
  draft.clear()
  rows.value = copy(loaded.value)
  issues.value = []
  error.value = ''
  if (selected.value !== null && selected.value >= rows.value.length) selected.value = rows.value.length ? 0 : null
}

function add() {
  let n = rows.value.length + 1
  while (rows.value.some(c => c.name.toLowerCase() === `converter ${n}`)) n++
  rows.value.push({
    name: `Converter ${n}`, description: null, output: 'String', replace: [], trim: true, culture: null,
    numberStyles: [], dateStyles: [], dateFormats: [], datePattern: null, extract: null, casing: null
  })
  selected.value = rows.value.length - 1
}
function remove(index: number) {
  const used = usedBy(rows.value[index]!)
  if (used.length && !confirm(`${rows.value[index]!.name} is used by ${used.join(', ')}. Saving removes it there too.`)) return
  rows.value.splice(index, 1)
  issues.value = []
  selected.value = rows.value.length ? Math.min(index, rows.value.length - 1) : null
}
function move(index: number, by: number) {
  const to = index + by
  if (to < 0 || to >= rows.value.length) return
  const [item] = rows.value.splice(index, 1)
  rows.value.splice(to, 0, item!)
  selected.value = to
  issues.value = []
}

// ---- The output, and the settings each kind of output has ----
const outputItems: SelectOption<PropertyType>[] = [
  { label: 'Text', value: 'String' },
  { label: 'Int', value: 'Int', group: 'Number' }, { label: 'Long', value: 'Long', group: 'Number' },
  { label: 'Double', value: 'Double', group: 'Number' }, { label: 'Decimal', value: 'Decimal', group: 'Number' },
  { label: 'Date & Time', value: 'DateTime', group: 'Date' }, { label: 'Date Only', value: 'Date', group: 'Date' }, { label: 'Time Only', value: 'Time', group: 'Date' },
  { label: 'Boolean', value: 'Bool' },
  { label: 'Identifier (GUID)', value: 'Guid' }
]
const outputLabel = (type: PropertyType) => outputItems.find(i => i.value === type)?.label ?? type
const isNumber = (type: PropertyType) => ['Int', 'Long', 'Double', 'Decimal'].includes(type)
const isDate = (type: PropertyType) => ['DateTime', 'Date', 'Time'].includes(type)
/** A new output keeps only the settings it uses (as the server keeps them). */
function setOutput(c: ConverterDefinition, output: PropertyType) {
  c.output = output
  if (!isNumber(output)) c.numberStyles = []
  if (!isDate(output)) { c.dateStyles = []; c.dateFormats = []; c.datePattern = null }
  if (output !== 'String') { c.extract = null; c.casing = null }
  if (!isNumber(output) && !isDate(output)) c.culture = null
}

/** "AllowThousands" as "Allow thousands". */
const words = (name: string) => name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, s => s.toUpperCase()).replace(/ ([A-Z])(?=[a-z])/g, (_, l: string) => ` ${l.toLowerCase()}`)

// The culture's name is in its label, so the search finds en-US and de-DE as well as English and German.
const cultureItems = computed<SelectOption<string>[]>(() => [
  { label: 'Invariant', value: '', description: 'Not tied to a language or country: 1,234.5 and ISO dates' },
  ...(options.value?.cultures ?? []).map(c => ({ label: `${c.label} · ${c.name}`, value: c.name }))
])
const numberStyleItems = computed<SelectOption<string>[]>(() => (options.value?.numberStyles ?? []).map(s => ({ label: words(s), value: s })))
const dateStyleItems = computed<SelectOption<string>[]>(() => (options.value?.dateStyles ?? []).map(s => ({ label: words(s), value: s })))

// .NET's named sets of number styles, as starting points.
const integer = ['AllowLeadingWhite', 'AllowTrailingWhite', 'AllowLeadingSign']
const number = [...integer, 'AllowTrailingSign', 'AllowDecimalPoint', 'AllowThousands']
const numberSets: { label: string; styles: string[] }[] = [
  { label: 'Integer', styles: integer },
  { label: 'Number', styles: number },
  { label: 'Float', styles: [...integer, 'AllowDecimalPoint', 'AllowExponent'] },
  { label: 'Currency', styles: [...number, 'AllowParentheses', 'AllowCurrencySymbol'] },
  { label: 'Any', styles: [...number, 'AllowParentheses', 'AllowCurrencySymbol', 'AllowExponent'] }
]

const casingItems: SelectOption<ConverterCasing | ''>[] = [
  { label: 'Leave it as it is', value: '' },
  { label: 'UPPER CASE', value: 'UpperCase' }, { label: 'lower case', value: 'LowerCase' }, { label: 'Title Case', value: 'TitleCase' },
  { label: 'PascalCase', value: 'PascalCase', group: 'Code' }, { label: 'camelCase', value: 'CamelCase', group: 'Code' },
  { label: '_camelCase', value: 'UnderScoreCamelCase', group: 'Code' }, { label: 'kebab-case', value: 'KebabCase', group: 'Code' },
  { label: 'snake_case', value: 'SnakeCase', group: 'Code' }, { label: 'MACRO_CASE', value: 'MacroCase', group: 'Code' },
  { label: 'Train-Case', value: 'TrainCase', group: 'Code' }
]

const replaceActions: SelectOption<'remove' | 'replace'>[] = [{ label: 'Remove', value: 'remove' }, { label: 'Replace with', value: 'replace' }]
const blank = (v: unknown) => (String(v ?? '').trim() === '' ? null : String(v))

// ---- The Test panel: sample values, kept by Converter name while the page is open ----
const samples = ref<Record<string, string>>({})
const sampleText = computed({
  get: () => (converter.value ? samples.value[converter.value.name] ?? '' : ''),
  set: (text: string) => { if (converter.value) samples.value = { ...samples.value, [converter.value.name]: text } }
})
const sampleValues = computed(() => sampleText.value.split(/\r?\n/).slice(0, 50))
const testing = ref(false)
const tested = ref<ConverterTestResult[] | null>(null)
const testProblem = ref('')
const opened = ref<number | null>(null)
let timer: ReturnType<typeof setTimeout> | undefined
let asked = 0

async function test() {
  const c = converter.value
  const values = sampleValues.value
  if (!c || !sampleText.value.trim()) {
    tested.value = null
    testProblem.value = ''
    return
  }
  const mine = ++asked
  testing.value = true
  try {
    const results = await api.testConverter(props.projectId, c, values)
    if (mine !== asked) return
    tested.value = results
    testProblem.value = ''
  } catch (e) {
    if (mine !== asked) return
    tested.value = null
    // Its settings' problems, as the server words them (a save would show them on their fields).
    testProblem.value = e instanceof ApiError && Array.isArray(e.body?.issues)
      ? (e.body.issues as ConverterIssue[]).map(i => i.message).join(' ')
      : errorText(e, 'The Converter couldn\'t be tested.')
  } finally {
    if (mine === asked) testing.value = false
  }
}
// Tested again as the samples or the settings change, after a pause in typing.
watch([sampleText, () => JSON.stringify(converter.value)], () => {
  clearTimeout(timer)
  timer = setTimeout(test, 400)
})
watch(selected, () => { opened.value = null })
onBeforeUnmount(() => clearTimeout(timer))
const passed = computed(() => tested.value?.filter(r => r.success).length ?? 0)

/** A Converter's settings in a line, for the list. */
function summary(c: ConverterDefinition) {
  const parts: string[] = []
  if (c.replace.length) parts.push(`${c.replace.length} ${c.replace.length === 1 ? 'replacement' : 'replacements'}`)
  if (c.culture) parts.push(c.culture)
  if (c.dateFormats.length || c.datePattern) parts.push(c.datePattern ?? c.dateFormats[0]!)
  if (c.extract) parts.push('extracts')
  if (c.casing) parts.push(casingItems.find(i => i.value === c.casing)?.label ?? c.casing)
  return parts.join(' · ')
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle><AlertAction><Button variant="ghost" size="icon-xs" aria-label="Dismiss" @click="error = ''"><Icon name="x" /></Button></AlertAction></Alert>
    <DraftNotice :draft="draft" what="the Converters" @discard="discard" />

    <Card class="gap-0 py-0">
      <div class="flex flex-wrap items-center gap-2 p-4 border-b">
        <span class="text-sm text-muted-foreground">
          {{ rows.length.toLocaleString() }} {{ rows.length === 1 ? 'Converter' : 'Converters' }}. Properties use them on their Conversions tab.
        </span>
        <span class="ms-auto" />
        <SaveBuildGroup v-if="canEdit" :project-id="projectId" :dirty="dirty" :busy="saving" @save="save" @discard="discard" />
      </div>

      <div class="converters">
        <!-- The list: Simple Converters, then the Advanced path (later). -->
        <div class="converters-list border-e">
          <div class="converters-heading">Simple</div>
          <div v-if="loading" class="p-4 text-sm text-muted-foreground">Loading…</div>
          <button v-for="(c, i) in rows" :key="i" type="button" :class="['converters-item', { active: i === selected }]" @click="selected = i">
            <span class="flex items-center gap-2">
              <Icon name="transform" class="size-4" />
              <span class="font-medium truncate">{{ c.name || 'Unnamed' }}</span>
              <Icon v-if="hasIssues(i)" name="alert-circle" class="text-destructive size-4" aria-label="Has problems" />
              <Badge variant="secondary" class="ms-auto">{{ outputLabel(c.output) }}</Badge>
            </span>
            <span v-if="summary(c)" class="text-sm text-muted-foreground truncate">{{ summary(c) }}</span>
          </button>
          <div v-if="canEdit" class="p-2">
            <Button variant="ghost" size="sm" @click="add"><Icon name="plus" />New Converter</Button>
          </div>
          <div class="converters-heading mt-2">Advanced</div>
          <div class="px-4 pb-4 text-sm text-muted-foreground">
            <Badge variant="secondary" class="mb-1">Coming later</Badge>
            <div>A script that builds the conversion in code of your own.</div>
          </div>
        </div>

        <!-- The selected Converter -->
        <div class="converters-editor">
          <EmptyState v-if="!converter" icon="transform" title="No Converters yet" class="m-auto"
            description="A Converter turns an incoming value into a property's type, such as '1.234,50 €' into the decimal 1234.50, or '31.12.2026 23:59' into a date.">
            <Button v-if="canEdit" @click="add"><Icon name="plus" />New Converter</Button>
          </EmptyState>

          <div v-else class="flex flex-col gap-4 p-4">
            <div class="grid grid-cols-12 gap-4">
              <div class="col-span-12 md:col-span-7">
                <FormField label="Name" :error="issue('name')" v-slot="{ attrs }">
                  <Input v-bind="attrs" v-model="converter.name" :disabled="!canEdit" />
                </FormField>
              </div>
              <div class="col-span-12 md:col-span-5">
                <FormField label="Gives" description="Properties of this type can use it." :error="issue('output')">
                  <SelectMenu :model-value="converter.output" :items="outputItems" :disabled="!canEdit" aria-label="Gives"
                    @update:model-value="v => setOutput(converter!, v as PropertyType)" />
                </FormField>
              </div>
            </div>
            <FormField label="Description" :error="issue('description')" v-slot="{ attrs }">
              <Textarea v-bind="attrs" :model-value="converter.description ?? ''" :rows="2" autoresize :disabled="!canEdit" placeholder="What it's for"
                @update:model-value="v => converter!.description = blank(v)" />
            </FormField>
            <div class="text-sm text-muted-foreground">
              <template v-if="usedBy(converter).length">Used by {{ usedBy(converter).join(', ') }}.</template>
              <template v-else>Not used yet: properties pick it on their Conversions tab, in Models.</template>
            </div>

            <!-- Its steps, a tab each: prepare the value, read it, test it -->
            <div class="border-b converters-tabs">
              <TabBar variant="line" v-model="tab" :items="stepTabs" />
            </div>

            <template v-if="tab === 'prepare'">
            <div class="text-sm text-muted-foreground">Characters found as typed (not a pattern), removed or replaced in order.</div>
            <div v-for="(r, ri) in converter.replace" :key="ri" class="flex flex-wrap items-start gap-2">
              <Input v-model="r.find" :disabled="!canEdit" placeholder="Characters" class="converters-find font-mono" :aria-label="`Find ${ri + 1}`" :aria-invalid="(!!issue(`replace[${ri}].find`)) || undefined" />
              <SelectMenu :model-value="r.with === null ? 'remove' : 'replace'" :items="replaceActions" :disabled="!canEdit" class="converters-action"
                :aria-label="`What happens to ${r.find || 'them'}`" @update:model-value="v => r.with = v === 'remove' ? null : (r.with ?? '')" />
              <Input v-if="r.with !== null" v-model="r.with" :disabled="!canEdit" placeholder="Nothing" class="converters-find font-mono" :aria-label="`Replace ${ri + 1} with`" />
              <Button v-if="canEdit" variant="ghost" size="icon" :aria-label="`Remove step ${ri + 1}`" @click="converter.replace.splice(ri, 1)"><Icon name="trash" /></Button>
              <div v-if="issue(`replace[${ri}].find`)" class="w-full text-sm text-destructive">{{ issue(`replace[${ri}].find`) }}</div>
            </div>
            <div class="flex flex-wrap items-center gap-4">
              <Button v-if="canEdit" variant="outline" size="sm"
                @click="converter.replace.push({ find: '', with: null })"><Icon name="plus" />Remove or replace characters</Button>
              <label class="flex items-center gap-2"><Checkbox v-model="converter.trim" :disabled="!canEdit" /><span>Trim white space at the ends</span></label>
            </div>
            </template>

            <template v-else-if="tab === 'read'">
            <FormField v-if="isNumber(converter.output) || isDate(converter.output)" label="Culture"
              description="How the incoming value is written: 1.234,50 in de-DE is 1,234.50 in en-US." :error="issue('culture')">
              <SelectMenu searchable :model-value="converter.culture ?? ''" :items="cultureItems" :disabled="!canEdit" placeholder="Invariant"
                @update:model-value="v => converter!.culture = blank(v)" />
            </FormField>

            <template v-if="isNumber(converter.output)">
              <FormField label="Number styles" description="What the incoming number may have. None for .NET's default for the type." :error="issue('numberStyles')">
                <SelectMenu searchable v-model="converter.numberStyles" :items="numberStyleItems" multiple :disabled="!canEdit" placeholder="Default" />
              </FormField>
              <div v-if="canEdit" class="flex flex-wrap items-center gap-1">
                <span class="text-sm text-muted-foreground me-1">Start from</span>
                <Button v-for="set in numberSets" :key="set.label" variant="ghost" size="sm"
                  @click="converter.numberStyles = [...set.styles]">{{ set.label }}</Button>
              </div>
            </template>

            <template v-else-if="isDate(converter.output)">
              <FormField label="Date styles" :error="issue('dateStyles')">
                <SelectMenu searchable v-model="converter.dateStyles" :items="dateStyleItems" multiple :disabled="!canEdit" placeholder="None" />
              </FormField>
              <FormField label="Exact formats" description="Tried in order, such as dd.MM.yyyy or MM/dd/yyyy HH:mm. None: read as the culture writes dates."
                :error="issue('dateFormats')">
                <InputTags v-model="converter.dateFormats" :disabled="!canEdit" placeholder="Type a format, then Enter" />
              </FormField>
              <FormField label="Date pattern" :error="issue('datePattern')"
                description="For values .NET doesn't read well, such as too many fractional digits, or words around the date. Type its format, such as yyyy-MM-dd HH:mm:ss.fffffffff. Tried after the exact formats." v-slot="{ attrs }">
                <Input v-bind="attrs" :model-value="converter.datePattern ?? ''" :disabled="!canEdit" class="font-mono" placeholder="None"
                  @update:model-value="v => converter!.datePattern = blank(v)" />
              </FormField>
            </template>

            <template v-else-if="converter.output === 'String'">
              <FormField label="Extract" :error="issue('extract')"
                description="A regular expression for the part to keep: its value group, else its first group, else the whole match. Empty keeps it all." v-slot="{ attrs }">
                <Input v-bind="attrs" :model-value="converter.extract ?? ''" :disabled="!canEdit" class="font-mono" placeholder="None, such as ^(?<value>[^,]+)"
                  @update:model-value="v => converter!.extract = blank(v)" />
              </FormField>
            </template>
            <div v-else class="text-sm text-muted-foreground">
              {{ converter.output === 'Bool' ? 'Read as yes or no: true, yes, y, 1 and on; false, no, n, 0 and off, in any case.' : 'Read as a GUID, with or without dashes and braces.' }}
            </div>

            <!-- Then the output -->
            <template v-if="converter.output === 'String'">
              <h4 class="converters-title mt-2">Then format it</h4>
              <FormField label="Casing" :error="issue('casing')">
                <SelectMenu :model-value="converter.casing ?? ''" :items="casingItems" :disabled="!canEdit" aria-label="Casing"
                  @update:model-value="v => converter!.casing = (v || null) as ConverterCasing | null" />
              </FormField>
            </template>
            <div v-else class="text-sm text-muted-foreground">Stored as the property's type: nothing more to format.</div>
            </template>

            <div v-else class="converters-test">
              <FormField label="Sample values" description="One per line, up to 50. Tested as you type, with the settings on the other tabs, saved or not." v-slot="{ attrs }">
                <Textarea v-bind="attrs" v-model="sampleText" :rows="5" class="font-mono" placeholder="1.234,50 €&#10;-12,5&#10;n/a" />
              </FormField>
              <div class="converters-results">
                <div class="flex items-center gap-2 text-sm mb-1">
                  <span class="font-medium">Results</span>
                  <Spinner v-if="testing" />
                  <span v-else-if="tested" class="text-muted-foreground">{{ passed }} of {{ tested.length }} converted</span>
                </div>
                <div v-if="testProblem" class="text-sm text-destructive">{{ testProblem }}</div>
                <div v-else-if="!tested" class="text-sm text-muted-foreground">Type sample values to see what this Converter makes of them.</div>
                <div v-else class="converters-result-list">
                  <div v-for="(r, ri) in tested" :key="ri" class="converters-result-item">
                    <button type="button" class="converters-result" :aria-expanded="opened === ri" @click="opened = opened === ri ? null : ri">
                      <Icon :name="r.success ? (r.value === null ? 'circle-dashed' : 'circle-check') : 'circle-x'"
                        :class="r.success ? (r.value === null ? 'text-muted-foreground' : 'text-success') : 'text-destructive'" />
                      <code class="converters-in truncate" :title="r.input ?? ''">{{ r.input || '(empty)' }}</code>
                      <Icon name="arrow-right" class="text-muted-foreground flex-none size-4" />
                      <code v-if="r.success && r.value !== null" class="converters-out truncate" :title="r.value">{{ r.value }}</code>
                      <span v-else-if="r.success" class="text-sm text-muted-foreground">nothing (empty)</span>
                      <span v-else class="min-w-0 flex-1 text-sm text-destructive truncate" :title="r.problem ?? ''">{{ r.problem }}</span>
                      <Icon :name="opened === ri ? 'chevron-up' : 'chevron-down'" class="ms-auto text-muted-foreground flex-none size-4" />
                    </button>
                    <ol v-if="opened === ri" class="converters-steps text-sm">
                      <li v-for="(s, si) in r.steps" :key="si"><span class="text-muted-foreground">{{ s.step }}:</span> <code>{{ s.value || '(empty)' }}</code></li>
                      <li v-if="!r.success" class="text-destructive">{{ r.problem }}</li>
                    </ol>
                  </div>
                </div>
              </div>
            </div>

            <div v-if="canEdit" class="flex gap-2 border-t pt-4">
              <Button variant="ghost" size="sm" :disabled="selected === 0" @click="move(selected ?? 0, -1)"><Icon name="arrow-up" />Up</Button>
              <Button variant="ghost" size="sm" :disabled="selected === rows.length - 1" @click="move(selected ?? 0, 1)"><Icon name="arrow-down" />Down</Button>
              <Button variant="ghost" size="sm" class="ms-auto text-destructive" @click="remove(selected ?? 0)"><Icon name="trash" />Delete Converter</Button>
            </div>
          </div>
        </div>
      </div>
    </Card>
  </div>
</template>

<style scoped>
.converters { display: grid; grid-template-columns: minmax(14rem, 18rem) 1fr; min-height: 28rem; }
@media (max-width: 767.98px) { .converters { grid-template-columns: 1fr; } .converters-list { border-right: 0 !important; border-bottom: 1px solid var(--border); } }
.converters-list { display: flex; flex-direction: column; min-width: 0; }
.converters-heading { padding: 0.75rem 1rem 0.25rem; font-size: 0.75rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted-foreground); }
.converters-item {
  display: flex; flex-direction: column; gap: 0.125rem; width: 100%; padding: 0.5rem 1rem; border: 0; background: transparent; text-align: start; color: inherit; min-width: 0;
}
.converters-item:hover { background: var(--muted); }
.converters-item.active { background: var(--accent); box-shadow: inset 3px 0 0 var(--primary); }
.converters-editor { display: flex; flex-direction: column; min-width: 0; }
/* The tabs run to the editor's edges, as the query's steps do. */
.converters-tabs { margin-inline: -1rem; padding-inline: 1rem; }
.converters-title { margin: 0; font-size: 0.75rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted-foreground); }
.converters-find { width: 12rem; max-width: 100%; }
.converters-action { width: 10rem; }
.converters-test { display: grid; grid-template-columns: minmax(12rem, 1fr) minmax(0, 1.4fr); gap: 1rem; align-items: start; }
@media (max-width: 991.98px) { .converters-test { grid-template-columns: 1fr; } }
.converters-results { min-width: 0; padding-top: 0.25rem; }
.converters-result-list { border: 1px solid var(--border); border-radius: var(--radius); }
.converters-result {
  display: flex; align-items: center; gap: 0.5rem; width: 100%; min-width: 0; padding: 0.375rem 0.625rem; border: 0; background: transparent; color: inherit; text-align: start;
}
.converters-result-item + .converters-result-item { border-top: 1px solid var(--border); }
.converters-result:hover { background: var(--muted); }
/* The value in keeps its width (up to 40%); the result or the problem takes what's left. */
.converters-in { flex: 0 0 auto; max-width: 40%; }
.converters-out { min-width: 0; }
.converters-steps { margin: 0; padding: 0.25rem 0.75rem 0.5rem 2.25rem; background: var(--muted); }
.flex-none { flex: none; }
</style>
