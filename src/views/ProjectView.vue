<script setup lang="ts">
// A project: the section the route names (/projects/{id}/{section}), in the environment selected in
// the top bar. The sidebar and the top bar's switchers navigate between sections, projects and
// environments. Sections the back end can't serve yet show what's planned.
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Alert, AlertDescription, AlertTitle, Avatar, AvatarFallback, Badge, Button, Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle, DataTable, FormField, Icon, Input, InputTags, SelectMenu, Separator, Switch, useToast, type TableColumn } from '@ternarytech-io/gears-ui'
import {
  api, errorText, projectRoles,
  type DirectoryUser, type Member, type Project, type ProjectRole, type ProjectWorkerInfo,
  type AiBuildView
} from '../api'
import CodePanel from '../components/CodePanel.vue'
import DatabasePanel from '../components/DatabasePanel.vue'
import DataSourcesPanel from '../components/DataSourcesPanel.vue'
import FileStoragePanel from '../components/FileStoragePanel.vue'
import StoragesPanel from '../components/StoragesPanel.vue'
import FileExplorerPanel from '../components/FileExplorerPanel.vue'
import VaultPanel from '../components/VaultPanel.vue'
import ConnectorsPanel from '../components/ConnectorsPanel.vue'
import MailPanel from '../components/MailPanel.vue'
import SchedulesPanel from '../components/SchedulesPanel.vue'
import EnvironmentsPanel from '../components/EnvironmentsPanel.vue'
import GroupsPanel from '../components/GroupsPanel.vue'
import GroupRolesPanel from '../components/GroupRolesPanel.vue'
import AppGrantsPanel from '../components/AppGrantsPanel.vue'
import HistoryPanel from '../components/HistoryPanel.vue'
import ModelActions from '../components/ModelActions.vue'
import ModelDesigner from '../components/ModelDesigner.vue'
import ModelSaveDialogs from '../components/ModelSaveDialogs.vue'
import ProjectDashboard from '../components/dashboard/ProjectDashboard.vue'
import NavigationBuilder from '../components/NavigationBuilder.vue'
import PageBuilder from '../components/PageBuilder.vue'
import PipelinesPanel from '../components/PipelinesPanel.vue'
import PlannedSection from '../components/PlannedSection.vue'
import ApiEndpointsPanel from '../components/ApiEndpointsPanel.vue'
import ConvertersPanel from '../components/ConvertersPanel.vue'
import FileCategoriesPanel from '../components/FileCategoriesPanel.vue'
import ApiKeysPanel from '../components/ApiKeysPanel.vue'
import ApiDocsPanel from '../components/ApiDocsPanel.vue'
import AppDocsPanel from '../components/AppDocsPanel.vue'
import QueryPanel from '../components/QueryPanel.vue'
import StudioPage from '../components/StudioPage.vue'
import ThemeDesigner from '../components/ThemeDesigner.vue'
import { initials } from '../format'
import { sectionOf } from '../projectSections'
import { loadEnvironments, loadLicense, session, setHasApplication } from '../session'
import AiNotesCard from '../components/ai/AiNotesCard.vue'
import SharingCard from '../components/SharingCard.vue'
import { useAiStatus } from '../components/ai/aiStatus'
import NumberInput from '../components/NumberInput.vue'

// What the AI remembers about the project (AI-Studio-Plan step 7), for its Builders while AI is on.
const aiStatus = useAiStatus()

const props = defineProps<{ id: string; section?: string }>()
const route = useRoute()
const router = useRouter()
const toast = useToast()

const current = computed(() => sectionOf(props.section))
// External Data Sources' wizard (?new=1) is a page of its own, laid out as New project is, not a work section.
const wizard = computed(() => current.value.id === 'sources' && route.query.new !== undefined)
const workspace = computed(() => !!current.value.workspace && !wizard.value)
// An earlier section id (such as views) moves to the current one, so the menu shows it.
watch(() => props.section, section => {
  if (section && current.value.id !== section && current.value !== sectionOf(undefined)) router.replace(`/projects/${props.id}/${current.value.id}`)
}, { immediate: true })

const project = ref<Project | null>(null)
const members = ref<Member[]>([])
const directory = ref<DirectoryUser[]>([])
const error = ref('')
const edit = ref({ name: '', description: '' })
const adding = ref({ userId: undefined as string | undefined, role: 'Viewer' as ProjectRole })

const isOwner = computed(() => project.value?.role === 'Owner')
const isBuilder = computed(() => ['Owner', 'Builder', 'Developer'].includes(project.value?.role ?? ''))
const isEditor = computed(() => isBuilder.value || project.value?.role === 'Editor')
// "Launch" opens the selected environment's Application in a new tab (for now, the Studio's preview
// of it).
const launchHref = computed(() => router.resolve({ name: 'app', params: { id: props.id, environment: session.environment.toLowerCase() } }).href)
const candidates = computed(() => directory.value
  .filter(u => !members.value.some(m => m.userId === u.id))
  .map(u => ({ label: u.name, description: u.email, value: u.id })))
const seatNote: Record<ProjectRole, string> = {
  Viewer: 'no seat', Editor: 'editor seat', Builder: 'builder seat', Developer: 'builder seat', Owner: 'builder seat'
}
const roleItems = projectRoles.map(role => ({ label: `${role} (${seatNote[role]})`, value: role }))

const memberColumns = computed<TableColumn<Member>[]>(() => [
  { key: 'name', label: 'Name' },
  { key: 'email', label: 'Email' },
  { key: 'role', label: 'Role' },
  ...(isOwner.value ? [{ key: 'actions', label: '', align: 'end' as const }] : [])
])

const stoppedBuild = ref<AiBuildView | null>(null)
const stoppedAt = computed(() => stoppedBuild.value?.steps.find(s => s.state !== 'Done' && s.state !== 'Skipped')?.title ?? null)
const stoppedTitle = computed(() => (stoppedAt.value ? `The AI's build of this project stopped at: ${stoppedAt.value}.` : "The AI's build of this project isn't finished."))
async function load() {
  try {
    project.value = await api.project(props.id)
    session.project = project.value
    await loadEnvironments(props.id)
    edit.value = { name: project.value.name, description: project.value.description ?? '' }
    members.value = await api.members(props.id)
    if (isOwner.value) directory.value = await api.directory()
    const settings = await api.appBuilder(props.id).catch(() => null)
    frameDomains.value = settings?.frameDomains ?? null
    makeForms.value = settings?.makeForms ?? false
    scripts.value = settings?.scripts ?? true
    scriptSeconds.value = settings?.scriptSeconds ?? 5
    domainsDraft.value = [...(settings?.frameDomains ?? [])]
    projectWorker.value = await api.projectWorker(props.id).catch(() => null)
    // A staged build the AI didn't finish (AI-Build-Quality-Plan step 6): said, to carry on.
    stoppedBuild.value = isBuilder.value ? await api.aiLatestBuild(props.id).then(b => (b && Array.isArray(b.steps) && b.state !== 'Done' ? b : null)).catch(() => null) : null
  } catch (e) {
    error.value = errorText(e, 'The project could not be loaded.')
  }
}
// Opening another project reuses this page.
watch(() => props.id, load, { immediate: true })
onBeforeUnmount(() => { session.project = null })

async function run(action: () => Promise<unknown>, success?: string) {
  error.value = ''
  try {
    await action()
    if (success) toast.add({ title: success, color: 'success', icon: 'check' })
    await load()
    await loadLicense()
  } catch (e) {
    error.value = errorText(e, 'That didn’t work.')
  }
}

const save = () => run(() => api.updateProject(props.id, edit.value), 'Saved.')

// The Worker in the repository (null until known): what it builds with.
const projectWorker = ref<ProjectWorkerInfo | null>(null)

// Whether pages' scripts run, and how long one may (Owners).
const scripts = ref(true)
const scriptSeconds = ref(5)
const setScripts = (on: boolean, seconds = scriptSeconds.value) => run(() => api.setScripts(props.id, on, seconds),
  on ? `Scripts run, for ${seconds} seconds at most.` : 'Scripts are off: Run script handlers don\'t run, and pages with them can\'t be saved.')

// Whether Gears makes a form and a details module for each model (Owners).
const makeForms = ref(false)
const setMakeForms = (on: boolean) => run(() => api.setMakeForms(props.id, on),
  on ? 'Forms are made for models (the existing ones have theirs now).' : 'Forms are no longer made for new models.')

// The sites a page's iframes may show (null: any); Owners set them, and pages are checked on save.
const frameDomains = ref<string[] | null>(null)
const domainsDraft = ref<string[]>([])
const domainsChanged = computed(() => JSON.stringify([...domainsDraft.value].sort()) !== JSON.stringify([...(frameDomains.value ?? [])].sort()))
const limitFrames = (on: boolean) => run(() => api.setFrameDomains(props.id, on ? domainsDraft.value : null),
  on ? 'Iframes now show only the allowed sites.' : 'Iframes can show any site.')
const saveDomains = () => run(() => api.setFrameDomains(props.id, domainsDraft.value), 'Saved the allowed sites.')
const setRole = (member: Member, role: ProjectRole) => run(() => api.setMember(props.id, member.userId, role))
// The groups that give a member a role (AU12), said as "Builder through Ops".
const viaText = (member: Member) => (member.via ?? []).map(v => `${v.role} through ${v.name}`).join(', ')
const remove = (member: Member) => run(() => api.removeMember(props.id, member.userId))
const add = () => run(async () => {
  if (!adding.value.userId) return
  await api.setMember(props.id, adding.value.userId, adding.value.role)
  adding.value = { userId: undefined, role: 'Viewer' }
})

async function destroy() {
  if (!project.value || !confirm(`Delete ${project.value.name}? Its repository is archived on the server; this can't be undone here.`)) return
  await run(() => api.deleteProject(props.id))
  if (!error.value) router.push({ name: 'projects' })
}
</script>

<template>
  <!-- The dashboard brings its own heading: the environment's name. -->
  <StudioPage :flush="workspace" :centered="!!current.centered || wizard" :icon="wizard ? current.icon : undefined" :title="workspace || current.id === 'overview' ? undefined : current.label"
    :description="workspace || current.id === 'overview' ? undefined : current.description">
    <template #actions>
      <Button v-if="session.hasApplication" variant="outline" as="a" :href="launchHref" target="_blank"><Icon name="external-link" /><span class="max-sm:sr-only">Launch</span></Button>
    </template>
    <!-- On every page, for those who can save. The sections with their own editor put their actions here
         (SectionActions: their status, save and build); the others have the model draft's. -->
    <template v-if="!project || isBuilder" #footer>
      <div id="project-actions" class="flex min-w-0 items-center justify-end gap-2 empty:hidden" />
      <template v-if="project">
        <ModelActions v-if="!current.editor" :key="`actions-${id}`" :project-id="id" @built="load" />
        <ModelSaveDialogs :key="`save-${id}`" :project-id="id" />
      </template>
    </template>

    <Alert variant="destructive" v-if="error" class="shrink-0"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
    <Alert variant="info" v-if="stoppedBuild" class="shrink-0" data-testid="stopped-build"><Icon name="sparkles" /><AlertTitle>{{ stoppedTitle }}</AlertTitle><AlertDescription>Retry, skip or change that step, and it carries on.
      <Button as-child size="sm" type="button" class="mt-2"><RouterLink :to="{ name: 'ai-scaffold', query: { project: id } }"><Icon name="player-play" />Carry on</RouterLink></Button>
    </AlertDescription></Alert>

    <template v-if="project">
      <ProjectDashboard v-if="current.id === 'overview'" :key="`overview-${id}`" :project-id="id" :can-build="isBuilder" />
      <ModelDesigner v-else-if="current.id === 'model'" :key="`model-${id}`" :project-id="id" @saved="load" />

      <ModelDesigner v-else-if="current.id === 'datasets'" :key="`datasets-${id}`" mode="datasets" :project-id="id" @saved="load" />

      <QueryPanel v-else-if="current.id === 'data'" :key="`data-${id}`" :project-id="id" />

      <PageBuilder v-else-if="current.id === 'pages'" :key="`pages-${id}`" :project="project" />

      <PageBuilder v-else-if="current.id === 'modules'" :key="`modules-${id}`" :project="project" kind="module" />

      <NavigationBuilder v-else-if="current.id === 'navigation'" :key="`navigation-${id}`" :project="project" />

      <ThemeDesigner v-else-if="current.id === 'theme'" :key="`theme-${id}`" :project="project" />

      <DataSourcesPanel v-else-if="current.id === 'sources'" :key="`sources-${id}`" :project-id="id" :can-edit="isBuilder" />

      <StoragesPanel v-else-if="current.id === 'storages'" :key="`storages-${id}`" :project-id="id" :can-edit="isBuilder" />

      <FileStoragePanel v-else-if="current.id === 'storage'" :key="`storage-${id}`" :project-id="id" />

      <FileExplorerPanel v-else-if="current.id === 'files'" :key="`files-${id}`" :project-id="id" :can-edit="isEditor" :can-purge="isBuilder" />

      <VaultPanel v-else-if="current.id === 'vault'" :key="`vault-${id}`" :project-id="id" :can-edit="isBuilder" />
      <ConnectorsPanel v-else-if="current.id === 'connectors'" :key="`connectors-${id}`" :project-id="id" :can-edit="isBuilder" />
      <MailPanel v-else-if="current.id === 'mail'" :key="`mail-${id}`" :project-id="id" :can-edit="isBuilder" />
      <SchedulesPanel v-else-if="current.id === 'schedules'" :key="`schedules-${id}`" :project-id="id" :can-edit="isBuilder" />

      <ConvertersPanel v-else-if="current.id === 'converters'" :key="`converters-${id}`" :project-id="id" :can-edit="isBuilder" />
      <FileCategoriesPanel v-else-if="current.id === 'file-categories'" :key="`file-categories-${id}`" :project-id="id" :can-edit="isBuilder" :is-owner="isOwner" />

      <ApiEndpointsPanel v-else-if="current.id === 'api-endpoints'" :key="`api-${id}`" :project-id="id" :can-edit="isBuilder" />

      <ApiKeysPanel v-else-if="current.id === 'api-keys'" :key="`api-keys-${id}`" :project-id="id" :can-build="isBuilder" :is-owner="isOwner" />

      <ApiDocsPanel v-else-if="current.id === 'api-docs'" :key="`api-docs-${id}`" :project-id="id" />

      <AppDocsPanel v-else-if="current.id === 'app-docs'" :key="`app-docs-${id}`" />

      <PipelinesPanel v-else-if="current.id === 'pipelines'" :key="`pipelines-${id}`" :project-id="id" :can-edit="isBuilder" />
      <PipelinesPanel v-else-if="current.id === 'workflows'" :key="`workflows-${id}`" kind="workflow" :project-id="id" :can-edit="isBuilder" />

      <PlannedSection v-else-if="current.planned" :section="current" />

      <CodePanel v-else-if="current.id === 'code'" :key="`code-${id}`" :project-id="id" />

      <EnvironmentsPanel v-else-if="current.id === 'environments'" :key="`env-${id}`" :project="project" @changed="load" />

      <DatabasePanel v-else-if="current.id === 'database'" :key="`database-${id}`" :project="project" />

      <HistoryPanel v-else-if="current.id === 'history'" :key="`history-${id}`" :project-id="id" @changed="load" />

      <div v-else-if="current.id === 'members'" class="flex flex-col gap-4">
      <Card class="gap-0 pb-0"><CardHeader class="border-b"><CardTitle>Members</CardTitle><CardDescription>Viewers are free. Editors take an editor seat; Builders, Developers and Owners take a builder seat.</CardDescription></CardHeader>
        <DataTable :rows="members" :columns="memberColumns" row-key="userId" flush>
          <template #name-cell="{ row }">
            <div class="flex items-center gap-2">
              <Avatar size="sm"><AvatarFallback>{{ initials(row.name) }}</AvatarFallback></Avatar>
              <span class="font-medium">{{ row.name }}</span>
            </div>
          </template>
          <template #email-cell="{ row }"><span class="text-muted-foreground">{{ row.email }}</span></template>
          <template #role-cell="{ row }">
            <SelectMenu v-if="isOwner" :model-value="row.direct ?? undefined" :items="roleItems" style="width: 14rem" placeholder="None by hand"
              :aria-label="`Role of ${row.name}`" @update:model-value="v => v && setRole(row, v as ProjectRole)" size="sm" />
            <Badge variant="secondary" v-else>{{ row.role }}</Badge>
            <div v-if="row.via?.length" class="text-sm text-muted-foreground mt-1">{{ viaText(row) }}</div>
          </template>
          <template #actions-cell="{ row }">
            <Button v-if="row.direct" variant="ghost" size="sm" type="button"
              :title="row.via?.length ? 'Takes away the role given by hand; their groups still give theirs.' : undefined" @click="remove(row)" class="text-destructive"><Icon name="user-minus" />Remove</Button>
          </template>
        </DataTable>
        
      <CardFooter class="border-t pb-6" v-if="isOwner">
          <form class="flex flex-wrap items-center gap-2" @submit.prevent="add">
            <div class="flex-1" style="min-width: 16rem">
              <SelectMenu searchable v-model="adding.userId" :items="candidates" placeholder="Add a user…" search-placeholder="Search users…" aria-label="User to add" />
            </div>
            <SelectMenu v-model="adding.role" :items="roleItems" style="width: 14rem" aria-label="Role" />
            <Button type="submit" :disabled="!adding.userId"><Icon name="user-plus" />Add</Button>
          </form>
        </CardFooter></Card>
      <GroupRolesPanel :project-id="id" :is-owner="isOwner" :role-items="roleItems" @changed="load" />
      <AppGrantsPanel :project-id="id" :is-owner="isOwner" />
      <GroupsPanel :project-id="id" :members="members" :is-owner="isOwner" />
      </div>

      <template v-else>
        <Card><CardHeader><CardTitle>About</CardTitle></CardHeader><CardContent>
          <div class="grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-4">
            <div class="grid min-w-0 content-start gap-1">
              <div class="text-sm text-muted-foreground">Description</div>
              <div class="flex min-w-0 items-center gap-1.5 text-sm">{{ project.description || 'No description.' }}</div>
            </div>
            <div class="grid min-w-0 content-start gap-1">
              <div class="text-sm text-muted-foreground">Root namespace</div>
              <div class="flex min-w-0 items-center gap-1.5 text-sm font-mono">{{ project.rootNamespace }}</div>
            </div>
            <div class="grid min-w-0 content-start gap-1">
              <div class="text-sm text-muted-foreground">Database</div>
              <div class="flex min-w-0 items-center gap-1.5 text-sm">{{ project.provider }}</div>
            </div>
            <div class="grid min-w-0 content-start gap-1">
              <div class="text-sm text-muted-foreground">Your role</div>
              <div class="flex min-w-0 items-center gap-1.5 text-sm"><Badge variant="secondary">{{ project.role }}</Badge></div>
            </div>
          </div>
        </CardContent></Card>

        <AiNotesCard v-if="aiStatus?.available && isBuilder" :project-id="id" />

        <Card><CardHeader><CardTitle>Options</CardTitle></CardHeader><CardContent>
          <label
            class="flex items-start gap-2"><Switch class="mt-0.5" :model-value="session.hasApplication" :disabled="!isOwner" @update:model-value="v => run(() => setHasApplication(v), v ? 'The Application is on.' : 'The Application is off.')" /><span>Has Application<span class="block text-sm text-muted-foreground">The project has a front-end Application. When it's off, the App Builder is hidden. Saved with the project's files, so it's promoted like them.</span></span></label>
          <Separator class="my-4" />
          <label
            class="flex items-start gap-2"><Switch class="mt-0.5" :model-value="scripts" :disabled="!isOwner" @update:model-value="v => setScripts(!!v)" /><span>Scripts<span class="block text-sm text-muted-foreground">Run script handlers: JavaScript in a sandbox with no access to the app, its session or the network, stopped at a time limit.</span></span></label>
          <div v-if="scripts" class="flex items-center gap-2 mt-2">
            <span class="text-sm text-muted-foreground">Time limit</span>
            <NumberInput :model-value="scriptSeconds" :min="1" :max="30" :disabled="!isOwner" style="width: 8rem" aria-label="Time limit in seconds"
              @update:model-value="v => v != null && v !== scriptSeconds && setScripts(true, Math.max(1, Math.min(30, Math.round(v))))" />
            <span class="text-sm text-muted-foreground">seconds (1 to 30)</span>
          </div>
          <Separator class="my-4" />
          <label
            class="flex items-start gap-2"><Switch class="mt-0.5" :model-value="makeForms" :disabled="!isOwner" @update:model-value="setMakeForms" /><span>Make forms for models<span class="block text-sm text-muted-foreground">Gears makes a form (create and edit) and a details module for each model, in the Module Builder's Made from models. They follow the model until they're edited. Turning it on makes them for the models there are.</span></span></label>
          <Separator class="my-4" />
          <label
            class="flex items-start gap-2"><Switch class="mt-0.5" :model-value="frameDomains !== null" :disabled="!isOwner" @update:model-value="limitFrames" /><span>Allowed sites for iframes<span class="block text-sm text-muted-foreground">When it's on, a page's iframes can only show these sites (and the sites under them) or paths on the app; pages are checked when they're saved. Saved with the project's files.</span></span></label>
          <div v-if="frameDomains !== null" class="flex gap-2 items-start mt-2">
            <InputTags v-model="domainsDraft" placeholder="example.com" :disabled="!isOwner" class="flex-1" aria-label="Allowed sites" />
            <Button v-if="isOwner" type="button" :disabled="!domainsChanged" @click="saveDomains">Save</Button>
          </div>
          <Separator class="my-4" />
          <div>
            <div class="font-medium">Worker</div>
            <div class="text-sm text-muted-foreground">
              The host that runs the project's pipelines (bulk work such as conversions and migrations), beside each environment's app.
              It's in the project's code<template v-if="projectWorker?.hasWorker"> at <code>{{ projectWorker.folder }}</code></template>, and Gears keeps its files current.
              Start it, and set how its workers run, on the Environment page. Your own node types are node projects in <code>nodes/</code>
              (<code>gears nodes new</code> in a clone, then <code>gears push</code>).
            </div>
            <div v-if="projectWorker?.nodeProjects.length || projectWorker?.packages.length" class="text-sm mt-2 flex flex-col gap-1">
              <div v-for="p in projectWorker.nodeProjects" :key="p" class="flex items-center gap-2">
                <Icon name="folder-code" class="text-muted-foreground size-4" /><code>{{ p }}</code>
              </div>
              <div v-for="p in projectWorker.packages" :key="p" class="flex items-center gap-2">
                <Icon name="package" class="text-muted-foreground size-4" /><span>{{ p }}</span><span class="text-muted-foreground">· a package in <code>.gears/nodes</code></span>
              </div>
            </div>
            <div v-else-if="projectWorker?.hasWorker" class="text-sm text-muted-foreground mt-2">No node projects yet: the Worker has Gears' own node types.</div>
          </div>
          <Separator class="my-4" />
          <div class="flex items-start justify-between gap-4">
            <div>
              <div class="font-medium">API keys <Badge variant="secondary" class="ms-1">Coming soon</Badge></div>
              <div class="text-sm text-muted-foreground">Keys for services that call the project's API, with Read, Write and Delete access per model.</div>
            </div>
            <Button variant="outline" type="button" disabled><Icon name="key" />New API key</Button>
          </div>
        </CardContent></Card>

        <SharingCard :project-id="id" :is-builder="isBuilder" />

        <Card v-if="isOwner"><CardHeader><CardTitle>Project</CardTitle></CardHeader><CardContent>
          <form class="flex flex-col gap-4" @submit.prevent="save">
            <FormField label="Name" required v-slot="{ attrs }"><Input v-bind="attrs" v-model="edit.name" required /></FormField>
            <FormField label="Description" v-slot="{ attrs }"><Input v-bind="attrs" v-model="edit.description" /></FormField>
            <div class="flex justify-between">
              <Button type="submit">Save</Button>
              <Button variant="outline" type="button" @click="destroy" class="text-destructive"><Icon name="trash" />Delete project</Button>
            </div>
          </form>
        </CardContent></Card>
      </template>
    </template>
  </StudioPage>
</template>
