<script setup lang="ts">
// The History section: the build runs (saves, database updates, promotions, app starts) in the
// side panel, newest first, and the selected run's log filling the work area. "Commits" shows
// the repository's history instead, and "Automation" what people did to the environment's
// pipeline runs (started, cancelled, decided, reran, rolled back).
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api, errorText, formatDate, type BuildRun, type Commit, type EnvironmentRunEventInfo } from '../api'
import { useModelSave } from '../modelSave'
import { environmentName, session } from '../session'
import BuildLog from './BuildLog.vue'
import { Alert, AlertTitle, Card, CardContent, CardDescription, CardHeader, CardTitle, Icon, InputGroup, InputGroupAddon, InputGroupInput, PanelList, SectionLayout, type PanelListItem } from '@ternarytech-io/gears-ui'
import { panelList, panelListEmpty, panelListHeading, panelListItem } from '../panel-list'

const props = defineProps<{ projectId: string }>()
const emit = defineEmits<{ changed: [] }>()
const route = useRoute()
const router = useRouter()

const runs = ref<BuildRun[]>([])
const commits = ref<Commit[]>([])
const search = ref('')
const error = ref('')

// The selection is in the address (?run=…, or ?run=commits), so a log can be linked to.
const selected = computed(() => String(route.query.run ?? runs.value[0]?.id ?? 'commits'))
const sources = computed<PanelListItem<string>[]>(() => [
  { value: 'commits', label: 'Commits', icon: 'git-commit', trailing: String(commits.value.length) },
  { value: 'automation', label: 'Automation', icon: 'route-2' }
])
function select(id: string) {
  router.replace({ query: { ...route.query, run: id } })
}
const shown = computed(() => {
  const term = search.value.trim().toLowerCase()
  return term ? runs.value.filter(r => r.title.toLowerCase().includes(term) || r.commit?.startsWith(term)) : runs.value
})

// ---- Automation: what people did to the environment's pipeline runs ----
const automation = ref<EnvironmentRunEventInfo[]>([])
const automationError = ref('')
async function loadAutomation() {
  try {
    automation.value = await api.environmentRunHistory(props.projectId, session.environment)
    automationError.value = ''
  } catch (e) {
    automationError.value = errorText(e, 'What was done to the runs could not be read.')
  }
}
watch([() => session.environment, () => selected.value === 'automation'], ([, shown]) => { if (shown) loadAutomation() }, { immediate: true })
/** What an event says: "rolled back 2 items at map", "started it". */
function eventText(e: EnvironmentRunEventInfo) {
  const action = e.action.toLowerCase()
  if (e.action === 'Started') return `started a run of ${e.pipeline}`
  if (e.action === 'Cancelled') return `cancelled a run of ${e.pipeline} (${e.count} ${e.count === 1 ? 'item' : 'items'} stopped)`
  return `${action} ${e.count} ${e.count === 1 ? 'item' : 'items'}${e.nodeId ? ` at ${e.nodeId}` : ''} in ${e.pipeline}`
}

let timer: ReturnType<typeof setTimeout> | undefined
let unmounted = false
async function load() {
  try {
    ;[runs.value, commits.value] = await Promise.all([api.builds(props.projectId), api.commits(props.projectId)])
    error.value = ''
  } catch (e) {
    error.value = errorText(e, 'The history could not be loaded.')
  }
  // While something runs, keep the list current.
  if (!unmounted && runs.value.some(r => r.status === 'Running' || r.status === 'Queued'))
    timer = setTimeout(load, 3000)
}
onMounted(load)
// Saved from the footer bar: its commit and run show.
const { state: modelSave } = useModelSave(props.projectId)
watch([() => modelSave.saved, () => modelSave.running], () => { clearTimeout(timer); void load() })
onBeforeUnmount(() => { unmounted = true; clearTimeout(timer) })

// A run that was going has ended: refresh the list (and the project, for its new commit).
// A run's state as a dot: Tabler's status dots, pulsing while it runs.
const dot: Record<BuildRun['status'], string> = {
  Queued: 'bg-muted-foreground', Running: 'bg-primary animate-pulse', Succeeded: 'bg-success', Warning: 'bg-warning', Failed: 'bg-destructive'
}

async function finished(run: BuildRun) {
  if (runs.value.find(r => r.id === run.id)?.status === run.status) return
  clearTimeout(timer)
  await load()
  emit('changed')
}
</script>

<template>
  <SectionLayout title="History">
    <template #panel-header>
      <div class="p-4 border-b">
        <InputGroup class="h-8"><InputGroupAddon><Icon name="search" /></InputGroupAddon><InputGroupInput v-model="search" placeholder="Search runs…" aria-label="Search runs" /></InputGroup>
      </div>
    </template>
    <template #panel>
      <PanelList :model-value="selected" :items="sources" @select="i => select(i.value)" />
      <div data-slot="panel-list" :class="panelList">
        <div data-slot="panel-list-heading" :class="panelListHeading">Runs</div>
        <p v-if="!shown.length" :class="panelListEmpty">{{ runs.length ? 'No run matches.' : 'No runs yet. Saving the model starts one.' }}</p>
        <button v-for="r in shown" :key="r.id" type="button" data-slot="panel-list-item" :class="[panelListItem(r.id === selected), 'items-start']"
          :aria-current="r.id === selected || undefined" @click="select(r.id)">
          <span :class="['mt-1.5 inline-block size-2 shrink-0 rounded-full', dot[r.status]]" :title="r.status" />
          <span class="min-w-0 flex-1">
            <span class="block truncate">{{ r.title }}</span>
            <span class="block truncate text-xs font-normal text-muted-foreground">{{ formatDate(r.started) }}</span>
          </span>
        </button>
      </div>
    </template>

    <Alert variant="destructive" v-if="error" class="shrink-0"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>

    <Card v-if="selected === 'commits'" class="flex-1 flex flex-col gap-0 pb-0" style="min-height: 0"><CardHeader class="border-b"><CardTitle>Commits</CardTitle><CardDescription>The repository's history on Development: saves, pushes and Gears' own updates.</CardDescription></CardHeader>
      <p v-if="!commits.length" class="p-6 text-muted-foreground">The repository is created by the first save.</p>
      <div v-else class="flex flex-col divide-y overflow-auto">
        <div v-for="c in commits" :key="c.commit" class="py-3 first:pt-0 last:pb-0 flex items-center gap-4 py-2">
          <code class="text-sm shrink-0">{{ c.commit.slice(0, 10) }}</code>
          <span class="truncate flex-1" :title="c.subject">{{ c.subject }}</span>
          <span class="text-sm text-muted-foreground shrink-0">{{ c.author }} · {{ formatDate(c.date) }}</span>
        </div>
      </div>
    </Card>

    <Card v-else-if="selected === 'automation'" class="flex-1 flex flex-col gap-0 pb-0" style="min-height: 0"><CardHeader class="border-b"><CardTitle>Automation</CardTitle><CardDescription>{{ `What people did to ${environmentName(session.environment)}'s pipeline runs, newest first.` }}</CardDescription></CardHeader>
      <Alert variant="destructive" v-if="automationError" class="m-4"><Icon name="alert-circle" /><AlertTitle>{{ automationError }}</AlertTitle></Alert>
      <p v-else-if="!automation.length" class="p-6 text-muted-foreground">Nothing yet: runs started, decided, rerun or rolled back show here.</p>
      <div v-else class="flex flex-col divide-y overflow-auto">
        <div v-for="(e, i) in automation" :key="i" class="py-3 first:pt-0 last:pb-0 py-2">
          <div class="flex items-center gap-4">
            <span class="truncate flex-1"><strong>{{ e.by }}</strong> {{ eventText(e) }}</span>
            <code class="text-sm shrink-0" :title="e.runId">run {{ e.runId.slice(0, 8) }}</code>
            <span class="text-sm text-muted-foreground shrink-0">{{ formatDate(e.at) }}</span>
          </div>
          <div v-if="e.details" class="text-sm text-muted-foreground truncate" :title="e.details">{{ e.details }}</div>
        </div>
      </div>
    </Card>

    <Card v-else class="flex-1 flex flex-col run-card" style="min-height: 0"><CardContent>
      <BuildLog :key="selected" fill :project-id="projectId" :run-id="selected" @finished="finished" />
    </CardContent></Card>
  </SectionLayout>
</template>

<style scoped>
.run-card :deep([data-slot=card-content]) { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; }
</style>
