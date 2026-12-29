<script setup lang="ts">
// The project's dashboard (Project-Dashboard-Plan): where opening a project lands. A summary of the
// environment selected in the top bar, not a control center. Its name heads the page with its
// version; the app (with a project that has an Application) can be started and stopped from here.
// The app and the Workers stack; Versions and Recent changes share a card with a tab each. Ask AI
// is a round button at the foot of the screen, opening a sheet.
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Alert, AlertTitle, Badge, Button, Card, CardAction, CardContent, CardHeader, Icon, Spinner, useToast } from '@ternarytech-io/gears-ui'
import { api, errorText, formatDate, type AppInfo, type AppStatus, type BuildRun, type ReleaseInfo } from '../../api'
import BuildLog from '../BuildLog.vue'
import { useModelSave } from '../../modelSave'
import { useAiStatus } from '../ai/aiStatus'
import DashboardActivity from './DashboardActivity.vue'
import DashboardAiChat from './DashboardAiChat.vue'
import DashboardWorkers from './DashboardWorkers.vue'
import { environmentIcon, session } from '../../session'
import { badgeVariant } from '../../badge'

const props = defineProps<{ projectId: string; canBuild: boolean }>()
const router = useRouter()
const toast = useToast()

const kind = computed(() => session.environment)
const env = computed(() => session.environments.find(e => e.slug === kind.value) ?? null)
const error = ref('')

// ---- Ask AI about the models: Development's, for builders, when AI is available ----
const aiStatus = useAiStatus()
const isDevelopment = computed(() => env.value ? env.value.order === 0 : kind.value === 'development')
const showAi = computed(() => props.canBuild && isDevelopment.value && !!aiStatus.value?.available)
// A save by the AI is a new change, not built yet: the cards that show those read again.
const refreshed = ref(0)
// Saved from the footer bar.
const { state: modelSave } = useModelSave(props.projectId)
watch(() => modelSave.saved, () => { refreshed.value++ })

// ---- The environment's version: its newest release ----
const releases = ref<ReleaseInfo[]>([])
const version = computed(() => releases.value[0] ?? null)
async function loadReleases() {
  try { releases.value = await api.releases(props.projectId, kind.value) } catch { releases.value = [] }
}

// ---- The app, polled: starts take a while, and saves and promotions restart it ----
const app = ref<AppInfo | null>(null)
// The start's build, to follow its log; it goes when the start succeeds, and stays when it fails.
const appRun = ref<string | null>(null)
let appTimer: ReturnType<typeof setTimeout> | undefined
let unmounted = false
async function loadApp() {
  clearTimeout(appTimer)
  if (session.hasApplication) {
    const asked = kind.value
    try {
      const info = await api.app(props.projectId, asked)
      if (asked === kind.value) app.value = info
    } catch {
      // Keep polling through brief errors.
    }
  }
  if (!unmounted) appTimer = setTimeout(loadApp, 3000)
}
onBeforeUnmount(() => { unmounted = true; clearTimeout(appTimer) })

watch(kind, () => {
  app.value = null
  appRun.value = null
  error.value = ''
  loadReleases()
  loadApp()
}, { immediate: true })

const appColor: Record<AppStatus, 'success' | 'warning' | 'neutral' | 'error'> = {
  Running: 'success', Starting: 'warning', Stopped: 'neutral', Failed: 'error'
}
const appDot: Record<AppStatus, string> = { Running: 'bg-success', Starting: 'bg-warning animate-pulse', Failed: 'bg-destructive', Stopped: 'bg-muted-foreground' }
const openHref = computed(() => router.resolve({ name: 'app', params: { id: props.projectId, environment: kind.value } }).href)

function started(run: BuildRun) {
  if (run.status === 'Succeeded') appRun.value = null
  loadApp()
}
async function startApp() {
  error.value = ''
  try {
    appRun.value = (await api.startApp(props.projectId, kind.value)).run.id
    await loadApp()
  } catch (e) {
    error.value = errorText(e, 'The app could not start.')
  }
}
async function stopApp() {
  error.value = ''
  try {
    await api.stopApp(props.projectId, kind.value)
    appRun.value = null
    toast.add({ title: `Stopped the ${env.value?.name ?? kind.value} app.`, color: 'neutral', icon: 'player-stop' })
    await loadApp()
  } catch (e) {
    error.value = errorText(e, 'The app could not be stopped.')
  }
}
</script>

<template>
  <!-- With Ask AI, room at the foot so its button doesn't sit on the last card. -->
  <div :class="['flex flex-col gap-6', showAi && 'pb-20']">
    <div class="flex items-center gap-4" data-testid="dashboard-heading">
      <span class="flex size-12 shrink-0 items-center justify-center rounded-xl bg-info/10 text-info"><Icon :name="environmentIcon(kind)" class="size-6" /></span>
      <div class="min-w-0">
        <div class="flex items-center gap-2 flex-wrap">
          <h1 class="dashboard-environment">{{ env?.name ?? kind }}</h1>
          <Badge v-if="version">{{ `v${version.number}` }}</Badge>
        </div>
        <div class="text-muted-foreground">
          <template v-if="env?.description">{{ env.description }} · </template>
          <template v-if="env?.appliedCommit">
            At <code>{{ env.appliedCommit.slice(0, 7) }}</code><template v-if="env.appliedAt">, since {{ formatDate(env.appliedAt) }}</template>
          </template>
          <template v-else>Nothing deployed here yet</template>
        </div>
      </div>
    </div>

    <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>

    <DashboardAiChat v-if="showAi" :project-id="projectId" @saved="refreshed++" />

    <div class="flex flex-col gap-4">
        <Card v-if="session.hasApplication" data-testid="dashboard-app"><CardHeader>
            <div class="flex items-center gap-2">
              <Icon name="app-window" class="text-muted-foreground size-4" />
              <h3 class="font-heading text-base font-medium">App</h3>
              <Badge :variant="badgeVariant(appColor[app.status])" v-if="app">{{ app.status }}</Badge>
            </div>
          <CardAction v-if="app" class="flex items-center gap-2">
            <Button v-if="app.status === 'Running'" variant="ghost" size="sm" as="a" :href="openHref" target="_blank"><Icon name="external-link" />Open</Button>
            <template v-if="canBuild">
              <Button v-if="app.status === 'Running'" variant="outline" size="sm" @click="startApp"><Icon name="rotate-clockwise" />Restart</Button>
              <Button v-else size="sm" :disabled="!env?.appliedCommit" @click="startApp"><Spinner v-if="app.status === 'Starting'" /><Icon v-else name="player-play" />Start</Button>
              <Button v-if="app.wanted || app.status === 'Running'" variant="ghost" size="sm" @click="stopApp"><Icon name="player-stop" />Stop</Button>
            </template>
          </CardAction></CardHeader><CardContent>
          <div v-if="!app" class="text-muted-foreground">Loading…</div>
          <template v-else>
            <div class="flex items-center gap-2">
              <span :class="['inline-block size-2 shrink-0 rounded-full', appDot[app.status]]" />
              <span v-if="app.status === 'Running' && app.commit">
                Running <code>{{ app.commit.slice(0, 7) }}</code><span v-if="app.started" class="text-muted-foreground"> since {{ formatDate(app.started) }}</span>
              </span>
              <span v-else-if="app.status === 'Starting'">Starting…</span>
              <span v-else-if="app.status === 'Failed'" class="text-destructive">Failed</span>
              <span v-else class="text-muted-foreground">{{ env?.appliedCommit ? 'Not running' : `Nothing deployed to ${env?.name ?? kind} yet` }}</span>
            </div>
            <div v-if="app.message" :class="['text-sm mt-2', app.status === 'Failed' ? 'text-destructive' : 'text-muted-foreground']">{{ app.message }}</div>
            <div class="text-sm text-muted-foreground mt-2">{{ app.wanted ? 'Restarts on each build or promotion, and when Gears restarts.' : 'Runs only when started.' }}</div>
          </template>

          <BuildLog v-if="appRun" :key="appRun" class="mt-4" :project-id="projectId" :run-id="appRun" @finished="started" />
        </CardContent></Card>
      <DashboardWorkers :project-id="projectId" :kind="kind" :can-build="canBuild" />
      <DashboardActivity :project-id="projectId" :kind="kind" :can-build="canBuild" :refreshed="refreshed" />
    </div>
  </div>
</template>

<style scoped>
.dashboard-environment { font-size: 1.75rem; line-height: 1.2; }
</style>
