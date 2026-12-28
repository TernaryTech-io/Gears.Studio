<script setup lang="ts">
// A project: the section the route names (/projects/{id}/{section}), in the environment selected in
// the top bar. The sidebar and the top bar's switchers navigate between sections, projects and
// environments. Sections the back end can't serve yet show what's planned.
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Alert, AlertDescription, AlertTitle, Avatar, AvatarFallback, Badge, Button, Card, CardDescription, CardFooter, CardHeader, CardTitle, DataTable, Icon, SelectMenu, useToast, type TableColumn } from '@ternarytech-io/gears-ui'
import {
  api, errorText, projectRoles,
  type DirectoryUser, type Member, type Project, type ProjectRole,
  type AiBuildView
} from '../api'
import CodePanel from '../components/CodePanel.vue'
import DatabasePanel from '../components/DatabasePanel.vue'
import DataSourcesPanel from '../components/DataSourcesPanel.vue'
import FileStoragePanel from '../components/FileStoragePanel.vue'
import StoragesPanel from '../components/StoragesPanel.vue'
import FileExplorerPanel from '../components/FileExplorerPanel.vue'
import VaultPanel from '../components/VaultPanel.vue'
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
import ProjectSettings from '../components/ProjectSettings.vue'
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
import { renamedTab, sectionOf } from '../projectSections'
import { loadEnvironments, loadLicense, session } from '../session'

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
  if (section && current.value.id !== section && current.value !== sectionOf(undefined)) router.replace({ path: `/projects/${props.id}/${current.value.id}`, query: { tab: renamedTab(section) } })
}, { immediate: true })

const project = ref<Project | null>(null)
const members = ref<Member[]>([])
const directory = ref<DirectoryUser[]>([])
const error = ref('')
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
    members.value = await api.members(props.id)
    if (isOwner.value) directory.value = await api.directory()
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

const setRole = (member: Member, role: ProjectRole) => run(() => api.setMember(props.id, member.userId, role))
// The groups that give a member a role (AU12), said as "Builder through Ops".
const viaText = (member: Member) => (member.via ?? []).map(v => `${v.role} through ${v.name}`).join(', ')
const remove = (member: Member) => run(() => api.removeMember(props.id, member.userId))
const add = () => run(async () => {
  if (!adding.value.userId) return
  await api.setMember(props.id, adding.value.userId, adding.value.role)
  adding.value = { userId: undefined, role: 'Viewer' }
})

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
        <!-- Settings are the Owners' to save. -->
        <ModelActions v-if="!current.editor || (current.id === 'settings' && !isOwner)" :key="`actions-${id}`" :project-id="id" @built="load" />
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

      <ProjectSettings v-else :key="`settings-${id}`" :project="project" :is-owner="isOwner" :is-builder="isBuilder" @changed="load" />
    </template>
  </StudioPage>
</template>
