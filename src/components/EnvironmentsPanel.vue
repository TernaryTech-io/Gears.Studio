<script setup lang="ts">
// The Environment section's overview: the project's environments in promote order in the side
// panel (Development first, then each one promoted from the one before), the one selected (in the
// top bar or the panel) filling the work area: its app (start, stop, output; its version and its
// address, /apps/{environment}/{stub}/, whose stub Owners name), its Worker (WorkerCard), database, releases and what
// promoting would bring. Saves land on Development; Builders promote a commit to the next
// environment, and start and stop the apps Gears runs for each. A release is numbered each time
// an environment's database is brought to a commit: its newest is the environment's version.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Alert, AlertDescription, AlertTitle, Badge, Button, Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle, CopyButton, Icon, Input, SectionLayout, Spinner, Tooltip, TooltipContent, TooltipTrigger, useToast } from '@ternarytech-io/gears-ui'
import {
  api, errorText, formatDate,
  type AppInfo, type AppStatus, type AppStub, type EnvironmentInfo, type EnvironmentSlug, type Project, type PromotionPlan, type ReleaseInfo
} from '../api'
import AppLog from './AppLog.vue'
import BuildLog from './BuildLog.vue'
import PromoteDialog from './PromoteDialog.vue'
import SearchCard from './SearchCard.vue'
import WorkerCard from './WorkerCard.vue'
import { environmentIcon, selectEnvironment, session } from '../session'
import { badgeVariant } from '../badge'
import { panelList, panelListItem } from '../panel-list'

const props = defineProps<{ project: Project }>()
const emit = defineEmits<{ changed: [] }>()
const route = useRoute()
const router = useRouter()
const toast = useToast()

const environments = ref<EnvironmentInfo[]>([])
const plans = ref<Partial<Record<EnvironmentSlug, PromotionPlan>>>({})
const error = ref('')
const promoteOpen = ref(false)
const updateRun = ref<string | null>(null)
const apps = ref<Partial<Record<EnvironmentSlug, AppInfo>>>({})
const appRun = ref<{ kind: EnvironmentSlug; id: string } | null>(null)

// The environment selected in the top bar; the side panel selects too. Old links with ?env= still
// select theirs.
const selected = computed<EnvironmentSlug>(() => session.environment)
const select = selectEnvironment
const linked = String(route.query.env ?? '').toLowerCase()
if (linked && session.environments.some(e => e.slug === linked)) {
  selectEnvironment(linked)
  router.replace({ query: { ...route.query, env: undefined } })
}

const canBuild = computed(() => ['Builder', 'Developer', 'Owner'].includes(props.project.role))
const isOwner = computed(() => props.project.role === 'Owner')
// What an environment is for: its description, else what promoting it means.
function blurb(slug: EnvironmentSlug) {
  const e = info(slug)
  if (e?.description) return e.description
  if (!e || e.order === 0) return 'Studio saves and CLI pushes land here, and its database is migrated with each one.'
  const source = environments.value.find(o => o.order < e.order && !environments.value.some(m => m.order > o.order && m.order < e.order))
  return `Promoted from ${source?.name ?? 'the environment before it'}.`
}

async function load() {
  error.value = ''
  try {
    const list = await api.environments(props.project.id)
    environments.value = list
    // Every environment after Development is promoted to; one plan failing leaves the others.
    const promoted = await Promise.allSettled(list.filter(e => e.order > 0).map(e => api.promotion(props.project.id, e.slug)))
    plans.value = Object.fromEntries(promoted.flatMap(r => r.status === 'fulfilled' ? [[r.value.target, r.value]] : []))
  } catch (e) {
    error.value = errorText(e, 'The environments could not be loaded.')
  }
  await loadReleases()
}
onMounted(load)

// ---- Releases: the selected environment's, newest first; the newest is its version ----
const releases = ref<ReleaseInfo[]>([])
const releasesShown = 10
async function loadReleases() {
  try {
    releases.value = await api.releases(props.project.id, selected.value)
  } catch {
    releases.value = []
  }
}
watch(selected, loadReleases)
const version = computed(() => releases.value[0] ?? null)
/** The running app's commit, when it's past the version's (pages saved on Development since). */
const changedSince = computed(() => !!(version.value && app.value?.commit && app.value.status !== 'Stopped' && app.value.commit !== version.value.commit))

// ---- The app's address name (Owners) ----
const stub = ref<AppStub | null>(null)
const editingStub = ref(false)
const stubDraft = ref('')
const stubError = ref('')
const stubSaving = ref(false)
onMounted(async () => {
  try { stub.value = await api.appStub(props.project.id) } catch { stub.value = null }
})
function editStub() {
  stubDraft.value = stub.value?.stub ?? ''
  stubError.value = ''
  editingStub.value = true
}
async function saveStub(value: string) {
  stubSaving.value = true
  stubError.value = ''
  try {
    stub.value = await api.setAppStub(props.project.id, value)
    editingStub.value = false
    clearTimeout(appTimer)
    await loadApps()
  } catch (e) {
    stubError.value = errorText(e, 'The address name could not be saved.')
  } finally {
    stubSaving.value = false
  }
}
// A new environment (made from the top bar's switcher) joins the list.
watch(() => session.environments.length, load)

// The apps' status, polled: starts take a while, and saves and promotions restart running apps.
let appTimer: ReturnType<typeof setTimeout> | undefined
let unmounted = false
async function loadApps() {
  try {
    const slugs = (environments.value.length ? environments.value : session.environments).map(e => e.slug)
    const list = await Promise.all(slugs.map(slug => api.app(props.project.id, slug)))
    apps.value = Object.fromEntries(list.map(a => [a.kind, a]))
  } catch {
    // Keep polling through brief errors.
  }
  if (!unmounted) appTimer = setTimeout(loadApps, 3000)
}
onMounted(loadApps)
onBeforeUnmount(() => { unmounted = true; clearTimeout(appTimer) })

const app = computed(() => apps.value[selected.value])
const appColor: Record<AppStatus, 'success' | 'warning' | 'neutral' | 'error'> = {
  Running: 'success', Starting: 'warning', Stopped: 'neutral', Failed: 'error'
}
const appDot: Record<AppStatus, string> = { Running: 'bg-success', Starting: 'bg-warning animate-pulse', Failed: 'bg-destructive', Stopped: '' }
const appAddress = computed(() => app.value ? `${location.origin}${app.value.address}` : '')

async function startApp() {
  error.value = ''
  try {
    const kind = selected.value
    appRun.value = { kind, id: (await api.startApp(props.project.id, kind)).run.id }
    clearTimeout(appTimer)
    await loadApps()
  } catch (e) {
    error.value = errorText(e, 'The app could not start.')
  }
}

async function stopApp() {
  error.value = ''
  try {
    await api.stopApp(props.project.id, selected.value)
    toast.add({ title: `Stopped the ${env.value?.name ?? selected.value} app.`, color: 'neutral', icon: 'player-stop' })
    clearTimeout(appTimer)
    await loadApps()
  } catch (e) {
    error.value = errorText(e, 'The app could not be stopped.')
  }
}

function info(slug: EnvironmentSlug) { return environments.value.find(e => e.slug === slug) }
const env = computed(() => info(selected.value))
const isDevelopment = computed(() => env.value ? env.value.order === 0 : selected.value === 'development')
const plan = computed(() => isDevelopment.value ? undefined : plans.value[selected.value])
const sourceName = computed(() => plan.value ? info(plan.value.source)?.name ?? plan.value.source : '')

function status(kind: EnvironmentSlug): { label: string; color: 'success' | 'warning' | 'neutral' } {
  if (!info(kind)?.appliedCommit) return { label: 'Not deployed', color: 'neutral' }
  if (info(kind)?.order === 0) return { label: 'Current', color: 'success' }
  const p = plans.value[kind]
  if (!p || p.upToDate) return { label: 'Up to date', color: 'success' }
  return { label: `${p.commits.length} commit${p.commits.length === 1 ? '' : 's'} behind`, color: 'warning' }
}

async function updateDevelopment() {
  try {
    updateRun.value = (await api.updateDevelopment(props.project.id)).run.id
  } catch (e) {
    error.value = errorText(e, 'The update could not start.')
  }
}

async function promoted() {
  toast.add({ title: `Promoted to ${selected.value}.`, color: 'success', icon: 'rocket' })
  await load()
  emit('changed')
}
</script>

<template>
  <SectionLayout title="Environments">
    <template #panel>
      <div data-slot="panel-list" :class="panelList">
        <button v-for="e in environments" :key="e.slug" type="button" data-slot="panel-list-item" :class="panelListItem(e.slug === selected)"
          :aria-current="e.slug === selected || undefined" @click="select(e.slug)">
          <Icon :name="environmentIcon(e.slug)" :class="e.slug !== selected && 'text-muted-foreground'" />
          <span class="truncate flex-1">{{ e.name }}</span>
          <span v-if="apps[e.slug] && apps[e.slug]!.status !== 'Stopped'" :class="['inline-block size-2 shrink-0 rounded-full', appDot[apps[e.slug]!.status]]"
            :title="`App: ${apps[e.slug]!.status.toLowerCase()}`" />
          <Badge :variant="badgeVariant(status(e.slug).color)">{{ status(e.slug).label }}</Badge>
        </button>
      </div>
    </template>

    <div class="env-work">
      <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>

      <div class="flex flex-wrap items-start justify-between gap-4">
        <div class="flex items-center gap-4">
          <span class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-info/10 text-info"><Icon :name="environmentIcon(selected)" class="size-5" /></span>
          <div>
            <div class="flex items-center gap-2">
              <h2 class="font-heading text-lg font-semibold">{{ env?.name ?? selected }}</h2>
              <Badge :variant="badgeVariant(status(selected).color)">{{ status(selected).label }}</Badge>
            </div>
            <div class="text-muted-foreground">{{ blurb(selected) }}</div>
          </div>
        </div>
        <div class="flex flex-wrap gap-2">
          <Tooltip v-if="isDevelopment && canBuild"><TooltipTrigger as-child>
            <Button variant="outline" :disabled="!env?.configured" @click="updateDevelopment"><Icon name="database-cog" />Update database</Button>
          </TooltipTrigger><TooltipContent>Brings the Gears files and Gears.Data up to date, builds, and migrates the database</TooltipContent></Tooltip>
          <Button v-if="plan && canBuild" :disabled="!plan.commit || plan.upToDate" @click="promoteOpen = true"><Icon name="rocket" />{{ `Promote from ${sourceName}` }}</Button>
        </div>
      </div>

      <BuildLog v-if="isDevelopment && updateRun" :key="updateRun" :project-id="project.id" :run-id="updateRun" @finished="load" />

      <Card><CardHeader>
          <div class="flex items-center gap-2">
            <h3 class="font-heading text-base font-medium">App</h3>
            <Badge :variant="badgeVariant(appColor[app.status])" v-if="app">{{ app.status }}</Badge>
          </div>
        <CardAction v-if="canBuild && app" class="flex items-center gap-2">
          <Button v-if="app.status === 'Running'" variant="outline" size="sm" :disabled="!env?.appliedCommit" @click="startApp"><Icon name="rotate-clockwise" />Restart</Button>
          <Button v-else size="sm" :disabled="!env?.appliedCommit" @click="startApp"><Spinner v-if="app.status === 'Starting'" /><Icon v-else name="player-play" />Start</Button>
          <Button v-if="app.wanted || app.status === 'Running'" variant="ghost" size="sm" @click="stopApp"><Icon name="player-stop" />Stop</Button>
        </CardAction></CardHeader><CardContent>
        <Alert variant="destructive" v-if="app?.status === 'Failed' && app.message" class="mb-4"><Icon name="alert-circle" /><AlertTitle>{{ app.message }}</AlertTitle></Alert>
        <Alert variant="warning" v-else-if="app?.status === 'Running' && app.message" class="mb-4"><Icon name="history" /><AlertTitle>{{ app.message }}</AlertTitle><AlertDescription>Fix the problem in the build's log, then build again.</AlertDescription></Alert>
        <div class="details">
          <div class="text-muted-foreground">Version</div>
          <div>
            <template v-if="version">
              <span class="font-medium">v{{ version.number }}</span>
              <code class="ms-2">{{ version.commit.slice(0, 7) }}</code>
              <span class="ms-1 text-sm text-muted-foreground">{{ version.what }} · {{ version.by }} · {{ formatDate(version.at) }}</span>
              <div v-if="changedSince" class="text-sm text-muted-foreground mt-1">
                Running <code>{{ app!.commit!.slice(0, 7) }}</code>: changes saved since v{{ version.number }} that needed no database update (pages, theme, menu).
              </div>
            </template>
            <span v-else class="text-muted-foreground">{{ env?.appliedCommit ? 'Not numbered yet: the next database update or promotion is v1.' : 'Nothing released yet' }}</span>
          </div>
          <div class="text-muted-foreground">Address</div>
          <div class="min-w-0">
            <div v-if="!editingStub" class="flex items-center gap-1">
              <code class="truncate">{{ appAddress }}</code>
              <CopyButton variant="ghost" size="sm" :text="appAddress" icon-only label="Copy the address" />
              <Button v-if="isOwner" variant="ghost" size="sm" @click="editStub"><Icon name="pencil" />Rename</Button>
            </div>
            <div v-else class="flex flex-col gap-2">
              <div class="flex items-center gap-2 flex-wrap">
                <span class="text-sm text-muted-foreground font-mono">/apps/{{ selected }}/</span>
                <Input v-model="stubDraft" aria-label="The app's address name" style="max-width: 16rem"
                  @keydown.enter="saveStub(stubDraft)" class="h-8" :aria-invalid="(!!stubError) || undefined" />
                <Button size="sm" :disabled="!stubDraft.trim()" @click="saveStub(stubDraft)"><Spinner v-if="stubSaving" />Save</Button>
                <Button variant="ghost" size="sm" :disabled="stubSaving" @click="editingStub = false">Cancel</Button>
              </div>
              <div v-if="stubError" class="text-sm text-destructive">{{ stubError }}</div>
              <div class="text-sm text-muted-foreground">
                Lowercase letters, digits and dashes, for every environment's address. Addresses with the old name stop working; ones with the project's id still redirect.
                <template v-if="stub && !stub.isDefault"> The default is <code>{{ stub.default }}</code>:
                  <a class="link" href="#" @click.prevent="saveStub('')">use it</a>.</template>
              </div>
            </div>
            <div class="text-sm text-muted-foreground mt-1">
              Add <code>api/{project}/{model}</code>, such as <code>api/online-shop/product</code>. Gears signs requests in as you:
              Viewers can read, Editors and up can also write.
            </div>
          </div>
          <div class="text-muted-foreground">Runs</div>
          <div>
            <template v-if="app?.commit && app.status !== 'Stopped'"><code>{{ app.commit.slice(0, 7) }}</code>
              <span v-if="app.started" class="ms-1 text-sm text-muted-foreground">since {{ formatDate(app.started) }}</span></template>
            <span v-else class="text-muted-foreground">{{ env?.appliedCommit ? 'Not running' : `Nothing deployed to ${env?.name ?? selected} yet` }}</span>
          </div>
          <div class="text-muted-foreground">Restarts</div>
          <div class="text-muted-foreground">{{ app?.wanted ? `${isDevelopment ? 'On each Build' : 'On each promotion'}, and when Gears restarts.` : 'Only when started.' }}</div>
        </div>

        <BuildLog v-if="appRun?.kind === selected" :key="appRun.id" class="mt-4" :project-id="project.id" :run-id="appRun.id" @finished="loadApps" />
      </CardContent></Card>

      <WorkerCard :project-id="project.id" :kind="selected" :environment-name="env?.name ?? selected" :can-build="canBuild" :is-development="isDevelopment" />

      <SearchCard :project-id="project.id" :kind="selected" :environment-name="env?.name ?? selected" :can-build="canBuild" />

      <Card><CardHeader><CardTitle>Database</CardTitle><CardAction class="flex items-center gap-2">
          <CopyButton variant="ghost" icon-only size="icon-sm" v-if="env?.connectionString" :text="env.connectionString" />
          <Button as-child variant="outline" size="sm"><RouterLink :to="`/projects/${project.id}/database`"><Icon name="database" />Manage</RouterLink></Button>
        </CardAction></CardHeader><CardContent>
        <div class="details">
          <div class="text-muted-foreground">Provider</div>
          <div>{{ project.provider }}</div>
          <div class="text-muted-foreground">Connection</div>
          <div class="min-w-0">
            <div v-if="env?.connectionString" class="connection">{{ env.connectionString }}</div>
            <span v-else class="text-muted-foreground">Not configured</span>
            <div v-if="env?.isDefault" class="text-sm text-muted-foreground mt-1">The default file. Set a connection to use another database.</div>
            <div v-else-if="env?.connectionString?.includes('****')" class="text-sm text-muted-foreground mt-1">Passwords are hidden.</div>
          </div>
        </div>
      </CardContent></Card>

      <Card><CardHeader><CardTitle>Deployed commit</CardTitle></CardHeader><CardContent>
        <div class="details">
          <div class="text-muted-foreground">Commit</div>
          <div class="min-w-0 break-words">
            <code v-if="env?.appliedCommit">{{ env.appliedCommit }}</code>
            <span v-else class="text-muted-foreground">Nothing deployed yet</span>
          </div>
          <div class="text-muted-foreground">Applied</div>
          <div>{{ env?.appliedAt ? formatDate(env.appliedAt) : '—' }}</div>
        </div>
      </CardContent></Card>

      <Card class="gap-0 pb-0"><CardHeader class="border-b"><CardTitle>Releases</CardTitle><CardDescription>{{ `Each time the ${env?.name ?? selected} database was brought to a commit; the newest is its version.` }}</CardDescription></CardHeader>
        <p v-if="!releases.length" class="p-6 text-muted-foreground">
          None yet. {{ isDevelopment ? 'A model save or Update database' : 'A promotion' }} makes the first, v1.
        </p>
        <div v-else class="flex flex-col divide-y">
          <div v-for="r in releases.slice(0, releasesShown)" :key="r.number" class="py-3 first:pt-0 last:pb-0 flex items-center gap-4 py-2">
            <span class="font-medium shrink-0 release-number">v{{ r.number }}</span>
            <code class="text-sm shrink-0">{{ r.commit.slice(0, 7) }}</code>
            <span class="truncate flex-1" :title="r.what">{{ r.what }}</span>
            <span class="text-sm text-muted-foreground shrink-0">{{ r.by }} · {{ formatDate(r.at) }}</span>
          </div>
          <div v-if="releases.length > releasesShown" class="py-3 first:pt-0 last:pb-0 text-sm text-muted-foreground py-2">
            And {{ releases.length - releasesShown }} earlier.
          </div>
        </div>
      </Card>

      <Card v-if="plan" class="gap-0 pb-0"><CardHeader class="border-b"><CardTitle>{{ `Waiting in ${sourceName}` }}</CardTitle><CardDescription>What promoting would bring</CardDescription></CardHeader>
        <p v-if="!plan.commit" class="p-6 text-muted-foreground">{{ sourceName }} has nothing deployed yet.</p>
        <p v-else-if="plan.upToDate" class="p-6 text-muted-foreground">{{ env?.name ?? selected }} has everything {{ sourceName }} has.</p>
        <div v-else class="flex flex-col divide-y">
          <div v-for="c in plan.commits" :key="c.commit" class="py-3 first:pt-0 last:pb-0 flex items-center gap-4 py-2">
            <code class="text-sm shrink-0">{{ c.commit.slice(0, 7) }}</code>
            <span class="truncate flex-1" :title="c.subject">{{ c.subject }}</span>
            <span class="text-sm text-muted-foreground shrink-0">{{ c.author }} · {{ formatDate(c.date) }}</span>
          </div>
        </div>
      </Card>

      <Card v-if="canBuild"
        class="output"><CardHeader><CardTitle>Output</CardTitle><CardDescription>{{ `What the ${env?.name ?? selected} app writes while it runs: requests, SQL warnings, errors.` }}</CardDescription></CardHeader><CardContent>
        <AppLog :project-id="project.id" :kind="selected" />
      </CardContent></Card>
    </div>

    <PromoteDialog v-if="plan" v-model:open="promoteOpen" :project-id="project.id" :target="selected" @promoted="promoted" />
  </SectionLayout>
</template>

<style scoped>
.env-work { display: flex; flex: 1 1 auto; flex-direction: column; gap: 1rem; min-height: 0; overflow-y: auto; }
.env-work > * { flex-shrink: 0; }
/* Labels and values, side by side. */
.details { display: grid; grid-template-columns: 8rem minmax(0, 1fr); gap: 0.75rem 1rem; }
.connection {
  padding: 0.5rem 0.75rem;
  font-family: var(--font-mono);
  font-size: 0.75rem;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  background: var(--muted);
  border: 1px solid var(--border);
  border-radius: var(--radius);
}
.release-number { min-width: 2.5rem; }
/* The output fills a fixed height, scrolling inside. */
.output { height: 32rem; }
.output :deep([data-slot=card-content]) { display: flex; flex-direction: column; min-height: 0; }
</style>
