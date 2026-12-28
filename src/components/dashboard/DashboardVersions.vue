<script setup lang="ts">
// The dashboard's Versions tab (Project-Dashboard-Plan step 4; DashboardActivity holds it): what
// the environment runs on, and what's behind, each with its one fix. Gears and Gears UI only say
// their versions. Gears.Data is behind when the project pins an older one than this Gears ships
// (Update, on Development). Saves not built are Development's (Build, or Models when they need
// confirming); another environment is behind when Development has commits it hasn't been promoted
// (Promote, on the Environments page). The app or a Worker is behind when it's wanted running and
// isn't on the environment's commit (Start or Restart). Fixes are for Builders; everyone sees the
// flags.
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import {
  api, errorText, type BuildPreview, type BuildRun, type EnvironmentSlug, type EnvironmentVersions, type PromotionPlan
} from '../../api'
import BuildLog from '../BuildLog.vue'
import { session } from '../../session'
import { Alert, AlertAction, AlertTitle, Button, Icon, Spinner } from '@ternarytech-io/gears-ui'

const props = defineProps<{ projectId: string; kind: EnvironmentSlug; canBuild: boolean }>()
// How many rows are behind, for the tab's badge and status; null until the versions are read.
const emit = defineEmits<{ behind: [count: number | null] }>()

const versions = ref<EnvironmentVersions | null>(null)
const preview = ref<BuildPreview | null>(null)
const plan = ref<PromotionPlan | null>(null)
const error = ref('')
// A fix's build, to follow its log; it goes when the build succeeds, and stays when it fails.
const run = ref<string | null>(null)

const env = computed(() => session.environments.find(e => e.slug === props.kind) ?? null)
const isDevelopment = computed(() => env.value ? env.value.order === 0 : props.kind === 'development')

// Polled, less often than the app: builds, promotions and restarts change it.
let timer: ReturnType<typeof setTimeout> | undefined
let unmounted = false
async function load() {
  clearTimeout(timer)
  const asked = props.kind
  const development = isDevelopment.value
  try {
    const [v, p, promotion] = await Promise.all([
      api.versions(props.projectId, asked),
      development ? api.buildPreview(props.projectId) : Promise.resolve(null),
      development ? Promise.resolve(null) : api.promotion(props.projectId, asked).catch(() => null)
    ])
    if (asked === props.kind) {
      versions.value = v
      preview.value = p
      plan.value = promotion
    }
  } catch {
    // Keep polling through brief errors.
  }
  if (!unmounted) timer = setTimeout(load, 10_000)
}
onBeforeUnmount(() => { unmounted = true; clearTimeout(timer) })
watch(() => props.kind, () => { versions.value = null; preview.value = null; plan.value = null; run.value = null; error.value = ''; load() }, { immediate: true })

/** Compares versions such as 1.2.0 and 1.0.0-dev.20261123: numbers by value, a prerelease before its release. */
function compareVersions(a: string, b: string): number {
  const [mainA, preA] = a.split(/-(.*)/s)
  const [mainB, preB] = b.split(/-(.*)/s)
  const parts = (text: string) => text.split('.').map(p => (/^\d+$/.test(p) ? Number(p) : p))
  const compare = (x: (number | string)[], y: (number | string)[]) => {
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      if (x[i] === undefined) return -1
      if (y[i] === undefined) return 1
      if (x[i] === y[i]) continue
      if (typeof x[i] === 'number' && typeof y[i] === 'number') return (x[i] as number) - (y[i] as number)
      return String(x[i]) < String(y[i]) ? -1 : 1
    }
    return 0
  }
  const main = compare(parts(mainA), parts(mainB))
  if (main !== 0 || preA === preB) return main
  if (preA === undefined) return 1
  if (preB === undefined) return -1
  return compare(parts(preA), parts(preB))
}

interface Row {
  key: string; label: string; icon: string; value: string; code?: boolean
  /** Why it's behind; none when it's current. */
  behind?: string
  fix?: { label: string; icon: string; action?: () => Promise<void>; to?: string }
}

const short = (commit: string | null | undefined) => commit ? commit.slice(0, 7) : null
const rows = computed<Row[]>(() => {
  const v = versions.value
  if (!v) return []
  const list: Row[] = [
    { key: 'gears', label: 'Gears', icon: 'settings', value: v.gears },
    { key: 'gears-ui', label: 'Gears UI', icon: 'layout', value: __GEARS_UI_VERSION__ }
  ]

  const { pinned, shipped } = v.ternaryData
  const older = !!(pinned && shipped && compareVersions(pinned, shipped) < 0)
  list.push({
    key: 'ternary-data', label: 'Gears.Data', icon: 'database', value: pinned ?? 'Not pinned yet',
    behind: older ? `This Gears ships ${shipped}${isDevelopment.value ? '' : '. Update it on Development, then promote.'}` : undefined,
    fix: older && isDevelopment.value && props.canBuild
      ? { label: 'Update', icon: 'refresh', action: () => follow(api.updateDevelopment(props.projectId), 'Gears.Data could not be updated.') }
      : undefined
  })

  if (isDevelopment.value && preview.value) {
    const saves = preview.value.saves
    list.push({
      key: 'saves', label: 'Saved changes', icon: 'device-floppy', value: saves ? `${saves} not built` : 'All built',
      behind: saves ? 'Saved model changes wait for a build.' : undefined,
      fix: saves && props.canBuild
        ? preview.value.needsConfirmation
          ? { label: 'Review in Models', icon: 'triangle-square-circle', to: `/projects/${props.projectId}/model` }
          : { label: 'Build', icon: 'hammer', action: () => follow(api.buildProject(props.projectId, false), 'The build could not start.') }
        : undefined
    })
  } else if (!isDevelopment.value) {
    const p = plan.value
    const waiting = !!(p && p.commit && !p.upToDate)
    list.push({
      key: 'database', label: 'Database', icon: 'database', value: short(env.value?.appliedCommit) ?? 'Nothing deployed', code: !!env.value?.appliedCommit,
      behind: waiting ? `${session.environments.find(e => e.slug === p!.source)?.name ?? p!.source} has changes not promoted here.` : undefined,
      fix: waiting && props.canBuild ? { label: 'Promote', icon: 'rocket', to: `/projects/${props.projectId}/environments` } : undefined
    })
  }

  for (const part of v.parts) {
    const app = part.part === 'Api'
    const name = app ? 'App' : `Worker ${part.workerId}`
    list.push({
      key: app ? 'app' : `worker-${part.workerId}`, label: name, icon: app ? 'app-window' : 'cpu',
      value: part.running ? short(part.commit) ?? 'Running' : 'Not running', code: part.running && !!part.commit,
      // Development's parts follow its latest save; another environment's, its applied commit.
      behind: part.running
        ? `Behind ${isDevelopment.value ? 'the latest save' : short(env.value?.appliedCommit) ?? 'the environment'}: files it reads changed since it started.`
        : 'Meant to run, but it isn\'t.',
      fix: props.canBuild
        ? {
            label: part.running ? 'Restart' : 'Start', icon: part.running ? 'rotate-clockwise' : 'player-play',
            action: () => follow(app ? api.startApp(props.projectId, props.kind) : api.startWorkerInstance(props.projectId, props.kind, part.workerId),
              `The ${name.toLowerCase()} could not start.`)
          }
        : undefined
    })
  }
  if (!v.parts.length)
    list.push({ key: 'running', label: 'App and Workers', icon: 'player-play', value: 'Up to date' })
  return list
})
const behindCount = computed(() => rows.value.filter(r => r.behind).length)
watch([versions, behindCount], () => emit('behind', versions.value ? behindCount.value : null), { immediate: true })

const busy = ref<string | null>(null)
async function follow(started: Promise<{ run: BuildRun }>, failure: string) {
  error.value = ''
  try {
    run.value = (await started).run.id
  } catch (e) {
    error.value = errorText(e, failure)
  }
}
async function fix(row: Row) {
  if (!row.fix?.action) return
  busy.value = row.key
  try { await row.fix.action() } finally { busy.value = null }
  await load()
}
async function finished(result: BuildRun) {
  if (result.status === 'Succeeded') run.value = null
  // A build or update moves the environment's commit, which the heading shows.
  session.environments = await api.environments(props.projectId).catch(() => session.environments)
  await load()
}
</script>

<template>
  <div class="flex flex-col gap-4" data-testid="dashboard-versions">
    <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle><AlertAction><Button variant="ghost" size="icon-xs" aria-label="Dismiss" @click="error = ''"><Icon name="x" /></Button></AlertAction></Alert>
    <div v-if="!versions" class="text-muted-foreground">Loading…</div>
    <div v-else class="flex flex-col divide-y">
      <div v-for="row in rows" :key="row.key" class="py-3 first:pt-0 last:pb-0 px-0 py-2" :data-testid="`version-${row.key}`">
        <div class="flex items-center gap-2">
          <Icon :name="row.icon" class="text-muted-foreground shrink-0 size-4" />
          <span class="version-label shrink-0">{{ row.label }}</span>
          <span class="flex-1 min-w-0 truncate">
            <code v-if="row.code">{{ row.value }}</code>
            <span v-else>{{ row.value }}</span>
          </span>
          <Icon v-if="row.behind" name="alert-triangle" class="text-warning shrink-0 size-4" />
          <template v-if="row.fix">
            <Button v-if="row.fix.to" as-child variant="outline" size="sm"><RouterLink :to="row.fix.to"><Icon v-if="row.fix.icon" :name="row.fix.icon" />{{ row.fix.label }}</RouterLink></Button>
            <Button v-else size="sm" :disabled="!!run" @click="fix(row)"><Spinner v-if="busy === row.key" /><Icon v-else-if="row.fix.icon" :name="row.fix.icon" />{{ row.fix.label }}</Button>
          </template>
        </div>
        <div v-if="row.behind" class="text-sm text-muted-foreground mt-1 version-note">{{ row.behind }}</div>
      </div>
    </div>

    <BuildLog v-if="run" :key="run" :project-id="projectId" :run-id="run" @finished="finished" />
  </div>
</template>

<style scoped>
.version-label { width: 8.5rem; color: var(--muted-foreground); }
.version-note { padding-inline-start: calc(1.25rem + 0.5rem + 8.5rem + 0.5rem); }
</style>
