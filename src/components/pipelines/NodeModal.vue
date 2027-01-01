<script setup lang="ts">
// A node, opened from the canvas (double-click, or Enter on the selected node): what comes in on
// the left, its Parameters (the settings its node type declares) and Settings (name, id, stage,
// worker, retries, connections) in the middle with Execute step, and what it sent on, on the right.
// The input is what the steps before it sent this way the last time they were executed (executing
// one that hasn't been executes it first); a first step runs once, with sample values if it's given
// any. Execute step runs Gears' own node types on the server, as a dry run.
import { computed, ref, watch } from 'vue'
import { api, appStubOf, errorText, type TriggerItemsResult, type RecordShape, type RunNodeProfile, type EnvironmentSlug, type HookListenInfo, type JsonValue, type NodeTypeInfo, type PipelineChoices, type PipelineDefinition, type PipelineIssue, type StepResult, type WorkflowRunInfo, type WorkItemStatus } from '../../api'
import { session } from '../../session'
import { memberPath } from '../pages/expressions'
import PipelineInspector from './PipelineInspector.vue'
import HookListen from './HookListen.vue'
import StepItems, { type ShownItem } from './StepItems.vue'
import RunItems from './RunItems.vue'
import ItemPath from './ItemPath.vue'
import ProfileTable from './ProfileTable.vue'
import { Alert, AlertDescription, AlertTitle, Badge, Button, CopyButton, Dialog, DialogContent, DialogHeader, DialogTitle, FormField, Icon, Input, SelectMenu, Spinner, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Textarea, Tooltip, TooltipContent, TooltipTrigger } from '@ternarytech-io/gears-ui'
import EmptyState from '../EmptyState.vue'
import Segmented from '../Segmented.vue'
import TabBar from '../TabBar.vue'

/** A pipeline run shown on the canvas: the Output side lists the node's items in it. */
export interface ShownRun {
  kind: EnvironmentSlug; runId: string; counts: Record<string, { status: WorkItemStatus; count: number }[]>; version: number
  /** When its states were deleted (it can't be rerun or rolled back). */
  statesDeleted?: string | null
}

/** A node's last Execute step, and its settings then (to tell when it's changed since). */
export interface Execution { result: StepResult; settings: string; at: number }
/** Where the open node's input comes from. */
export type StepInput =
  | { kind: 'first' }
  | { kind: 'from'; sources: { id: string; label: string; output: string; items: ShownItem[] | null }[] }

const props = defineProps<{
  pipeline: PipelineDefinition; nodeId: string | null; nodeTypes: NodeTypeInfo[]; issues: PipelineIssue[]; readOnly: boolean
  choices?: PipelineChoices; projectId: string; executions: Record<string, Execution>; running: string | null; input: StepInput | null
  /** Sample values for a first step, as JSON (an object, or a list of them). */
  sample: string
  /** The pipeline run on the canvas, if one is. */
  run?: ShownRun | null
  /** Whether the viewer may decide held items. */
  canDecide?: boolean
  /** Whether it's a pipeline's or a workflow's: a Page action sends a workflow its rows together. */
  kind?: 'pipeline' | 'workflow'
  /** Its name as it's saved, which its runs are kept under; null for a new one. */
  savedName?: string | null
}>()
const open = defineModel<boolean>('open', { default: false })
/** Execute step: the node, and with several sources the one shown, whose items alone it runs over (Trigger-Models-Plan decision 10); `sample` for a record node's sample data. */
const emit = defineEmits<{ execute: [id: string, from?: { id: string; output: string } | 'sample']; remove: [id: string]; 'update:sample': [text: string]; decided: []; called: [info: HookListenInfo] }>()
/** The run item whose path the Output side shows, if one. */
const pathItem = ref<string | null>(null)
watch(() => [props.nodeId, props.run?.runId], () => { pathItem.value = null })
/** A node as the path names it: its name, its type's, or its id. */
const labelOf = (id: string) => {
  const n = props.pipeline.nodes.find(x => x.id === id)
  return n?.name || (n && props.nodeTypes.find(t => t.key.toLowerCase() === n.type.toLowerCase())?.name) || id
}

const node = computed(() => props.pipeline.nodes.find(n => n.id === props.nodeId) ?? null)

// ---- An Analyze node in a run: its profile, beside its items ----
const analyzes = computed(() => node.value?.type.toLowerCase() === 'analyze')
const runView = ref<'profile' | 'items'>('profile')
const profile = ref<RunNodeProfile | null>(null)
const profileError = ref('')
watch(() => [props.run?.runId, props.run?.version, node.value?.id, analyzes.value] as const, async () => {
  if (!props.run || !node.value || !analyzes.value) { profile.value = null; return }
  try {
    profile.value = (await api.runProfile(props.projectId, props.run.kind, props.run.runId, node.value.id))[0] ?? null
    profileError.value = ''
  } catch (e) {
    profileError.value = errorText(e, "The profile couldn't be read.")
  }
}, { immediate: true })
const info = computed(() => node.value ? props.nodeTypes.find(t => t.key.toLowerCase() === node.value!.type.toLowerCase()) ?? null : null)
const title = computed(() => node.value?.name || info.value?.name || node.value?.type || '')
const tab = ref('parameters')
watch(() => props.nodeId, () => { tab.value = 'parameters' })

/** Gears' own node types and an installed connector's run here; a developer's (and Code, built into the Worker) only in the Worker. */
const executable = computed(() => (!!info.value?.standard || !!info.value?.onServer) && !info.value.workerOnly)
const whyNot = computed(() => info.value?.workerOnly
  ? 'Its code is built into the Worker: start a run to see what it does. Its compile errors show with its parameters.'
  : 'It\'s your own node type: run the pipeline in the Worker to see what it does.')
const execution = computed(() => props.nodeId ? props.executions[props.nodeId] ?? null : null)
const stale = computed(() => !!execution.value && !!node.value && execution.value.settings !== JSON.stringify(node.value.settings))
const busy = computed(() => props.running !== null)

// The input: a source at a time when it comes from several.
const source = ref(0)
watch(() => props.nodeId, () => { source.value = 0 })
const sources = computed(() => props.input?.kind === 'from' ? props.input.sources : [])
const current = computed(() => sources.value[source.value] ?? sources.value[0] ?? null)
// ---- A record node (Create, Update, Upsert Record): sample data in From Type's shape, whatever comes before it ----
const fromTypes: Record<string, { setting: string; label: string; pick: string }> = {
  model: { setting: 'fromModel', label: 'model', pick: 'From model' }, shape: { setting: 'fromShape', label: 'shape', pick: 'From shape' },
  filetype: { setting: 'fromFileType', label: 'file type', pick: 'From file type' }
}
const savesRecord = computed(() => !!info.value?.settings.some(s => s.name === 'fromType'))
/** What From Type picks from; null for JSON. */
const fromType = computed(() => savesRecord.value ? fromTypes[String(node.value?.settings.fromType ?? 'json').toLowerCase()] ?? null : null)
const fromName = computed(() => fromType.value ? String(node.value?.settings[fromType.value.setting] ?? '') : '')
/** What the Input side shows: the step before's items, or the sample data. */
const side = ref<'step' | 'sample'>('sample')
watch(() => [props.nodeId, open.value], () => { side.value = sources.value.some(s => s.items !== null) ? 'step' : 'sample' }, { immediate: true })
const sides = [{ label: 'Step before', value: 'step' }, { label: 'Sample data', value: 'sample' }]
const showsSample = computed(() => props.input?.kind === 'first' || (savesRecord.value && side.value === 'sample'))
const fromShape = ref<RecordShape | null>(null)
const fromError = ref('')
/** The sample data as it was last made here, so picking another model replaces it only when it hasn't been changed. */
let made = ''
watch(() => [open.value, node.value?.id, fromName.value, fromType.value?.setting] as const, async ([isOpen, id, name], was) => {
  if (!isOpen || id !== was?.[1]) made = ''
  fromShape.value = null
  fromError.value = ''
  if (!isOpen || !name) return
  // Picked just now, in this node's window, rather than there when it opened.
  const picked = !!was?.[0] && was[1] === id
  try {
    const found = await api.recordShape(props.projectId, { name })
    if (fromName.value !== name || node.value?.id !== id) return
    fromShape.value = found
    if (picked && !props.readOnly && (!props.sample.trim() || props.sample === made)) useSample(found.items)
  } catch (e) {
    if (fromName.value === name) fromError.value = errorText(e, `${name} couldn't be read.`)
  }
}, { immediate: true })
function useSample(items: RecordShape['items']) {
  made = JSON.stringify(items.length === 1 ? items[0] : items, null, 2)
  emit('update:sample', made)
}
async function generateSample() {
  if (props.sample.trim() && props.sample !== made && !confirm('Replace its sample data with new records?')) return
  const name = fromName.value
  generating.value = true
  try {
    const found = await api.recordShape(props.projectId, { name, count: testCount.value, seed: ++seed })
    if (fromName.value === name) useSample(found.items)
  } catch (e) {
    fromError.value = errorText(e, 'Sample data couldn\'t be made.')
  } finally {
    generating.value = false
  }
}

// ---- The first input item, for the {{ }} fields (Trigger-Models-Plan step 8) ----
type Values = Record<string, unknown>
const isValues = (v: unknown): v is Values => !!v && typeof v === 'object' && !Array.isArray(v)
/** The first item of test data (an object, or a list of them). */
const firstOf = (data: unknown): Values | null => isValues(data) ? data : Array.isArray(data) && isValues(data[0]) ? data[0] : null
/**
 * What the node gets: the source shown's items from the last execution; else, from a first step
 * before it, its test data or the example its type says it sends; for a first step, its own starting values.
 */
const inputSample = computed<Values | null>(() => {
  if (savesRecord.value && showsSample.value) return ownSample()
  if (props.input?.kind === 'first') {
    try { return firstOf(props.sample.trim() ? JSON.parse(props.sample) : null) ?? (isValues(sends.value) ? sends.value : null) } catch { return null }
  }
  const shown = current.value
  if (!shown) return null
  const executed = shown.items?.[0]?.state.values
  if (isValues(executed)) return executed
  const before = props.pipeline.nodes.find(n => n.id === shown.id)
  if (before && !props.pipeline.connections.some(c => c.to === before.id))
    return firstOf(before.testData) ?? firstOf(props.nodeTypes.find(t => t.key.toLowerCase() === before.type.toLowerCase())?.sends) ?? ownSample()
  return ownSample()
})
/** A record node's sample data, or its From Type's shape until it has some; nothing for other nodes. */
function ownSample(): Values | null {
  if (!savesRecord.value) return null
  try { return firstOf(props.sample.trim() ? JSON.parse(props.sample) : null) ?? fromShape.value?.items[0] ?? null } catch { return null }
}

function executeShown() {
  if (!node.value) return
  // With nothing in the sample, it runs over what the step before sends.
  if (savesRecord.value && side.value === 'sample' && props.input?.kind === 'from') {
    if (props.sample.trim()) return emit('execute', node.value.id, 'sample')
    side.value = 'step'
  }
  const shown = sources.value.length > 1 ? current.value : null
  emit('execute', node.value.id, shown ? { id: shown.id, output: shown.output } : undefined)
}
const sampleError = computed(() => {
  if (!props.sample.trim()) return undefined
  try {
    const parsed = JSON.parse(props.sample)
    const list = Array.isArray(parsed) ? parsed : [parsed]
    return list.every(v => v && typeof v === 'object' && !Array.isArray(v)) ? undefined : 'Write an object of values, or a list of them.'
  } catch (e) {
    return e instanceof Error ? e.message : 'It isn\'t JSON.'
  }
})

// A trigger with a model (Trigger-Models-Plan step 5): what it sends follows its model, asked of the
// server as its settings change; Generate test data makes items in that shape.
const modelTriggers = new Set(['manualtrigger', 'pageactiontrigger', 'recordchangedtrigger', 'exploreractiontrigger'])
const takesModel = computed(() => !!node.value && modelTriggers.has(node.value.type.toLowerCase()))
const shaped = ref<TriggerItemsResult | null>(null)
const shapeError = ref('')
let shapeTimer: ReturnType<typeof setTimeout> | undefined
const shapeKey = computed(() => takesModel.value && open.value && node.value ? `${node.value.type}|${JSON.stringify(node.value.settings)}|${props.kind}` : '')
watch(shapeKey, key => {
  clearTimeout(shapeTimer)
  if (!key) { shaped.value = null; return }
  shapeTimer = setTimeout(async () => {
    try {
      shaped.value = await api.triggerItems(props.projectId, { type: node.value!.type, settings: node.value!.settings, count: 1, seed: 1, kind: props.kind })
      shapeError.value = ''
    } catch (e) {
      shaped.value = null
      shapeError.value = errorText(e, 'What it sends couldn\'t be worked out.')
    }
  }, 300)
}, { immediate: true })
const testCount = ref(3)
let seed = 0
const generating = ref(false)
async function generate() {
  if (!node.value) return
  if (props.sample.trim() && !confirm('Replace its test data with new records?')) return
  generating.value = true
  try {
    const made = await api.triggerItems(props.projectId, { type: node.value.type, settings: node.value.settings, count: testCount.value, seed: ++seed, kind: props.kind })
    shapeError.value = ''
    emit('update:sample', JSON.stringify(made.items.length === 1 ? made.items[0] : made.items, null, 2))
  } catch (e) {
    shapeError.value = errorText(e, 'Test data couldn\'t be made.')
  } finally {
    generating.value = false
  }
}

// A trigger that says what it sends: its fields (each a path, its kind and an example), and an example to start with.
const sends = computed(() => (takesModel.value ? shaped.value?.sends : null) ?? info.value?.sends ?? null)
/** A field the steps after it read, as an expression shows it. */
const firstField = computed(() => sentFields.value.find(f => f.kind !== 'list')?.path ?? null)
const sentFields = computed(() => sends.value ? fieldsOf(sends.value) : [])
function fieldsOf(value: JsonValue, path = ''): { path: string; kind: string; example: string }[] {
  if (value && typeof value === 'object' && !Array.isArray(value))
    return Object.entries(value).flatMap(([key, v]) => fieldsOf(v, memberPath(path, key) ?? key))
  const kind = value === null ? 'text or empty' : Array.isArray(value) ? 'list' : typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'yes or no'
    : typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) ? 'date and time' : 'text'
  return [{ path, kind, example: value === null ? 'empty' : JSON.stringify(value) }]
}
function fillExample() {
  if (sends.value) emit('update:sample', JSON.stringify(sends.value, null, 2))
}

// The output: how it went, what it would have written, then the items.
const outputItems = computed<ShownItem[]>(() => execution.value?.result.items.map(i => ({ output: i.output, state: i.state })) ?? [])
const summary = computed(() => {
  const outcomes = execution.value?.result.outcomes ?? []
  const by = new Map<string, number>()
  for (const o of outcomes) by.set(o.outcome, (by.get(o.outcome) ?? 0) + 1)
  return [...by.entries()]
})
const messages = computed(() => [...new Set((execution.value?.result.outcomes ?? []).filter(o => o.outcome !== 'Success' && o.message).map(o => o.message!))].slice(0, 5))
/** What a step that went well says: what a dry run didn't do, a name the item doesn't have. */
const notes = computed(() => [...new Set((execution.value?.result.outcomes ?? []).filter(o => o.outcome === 'Success' && o.message).map(o => o.message!))].slice(0, 5))
const outcomeColor = (outcome: string) => outcome === 'Success' ? 'success' : outcome === 'Review' ? 'warning' : outcome === 'Failure' ? 'destructive' : 'secondary'
// A web hook's address in the environment shown: each environment has its own.
const stub = ref('')
watch(() => props.projectId, async id => { stub.value = await appStubOf(id) }, { immediate: true })
const hookAddress = computed(() => {
  if (node.value?.type.toLowerCase() !== 'webhooktrigger') return null
  const path = String(node.value.settings.path ?? '').trim().replace(/^\/+|\/+$/g, '')
  return `${window.location.origin}/hooks/${session.environment}/${stub.value}/${path || '{path}'}`
})
/** The names in a web hook's starting values that a real call's item doesn't have. */
const notInCall = computed(() => {
  if (!hookAddress.value || !props.sample.trim() || sampleError.value) return []
  const parsed = JSON.parse(props.sample) as Values | Values[]
  // A file it takes goes in the value its trigger names.
  const file = String(node.value?.settings.fileField ?? '').trim().split('.')[0]!.toLowerCase()
  return [...new Set((Array.isArray(parsed) ? parsed : [parsed]).flatMap(v => Object.keys(v)))].filter(k => !['body', 'query', 'headers', 'method', file].includes(k.toLowerCase()))
})

// ---- Use a past call: a web hook's starting values from a call it had in Development, whose run kept them ----
const pastOpen = ref(false)
const pastCalls = ref<WorkflowRunInfo[]>([])
const pastLoading = ref(false)
const pastError = ref('')
watch(() => [props.nodeId, props.savedName, open.value], () => { pastOpen.value = false })
async function showPastCalls() {
  pastOpen.value = !pastOpen.value
  if (!pastOpen.value) return
  pastCalls.value = []
  pastError.value = ''
  if (!props.savedName) return
  pastLoading.value = true
  try {
    // Development's only: another environment's calls hold real data, and starting values go into the repository.
    pastCalls.value = (await api.workflowRuns(props.projectId, props.savedName))
      .filter(r => r.environment === 'development' && r.status !== 'Running' && r.trigger.startsWith('Web hook ')).slice(0, 10)
  } catch (e) {
    pastError.value = errorText(e, 'The calls couldn\'t be read.')
  } finally {
    pastLoading.value = false
  }
}
async function usePastCall(run: WorkflowRunInfo) {
  const trigger = node.value
  if (!trigger) return
  pastError.value = ''
  try {
    const found = (await api.workflowRun(props.projectId, run.id)).trace?.find(s => s.node === trigger.id)?.input[0]?.state.values
    // Another node was opened meanwhile.
    if (node.value?.id !== trigger.id) return
    if (!isValues(found)) {
      pastError.value = 'That call didn\'t start here: another trigger of the workflow took it.'
      return
    }
    if (props.sample.trim() && !confirm('Replace its starting values with this call\'s?')) return
    const values = JSON.parse(JSON.stringify(found)) as Values
    // A run from before Gears left the trigger's secret out of the values may still hold it.
    const secret = ['x-gears-secret', trigger.settings.check === 'secret' ? String(trigger.settings.header ?? '').trim().toLowerCase() : '']
    if (isValues(values.headers))
      values.headers = Object.fromEntries(Object.entries(values.headers).filter(([k]) => !secret.includes(k.toLowerCase())))
    emit('update:sample', JSON.stringify(values, null, 2))
    pastOpen.value = false
  } catch (e) {
    pastError.value = errorText(e, 'The call couldn\'t be read.')
  }
}
const when = computed(() => execution.value ? new Date(execution.value.at).toLocaleTimeString() : '')
</script>

<template>
  <Dialog v-model:open="open"><DialogContent class="gap-0 overflow-hidden p-0 sm:max-w-[calc(100vw-4rem)]">
    <DialogHeader class="border-b px-6 py-4 pe-14">
      <div v-if="node" class="flex w-full min-w-0 items-center gap-2">
        <Icon :name="info ? 'box' : 'box-off'" class="size-5 shrink-0 text-muted-foreground" />
        <div style="min-width: 0">
          <DialogTitle class="truncate">{{ title }}</DialogTitle>
          <div class="text-sm text-muted-foreground truncate"><code>{{ node.id }}</code><template v-if="node.name || !info"> · {{ info?.name ?? node.type }}</template><template v-if="info?.category"> · {{ info.category }}</template></div>
        </div>
        <div class="ms-auto flex items-center gap-2">
          <Tooltip><TooltipTrigger as-child>
            <Button :disabled="!executable || busy || readOnly || (showsSample && !!sampleError)" @click="executeShown"><Spinner v-if="running === node.id" /><Icon v-else name="player-play" />Execute step</Button>
          </TooltipTrigger><TooltipContent>{{ executable ? 'Run it over the input, on the server. A dry run: nothing is written.' : info?.workerOnly ? 'Code runs only in the Worker.' : 'Your own node types run only in the Worker.' }}</TooltipContent></Tooltip>
          <Button v-if="!readOnly" variant="ghost" size="icon" aria-label="Remove the node" @click="emit('remove', node.id)" class="text-destructive"><Icon name="trash" /></Button>
        </div>
      </div>
      <DialogTitle v-else>{{ title }}</DialogTitle>
    </DialogHeader>

    <div v-if="node" class="node-modal">
      <!-- Input -->
      <section class="node-modal-pane" aria-label="Input">
        <div class="node-modal-heading">
          <span>Input</span>
          <SelectMenu v-if="sources.length > 1" v-model="source" aria-label="From" class="ms-auto node-modal-from"
            :items="sources.map((s, i) => ({ label: `${s.label} · ${s.output}`, value: i }))" size="sm" />
          <span v-else-if="current" class="ms-auto text-sm text-muted-foreground truncate">From <code>{{ current.id }}</code> · {{ current.output }}</span>
        </div>
        <EmptyState v-if="run" icon="route" title="Each item's own way in"
          description="This node's items in the run are on the right. Open one to see the values it arrived with, and what each node before it changed." />
        <template v-else-if="savesRecord && showsSample">
          <div v-if="input?.kind === 'from'" class="border-b px-3 py-2"><Segmented v-model="side" :items="sides" aria-label="Input is" /></div>
          <div class="p-4 flex flex-col gap-3 overflow-auto" data-testid="record-sample">
            <p v-if="!fromType" class="text-sm text-muted-foreground">Paste JSON in the shape this step gets. The properties' <code>{{ '{' + '{ }' + '}' }}</code> are completed from it and tried on it.</p>
            <p v-else-if="!fromName" class="text-sm text-muted-foreground">Pick {{ fromType.pick }} to get sample data in its shape.</p>
            <template v-else>
              <p class="text-sm text-muted-foreground">Sample data in the {{ fromType.label }} {{ fromName }}'s shape. The properties' <code>{{ '{' + '{ }' + '}' }}</code> are completed from it and tried on it.</p>
              <Alert v-if="fromError" variant="warning"><Icon name="alert-triangle" /><AlertTitle>{{ fromError }}</AlertTitle></Alert>
              <div class="flex items-end gap-2">
                <FormField label="Records" style="width: 6rem" v-slot="{ attrs }">
                  <Input v-bind="attrs" v-model.number="testCount" type="number" min="1" max="50" :disabled="readOnly" aria-label="How many records" class="h-8" />
                </FormField>
                <Button size="sm" :disabled="readOnly || generating || !(testCount >= 1 && testCount <= 50)" @click="generateSample"><Spinner v-if="generating" /><Icon v-else name="wand" />Generate sample data</Button>
              </div>
            </template>
            <FormField label="Sample data (JSON)" :error="sampleError"
              description="An object, or a list of them for several items. Saved with the flow for testing: Execute step runs over it. A real run reads what the step before sends." v-slot="{ attrs }">
              <Textarea v-bind="attrs" class="font-mono min-h-72" :rows="16" :model-value="sample" :disabled="readOnly" placeholder="{ &quot;body&quot;: { &quot;title&quot;: &quot;Hello&quot; } }" spellcheck="false"
                @update:model-value="v => emit('update:sample', String(v ?? ''))" />
            </FormField>
          </div>
        </template>
        <div v-else-if="input?.kind === 'first'" class="p-4 flex flex-col gap-2 overflow-auto">
          <p v-if="takesModel" class="text-sm text-muted-foreground">
            Nothing comes before it: a run starts here with what it sends{{ shaped?.model ? `, in ${shaped.model}'s shape` : '' }}. Generate test data in that shape, or write your own.
          </p>
          <p v-else-if="sends" class="text-sm text-muted-foreground">
            Nothing comes before it: a run starts here with the item it sends. Fill in an example to test the steps after it, and change its values to real ones.
          </p>
          <p v-else class="text-sm text-muted-foreground">Nothing comes before it: it runs once, with an empty item, as a run starts it. Give it values to start with, if it reads them.</p>
          <Alert variant="warning" v-if="shapeError"><Icon name="alert-triangle" /><AlertTitle>{{ shapeError }}</AlertTitle></Alert>
          <div v-else-if="takesModel && shaped?.note" class="text-sm text-muted-foreground" data-testid="trigger-note">{{ shaped.note }}</div>
          <div v-if="takesModel && sends" class="flex items-end gap-2" data-testid="generate-test-data">
            <FormField label="Records" style="width: 6rem" v-slot="{ attrs }">
              <Input v-bind="attrs" v-model.number="testCount" type="number" min="1" max="50" :disabled="readOnly" aria-label="How many records" class="h-8" />
            </FormField>
            <Button size="sm" :disabled="readOnly || !(testCount >= 1 && testCount <= 50)" @click="generate"><Spinner v-if="generating" /><Icon v-else name="wand" />Generate test data</Button>
          </div>
          <div v-if="sends" class="flex flex-col gap-1">
            <div class="flex items-center gap-2">
              <span class="text-sm font-medium">What it sends</span>
              <Button v-if="!takesModel" variant="outline" size="sm" class="ms-auto" :disabled="readOnly"
                title="Fill Starting values with an example of the item, in its shape" @click="fillExample"><Icon name="wand" />Example</Button>
            </div>
            <Table class="[&_td]:px-2 [&_td]:py-1.5 [&_th]:h-8 [&_th]:px-2 [&_th]:text-muted-foreground [&_td]:whitespace-normal sent-fields">
              <TableHeader><TableRow><TableHead>Field</TableHead><TableHead>Kind</TableHead><TableHead>Example</TableHead></TableRow></TableHeader>
              <TableBody>
                <TableRow v-for="f in sentFields" :key="f.path">
                  <TableCell><code>{{ f.path }}</code></TableCell><TableCell class="text-muted-foreground">{{ f.kind }}</TableCell><TableCell class="text-muted-foreground break-words">{{ f.example }}</TableCell>
                </TableRow>
              </TableBody>
            </Table>
            <div v-if="firstField" class="text-sm text-muted-foreground">The steps after it read these as <code>{{ '{' + '{ ' + firstField + ' }' + '}' }}</code>.</div>
          </div>
          <div v-if="hookAddress && kind === 'workflow' && !readOnly && node" class="flex flex-wrap items-center gap-2">
            <HookListen :key="node.id" :project-id="projectId" :pipeline="pipeline" :node-id="node.id" :sample="sample"
              @called="info => emit('called', info)" @use="text => emit('update:sample', text)" />
            <Button variant="outline" size="sm" :aria-expanded="pastOpen" @click="showPastCalls"><Spinner v-if="pastLoading" /><Icon v-else name="history" />Use a past call</Button>
            <div v-if="pastOpen && !pastLoading" class="order-2 flex basis-full flex-col gap-2" data-testid="past-calls">
              <p v-if="pastError" class="text-sm text-destructive">{{ pastError }}</p>
              <p v-else-if="!pastCalls.length" class="text-sm text-muted-foreground">No calls in Development yet. Save the workflow and call its address, and the call is listed here. Or listen for one, without saving.</p>
              <template v-if="pastCalls.length">
                <p class="text-sm text-muted-foreground">Fills Starting values with what the call sent. They're saved in the project's repository, so take out anything private.</p>
                <div class="flex flex-col rounded-lg border p-1">
                  <button v-for="r in pastCalls" :key="r.id" type="button" class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted" @click="usePastCall(r)">
                    <Badge :variant="r.status === 'Completed' ? 'success' : 'destructive'">{{ r.status }}</Badge>
                    <span class="flex-1 truncate">{{ new Date(r.started).toLocaleString() }} · {{ r.trigger }}</span>
                  </button>
                </div>
              </template>
            </div>
          </div>
          <Alert v-if="notInCall.length" variant="warning" data-testid="not-in-call"><Icon name="alert-triangle" />
            <AlertTitle>{{ `A real call has no ${notInCall.slice(0, 3).join(', ')} at the top level.` }}</AlertTitle>
            <AlertDescription>What it sends is in <code>body</code>, <code>query</code>, <code>headers</code> and <code>method</code>. Put these in <code>body</code>, and read them as <code>{{ '{' + '{ ' + (memberPath('body', notInCall[0]!) ?? 'body') + ' }' + '}' }}</code>.</AlertDescription>
          </Alert>
          <FormField label="Starting values (JSON)" :error="sampleError"
            description="An object, or a list of them for several items. Saved with the flow as its test data: Execute step and Run start from it, real runs never do." v-slot="{ attrs }">
            <Textarea v-bind="attrs" class="font-mono" :rows="8" :model-value="sample" :disabled="readOnly" :placeholder="sends ? 'Example fills this in' : '{ &quot;Account&quot;: &quot;A-1&quot; }'"
              @update:model-value="v => emit('update:sample', String(v ?? ''))" />
          </FormField>
        </div>
        <template v-else>
        <div v-if="savesRecord" class="border-b px-3 py-2"><Segmented v-model="side" :items="sides" aria-label="Input is" /></div>
        <EmptyState v-if="current && current.items === null" icon="player-play" :title="`${current.label} hasn't been executed`"
          description="Its output is this step's input. Executing this step executes it first.">
          <Button variant="outline" size="sm" :disabled="busy || readOnly" @click="emit('execute', current.id)"><Spinner v-if="running === current.id" /><Icon v-else name="player-play" />{{ `Execute ${current.label}` }}</Button>
        </EmptyState>
        <StepItems v-else-if="current" :items="current.items ?? []" :empty="`${current.label} sent nothing out of ${current.output}.`" />
        </template>
      </section>

      <!-- Parameters and Settings -->
      <section class="node-modal-pane node-modal-middle" aria-label="Parameters and settings">
        <div class="px-4 pt-2">
          <TabBar variant="line" v-model="tab" :items="[{ label: 'Parameters', value: 'parameters' }, { label: 'Settings', value: 'settings' }]" />
        </div>
        <div class="flex-1 overflow-auto p-4" style="min-height: 0">
          <p v-if="info?.description && tab === 'parameters'" class="text-sm text-muted-foreground">{{ info.description }}</p>
          <div v-if="hookAddress && tab === 'parameters'" class="node-modal-address mb-4">
            <div class="text-sm text-muted-foreground mb-1">Its address in this environment (each has its own)</div>
            <div class="flex items-center gap-2">
              <code class="truncate flex-1" :title="hookAddress">{{ hookAddress }}</code>
              <CopyButton icon-only size="icon-sm" :text="hookAddress" />
            </div>
          </div>
          <PipelineInspector embedded :section="tab === 'parameters' ? 'parameters' : 'settings'" :pipeline="pipeline" :node="node" :node-types="nodeTypes"
            :issues="issues" :read-only="readOnly" :choices="choices" :project-id="projectId" :sample="inputSample" />
        </div>
      </section>

      <!-- Output -->
      <section class="node-modal-pane" aria-label="Output">
        <div class="node-modal-heading">
          <span>Output</span>
          <span v-if="run" class="ms-auto text-sm text-muted-foreground">In the run on the canvas</span>
          <span v-else-if="execution" class="ms-auto text-sm text-muted-foreground truncate">
            {{ when }} · {{ execution.result.milliseconds }} ms
            <Badge variant="warning" v-if="stale" class="ms-1">Changed since</Badge>
          </span>
        </div>
        <div v-if="run && analyzes && !pathItem" class="flex items-center gap-2 px-4 py-2 border-b">
          <Segmented v-model="runView" :items="[{ label: 'Profile', value: 'profile' }, { label: 'Items', value: 'items' }]" />
          <span v-if="profile && runView === 'profile'" class="text-sm text-muted-foreground truncate">
            {{ profile.items.toLocaleString() }} {{ profile.items === 1 ? 'item' : 'items' }}<template v-if="profile.target"> · against {{ profile.target }}</template>
          </span>
        </div>
        <div v-if="run && analyzes && !pathItem && runView === 'profile'" class="node-modal-profile">
          <div v-if="profileError" class="text-destructive text-sm p-4">{{ profileError }}</div>
          <ProfileTable v-else compact :properties="profile?.properties ?? []" :target="profile?.target" />
        </div>
        <ItemPath v-else-if="run && pathItem" :project-id="projectId" :kind="run.kind" :item-id="pathItem" :node-label="labelOf" :can-decide="canDecide"
          @back="pathItem = null" @decided="emit('decided')" />
        <RunItems v-else-if="run" :project-id="projectId" :kind="run.kind" :run-id="run.runId" :node-id="node.id" :counts="run.counts[node.id] ?? []"
          :version="run.version" :can-decide="canDecide" :node-label="labelOf(node.id)" :states-deleted="run.statesDeleted" @open="id => pathItem = id" @decided="emit('decided')" />
        <div v-else-if="running === node.id" class="flex items-center justify-center gap-2 p-6 text-muted-foreground"><Spinner /> Executing…</div>
        <EmptyState v-else-if="!execution" icon="player-play" :title="executable ? 'Not executed yet' : 'Runs only in the Worker'"
          :description="executable ? 'Execute step runs it over the input on the server, writing nothing, and shows what it sends on.' : whyNot" />
        <template v-else>
          <div class="node-modal-summary">
            <div class="flex flex-wrap gap-1">
              <Badge v-for="[outcome, count] in summary" :key="outcome" :variant="outcomeColor(outcome)">{{ `${count} ${outcome}` }}</Badge>
            </div>
            <ul v-if="messages.length" class="text-sm ps-4">
              <li v-for="m in messages" :key="m">{{ m }}</li>
            </ul>
            <p v-for="m in notes" :key="m" class="text-sm text-muted-foreground" data-testid="step-note">{{ m }}</p>
            <div v-for="w in execution.result.writes" :key="w.model" class="text-sm text-muted-foreground">
              <Icon name="database" class="size-4" /> Would {{ [w.inserted ? `add ${w.inserted}` : '', w.updated ? `update ${w.updated}` : ''].filter(Boolean).join(' and ') }}
              in <code>{{ w.model }}</code>: a dry run writes nothing.
            </div>
            <Alert variant="warning" v-for="(line, i) in execution.result.log" :key="i"><Icon name="alert-triangle" /><AlertTitle>{{ line }}</AlertTitle></Alert>
          </div>
          <StepItems :items="outputItems" :total="execution.result.total" empty="It sent nothing on." class="flex-1" />
        </template>
      </section>
    </div>
  </DialogContent></Dialog>
</template>

<style scoped>
.node-modal { display: grid; grid-template-columns: minmax(0, 1fr) minmax(22rem, 1.1fr) minmax(0, 1fr); height: calc(100vh - 11rem); min-height: 24rem; }
.node-modal-pane { display: flex; flex-direction: column; min-height: 0; min-width: 0; background: var(--muted); }
.node-modal-profile { flex: 1 1 auto; min-height: 0; overflow: auto; background: var(--card); }
.node-modal-middle { background: var(--card); border-inline: 1px solid var(--border); }
.node-modal-heading { display: flex; align-items: center; gap: 0.5rem; padding: 0.625rem 0.75rem; border-bottom: 1px solid var(--border);
  font-size: 0.75rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted-foreground); min-height: 2.75rem; }
.node-modal-heading > :not(:first-child) { text-transform: none; letter-spacing: normal; font-weight: normal; }
.node-modal-from { max-width: 16rem; }
.node-modal-address { padding: 0.5rem 0.75rem; border: 1px solid var(--border); border-radius: var(--radius); background: var(--muted); }
.node-modal-summary { display: flex; flex-direction: column; gap: 0.5rem; padding: 0.75rem; border-bottom: 1px solid var(--border); }
@media (max-width: 991.98px) {
  .node-modal { grid-template-columns: minmax(0, 1fr); height: auto; }
  .node-modal-middle { border-inline: 0; border-block: 1px solid var(--border); }
  .node-modal-pane { min-height: 16rem; }
}
</style>
