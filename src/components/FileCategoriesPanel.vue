<script setup lang="ts">
// Schema › File Categories (File-Storage-Plan S6b step 2): every file type is in exactly one
// category, and access to files is given by category (later steps). The project's own categories
// are named and described here and saved to .gears/file-categories.json at the head of Development,
// promoted with the project's files. Which file types each holds is the Model Builder's: a file
// type model chooses its category there. A category that still holds file types can't be removed.
// The reserved categories hold the system's own types (Unclassified, and the data sources' files),
// and can't be changed. Below them, each category's grants in the top bar's environment (S6b step
// 3), kept in its Project Database: Owners give them in FileGrantsDialog. The categories and the
// reserved ones share a tab, and access has its own; ?tab=access opens it.
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Alert, AlertAction, AlertDescription, AlertTitle, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, FormField, Icon, Input, useToast } from '@ternarytech-io/gears-ui'
import { api, ApiError, errorText, type CategoryGrants, type FileCategory, type FileGrantsState, type ModelIssue, type ReservedFileCategory } from '../api'
import SaveBuildGroup from './SaveBuildGroup.vue'
import SectionActions from './SectionActions.vue'
import FileGrantsDialog from './FileGrantsDialog.vue'
import { environmentName, session } from '../session'
import { projectSaved } from '../projectBuild'
import EmptyState from './EmptyState.vue'
import SkeletonLines from './SkeletonLines.vue'
import TabBar from './TabBar.vue'
import type { TabItem } from '../tabs'

const props = defineProps<{ projectId: string; canEdit: boolean; isOwner?: boolean }>()
const toast = useToast()
const route = useRoute()
const router = useRouter()

// The categories (the project's own, then the reserved ones) and access, a tab each. The address
// keeps the tab, so a reload or a shared link opens it.
const tabs: TabItem[] = [
  { label: 'Categories', value: 'categories', icon: 'category' },
  { label: 'Access', value: 'access', icon: 'lock' }
]
const tabOf = (value: unknown) => typeof value === 'string' && tabs.some(t => t.value === value) ? value : 'categories'
const tab = ref(tabOf(route.query.tab))
watch(tab, value => { router.replace({ query: { ...route.query, tab: value === 'categories' ? undefined : value } }) })
watch(() => route.query.tab, value => { tab.value = tabOf(value) })

const loaded = ref<FileCategory[]>([])
const rows = ref<FileCategory[]>([])
const reserved = ref<ReservedFileCategory[]>([])
const unplaced = ref<string[]>([])
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const issues = ref<ModelIssue[]>([])

/** Copies for editing, each with the name it was read with, so a rename keeps its file types. */
const copy = (list: FileCategory[]) => list.map(c => ({ name: c.name, description: c.description ?? null, fileTypes: [...c.fileTypes], originalName: c.name }))
const dirty = computed(() => JSON.stringify(rows.value) !== JSON.stringify(copy(loaded.value)))
/** How the Studio names a file type: the system's own by their labels. */
const typeLabel = (type: string) => type === 'DataSourceFile' ? 'Data source file' : type
const issue = (path: string) => issues.value.find(i => i.path === path)?.message
const general = computed(() => issues.value.filter(i => !/^categories\[\d+\]\./.test(i.path)).map(i => i.message))

async function load() {
  loading.value = true
  error.value = ''
  try {
    const state = await api.fileCategories(props.projectId)
    loaded.value = state.categories
    rows.value = copy(state.categories)
    reserved.value = state.reserved
    unplaced.value = state.unplaced
    issues.value = []
  } catch (e) {
    error.value = errorText(e, "The File Categories couldn't be read.")
  } finally {
    loading.value = false
  }
}
watch(() => props.projectId, load, { immediate: true })

// ---- Grants in the top bar's environment ----
const grants = ref<FileGrantsState | null>(null)
const grantsError = ref('')
const granting = ref<CategoryGrants | null>(null)
const grantsOpen = ref(false)
const envName = computed(() => environmentName(session.environment))
async function loadGrants() {
  grantsError.value = ''
  try {
    grants.value = await api.fileGrants(props.projectId, session.environment)
  } catch (e) {
    grantsError.value = errorText(e, "The grants couldn't be read.")
  }
}
watch(() => [props.projectId, session.environment], loadGrants, { immediate: true })
/** A grant's summary: "Finance: See, Add". */
const summary = (entry: CategoryGrants) => entry.grants.map(g => `${g.kind === 'Role' ? `Every ${g.grantee}` : g.grantee}: ${
  [g.permissions.see && 'See', g.permissions.add && 'Add', g.permissions.change && 'Change', g.permissions.move && 'Move',
    g.permissions.delete && 'Delete', g.permissions.manageHolds && 'Holds'].filter(Boolean).join(', ')}`)
function grantsFor(entry: CategoryGrants) {
  granting.value = entry
  grantsOpen.value = true
}
function granted(saved: CategoryGrants) {
  if (!grants.value) return
  const i = grants.value.categories.findIndex(c => c.category === saved.category)
  if (i >= 0) grants.value.categories.splice(i, 1, saved)
  void loadGrants()
}

async function save() {
  saving.value = true
  error.value = ''
  try {
    const state = await api.saveFileCategories(props.projectId, rows.value)
    loaded.value = state.categories
    rows.value = copy(state.categories)
    unplaced.value = state.unplaced
    issues.value = []
    toast.add({ title: 'Saved the File Categories.', color: 'success' })
    void loadGrants()
    void projectSaved(props.projectId)
  } catch (e) {
    if (e instanceof ApiError && Array.isArray(e.body?.issues)) {
      issues.value = e.body.issues as ModelIssue[]
      error.value = 'Some File Categories have problems. Nothing was saved.'
    } else error.value = errorText(e, "The File Categories couldn't be saved.")
  } finally {
    saving.value = false
  }
}
function discard() {
  rows.value = copy(loaded.value)
  issues.value = []
  error.value = ''
}

function add() {
  let n = rows.value.length + 1
  while (rows.value.some(c => c.name.toLowerCase() === `category ${n}`)) n++
  rows.value.push({ name: `Category ${n}`, description: null, fileTypes: [], originalName: null })
}
function remove(index: number) {
  rows.value.splice(index, 1)
  issues.value = []
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <SectionActions v-if="canEdit" :status="loading ? undefined : dirty ? 'Unsaved changes' : 'Saved'">
      <SaveBuildGroup :project-id="projectId" :dirty="dirty" :busy="saving" @save="save" @discard="discard" />
    </SectionActions>
    <TabBar v-model="tab" :items="tabs" />
    <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle><AlertAction><Button variant="ghost" size="icon-xs" aria-label="Dismiss" @click="error = ''"><Icon name="x" /></Button></AlertAction></Alert>

    <template v-if="tab === 'categories'">
      <Alert variant="destructive" v-for="(message, i) in general" :key="i"><Icon name="alert-circle" /><AlertTitle>{{ message }}</AlertTitle></Alert>
      <Alert variant="warning" v-if="unplaced.length"><Icon name="alert-triangle" /><AlertTitle>{{ `${unplaced.join(', ')} ${unplaced.length === 1 ? 'isn\'t' : 'aren\'t'} in a category yet.` }}</AlertTitle><AlertDescription>Every file type needs one: choose it in the Models, on the file type model. Until then the model can't be saved.</AlertDescription></Alert>

      <Card class="gap-0 pb-0" data-testid="file-categories">
        <CardHeader class="border-b">
          <CardTitle>Categories</CardTitle>
          <CardDescription>
            {{ rows.length.toLocaleString() }} {{ rows.length === 1 ? 'category' : 'categories' }} of the project's own. File type models choose theirs in the Models.
          </CardDescription>
        </CardHeader>

        <SkeletonLines v-if="loading" :lines="4" class="p-4" />
        <div v-else class="flex flex-col">
          <div v-for="(category, i) in rows" :key="i" class="flex flex-col gap-3 border-b px-6 py-4">
            <div class="flex items-start gap-4">
              <FormField label="Name" :error="issue(`categories[${i}].name`)" class="w-1/3 min-w-0" v-slot="{ attrs }">
                <Input v-bind="attrs" v-model="category.name" :disabled="!canEdit" />
              </FormField>
              <FormField label="Description" :error="issue(`categories[${i}].description`)" class="min-w-0 flex-1" v-slot="{ attrs }">
                <Input v-bind="attrs" :model-value="category.description ?? ''" :disabled="!canEdit" placeholder="What it holds"
                  @update:model-value="v => category.description = String(v).trim() ? String(v) : null" />
              </FormField>
              <Button v-if="canEdit" variant="ghost" size="icon-sm" :aria-label="`Remove ${category.name}`"
                :class="issue(`categories[${i}].name`) || issue(`categories[${i}].description`) ? 'mt-6' : 'mb-0.5 self-end'"
                :disabled="category.fileTypes.length > 0" :title="category.fileTypes.length ? 'It holds file types: give them another category in the Models first.' : undefined"
                @click="remove(i)"><Icon name="trash" /></Button>
            </div>
            <div class="flex flex-wrap items-center gap-1">
              <span class="me-1 text-sm text-muted-foreground">File types</span>
              <Badge variant="secondary" v-for="type in category.fileTypes" :key="type">{{ type }}</Badge>
              <span v-if="!category.fileTypes.length" class="text-sm text-muted-foreground">none yet: a file type model chooses it in the Models.</span>
            </div>
          </div>
          <EmptyState v-if="!rows.length" icon="category" title="No categories yet" class="py-6"
            description="A category groups file types, such as HR for Employment Contract, Review and Timesheet. Access to files is given by category.">
            <Button v-if="canEdit" @click="add"><Icon name="plus" />New category</Button>
          </EmptyState>
          <div v-else-if="canEdit" class="px-4 py-2">
            <Button variant="ghost" size="sm" @click="add"><Icon name="plus" />New category</Button>
          </div>
        </div>
      </Card>

      <Card data-testid="file-categories-reserved">
        <CardHeader>
          <CardTitle>Reserved</CardTitle>
          <CardDescription>Gears keeps these: they hold the system's own file types, and can't be changed or removed.</CardDescription>
        </CardHeader>
        <CardContent class="flex flex-col">
          <div v-for="category in reserved" :key="category.name" class="flex flex-wrap items-center gap-2 border-b py-2 last:border-b-0">
            <Icon name="lock" class="size-4 text-muted-foreground" />
            <span class="font-medium">{{ category.name }}</span>
            <span class="text-sm text-muted-foreground">{{ category.description }}</span>
            <Badge variant="secondary" v-for="type in category.fileTypes" :key="type" class="ms-auto">{{ typeLabel(type) }}</Badge>
          </div>
        </CardContent>
      </Card>
    </template>

    <Card v-if="tab === 'access'" data-testid="file-categories-access">
      <CardHeader>
        <CardTitle>{{ `Access in ${envName}` }}</CardTitle>
        <CardDescription>
          What each User Group or role may do with a category's files in {{ envName }}: see, add, change, move, delete and manage holds. A category with
          no grants works by roles alone. {{ isOwner ? 'Owners give grants, as they manage groups.' : 'Owners give them.' }} Switch the environment in the top bar.
        </CardDescription>
      </CardHeader>
      <CardContent class="flex flex-col">
        <Alert variant="destructive" v-if="grantsError"><Icon name="alert-circle" /><AlertTitle>{{ grantsError }}</AlertTitle></Alert>
        <Alert variant="info" v-else-if="grants && !grants.available"><Icon name="info-circle" /><AlertTitle>{{ grants.message ?? 'Grants need the environment’s database.' }}</AlertTitle></Alert>
        <SkeletonLines v-else-if="!grants" :lines="3" />
        <div v-else v-for="entry in grants.categories" :key="entry.category" class="flex items-center gap-2 border-b py-2 last:border-b-0">
          <Icon :name="entry.reserved ? 'lock' : entry.known ? 'category' : 'alert-triangle'" :class="['size-4 shrink-0', entry.known ? 'text-muted-foreground' : 'text-warning']" />
          <span class="font-medium">{{ entry.category }}</span>
          <span v-if="!entry.known" class="text-sm text-warning">Not a category in {{ envName }}: its grants do nothing.</span>
          <span class="min-w-0 flex-1 truncate text-sm text-muted-foreground">{{ entry.grants.length ? summary(entry).join(' · ') : 'Roles alone' }}</span>
          <Button variant="outline" size="sm" @click="grantsFor(entry)"><Icon name="lock" />{{ isOwner ? 'Access' : 'View' }}</Button>
        </div>
      </CardContent>
    </Card>
    <FileGrantsDialog v-model:open="grantsOpen" :project-id="projectId" :environment="session.environment" :environment-name="envName" :entry="granting"
      :can-edit="!!isOwner" @saved="granted" />
  </div>
</template>
