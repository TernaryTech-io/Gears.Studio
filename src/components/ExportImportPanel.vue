<script setup lang="ts">
// Administration › Projects & Plan › Export and import (Project-Export-Plan step 4). Export: a project's design as
// one JSON file, to download. Import: a wizard that makes a new project from such a file: the
// file, the project's name and database, a review of what it holds (and, on another provider, what
// may need changing), then it's made and saved, and last what it needs in Development: each
// credential, secret and storage's location, mail, and the User Groups its pages are limited to.
import { computed, onMounted, ref } from 'vue'

import { api, errorText, type BuildRun, type ExportNeeds, type GearsExportDocument, type ImportPlan, type Project, type Provider, type ProviderInfo, type StorageView } from '../api'
import DatabaseConnectionForm from '../components/DatabaseConnectionForm.vue'
import BuildLog from '../components/BuildLog.vue'
import CredentialModal from '../components/CredentialModal.vue'
import StorageLocationModal from '../components/StorageLocationModal.vue'
import { kindName } from '../components/sharing/sharing'
import { loadLicense, session } from '../session'
import type { StepItem } from '../steps'
import { Alert, AlertDescription, AlertTitle, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, FormField, Icon, Input, SelectMenu, Spinner } from '@ternarytech-io/gears-ui'
import EmptyState from '../components/EmptyState.vue'
import Steps from '../components/Steps.vue'

// ---- Export ----
const projects = ref<Project[]>([])
const exporting = ref<string | null>(null)
const projectItems = computed(() => projects.value.map(p => ({ label: p.name, value: p.id, description: p.description ?? undefined })))

onMounted(async () => {
  // The wizard's modals work on the environment in the top bar: an import's needs are Development's.
  session.environment = 'development'
  try {
    const [list, kinds] = await Promise.all([api.projects(), api.providers()])
    projects.value = list
    providers.value = kinds
  } catch (e) {
    error.value = errorText(e, 'The projects couldn\'t be read.')
  }
})

// ---- Import: the wizard ----
const steps: StepItem[] = [{ title: 'Export file' }, { title: 'Project' }, { title: 'Review' }, { title: 'What it needs' }]
const step = ref(0)
const error = ref('')
const busy = ref(false)
const input = ref<HTMLInputElement | null>(null)
const file = ref<{ name: string; document: GearsExportDocument } | null>(null)

async function choose(event: Event) {
  const chosen = (event.target as HTMLInputElement).files?.[0]
  if (input.value) input.value.value = ''
  if (!chosen) return
  error.value = ''
  try {
    const document = JSON.parse(await chosen.text()) as GearsExportDocument
    if (typeof document?.format !== 'string' || !document.format.startsWith('gears-export/'))
      throw new Error('It isn\'t a Gears export.')
    file.value = { name: chosen.name, document }
    form.value.name = document.name || ''
    const designed = providers.value.find(p => p.provider === document.provider)?.provider
    if (designed) form.value.provider = designed
    plan.value = null
  } catch (e) {
    error.value = e instanceof SyntaxError ? `${chosen.name} isn't JSON.` : errorText(e, 'The file couldn\'t be read.')
    file.value = null
  }
}

// The project: its name and Development's database.
const providers = ref<ProviderInfo[]>([])
const form = ref({ name: '', provider: 'PgSql' as Provider, connectionString: '' })
const providerNames: Record<Provider, string> = { PgSql: 'PostgreSQL', MsSql: 'SQL Server', MySql: 'MySQL', Sqlite: 'SQLite', MongoDb: 'MongoDB', LiteDb: 'LiteDB' }
const providerItems = computed(() => providers.value.map(p => ({ value: p.provider, label: providerNames[p.provider] + (p.provider === file.value?.document.provider ? ' (as designed)' : '') })))
const connectionReady = ref(false)
const projectReady = computed(() => !!form.value.name.trim() && connectionReady.value)

// The review: what it holds, by kind, and what may need changing.
const plan = ref<ImportPlan | null>(null)
async function review() {
  if (!file.value) return
  busy.value = true
  error.value = ''
  try {
    plan.value = await api.planNewImport(file.value.document, form.value.provider)
    step.value = 2
  } catch (e) {
    error.value = errorText(e, 'The export couldn\'t be read.')
  } finally {
    busy.value = false
  }
}
const contents = computed(() => {
  const groups = new Map<string, string[]>()
  for (const item of plan.value?.items ?? []) groups.set(item.kind, [...(groups.get(item.kind) ?? []), item.name])
  return [...groups.entries()].map(([kind, names]) => ({ kind: kindName(kind, names.length), names }))
})
const needs = computed<ExportNeeds | null>(() => plan.value?.needs ?? null)
const needCount = computed(() => !needs.value ? 0
  : needs.value.credentials.length + needs.value.secrets.length + needs.value.storages.length + (needs.value.mail ? 1 : 0) + needs.value.groups.length)

// Made: the new project, saved and built in Development, so its database exists: what it needs
// (credentials and secrets in the Vault, storages' locations, groups) is kept there.
const project = ref<string | null>(null)
const runId = ref<string | null>(null)
const buildFailed = ref(false)
async function create() {
  if (!file.value || project.value) return
  busy.value = true
  error.value = ''
  try {
    const started = await api.importProject(file.value.document, form.value.name.trim(), form.value.provider, form.value.connectionString.trim() || null, true)
    project.value = started.project
    await loadLicense()
    // The build's log follows it (BuildLog), and `built` carries on when it's done.
    if (started.run) runId.value = started.run.id
    else await made()
  } catch (e) {
    error.value = errorText(e, 'The project couldn\'t be made.')
    busy.value = false
  }
}

async function built(run: BuildRun) {
  if (run.status === 'Succeeded') return made()
  busy.value = false
  buildFailed.value = true
  error.value = `${form.value.name.trim()} was made, but building Development failed. Its log is below: open the project, fix it, and Build from Models.`
}

async function made() {
  busy.value = false
  step.value = 3
  await loadDone()
}

// ---- What it needs, in the new project's Development ----
const done = ref(new Set<string>())
const storages = ref<StorageView[]>([])
async function loadDone() {
  if (!project.value) return
  try {
    const [vault, list, groups] = await Promise.all([api.vault(project.value, 'development'), api.storages(project.value, 'development'), api.groups(project.value, 'development')])
    storages.value = list.storages
    for (const secret of vault.secrets.filter(s => s.hasValue))
      done.value.add(`${secret.shape ? 'credential' : 'secret'}:${secret.name}`)
    for (const s of list.storages) if (s.locationSet) done.value.add(`storage:${s.storage.name}`)
    // A name is there once a Gears group of the name, or a map, stands for it (AU12).
    for (const g of groups) if (g.mapped || g.groups.length) done.value.add(`group:${g.name.toLowerCase()}`)
  } catch {
    // What's set shows as it's set, here.
  }
}
const credentialOpen = ref(false)
const credential = ref<{ name: string; shape?: string | null } | null>(null)
function setCredential(c: { name: string; shape: string | null }) {
  credential.value = { name: c.name, shape: c.shape }
  credentialOpen.value = true
}
const secretValues = ref<Record<string, string>>({})
async function setSecret(name: string) {
  if (!project.value || !secretValues.value[name]) return
  try {
    await api.setSecret(project.value, 'development', name, null, secretValues.value[name])
    done.value.add(`secret:${name}`)
    secretValues.value[name] = ''
  } catch (e) {
    error.value = errorText(e, `${name} couldn't be saved.`)
  }
}
const locationOpen = ref(false)
const locating = ref<StorageView | null>(null)
function setLocation(name: string) {
  locating.value = storages.value.find(s => s.storage.name.toLowerCase() === name.toLowerCase()) ?? null
  locationOpen.value = !!locating.value
}
// Groups are the server's (AU12): an admin makes the missing ones, empty; people go in them in Administration › Authentication › Groups.
async function makeGroups() {
  if (!project.value || !needs.value) return
  try {
    for (const group of needs.value.groups.filter(g => !done.value.has(`group:${g.toLowerCase()}`))) {
      await api.addServerGroup(group, null)
      done.value.add(`group:${group.toLowerCase()}`)
    }
  } catch (e) {
    error.value = errorText(e, 'The groups couldn\'t be made.')
  }
}

function restart() {
  step.value = 0
  file.value = null
  plan.value = null
  project.value = null
  runId.value = null
  buildFailed.value = false
  done.value = new Set()
  error.value = ''
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <Card><CardHeader><CardTitle>Export a project</CardTitle><CardDescription>Its design as one file: to keep, to share, or to start a new project from.</CardDescription></CardHeader><CardContent class="flex flex-col gap-4">
      <p class="text-muted-foreground text-sm">
        Its model, pages, modules, automations, storages and settings, its logo and page files, and its shared saved queries, as of Development.
        Records, files and secrets don't go: the file names the credentials, secrets and locations it needs, for whoever imports it.
      </p>
      <div class="flex gap-2 items-end">
        <FormField label="Project" class="flex-1">
          <SelectMenu v-model="exporting" :items="projectItems" placeholder="Choose a project" aria-label="Project to export" />
        </FormField>
        <Button as="a" :disabled="!exporting" :href="exporting ? api.exportUrl(exporting) : undefined"><Icon name="download" />Download</Button>
      </div>
    </CardContent></Card>

    <Card><CardHeader><CardTitle>Import a project</CardTitle><CardDescription>A new project, made from an export.</CardDescription></CardHeader><CardContent>
      <Steps v-model="step" :items="steps" />
    </CardContent></Card>

    <Card><CardContent class="flex flex-col gap-4">
      <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>

      <!-- The file. -->
      <template v-if="step === 0">
        <p class="text-muted-foreground text-sm">Choose a Gears export (a <code>.gears.json</code> file). A new project is made from it.</p>
        <input ref="input" type="file" accept=".json,application/json" class="hidden" @change="choose" />
        <div class="flex items-center gap-2">
          <Button variant="outline" @click="input?.click()"><Icon name="file-upload" />{{ file ? 'Choose another' : 'Choose a file' }}</Button>
          <span v-if="file" class="text-sm"><strong>{{ file.document.name }}</strong> · {{ file.name }}</span>
        </div>
        <dl v-if="file" class="grid grid-cols-12 text-sm gap-4">
          <dt class="col-span-4 text-muted-foreground font-normal">It holds</dt><dd class="col-span-8">{{ file.document.kind === 'Piece' ? 'Part of a project' : 'A whole project' }}</dd>
          <dt class="col-span-4 text-muted-foreground font-normal">Designed on</dt><dd class="col-span-8">{{ file.document.provider ? providerNames[file.document.provider as Provider] ?? file.document.provider : 'Not said' }}</dd>
          <dt class="col-span-4 text-muted-foreground font-normal">Exported</dt><dd class="col-span-8">{{ new Date(file.document.exportedAt).toLocaleString() }}<template v-if="file.document.gearsVersion"> · Gears {{ file.document.gearsVersion }}</template></dd>
        </dl>
        <div class="flex justify-end">
          <Button :disabled="!file" @click="step = 1">Next<Icon name="arrow-right" /></Button>
        </div>
      </template>

      <!-- The project. -->
      <template v-else-if="step === 1">
        <FormField label="Name" required v-slot="{ attrs }">
          <Input v-bind="attrs" v-model="form.name" :maxlength="100" aria-label="The new project's name" />
        </FormField>
        <FormField label="Database" description="Development's database. Another provider than it was designed on works too: its models are built for it.">
          <SelectMenu v-model="form.provider" :items="providerItems" aria-label="Database provider" />
        </FormField>
        <DatabaseConnectionForm v-model="form.connectionString" v-model:valid="connectionReady" :provider="form.provider" :database="form.name"
          label="Development connection" description="The first save makes the database there." />
        <div class="flex justify-between">
          <Button variant="ghost" @click="step = 0"><Icon name="arrow-left" />Back</Button>
          <Button :disabled="!projectReady" @click="review"><Spinner v-if="busy" />Review<Icon name="arrow-right" /></Button>
        </div>
      </template>

      <!-- The review. -->
      <template v-else-if="step === 2 && plan">
        <Alert variant="warning" v-for="w in plan.warnings" :key="w"><Icon name="alert-triangle" /><AlertTitle>{{ w }}</AlertTitle></Alert>
        <h4 class="text-base font-medium">What it holds</h4>
        <dl class="grid grid-cols-12 text-sm gap-4">
          <template v-for="c in contents" :key="c.kind">
            <dt class="col-span-4 text-muted-foreground font-normal">{{ c.kind }}</dt><dd class="col-span-8">{{ c.names.join(', ') }}</dd>
          </template>
        </dl>
        <h4 class="text-base font-medium">What it needs</h4>
        <p class="text-sm text-muted-foreground">{{ needCount ? `${needCount} thing${needCount === 1 ? '' : 's'} to set in Development once it's made: the next step asks for each.` : 'Nothing: it signs in to nothing and keeps no files elsewhere.' }}</p>
        <p v-if="needs?.nodePackages.length" class="text-sm text-muted-foreground">
          Node packages: {{ needs.nodePackages.map(p => `${p.id} ${p.version}`).join(', ') }}, fetched from the package feeds as it's made.
        </p>
        <p class="text-sm text-muted-foreground">Making it saves its design and builds Development, which creates its database, so what it needs can be set
          right after. Building takes a minute or two.</p>
        <BuildLog v-if="project && runId" :key="runId" :project-id="project" :run-id="runId" @finished="built" />
        <div v-if="buildFailed" class="flex justify-between">
          <Button variant="ghost" @click="restart"><Icon name="plus" />Import another</Button>
          <Button as-child><RouterLink :to="`/projects/${project}`"><Icon name="arrow-right" />Open the project</RouterLink></Button>
        </div>
        <div v-else class="flex justify-between">
          <Button variant="ghost" :disabled="busy" @click="step = 1"><Icon name="arrow-left" />Back</Button>
          <Button
            :disabled="!!project" @click="create"><Spinner v-if="busy" /><Icon v-else name="package-import" />{{ busy && project ? `Building ${form.name.trim()}…` : `Make ${form.name.trim()}` }}</Button>
        </div>
      </template>

      <!-- What it needs. -->
      <template v-else-if="step === 3 && project && needs">
        <Alert variant="success"><Icon name="circle-check" /><AlertTitle>{{ `${form.name.trim()} is made and built in Development.` }}</AlertTitle><AlertDescription>Set what it needs here, or later in the project.</AlertDescription></Alert>
        <EmptyState v-if="!needCount" icon="check" title="It needs nothing else." />
        <div v-else class="flex flex-col gap-4">
          <section v-if="needs.credentials.length">
            <h4 class="text-base font-medium">Credentials</h4>
            <div v-for="c in needs.credentials" :key="c.name" class="flex items-center gap-2 py-1 border-b">
              <Icon :name="done.has(`credential:${c.name}`) ? 'circle-check' : 'key'" :class="done.has(`credential:${c.name}`) ? 'text-success' : 'text-muted-foreground'" />
              <div class="flex-1"><div class="font-medium">{{ c.name }}</div><div class="text-sm text-muted-foreground">{{ c.usedBy.join(', ') }}</div></div>
              <Button variant="outline" size="sm" @click="setCredential(c)">{{ done.has(`credential:${c.name}`) ? 'Change' : 'Set' }}</Button>
            </div>
          </section>
          <section v-if="needs.secrets.length">
            <h4 class="text-base font-medium">Secrets</h4>
            <div v-for="s in needs.secrets" :key="s.name" class="flex items-center gap-2 py-1 border-b">
              <Icon :name="done.has(`secret:${s.name}`) ? 'circle-check' : 'lock'" :class="done.has(`secret:${s.name}`) ? 'text-success' : 'text-muted-foreground'" />
              <div class="flex-1"><div class="font-medium">{{ s.name }}</div><div class="text-sm text-muted-foreground">{{ s.usedBy.join(', ') }}</div></div>
              <Input v-model="secretValues[s.name]" type="password" placeholder="Its value" :aria-label="`${s.name}'s value`" class="secret-input h-8" />
              <Button variant="outline" size="sm" :disabled="!secretValues[s.name]" @click="setSecret(s.name)">Save</Button>
            </div>
          </section>
          <section v-if="needs.storages.length">
            <h4 class="text-base font-medium">Storages' locations</h4>
            <div v-for="s in needs.storages" :key="s.name" class="flex items-center gap-2 py-1 border-b">
              <Icon :name="done.has(`storage:${s.name}`) ? 'circle-check' : 'database'" :class="done.has(`storage:${s.name}`) ? 'text-success' : 'text-muted-foreground'" />
              <div class="flex-1"><div class="font-medium">{{ s.name }}</div><div class="text-sm text-muted-foreground">{{ s.kind }}<template v-if="s.settings.length"> · {{ s.settings.join(', ') }}</template></div></div>
              <Button variant="outline" size="sm" @click="setLocation(s.name)">{{ done.has(`storage:${s.name}`) ? 'Change' : 'Set' }}</Button>
            </div>
          </section>
          <section v-if="needs.groups.length">
            <h4 class="text-base font-medium">Groups</h4>
            <div class="flex items-center gap-2">
              <span class="flex-1 text-sm">
                It names the groups {{ needs.groups.join(', ') }}. Each is the Gears group of the same name, unless an environment maps it
                (Members). {{ session.user?.isAdmin ? 'Make the missing ones here, then put people in them in Administration › Authentication › Groups.' : 'An admin makes the missing ones in Administration › Authentication › Groups.' }}
              </span>
              <Button v-if="session.user?.isAdmin" variant="outline" size="sm" :disabled="needs.groups.every(g => done.has(`group:${g.toLowerCase()}`))" @click="makeGroups">Make them</Button>
            </div>
          </section>
          <section v-if="needs.mail">
            <h4 class="text-base font-medium">Mail</h4>
            <div class="flex items-center gap-2">
              <span class="flex-1 text-sm">A workflow sends email: set Development's mail server.</span>
              <Button as-child variant="outline" size="sm"><RouterLink :to="`/projects/${project}/mail`">Open Mail</RouterLink></Button>
            </div>
          </section>
        </div>
        <div class="flex justify-between">
          <Button variant="ghost" @click="restart"><Icon name="plus" />Import another</Button>
          <Button as-child><RouterLink :to="`/projects/${project}`"><Icon name="arrow-right" />Open the project</RouterLink></Button>
        </div>
      </template>
    </CardContent></Card>

    <CredentialModal v-if="project" v-model:open="credentialOpen" :project-id="project" :name="null" :suggested="credential"
      @saved="name => done.add(`credential:${credential?.name ?? name}`)" />
    <StorageLocationModal v-if="project" v-model:open="locationOpen" :project-id="project" :storage="locating"
      @saved="() => locating && done.add(`storage:${locating.storage.name}`)" />
  </div>
</template>

<style scoped>
.secret-input { max-width: 12rem; }
</style>
