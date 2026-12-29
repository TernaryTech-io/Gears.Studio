<script setup lang="ts">
// The dashboard's Workers card (Project-Dashboard-Plan step 3): how many of the environment's Workers
// run, then a row per Worker with its status and commit, and play or stop for the ones Gears runs.
// A Worker that runs elsewhere counts as running while it reports in. Adding and changing them stays
// on the Environments page (WorkerCard), which the card links to. Shown only for projects with a Worker.
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Alert, AlertAction, AlertTitle, Badge, Button, Card, CardAction, CardContent, CardHeader, Icon, Spinner, useToast } from '@ternarytech-io/gears-ui'
import { api, errorText, formatDate, type AppStatus, type BuildRun, type EnvironmentSlug, type WorkerInfo, type WorkerInstance } from '../../api'
import BuildLog from '../BuildLog.vue'
import { badgeVariant } from '../../badge'

const props = defineProps<{ projectId: string; kind: EnvironmentSlug; canBuild: boolean }>()
const toast = useToast()

const worker = ref<WorkerInfo | null>(null)
// The start's build, to follow its log; it goes when the start succeeds, and stays when it fails.
const run = ref<string | null>(null)
const error = ref('')

// Polled, as the app is: starts take a while, and builds and promotions restart a running Worker.
let timer: ReturnType<typeof setTimeout> | undefined
let unmounted = false
async function load() {
  clearTimeout(timer)
  const asked = props.kind
  try {
    const info = await api.worker(props.projectId, asked)
    if (asked === props.kind) worker.value = info
  } catch {
    // Keep polling through brief errors.
  }
  if (!unmounted) timer = setTimeout(load, 3000)
}
onBeforeUnmount(() => { unmounted = true; clearTimeout(timer) })
watch(() => props.kind, () => { worker.value = null; run.value = null; error.value = ''; load() }, { immediate: true })

const color: Record<AppStatus, 'success' | 'warning' | 'neutral' | 'error'> = { Running: 'success', Starting: 'warning', Stopped: 'neutral', Failed: 'error' }
const dot: Record<AppStatus, string> = { Running: 'bg-success', Starting: 'bg-warning animate-pulse', Failed: 'bg-destructive', Stopped: 'bg-muted-foreground' }

const reporting = (w: WorkerInstance) => w.reports.some(r => Date.now() - new Date(r.lastSeen).getTime() < 2 * 60_000)
const running = (w: WorkerInstance) => w.runBy === 'Gears' ? w.status === 'Running' : reporting(w)
const instances = computed(() => worker.value?.instances ?? [])
const summary = computed(() => {
  const count = instances.value.length
  return `${count} Worker${count === 1 ? '' : 's'}, ${instances.value.filter(running).length} running`
})

async function start(w: WorkerInstance) {
  error.value = ''
  try {
    run.value = (await api.startWorkerInstance(props.projectId, props.kind, w.id)).run.id
    await load()
  } catch (e) {
    error.value = errorText(e, `The Worker ${w.id} could not start.`)
  }
}
function started(result: BuildRun) {
  if (result.status === 'Succeeded') run.value = null
  load()
}
async function stop(w: WorkerInstance) {
  error.value = ''
  try {
    worker.value = await api.stopWorkerInstance(props.projectId, props.kind, w.id)
    run.value = null
    toast.add({ title: `Stopped the Worker ${w.id}.`, color: 'neutral', icon: 'player-stop' })
  } catch (e) {
    error.value = errorText(e, `The Worker ${w.id} could not be stopped.`)
  }
}
</script>

<template>
  <!-- Nothing at all for a project without a Worker, so it leaves no gap. -->
  <div v-if="worker?.hasWorker">
  <Card data-testid="dashboard-workers"><CardHeader>
      <div class="flex items-center gap-2">
        <Icon name="cpu" class="text-muted-foreground size-4" />
        <h3 class="font-heading text-base font-medium">Workers</h3>
        <span class="text-muted-foreground text-sm">{{ summary }}</span>
      </div>
    <CardAction class="flex items-center gap-2">
      <Button as-child variant="ghost" size="sm"><RouterLink :to="`/projects/${projectId}/environments?tab=workers`"><Icon name="settings" />Manage</RouterLink></Button>
    </CardAction></CardHeader><CardContent>
    <Alert variant="destructive" v-if="error" class="mb-4"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle><AlertAction><Button variant="ghost" size="icon-xs" aria-label="Dismiss" @click="error = ''"><Icon name="x" /></Button></AlertAction></Alert>
    <p v-if="!instances.length" class="text-muted-foreground">No Workers in this environment.</p>
    <div v-else class="flex flex-col divide-y">
      <div v-for="w in instances" :key="w.id" class="py-3 first:pt-0 last:pb-0 px-0 py-2" :data-testid="`worker-${w.id}`">
        <div class="flex items-center gap-2">
          <span :class="['inline-block size-2 shrink-0 rounded-full', w.runBy === 'Gears' ? dot[w.status] : reporting(w) ? 'bg-success' : 'bg-muted-foreground']" />
          <strong class="shrink-0">{{ w.id }}</strong>
          <Badge :variant="badgeVariant(color[w.status])" v-if="w.runBy === 'Gears'">{{ w.status }}</Badge>
          <Badge :variant="reporting(w) ? 'success' : 'secondary'" v-else>{{ reporting(w) ? 'Reporting' : 'Not reporting' }}</Badge>
          <Badge variant="secondary" v-if="!w.enabled">Off</Badge>
          <span class="text-sm text-muted-foreground truncate flex-1 min-w-0">
            <template v-if="w.runBy === 'Gears' && w.commit && w.status !== 'Stopped'">
              <code>{{ w.commit.slice(0, 7) }}</code><template v-if="w.started"> since {{ formatDate(w.started) }}</template>
            </template>
            <template v-else-if="w.runBy !== 'Gears'">Runs elsewhere</template>
          </span>
          <div v-if="canBuild && w.runBy === 'Gears'" class="flex gap-1 shrink-0">
            <Button v-if="w.status === 'Running'" variant="outline" size="sm" :aria-label="`Restart the Worker ${w.id}`"
              :disabled="!worker.environmentCommit" @click="start(w)"><Icon name="rotate-clockwise" />Restart</Button>
            <Button v-else size="sm" :aria-label="`Start the Worker ${w.id}`"
              :disabled="!worker.environmentCommit" @click="start(w)"><Spinner v-if="w.status === 'Starting'" /><Icon v-else name="player-play" />Start</Button>
            <Button v-if="w.wanted || w.status === 'Running'" variant="ghost" size="sm"
              :aria-label="`Stop the Worker ${w.id}`" @click="stop(w)"><Icon name="player-stop" />Stop</Button>
          </div>
        </div>
        <div v-if="w.runBy === 'Gears' && w.message" :class="['text-sm mt-1', w.status === 'Failed' ? 'text-destructive' : 'text-muted-foreground']">{{ w.message }}</div>
      </div>
    </div>

    <BuildLog v-if="run" :key="run" class="mt-4" :project-id="projectId" :run-id="run" @finished="started" />
  </CardContent></Card>
  </div>
</template>
