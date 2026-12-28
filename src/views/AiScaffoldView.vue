<script setup lang="ts">
// "What do you want to build?" (AI-Studio-Plan step 6). The builder chooses the database first, so the
// plan fits it (AI-Build-Quality-Plan step 5), and describes an app; the AI asks what it needs as
// multiple-choice cards, then proposes a plan (its models, pick lists, pages, workflows, and sample data)
// that the builder changes here or by chatting, then approves. Gears makes the project, the AI builds
// all of it with Gears' own tools as one change, and Gears builds it (making the tables and loading the
// sample data) and opens it.
import { computed, nextTick, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api, errorText, type AiBuildView, type AiChatMessage, type AiEvent, type AiPlan, type AiPlanItem, type BuildRun, type Provider, type ProviderInfo } from '../api'
import StudioPage from '../components/StudioPage.vue'
import DatabaseConnectionForm from '../components/DatabaseConnectionForm.vue'
import AiBuildSteps from '../components/ai/AiBuildSteps.vue'
import AiQuestionsCard from '../components/ai/AiQuestionsCard.vue'
import AiReply from '../components/ai/AiReply.vue'
import { applyEvent, replyEntry, userEntry, type AiEntry } from '../components/ai/aiEntries'
import { useAiStatus } from '../components/ai/aiStatus'
import { loadLicense } from '../session'
import { Alert, AlertTitle, Button, Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle, Checkbox, FormField, Icon, Input, SelectMenu, Spinner, Textarea } from '@ternarytech-io/gears-ui'

const route = useRoute()
const router = useRouter()
const aiStatus = useAiStatus()

// ---- Planning, by chat ----
const entries = ref<AiEntry[]>([])
const draft = ref('')
const running = ref(false)
const list = ref<HTMLElement>()
let stop: AbortController | null = null

async function scrollDown() {
  await nextTick()
  list.value?.scrollTo({ top: list.value.scrollHeight })
}

async function send(text = draft.value) {
  const message = text.trim()
  if (!message || running.value) return
  const history: AiChatMessage[] = entries.value.filter(e => e.text.trim()).map(e => ({ role: e.role, text: e.text }))
  // The plan as it is now, changed or not, so "make it smaller" means this one.
  if (plan.value) history.push({ role: 'user', text: `The plan as it is now: ${JSON.stringify(plan.value)}` })
  entries.value.push(userEntry(message))
  entries.value.push(replyEntry())
  const entry = entries.value[entries.value.length - 1]!
  draft.value = ''
  running.value = true
  stop = new AbortController()
  await scrollDown()
  try {
    await api.aiPlan({ history, message, provider: provider.value }, event => {
      if (event.type === 'plan' && event.text) {
        plan.value = normalize(JSON.parse(event.text) as AiPlan)
        name.value = plan.value.name
      } else applyEvent(entry, event)
      void scrollDown()
    }, stop.signal)
  } catch (e) {
    entry.error = e instanceof DOMException && e.name === 'AbortError' ? 'Stopped.' : errorText(e, 'The AI couldn\'t be reached.')
  } finally {
    entry.working = false
    running.value = false
    stop = null
  }
}
function keydown(event: KeyboardEvent) {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    void send()
  }
}

// ---- The plan, to change and approve ----
const plan = ref<AiPlan | null>(null)
const name = ref('')
const normalize = (p: AiPlan): AiPlan => ({
  name: p.name ?? '', description: p.description ?? null, sampleData: p.sampleData !== false,
  ...Object.fromEntries((['models', 'pickLists', 'pages', 'workflows'] as const).map(k => [k, (p[k] ?? []).map(i => ({ name: i.name ?? '', description: i.description ?? null, details: [...(i.details ?? [])] }))]))
} as AiPlan)
const sections: { key: 'models' | 'pickLists' | 'pages' | 'workflows'; title: string; noun: string; details: string }[] = [
  { key: 'models', title: 'Models', noun: 'model', details: 'Its fields, one a line' },
  { key: 'pickLists', title: 'Pick lists', noun: 'pick list', details: 'Its values, one a line' },
  { key: 'pages', title: 'Pages', noun: 'page', details: 'What it shows, one a line' },
  { key: 'workflows', title: 'Workflows', noun: 'workflow', details: 'What it does, one a line' }
]
const detailsText = (item: AiPlanItem) => item.details.join('\n')
const setDetails = (item: AiPlanItem, text: string) => { item.details = text.split('\n').map(l => l.trim()).filter(Boolean) }
const add = (key: typeof sections[number]['key']) => plan.value![key].push({ name: '', description: null, details: [] })

// The database: SQLite unless they choose another (which needs its connection string).
const providers = ref<ProviderInfo[]>([])
const provider = ref<Provider>('Sqlite')
const connectionString = ref('')
const build = ref(true)
const providerNames: Record<Provider, string> = { PgSql: 'PostgreSQL', MsSql: 'SQL Server', MySql: 'MySQL', Sqlite: 'SQLite', MongoDb: 'MongoDB', LiteDb: 'LiteDB' }
const providerItems = computed(() => providers.value.map(p => ({ value: p.provider, label: providerNames[p.provider] + (p.provider === 'Sqlite' ? ' (a file Gears keeps)' : '') })))
const connectionReady = ref(false)
const ready = computed(() => !!plan.value && !!name.value.trim() && plan.value.models.some(m => m.name.trim()) && connectionReady.value)
// The database is chosen before the first message, and kept: the plan is made for it.
const started = computed(() => entries.value.length > 0)
const canSend = computed(() => !!draft.value.trim() && connectionReady.value)

// ---- Making it ----
const phase = ref<'plan' | 'making' | 'building' | 'done'>('plan')
// Both cards fold; the plan folds away once it's being made, so the feed is in view.
const planOpen = ref(true)
const makingOpen = ref(true)
// The feed of what it's doing scrolls within itself, following the newest step unless scrolled up to read.
const feed = ref<HTMLElement>()
async function followFeed() {
  const el = feed.value
  if (!el) return
  const atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 48
  await nextTick()
  if (atEnd) el.scrollTo({ top: el.scrollHeight })
}
const making = ref<AiEntry>(replyEntry())
const projectId = ref<string | null>(null)
const run = ref<BuildRun | null>(null)
const error = ref('')

// The staged build (AI-Build-Quality-Plan step 6): its steps, each with what it's doing, and which runs now.
const staged = ref<AiBuildView | null>(null)
const stepEntries = ref<Record<string, AiEntry>>({})
const buildRunning = ref(false)
let currentStep: string | null = null
let buildId: string | null = null
function onBuildEvent(event: AiEvent) {
  if (event.type === 'project') projectId.value = event.text ?? null
  else if (event.type === 'build') buildId = event.text ?? null
  else if (event.type === 'staged' && event.text) staged.value = JSON.parse(event.text) as AiBuildView
  else if (event.type === 'step' && event.text) {
    const step = JSON.parse(event.text) as AiBuildView['steps'][number]
    if (staged.value) staged.value.steps = staged.value.steps.map(s => (s.id === step.id ? step : s))
    if (step.state === 'Running') {
      currentStep = step.id
      stepEntries.value[step.id] = replyEntry()
    } else if (stepEntries.value[step.id]) stepEntries.value[step.id]!.working = false
    if (staged.value && (step.state === 'Failed' || step.state === 'Stopped')) staged.value.state = 'Paused'
  } else applyEvent(currentStep && stepEntries.value[currentStep] ? stepEntries.value[currentStep]! : making.value, event)
  void followFeed()
}
/** Runs the build (made, or carried on), then follows Gears' build if one started. */
async function runBuild(go: () => Promise<void>) {
  phase.value = 'making'
  makingOpen.value = true
  error.value = ''
  buildId = null
  buildRunning.value = true
  try {
    await go()
    await loadLicense()
  } catch (e) {
    making.value.error = errorText(e, 'The project couldn\'t be made.')
  } finally {
    making.value.working = false
    buildRunning.value = false
    currentStep = null
    Object.values(stepEntries.value).forEach(e => { e.working = false })
  }
  if (buildId && projectId.value) {
    phase.value = 'building'
    await follow(projectId.value, buildId)
  }
  phase.value = 'done'
}

async function make() {
  if (!plan.value || !ready.value) return
  planOpen.value = false
  making.value = replyEntry()
  const approved: AiPlan = { ...plan.value, name: name.value.trim(),
    ...Object.fromEntries(sections.map(s => [s.key, plan.value![s.key].filter(i => i.name.trim())])) } as AiPlan
  await runBuild(() => api.aiScaffold({ name: approved.name, description: approved.description, provider: provider.value,
    connectionString: connectionString.value.trim() || null, plan: approved, build: build.value }, onBuildEvent))
}

/** A paused build carried on: a step retried, skipped or changed, or what's left run. */
async function act(action: 'retry' | 'skip' | 'change' | 'continue', step?: string, instructions?: string) {
  if (!projectId.value || !staged.value || buildRunning.value) return
  making.value = replyEntry()
  await runBuild(() => api.aiBuildRun(projectId.value!, staged.value!.id, { action, step, instructions, build: build.value }, onBuildEvent))
}

/** Waits for the build, reading it every two seconds. */
async function follow(id: string, buildId: string) {
  for (;;) {
    try {
      run.value = await api.build(id, buildId)
    } catch (e) {
      error.value = errorText(e, 'The build couldn\'t be read.')
      return
    }
    if (!['Queued', 'Running'].includes(run.value.status)) return
    await new Promise(r => setTimeout(r, 2000))
  }
}
const built = computed(() => run.value && ['Succeeded', 'Warning'].includes(run.value.status))
const paused = computed(() => staged.value && staged.value.state !== 'Done')
const open = () => projectId.value && router.push({ name: 'project', params: { id: projectId.value } })

// Opened for a project (?project=): its staged build, to see or carry on.
const resumed = ref(false)
onMounted(async () => {
  if (typeof route.query.project === 'string') {
    resumed.value = true
    projectId.value = route.query.project
    try {
      staged.value = await api.aiLatestBuild(route.query.project)
      phase.value = 'done'
      if (!staged.value) error.value = 'This project wasn\'t built from a plan.'
    } catch (e) {
      error.value = errorText(e, 'The build couldn\'t be read.')
    }
    return
  }
  providers.value = await api.providers().catch(() => [])
  // From the Projects page: what they described waits here, for the database to be chosen first.
  if (typeof route.query.q === 'string' && route.query.q.trim()) draft.value = route.query.q
})
</script>

<template>
  <StudioPage title="What do you want to build?" description="Describe the app in your own words. The AI proposes a plan you can change; once you approve it, it builds the project in Gears.">
    <Alert variant="info" v-if="aiStatus && !aiStatus.available"><Icon name="info-circle" /><AlertTitle>{{ aiStatus.reason ?? 'AI isn\'t available.' }}</AlertTitle></Alert>
    <div v-else class="grid grid-cols-12 gap-4">
      <div v-if="!resumed" :class="plan ? 'col-span-12 lg:col-span-5' : 'col-span-12 lg:col-span-8 lg:col-start-3'">
        <Card class="h-full"><CardHeader><CardTitle>Plan it together</CardTitle></CardHeader><CardContent>
          <div ref="list" class="ai-plan-chat flex flex-col gap-4 mb-4" aria-live="polite">
            <p v-if="!entries.length" class="text-muted-foreground">
              Say what it's for, who uses it, and what it keeps track of. For example: "A field service desk: customers, jobs with a status and a technician, and an email to the customer when a job is done."
            </p>
            <div v-for="(entry, at) in entries" :key="at">
              <div v-if="entry.role === 'user'" class="ai-bubble ms-auto">{{ entry.text }}</div>
              <template v-else>
                <AiReply :entry="entry" />
                <AiQuestionsCard v-if="entry.questions?.length" :questions="entry.questions" :disabled="running || phase !== 'plan'" class="mt-2"
                  @answer="send" />
              </template>
            </div>
          </div>
          <div v-if="!started" class="grid grid-cols-12 gap-2 mb-4" data-testid="plan-database">
            <FormField label="Database" description="The plan is made for it: what it can and can't store." class="col-span-12 sm:col-span-6">
              <SelectMenu v-model="provider" :items="providerItems" aria-label="Database" />
            </FormField>
            <DatabaseConnectionForm v-model="connectionString" v-model:valid="connectionReady" :provider="provider" :database="name"
              label="Development connection" class="col-span-12" />
          </div>
          <div v-else class="text-sm text-muted-foreground mb-2">Database: {{ providerNames[provider] }}</div>
          <div v-if="phase === 'plan'" class="flex gap-2 items-end">
            <Textarea v-model="draft" class="flex-1" :rows="2" autoresize :placeholder="plan ? 'Change the plan: “No workflows yet”, “Add invoices”…' : 'What do you want to build?'"
              aria-label="Message" :disabled="running" @keydown="keydown" />
            <Button v-if="running" variant="outline" @click="stop?.abort()"><Icon name="player-stop" />Stop</Button>
            <Button v-else :disabled="!canSend" @click="send()"><Icon name="send" />Send</Button>
          </div>
        </CardContent></Card>
      </div>

      <div v-if="plan || resumed" :class="plan ? 'col-span-12 lg:col-span-7' : 'col-span-12 lg:col-span-8 lg:col-start-3'">
        <Card v-if="plan" class="gap-0 pb-0"><CardHeader class="border-b"><CardTitle>The plan</CardTitle><CardDescription>{{ phase === 'plan' ? 'Change anything here, or ask in the chat.' : undefined }}</CardDescription><CardAction class="flex items-center gap-2">
            <Button variant="ghost" size="icon-sm" :aria-label="planOpen ? 'Hide the plan' : 'Show the plan'"
              :aria-expanded="planOpen" @click="planOpen = !planOpen"><Icon :name="planOpen ? 'chevron-up' : 'chevron-down'" /></Button>
          </CardAction></CardHeader>
          <div v-show="planOpen" class="p-6">
          <fieldset :disabled="phase !== 'plan'" class="flex flex-col gap-4">
            <FormField label="Project name" v-slot="{ attrs }">
              <Input v-bind="attrs" v-model="name" aria-label="Project name" />
            </FormField>
            <FormField label="What it's for" v-slot="{ attrs }">
              <Textarea v-bind="attrs" :model-value="plan.description ?? ''" @update:model-value="v => plan!.description = String(v)" :rows="2" autoresize aria-label="What it's for" />
            </FormField>
            <div v-for="section in sections" :key="section.key">
              <div class="flex items-center justify-between mb-2">
                <h4>{{ section.title }}</h4>
                <Button variant="ghost" size="sm" @click="add(section.key)"><Icon name="plus" />{{ `Add a ${section.noun}` }}</Button>
              </div>
              <p v-if="!plan[section.key].length" class="text-sm text-muted-foreground">None.</p>
              <div v-for="(item, at) in plan[section.key]" :key="at" class="plan-item">
                <div class="flex gap-2">
                  <Input v-model="item.name" class="plan-name h-8" :aria-label="`${section.noun} ${at + 1}'s name`" />
                  <Input :model-value="item.description ?? ''" class="flex-1 h-8" placeholder="What it's for" :aria-label="`${section.noun} ${at + 1}'s description`"
                    @update:model-value="v => item.description = String(v ?? '') || null" />
                  <Button variant="ghost" size="icon-sm" :aria-label="`Remove ${item.name || `${section.noun} ${at + 1}`}`" @click="plan[section.key].splice(at, 1)" class="text-destructive"><Icon name="trash" /></Button>
                </div>
                <Textarea :model-value="detailsText(item)" :rows="1" autoresize class="text-sm mt-1" :placeholder="section.details" :aria-label="`${item.name || section.noun}'s details`"
                  @update:model-value="v => setDetails(item, String(v ?? ''))" />
              </div>
            </div>
            <label class="flex items-start gap-2"><Checkbox class="mt-0.5" v-model="plan.sampleData" /><span>Start with sample data<span class="block text-sm text-muted-foreground">Realistic records to try it with, in Development only.</span></span></label>
            <div class="text-sm text-muted-foreground">Database: {{ providerNames[provider] }}, chosen before planning; every environment of the project uses it.</div>
            <label class="flex items-start gap-2"><Checkbox class="mt-0.5" v-model="build" /><span>Build it once it's made<span class="block text-sm text-muted-foreground">Makes the tables and loads the sample data, so it's ready to try.</span></span></label>
          </fieldset>
          <div v-if="phase === 'plan'" class="flex justify-end mt-4">
            <Button :disabled="!ready || running" @click="make"><Icon name="sparkles" />Make the project</Button>
          </div>
          </div>
        </Card>

        <Card v-if="phase !== 'plan'" :class="{ 'mt-4': !!plan }" class="gap-0 pb-0"><CardHeader class="border-b"><CardTitle>{{ resumed && staged ? `Making ${staged.name}` : 'Making it' }}</CardTitle><CardAction class="flex items-center gap-2">
            <Button variant="ghost" size="icon-sm"
              :aria-label="makingOpen ? 'Hide what it\'s doing' : 'Show what it\'s doing'" :aria-expanded="makingOpen" @click="makingOpen = !makingOpen"><Icon :name="makingOpen ? 'chevron-up' : 'chevron-down'" /></Button>
          </CardAction></CardHeader>
          <div class="p-6">
          <div v-show="makingOpen" ref="feed" class="ai-feed" data-testid="making-feed" aria-live="polite">
            <AiBuildSteps v-if="staged" :build="staged" :entries="stepEntries" :running="buildRunning" @act="act" />
            <AiReply v-if="!staged || making.text || making.error || making.steps.length" :entry="making" saved-note="Saved as the project's first change." />
          </div>
          <div v-if="phase === 'building' || run" class="mt-4 text-sm">
            <Spinner v-if="phase === 'building'" /> {{ phase === 'building' ? 'Building: the tables, and the sample data…' : built ? 'Built.' : 'The build didn\'t finish: open the project to see why.' }}
          </div>
          <Alert variant="destructive" v-if="error" class="mt-4"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
          <div v-if="phase === 'done' && paused && !buildRunning" class="text-sm text-muted-foreground mt-4">
            The build is paused: retry, skip or change the step that stopped, or carry on later from the project.
          </div>
          <div v-if="phase === 'done' && projectId" class="flex justify-end mt-4">
            <Button @click="open"><Icon name="arrow-right" />Open the project</Button>
          </div>
          </div>
        </Card>
      </div>
    </div>
  </StudioPage>
</template>

<style scoped>
.ai-plan-chat { max-height: 60vh; overflow: auto; }
.ai-feed { max-height: 32rem; overflow: auto; overscroll-behavior: contain; }
.ai-bubble { max-width: 85%; padding: .5rem .75rem; border-radius: calc(var(--radius) * 1.4); background: color-mix(in oklab, var(--primary) 12%, transparent); white-space: pre-wrap; width: fit-content; }
.plan-item { padding: .5rem 0; border-bottom: 1px solid var(--border); }
.plan-name { width: 12rem; }
</style>
