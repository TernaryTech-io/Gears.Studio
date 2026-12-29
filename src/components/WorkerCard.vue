<script setup lang="ts">
// An environment's Workers, on the Environments page's Workers tab (Project-Build-Plan step 5): processes of the
// project's Worker, each with an id, the pools it runs (every pool when it names none) and how it
// runs each, kept in the environment's database. Gears starts and stops the ones it runs (with
// their output); one that runs elsewhere (another machine, Azure) is started there with its id,
// and shows here once it reports in. Settings apply when a Worker next starts.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Alert, AlertAction, AlertDescription, AlertTitle, Badge, Button, Card, CardAction, CardContent, CardHeader, Checkbox, ChoiceGroup, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, FormField, Icon, Input, Spinner, Switch, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, useToast } from '@ternarytech-io/gears-ui'
import { api, errorText, formatDate, type AppStatus, type EnvironmentSlug, type PoolSettings, type WorkerInfo, type WorkerInstance, type WorkerRunBy } from '../api'
import AppLog from './AppLog.vue'
import BuildLog from './BuildLog.vue'
import NumberInput from './NumberInput.vue'
import { badgeVariant } from '../badge'

const props = defineProps<{ projectId: string; kind: EnvironmentSlug; environmentName: string; canBuild: boolean; isDevelopment: boolean }>()
const toast = useToast()

const worker = ref<WorkerInfo | null>(null)
const run = ref<string | null>(null)
const error = ref('')
const output = ref<string | null>(null)

const color: Record<AppStatus, 'success' | 'warning' | 'neutral' | 'error'> = { Running: 'success', Starting: 'warning', Stopped: 'neutral', Failed: 'error' }

// Polled, as the app is: starts take a while, and builds and promotions restart a running Worker.
let timer: ReturnType<typeof setTimeout> | undefined
let unmounted = false
async function load() {
  try {
    worker.value = await api.worker(props.projectId, props.kind)
  } catch {
    // Keep polling through brief errors.
  }
  clearTimeout(timer)
  if (!unmounted) timer = setTimeout(load, 3000)
}
onMounted(load)
onBeforeUnmount(() => { unmounted = true; clearTimeout(timer) })
watch(() => props.kind, () => { worker.value = null; run.value = null; output.value = null; load() })

const pools = computed(() => worker.value?.workers ?? [])
const nodesOf = (pool: string) => pools.value.find(p => p.name === pool)?.nodes ?? []

// A Worker that runs elsewhere reports in with each pool's heartbeat; recent means it runs.
const reporting = (w: WorkerInstance) => w.reports.some(r => Date.now() - new Date(r.lastSeen).getTime() < 2 * 60_000)
const runsLabel = (w: WorkerInstance) => !w.enabled ? 'Off' : w.pools.length ? w.pools.join(', ') : 'Every pool'

async function start(w: WorkerInstance) {
  error.value = ''
  try {
    run.value = (await api.startWorkerInstance(props.projectId, props.kind, w.id)).run.id
    await load()
  } catch (e) {
    error.value = errorText(e, `The Worker ${w.id} could not start.`)
  }
}

async function stop(w: WorkerInstance) {
  error.value = ''
  try {
    worker.value = await api.stopWorkerInstance(props.projectId, props.kind, w.id)
    toast.add({ title: `Stopped the Worker ${w.id}.`, color: 'neutral', icon: 'player-stop' })
  } catch (e) {
    error.value = errorText(e, `The Worker ${w.id} could not be stopped.`)
  }
}

async function remove(w: WorkerInstance) {
  error.value = ''
  try {
    worker.value = await api.deleteWorker(props.projectId, props.kind, w.id)
    toast.add({ title: `Removed the Worker ${w.id}.`, color: 'neutral', icon: 'trash' })
  } catch (e) {
    error.value = errorText(e, `The Worker ${w.id} could not be removed.`)
  }
}

// Adding or changing a Worker.
interface Draft { id: string; runBy: WorkerRunBy; enabled: boolean; allPools: boolean; pools: string[]; settings: Record<string, PoolSettings> }
const editing = ref<Draft | null>(null)
const adding = ref(false)
const saving = ref(false)
const formError = ref('')
const defaults = (): PoolSettings => ({ enabled: true, concurrency: 4, batchSize: 2000 })
function openEditor(w?: WorkerInstance) {
  formError.value = ''
  adding.value = !w
  const settings: Record<string, PoolSettings> = {}
  for (const p of pools.value) settings[p.name] = { ...defaults(), ...(w?.settings[p.name] ?? {}) }
  editing.value = w
    ? { id: w.id, runBy: w.runBy, enabled: w.enabled, allPools: !w.pools.length, pools: [...w.pools], settings }
    : { id: '', runBy: 'Gears', enabled: true, allPools: true, pools: [], settings }
}
const editorOpen = computed({ get: () => !!editing.value, set: v => { if (!v) editing.value = null } })
const shownPools = computed(() => editing.value ? pools.value.filter(p => editing.value!.allPools || editing.value!.pools.includes(p.name)) : [])
function togglePool(name: string, on: boolean) {
  const d = editing.value!
  d.pools = on ? [...d.pools, name] : d.pools.filter(p => p !== name)
}
async function saveEditor() {
  const d = editing.value!
  saving.value = true
  formError.value = ''
  try {
    worker.value = await api.saveWorker(props.projectId, props.kind, d.id.trim(), {
      runBy: d.runBy, enabled: d.enabled, pools: d.allPools ? [] : d.pools, settings: d.settings
    })
    toast.add({
      title: adding.value ? `Added the Worker ${d.id}.` : `Saved the Worker ${d.id}.`,
      description: d.runBy === 'Gears' ? 'It applies when the Worker next starts.' : `Start it where it runs, with --worker-id ${d.id}.`,
      color: 'success', icon: 'check'
    })
    editing.value = null
  } catch (e) {
    formError.value = errorText(e, 'The Worker could not be saved.')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Card><CardHeader>
      <div class="flex items-center gap-2">
        <h3 class="font-heading text-base font-medium">Workers</h3>
        <Badge variant="secondary" v-if="worker?.hasWorker">{{ String(worker.instances.length) }}</Badge>
      </div>
    <CardAction v-if="canBuild && worker?.hasWorker" class="flex items-center gap-2">
      <Button variant="outline" size="sm" :disabled="!worker.environmentCommit" @click="openEditor()"><Icon name="plus" />Add a Worker</Button>
    </CardAction></CardHeader><CardContent>
    <p v-if="worker && !worker.hasWorker" class="text-muted-foreground">
      The Worker runs the project's pipelines. The project has one once its model has been saved.
    </p>

    <template v-else-if="worker">
      <Alert variant="destructive" v-if="error" class="mb-4"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle><AlertAction><Button variant="ghost" size="icon-xs" aria-label="Dismiss" @click="error = ''"><Icon name="x" /></Button></AlertAction></Alert>
      <Alert variant="warning" v-for="file in worker.unreadable" :key="file" class="mb-4"><Icon name="alert-triangle" /><AlertTitle>{{ `A pipeline couldn't be read: ${file}` }}</AlertTitle></Alert>

      <div class="details mb-4">
        <div class="text-muted-foreground">Pipelines</div>
        <div>
          <span v-if="!worker.pipelines.length" class="text-muted-foreground">None yet: pipelines are saved in <code>.gears/pipelines</code>.</span>
          <span v-for="name in worker.pipelines" :key="name" class="me-2"><Badge variant="secondary">{{ name }}</Badge></span>
        </div>
        <div class="text-muted-foreground">Pools</div>
        <div>
          <span v-if="!pools.length" class="text-muted-foreground">None yet: a node's Worker setting names its pool (default unless set).</span>
          <div v-for="p in pools" :key="p.name" class="text-sm">
            <strong>{{ p.name }}</strong> <span class="text-muted-foreground">· {{ p.nodes.length }} node{{ p.nodes.length === 1 ? '' : 's' }}: {{ p.nodes.join(', ') }}</span>
          </div>
        </div>
      </div>

      <div class="flex flex-col divide-y border-t">
        <div v-for="w in worker.instances" :key="w.id" class="py-3 last:pb-0">
          <div class="flex flex-wrap items-start gap-2">
            <div class="min-w-0 flex-1 basis-72">
              <div class="flex flex-wrap items-center gap-2">
                <strong>{{ w.id }}</strong>
                <Badge :variant="badgeVariant(color[w.status])" v-if="w.runBy === 'Gears'">{{ w.status }}</Badge>
                <Badge :variant="reporting(w) ? 'success' : 'secondary'" v-else>{{ reporting(w) ? 'Reporting' : 'Not reporting' }}</Badge>
                <span class="text-sm text-muted-foreground">{{ w.runBy === 'Gears' ? 'Gears runs it' : 'Runs elsewhere' }} · {{ runsLabel(w) }}</span>
              </div>
              <div v-if="w.runBy === 'Gears'" class="text-sm text-muted-foreground">
                <template v-if="w.commit && w.status !== 'Stopped'">Runs <code>{{ w.commit.slice(0, 7) }}</code><template v-if="w.started"> since {{ formatDate(w.started) }}</template>. </template>
                {{ w.wanted ? `Restarts ${isDevelopment ? 'on each Build' : 'on each promotion'}, and when Gears restarts.` : 'Runs only when started.' }}
              </div>
              <div v-else class="text-sm text-muted-foreground">
                Start it from the Worker's build (<code>build/build-script.ps1</code> publishes it to <code>artifacts/worker</code>):
                <code>dotnet *.Worker.dll --worker-id {{ w.id }}</code>, with {{ environmentName }}'s database in
                <code>TernaryData__DataSources__Database__Provider</code> and <code>__ConnectionString</code>.
              </div>
              <div v-for="r in w.reports" :key="`${r.machine}-${r.processId}`" class="text-sm text-muted-foreground">
                <Icon name="server" class="size-4" /> {{ r.machine }} (process {{ r.processId }}) · {{ r.pools.join(', ') }} · last seen {{ formatDate(r.lastSeen) }}
              </div>
              <Alert variant="destructive" v-if="w.runBy === 'Gears' && w.status === 'Failed' && w.message" class="mt-2"><Icon name="alert-circle" /><AlertTitle>{{ w.message }}</AlertTitle></Alert>
              <Alert variant="warning" v-else-if="w.runBy === 'Gears' && w.status === 'Running' && w.message" class="mt-2"><Icon name="history" /><AlertTitle>{{ w.message }}</AlertTitle><AlertDescription>Fix the problem in the build's log, then build again.</AlertDescription></Alert>
            </div>
            <div v-if="canBuild" class="flex flex-wrap gap-1">
              <template v-if="w.runBy === 'Gears'">
                <Button v-if="w.status === 'Running'" variant="outline" size="sm" :disabled="!worker.environmentCommit" @click="start(w)"><Icon name="rotate-clockwise" />Restart</Button>
                <Button v-else size="sm" :disabled="!worker.environmentCommit" @click="start(w)"><Spinner v-if="w.status === 'Starting'" /><Icon v-else name="player-play" />Start</Button>
                <Button v-if="w.wanted || w.status === 'Running'" variant="ghost" size="sm" @click="stop(w)"><Icon name="player-stop" />Stop</Button>
                <Button variant="ghost" size="sm"
                  @click="output = output === w.id ? null : w.id"><Icon :name="output === w.id ? 'chevron-up' : 'terminal-2'" />{{ output === w.id ? 'Hide output' : 'Output' }}</Button>
              </template>
              <Button variant="ghost" size="sm" :aria-label="`Edit the Worker ${w.id}`" @click="openEditor(w)"><Icon name="pencil" />Edit</Button>
              <Button v-if="w.id !== 'main'" variant="ghost" size="icon-sm" :aria-label="`Remove the Worker ${w.id}`"
                :disabled="w.wanted || w.status === 'Running'" @click="remove(w)" class="text-destructive"><Icon name="trash" /></Button>
            </div>
          </div>
          <div v-if="output === w.id" class="worker-output mt-2">
            <AppLog :project-id="projectId" :kind="kind" part="worker" :worker-id="w.id" />
          </div>
        </div>
      </div>

      <BuildLog v-if="run" :key="run" class="mt-4" :project-id="projectId" :run-id="run" @finished="load" />
    </template>
  </CardContent></Card>

  <Dialog v-model:open="editorOpen"><DialogContent class="sm:max-w-2xl"><DialogHeader><DialogTitle>{{ adding ? 'Add a Worker' : `Worker ${editing?.id}` }}</DialogTitle></DialogHeader>
    <div v-if="editing" class="flex flex-col gap-4">
      <Alert variant="destructive" v-if="formError"><Icon name="alert-circle" /><AlertTitle>{{ formError }}</AlertTitle></Alert>
      <FormField v-if="adding" label="Id" required description="Lower case letters, digits and dashes. A Worker is started with it (--worker-id)." v-slot="{ attrs }">
        <Input v-bind="attrs" v-model="editing.id" placeholder="west-2" />
      </FormField>
      <ChoiceGroup v-model="editing.runBy" legend="Who runs it" variant="cards" :items="[
        { value: 'Gears', label: 'Gears', description: `Gears starts it beside ${environmentName}'s app, and restarts it on each ${isDevelopment ? 'Build' : 'promotion'}.` },
        { value: 'Elsewhere', label: 'Elsewhere', description: 'Another machine, or Azure: started there with its id. It shows here once it reports in.' }]" />
      <label class="flex items-start gap-2"><Switch class="mt-0.5" v-model="editing.enabled" /><span>It runs<span class="block text-sm text-muted-foreground">Off, it starts but runs no pool.</span></span></label>
      <div>
        <label class="mb-2 flex items-start gap-2"><Switch class="mt-0.5" v-model="editing.allPools" /><span>Every pool<span class="block text-sm text-muted-foreground">Every pool the pipelines name, now and later. Off, only the ones chosen below.</span></span></label>
        <div v-if="!editing.allPools" class="flex flex-wrap gap-4">
          <span v-if="!pools.length" class="text-sm text-muted-foreground">No pools yet.</span>
          <label v-for="p in pools" :key="p.name" class="flex items-center gap-2"><Checkbox :model-value="editing.pools.includes(p.name)"
            @update:model-value="v => togglePool(p.name, !!v)" /><span>{{ p.name }}</span></label>
        </div>
      </div>
      <div v-if="shownPools.length" class="overflow-x-auto">
        <Table>
          <TableHeader><TableRow><TableHead>Pool</TableHead><TableHead>Runs</TableHead><TableHead>At once</TableHead><TableHead>Claimed at once</TableHead></TableRow></TableHeader>
          <TableBody>
            <TableRow v-for="p in shownPools" :key="p.name">
              <TableCell><div class="font-medium">{{ p.name }}</div><div class="text-sm text-muted-foreground">{{ nodesOf(p.name).join(', ') }}</div></TableCell>
              <TableCell><Switch v-model="editing.settings[p.name].enabled" :aria-label="`${editing.id || 'It'} runs ${p.name}`" /></TableCell>
              <TableCell><NumberInput v-model="editing.settings[p.name].concurrency" :min="1" :max="64" :disabled="!editing.settings[p.name].enabled" style="width: 7rem"
                :aria-label="`Items of ${p.name} at once`" /></TableCell>
              <TableCell><NumberInput v-model="editing.settings[p.name].batchSize" :min="1" :max="100000" :disabled="!editing.settings[p.name].enabled" style="width: 8rem"
                :aria-label="`Items of ${p.name} claimed at once`" /></TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>
    </div>
  <DialogFooter>
      <Button variant="ghost" @click="editing = null">Cancel</Button>
      <Button :disabled="!editing?.id.trim()" @click="saveEditor"><Spinner v-if="saving" /><Icon v-else name="device-floppy" />{{ adding ? 'Add' : 'Save' }}</Button>
    </DialogFooter></DialogContent></Dialog>
</template>

<style scoped>
.details { display: grid; grid-template-columns: 8rem minmax(0, 1fr); gap: 0.75rem 1rem; }
@media (max-width: 40rem) { .details { grid-template-columns: 5.5rem minmax(0, 1fr); } }
.worker-output { height: 20rem; display: flex; }
</style>
