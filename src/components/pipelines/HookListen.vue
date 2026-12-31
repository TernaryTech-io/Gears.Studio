<script setup lang="ts">
// Listen, on a Web hook trigger: a temporary address, and the next call to it runs the workflow as
// it's drawn, saved or not, on Development. The caller gets its real answer; the call fills Starting
// values, and its run is drawn on the canvas. The server is asked how it goes (it can't tell the
// Studio). It stops when the window closes, or the workflow changes: what was drawn is what runs.
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { api, ApiError, errorText, type HookListenInfo, type PipelineDefinition } from '../../api'
import { Alert, AlertDescription, AlertTitle, Badge, Button, CopyButton, Icon, Spinner } from '@ternarytech-io/gears-ui'

const props = defineProps<{ projectId: string; pipeline: PipelineDefinition; nodeId: string; sample: string }>()
const emit = defineEmits<{
  /** A call came, and its run is over. */
  called: [info: HookListenInfo]
  /** Its values are to be the trigger's starting values. */
  use: [text: string]
}>()

const info = ref<HookListenInfo | null>(null)
const starting = ref(false)
const problem = ref('')
/** What Starting values were filled with, or may be; null when there's no call. */
const values = computed(() => info.value?.values ? JSON.stringify(info.value.values, null, 2) : null)
const waiting = computed(() => info.value?.state === 'Listening')
const address = computed(() => info.value ? `${window.location.origin}/hooks-test/${info.value.token}/${info.value.path}` : '')
const method = computed(() => {
  const set = String(props.pipeline.nodes.find(n => n.id === props.nodeId)?.settings.method ?? 'post').toUpperCase()
  return set === 'ANY' ? 'any method' : set
})
const lastRefused = computed(() => info.value?.refused.at(-1) ?? null)

let poll: ReturnType<typeof setTimeout> | undefined
/** The wait asked about: what comes back for one stopped or replaced meanwhile is left alone. */
let current: string | null = null
/** What was drawn, apart from its test data and where its nodes are. */
const drawn = computed(() => JSON.stringify({ ...props.pipeline, nodes: props.pipeline.nodes.map(n => ({ ...n, testData: undefined, position: undefined })) }))

const busy = computed(() => starting.value || info.value?.state === 'Running')
function press() {
  if (busy.value) return
  if (waiting.value) stop()
  else listen()
}
async function listen() {
  await stop()
  problem.value = ''
  starting.value = true
  const from = drawn.value
  try {
    const started = await api.listenForCall(props.projectId, props.pipeline, props.nodeId)
    // The window was closed, or the workflow changed, while it was asked for.
    if (gone || drawn.value !== from) {
      api.stopListening(props.projectId, started.token).catch(() => {})
      return
    }
    info.value = started
    current = started.token
    poll = setTimeout(look, 1000)
  } catch (e) {
    problem.value = errorText(e, 'It couldn\'t listen.')
  } finally {
    starting.value = false
  }
}
async function look() {
  const token = current
  if (!token) return
  try {
    const now = await api.listening(props.projectId, token)
    if (current !== token) return
    info.value = now
    if (now.state === 'Done' || now.state === 'Expired') {
      current = null
      if (now.state === 'Done') {
        if (values.value && !props.sample.trim()) emit('use', values.value)
        emit('called', now)
      }
      return
    }
  } catch (e) {
    if (current !== token) return
    if (e instanceof ApiError && e.status === 404) {
      current = info.value = null
      problem.value = 'It isn\'t listening any more: the server was restarted, or you listened again elsewhere.'
      return
    }
    // The server can't be reached just now: it's asked again.
  }
  poll = setTimeout(look, 1000)
}
/** Stops waiting; a call it took is still answered. */
async function stop() {
  clearTimeout(poll)
  const token = current
  current = info.value = null
  if (token) await api.stopListening(props.projectId, token).catch(() => {})
}
watch(drawn, () => {
  if (!current) return
  const waited = waiting.value
  stop()
  problem.value = waited ? 'The workflow changed, so it stopped listening. Listen again to try it as it is now.' : 'The workflow changed while the call ran. Listen again to try it as it is now.'
})
let gone = false
onBeforeUnmount(() => {
  gone = true
  stop()
})
</script>

<template>
  <!-- One button, whose label changes, so the keyboard's focus stays on it. -->
  <Button variant="outline" size="sm" :aria-disabled="busy" @click="press">
    <Spinner v-if="starting" /><Icon v-else :name="waiting ? 'player-stop' : 'antenna'" />{{ waiting ? 'Stop listening' : info || problem ? 'Listen again' : 'Listen for a call' }}
  </Button>

  <div v-if="problem || info" class="order-1 flex basis-full flex-col gap-2" data-testid="listen" aria-live="polite">
    <p v-if="problem" class="text-sm text-destructive">{{ problem }}</p>
    <template v-if="info && waiting">
      <div class="min-w-0 rounded-lg border bg-muted px-3 py-2">
        <div class="mb-1 flex items-center gap-2 text-sm text-muted-foreground"><Spinner />Waiting for a call ({{ method }}) until {{ new Date(info.expires).toLocaleTimeString() }}</div>
        <div class="flex items-center gap-2">
          <code class="flex-1 truncate" :title="address">{{ address }}</code>
          <CopyButton icon-only size="icon-sm" :text="address" />
        </div>
      </div>
      <p class="text-sm text-muted-foreground">
        The next call to it runs the workflow as it's drawn now, on Development, and is answered for real: its steps write, send and call for real too.
        What it sends goes in Starting values, which are saved in the project's repository: send test data, or take out anything private.
      </p>
      <Alert v-if="lastRefused" variant="warning"><Icon name="alert-triangle" />
        <AlertTitle>{{ `A call was refused at ${new Date(lastRefused.at).toLocaleTimeString()}.` }}</AlertTitle>
        <AlertDescription>{{ lastRefused.reason }} It's still listening.</AlertDescription>
      </Alert>
    </template>
    <p v-else-if="info?.state === 'Expired'" class="text-sm text-muted-foreground">No call came in time, so it stopped listening.</p>
    <p v-else-if="info?.state === 'Running'" class="flex items-center gap-2 text-sm text-muted-foreground"><Spinner />A call came. The workflow is running.</p>
    <template v-else-if="info">
      <div class="flex flex-wrap items-center gap-2 text-sm">
        <Badge :variant="info.run?.status === 'Completed' && !info.error ? 'success' : 'destructive'">{{ info.run && !info.error ? info.run.status : 'Failed' }}</Badge>
        <span>{{ info.status ? `A call came, and was answered with ${info.status}.` : 'A call came, and couldn\'t be answered.' }}</span>
        <span v-if="info.run" class="text-muted-foreground">Its run is on the canvas.</span>
      </div>
      <p v-if="info.error ?? info.run?.error" class="text-sm text-destructive">{{ info.error ?? info.run?.error }}</p>
      <p v-if="values && values === sample" class="text-sm text-muted-foreground">Starting values are what it sent. They're saved in the project's repository, so take out anything private.</p>
      <div v-else-if="values" class="flex flex-wrap items-center gap-2">
        <span class="flex-1 text-sm text-muted-foreground">Starting values are saved in the project's repository, so take out anything private.</span>
        <Button variant="outline" size="sm" @click="emit('use', values)">Use what it sent</Button>
      </div>
    </template>
  </div>
</template>
