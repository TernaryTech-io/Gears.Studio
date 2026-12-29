<script setup lang="ts">
// [ Save | Build | Discard ] (Project-Build-Plan): Save and Discard are the editor's own; Build is
// the project's, the same in every editor. It counts what's waiting (model saves not built, and
// running parts that read files changed since they started), asks to confirm saved changes that
// affect existing data, and shows the build's log.
import { computed, ref } from 'vue'
import { api, ApiError, type BuildRun, type ModelChange } from '../api'
import { useProjectBuild } from '../projectBuild'
import BuildLog from './BuildLog.vue'
import { Alert, AlertAction, AlertDescription, AlertTitle, Badge, Button, ButtonGroup, Checkbox, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, Icon, Spinner } from '@ternarytech-io/gears-ui'

const props = withDefaults(defineProps<{
  projectId: string
  /** Unsaved changes in the editor. */
  dirty: boolean
  busy?: boolean
  canEdit?: boolean
  saveLabel?: string
  /** Save can't run (a problem in the editor), though there are changes. */
  saveDisabled?: boolean
}>(), { busy: false, canEdit: true, saveLabel: 'Save', saveDisabled: false })
const emit = defineEmits<{ save: []; discard: []; built: [run: BuildRun] }>()

const build = useProjectBuild(props.projectId)
const waiting = computed(() => (build.preview?.saves ?? 0) + (build.preview?.parts?.length ?? 0))
const buildTitle = computed(() => {
  if (props.dirty) return "Save first: a build builds what's saved."
  const p = build.preview
  if (!p || !waiting.value) return 'Nothing waits for a build.'
  const what = [p.saves ? `${p.saves} model ${p.saves === 1 ? 'save' : 'saves'} to build` : '',
    ...(p.parts ?? []).map(x => `the ${x.part === 'Api' ? 'API' : 'Worker'} to ${x.running ? 'restart on what\'s saved' : 'start'}`)].filter(Boolean)
  return `Build: ${what.join('; ')}.`
})

const building = ref(false)
const confirmOpen = ref(false)
const changes = ref<ModelChange[]>([])
const acknowledged = ref(false)
const logOpen = ref(false)
const runId = ref<string | null>(null)
const runDone = ref(false)
const error = ref('')

async function start(confirmed = false) {
  error.value = ''
  building.value = true
  try {
    const result = await api.buildProject(props.projectId, confirmed)
    confirmOpen.value = false
    runId.value = result.run.id
    runDone.value = false
    logOpen.value = true
  } catch (e) {
    if (e instanceof ApiError && e.code === 'confirmation_required') {
      changes.value = (e.body?.changes ?? []) as ModelChange[]
      acknowledged.value = false
      confirmOpen.value = true
    } else error.value = e instanceof ApiError ? e.message : 'The project could not be built.'
  } finally {
    building.value = false
  }
}
async function finished(run: BuildRun) {
  runDone.value = true
  await build.refresh()
  emit('built', run)
}
const riskVariant = { Safe: 'success', Risky: 'warning', Destructive: 'destructive' } as const
</script>

<template>
  <div class="flex items-center gap-2">
    <Button v-if="runId && !runDone" variant="outline" size="sm" @click="logOpen = true"><Spinner /><span class="max-sm:sr-only">Building…</span></Button>
    <ButtonGroup aria-label="Save, build or discard">
      <Button size="sm" :disabled="!dirty || !canEdit || saveDisabled" @click="emit('save')"><Spinner v-if="busy" /><Icon v-else name="device-floppy" />{{ saveLabel }}</Button>
      <Button variant="outline" size="sm" :disabled="dirty || busy || !canEdit || (!!runId && !runDone)" :title="buildTitle" @click="start()">
        <Spinner v-if="building" /><Icon v-else name="hammer" />{{ waiting ? `Build (${waiting})` : 'Build' }}
      </Button>
      <Button variant="outline" size="sm" :disabled="!dirty || busy || !canEdit" @click="emit('discard')"><Icon name="arrow-back-up" />Discard</Button>
    </ButtonGroup>
  </div>
  <!-- Above the footer bar the buttons are in, at the page's end so the bar doesn't clip it. -->
  <Teleport to="body">
    <Alert v-if="error" variant="destructive" class="fixed right-4 bottom-[calc(var(--page-footer,0px)+0.5rem)] z-[60] w-auto max-w-md shadow-lg">
      <Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle>
      <AlertAction><Button variant="ghost" size="icon-xs" aria-label="Dismiss" @click="error = ''"><Icon name="x" /></Button></AlertAction>
    </Alert>
  </Teleport>

  <!-- Saved changes that affect existing data are confirmed before the database changes -->
  <Dialog v-model:open="confirmOpen">
    <DialogContent class="sm:max-w-2xl">
      <DialogHeader><DialogTitle>Build: confirm the changes</DialogTitle></DialogHeader>
      <div class="flex flex-col gap-4">
        <p class="text-sm">These saved changes affect existing data in the Development database when they're built.</p>
        <ul class="flex max-h-80 flex-col gap-2 overflow-auto">
          <li v-for="(c, i) in changes" :key="i" class="flex items-baseline gap-2">
            <Badge :variant="riskVariant[c.risk]" class="shrink-0">{{ c.risk }}</Badge>
            <span><strong>{{ c.target }}</strong>: {{ c.description }}</span>
          </li>
        </ul>
        <Alert variant="warning"><Icon name="alert-triangle" /><AlertDescription>
          <label class="flex items-center gap-2"><Checkbox v-model="acknowledged" /><span>I understand these changes affect existing data.</span></label>
        </AlertDescription></Alert>
      </div>
      <DialogFooter>
        <Button variant="ghost" @click="confirmOpen = false">Cancel</Button>
        <Button :disabled="!acknowledged" @click="start(true)"><Spinner v-if="building" /><Icon v-else name="hammer" />Build and migrate</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>

  <Dialog v-model:open="logOpen">
    <DialogContent class="sm:max-w-2xl">
      <DialogHeader><DialogTitle>Build</DialogTitle></DialogHeader>
      <BuildLog v-if="runId" :project-id="projectId" :run-id="runId" @finished="finished" />
      <DialogFooter>
        <Button variant="outline" @click="logOpen = false">{{ runDone ? 'Close' : 'Hide (keeps running)' }}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
