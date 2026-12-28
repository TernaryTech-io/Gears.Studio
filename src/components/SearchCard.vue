<script setup lang="ts">
// An environment's search, on the Environments page's Search tab (Search-Plan SR4): what answers a search there
// (the database, or the search engine once its indexes are built), the search pipeline and its last
// run, the engine and how many documents each index holds, the changes waiting, and Rebuild, which
// starts the pipeline's Rebuild trigger in the running Worker: everything goes to new indexes, which
// the search switches to when they're done.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Alert, AlertAction, AlertDescription, AlertTitle, Badge, Button, Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle, Icon, Spinner, useToast } from '@ternarytech-io/gears-ui'
import { api, errorText, formatDate, type EnvironmentSlug, type SearchIndexState, type SearchStatusView } from '../api'
import { badgeVariant } from '../badge'

const props = defineProps<{ projectId: string; kind: EnvironmentSlug; environmentName: string; canBuild: boolean }>()
const toast = useToast()

const status = ref<SearchStatusView | null>(null)
const error = ref('')
const rebuilding = ref(false)

// Polled: the pipeline runs every few seconds, and a rebuild takes a while.
let timer: ReturnType<typeof setTimeout> | undefined
let unmounted = false
async function load() {
  try {
    status.value = await api.searchStatus(props.projectId, props.kind)
  } catch {
    // No database there yet, or a brief error: keep polling.
  }
  clearTimeout(timer)
  if (!unmounted) timer = setTimeout(load, 10_000)
}
onMounted(load)
onBeforeUnmount(() => { unmounted = true; clearTimeout(timer) })
watch(() => props.kind, () => { status.value = null; error.value = ''; load() })

const engine = computed(() => status.value?.engine ?? null)
const byEngine = computed(() => !!status.value && status.value.provider !== 'Database')
const runColor = (s: string) => s === 'Completed' ? 'success' : s === 'Running' ? 'warning' : s === 'Failed' ? 'error' : 'neutral'
const indexes = computed(() => [
  { label: 'Records', state: status.value?.records ?? null, count: engine.value?.records ?? null },
  { label: 'Files', state: status.value?.files ?? null, count: engine.value?.files ?? null }
])
const count = (n: number | null | undefined) => n == null ? '—' : n.toLocaleString()
/** Built on another engine (or credential) than the pipeline's now (SR6): not searched until a rebuild here. */
const elsewhere = (s: SearchIndexState | null) => !!(s?.index && s.engine && engine.value && s.engine !== `${engine.value.kind}:${engine.value.credential}`)
const stateText = (s: SearchIndexState | null) => !s?.index ? 'Not built yet'
  : elsewhere(s) ? `Built on ${s.engine!.split(':')[0]} (${s.engine!.split(':').slice(1).join(':')}): Rebuild to build it on ${engine.value!.kind}`
  : s.builtAt ? `Built ${formatDate(s.builtAt)}` : 'Built'

async function rebuild() {
  rebuilding.value = true
  error.value = ''
  try {
    await api.rebuildSearch(props.projectId, props.kind)
    toast.add({ title: 'Rebuilding the search indexes.', description: 'Search keeps using the current ones until the new ones are done.', color: 'success', icon: 'refresh' })
    await load()
  } catch (e) {
    error.value = errorText(e, 'The rebuild couldn\'t be started.')
  } finally {
    rebuilding.value = false
  }
}
</script>

<template>
  <Card><CardHeader>
    <CardTitle class="flex items-center gap-2">Search
      <Badge v-if="status" :variant="byEngine ? 'success' : 'secondary'">{{ byEngine ? status.provider : 'Database' }}</Badge>
    </CardTitle>
    <CardDescription>{{ byEngine ? 'The search engine answers searches, ranked; the search pipeline keeps it up to date.'
      : 'Searches run on the database: matched, not ranked.' }}</CardDescription>
    <CardAction v-if="canBuild && status?.pipeline" class="flex items-center gap-2">
      <Button variant="outline" size="sm" :disabled="rebuilding || !status.pipeline.rebuildNode || status.lastRun?.status === 'Running'" @click="rebuild">
        <Spinner v-if="rebuilding" /><Icon v-else name="refresh" />Rebuild</Button>
    </CardAction></CardHeader><CardContent>
    <Spinner v-if="!status" />

    <p v-else-if="!status.pipeline" class="text-muted-foreground">
      To search with a search engine (OpenSearch or Elasticsearch), add its credential to {{ environmentName }}'s Vault, then make a pipeline from
      the <strong>Set up search</strong> template in Automation. It runs in the Worker.
    </p>

    <template v-else>
      <Alert variant="destructive" v-if="error" class="mb-4"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle>
        <AlertAction><Button variant="ghost" size="icon-xs" aria-label="Dismiss" @click="error = ''"><Icon name="x" /></Button></AlertAction></Alert>
      <Alert variant="warning" v-if="status.engineProblem" class="mb-4"><Icon name="alert-triangle" /><AlertTitle>The search engine can't be used</AlertTitle>
        <AlertDescription>{{ status.engineProblem }}</AlertDescription></Alert>
      <Alert variant="warning" v-else-if="engine?.problem" class="mb-4"><Icon name="plug-connected-x" /><AlertTitle>The search engine can't be reached</AlertTitle>
        <AlertDescription>{{ `${engine.problem} Searches run on the database until it's back.` }}</AlertDescription></Alert>

      <div class="details">
        <div class="text-muted-foreground">Pipeline</div>
        <div>
          <strong>{{ status.pipeline.pipeline }}</strong>
          <span class="text-muted-foreground"> · looks for changes every {{ status.pipeline.seconds }} seconds</span>
          <div v-if="status.lastRun" class="text-sm text-muted-foreground">
            Last run <Badge :variant="badgeVariant(runColor(status.lastRun.status))">{{ status.lastRun.status }}</Badge> {{ formatDate(status.lastRun.started) }}
          </div>
          <div v-else class="text-sm text-muted-foreground">It hasn't run yet: the Worker runs it once it's started.</div>
          <div v-if="!status.pipeline.rebuildNode" class="text-sm text-muted-foreground">It has no Manual trigger that takes everything, so it can't be rebuilt from here.</div>
        </div>
        <template v-if="engine">
          <div class="text-muted-foreground">Engine</div>
          <div>
            {{ engine.engine ?? engine.kind }}
            <span class="text-muted-foreground"> · credential <code>{{ engine.credential }}</code> · indexes <code>{{ engine.prefix }}-…</code></span>
          </div>
          <div class="text-muted-foreground">Answers for</div>
          <div>
            {{ engine.models === null ? 'Every searchable model' : engine.models.length ? engine.models.join(', ') : 'No models' }}{{ engine.allFiles ? ', and files' : '' }}
            <div v-if="!engine.allFiles" class="text-sm">
              {{ engine.fileScopes?.length ? `Files: ${engine.fileScopes.join('; ')}, for a search whose criteria keep to them (File type is, or is one of)` : 'No files' }}
            </div>
            <div v-if="engine.models !== null || !engine.allFiles" class="text-sm text-muted-foreground">
              {{ `The database search answers for ${[engine.models !== null ? 'the other models' : '', !engine.allFiles ? 'the other file searches' : ''].filter(Boolean).join(' and ')}. Tick none in the search pipeline's Read nodes to index everything.` }}
            </div>
          </div>
        </template>
        <div class="text-muted-foreground">Waiting</div>
        <div>
          {{ status.queued ? `${count(status.queued)} change${status.queued === 1 ? '' : 's'}` : 'Nothing' }}
          <span v-if="status.oldest" class="text-muted-foreground"> · the oldest since {{ formatDate(status.oldest) }}</span>
        </div>
        <template v-for="i in indexes" :key="i.label">
          <div class="text-muted-foreground">{{ i.label }}</div>
          <div>
            {{ i.state?.index && !elsewhere(i.state) ? `${count(i.count ?? i.state.documents)} documents` : '' }}
            <span class="text-muted-foreground">{{ i.state?.index && !elsewhere(i.state) ? ` · ${stateText(i.state)}` : stateText(i.state) }}</span>
            <span v-if="i.state?.rebuilding" class="text-muted-foreground"> · rebuilding</span>
            <div v-if="i.state?.lastError" class="text-sm text-destructive">{{ i.state.lastError }}</div>
          </div>
        </template>
      </div>
    </template>
  </CardContent></Card>
</template>

<style scoped>
.details { display: grid; grid-template-columns: 8rem minmax(0, 1fr); gap: 0.75rem 1rem; }
@media (max-width: 40rem) { .details { grid-template-columns: 5.5rem minmax(0, 1fr); } }
</style>
