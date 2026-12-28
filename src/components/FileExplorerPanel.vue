<script setup lang="ts">
// File Storage › Files (File-Storage-Plan S7 step 5): the File Explorer across every drive of the
// environment in the top bar (App files and the storages), on the Gears server's explorer routes
// and the caller's rules; its info panel (ExplorerInfo) has a file's details, file type and fields,
// tags, linked records and history. Browse is the explorer; Lists keeps the flat views (data
// sources' files, orphaned, missing, deleted ones to restore or purge). A connected drive that's
// never been scanned shows only what the app wrote, so it says so, with Scan now. Search (Search-Plan
// SR2) finds files across every drive by name, tag, metadata, file type and linked record, and the
// explorer lists them until its results are closed.
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import {
  Alert, AlertAction, AlertDescription, AlertTitle, Button, FileExplorer, Icon, SearchFacets, SearchForm, Spinner, emptySearch, searchChooseFacet, searchRequest, useToast,
  type DropdownItem, type ExplorerItem, type ExplorerLocation, type ExplorerResults, type SearchFacetValue, type SearchFormValue, type SearchHitValue, type SearchRequestValue
} from '@ternarytech-io/gears-ui'
import { api, errorText, searchedBy, type ExplorerActionView, type RecordModel, type SearchSchema, type StorageScanView } from '../api'
import { explorerItem, gearsExplorerProvider } from '../explorerProvider'
import { actionMenu, runAction } from '../explorerActions'
import { viewExplorerFile } from '../fileViewer'
import { environmentName, session } from '../session'
import ExplorerInfo from './ExplorerInfo.vue'
import FilesPanel from './FilesPanel.vue'
import TabBar from './TabBar.vue'

const props = defineProps<{ projectId: string; canEdit: boolean; canPurge: boolean }>()

const view = ref<'browse' | 'lists'>('browse')
const views = [{ value: 'browse', label: 'Browse' }, { value: 'lists', label: 'Lists' }]
const provider = gearsExplorerProvider(props.projectId, () => session.environment)
const location = ref<ExplorerLocation | null>(null)
const selection = ref<string[]>([])
const infoTab = ref<'details' | 'metadata' | 'tags' | 'links' | 'history'>('details')
const explorerKey = ref(0)

// The file type models (for Set file type…). Link to record… finds records with the search.
const types = ref<RecordModel[]>([])
watch(() => props.projectId, async () => {
  const model = await api.model(props.projectId).catch(() => null)
  types.value = (model?.document.models ?? []).filter(m => m.fileType && m.name).sort((a, b) => a.name.localeCompare(b.name))
}, { immediate: true })
// Another environment: its own drives, from the top, and its Explorer actions (Run workflow…).
const actions = ref<ExplorerActionView[]>([])
// ---- Scans: a connected drive's, for the note above it ----
const scans = ref<StorageScanView[]>([])
async function loadScans() {
  scans.value = await api.storageScans(props.projectId, session.environment).catch(() => [])
}
/** The drive shown's scan, when it's a connected storage (App files and managed ones aren't scanned). */
const scan = computed(() => {
  const drive = location.value?.drive
  return drive ? scans.value.find(s => s.storage.toLowerCase() === drive.toLowerCase()) ?? null : null
})
const scanning = computed(() => !!scan.value?.startedAt && !scan.value.finishedAt && !scan.value.error)
const notScanned = computed(() => !!scan.value && !scan.value.unavailable && !scan.value.lastFinishedAt)
const starting = ref(false)
let polling: ReturnType<typeof setInterval> | null = null
function stopPolling() {
  if (polling) clearInterval(polling)
  polling = null
}
onBeforeUnmount(stopPolling)
// While a scan runs, its state is read again every few seconds; when it ends, the explorer reads the drive again.
watch(scanning, now => {
  stopPolling()
  if (!now) return
  const started = Date.now()
  polling = setInterval(async () => {
    await loadScans()
    if (!scanning.value || Date.now() - started > 30 * 60_000) {
      stopPolling()
      if (!scanning.value) explorerKey.value++
    }
  }, 3000)
})
async function scanNow() {
  const drive = scan.value?.storage
  if (!drive) return
  starting.value = true
  try {
    const started = await api.scanStorage(props.projectId, session.environment, drive)
    toast.add({ title: `Scanning ${drive}.`, description: `${started.pipeline} is running in the Worker: the files show here when it's done.`, color: 'success', icon: 'refresh' })
    await loadScans()
    // The Worker may not have marked it started yet: look again shortly.
    if (!scanning.value) setTimeout(loadScans, 2000)
  } catch (e) {
    toast.add({ title: `${drive} couldn't be scanned.`, description: errorText(e, 'The scan didn\'t start.'), color: 'error', icon: 'alert-triangle' })
  } finally {
    starting.value = false
  }
}
watch(() => session.environment, async (now, before) => {
  if (before !== undefined) {
    location.value = null
    selection.value = []
    explorerKey.value++
  }
  actions.value = await api.explorerActions(props.projectId, now).catch(() => [])
  await loadScans()
}, { immediate: true })
const toast = useToast()
async function run(action: ExplorerActionView, items: ExplorerItem[]) {
  const outcome = await runAction(props.projectId, session.environment, action, items)
  toast.add({ ...outcome, icon: outcome.color === 'success' ? 'check' : 'alert-triangle' })
  explorerKey.value++
}

// The menu's own: a file's type, tags and links open the info panel's tab.
const menu = (items: ExplorerItem[]): DropdownItem[][] => [
  ...(items.length === 1 && !items[0]!.folder
    ? [[
        { label: 'Set file type…', icon: 'file-description', onSelect: () => { infoTab.value = 'metadata' } },
        { label: 'Tags…', icon: 'tags', onSelect: () => { infoTab.value = 'tags' } },
        { label: 'Link to record…', icon: 'link', onSelect: () => { infoTab.value = 'links' } }
      ]]
    : []),
  ...actionMenu(actions.value, items, run)
]
// A file opens in the viewer, beside the others in its folder.
const open = (item: ExplorerItem, at: ExplorerLocation) => viewExplorerFile(provider, item, at)

// ---- Search: files across every drive, listed in the explorer ----
const searching = ref(false)
const schema = ref<SearchSchema | null>(null)
const searchValue = ref<SearchFormValue>(emptySearch('Files'))
const results = ref<ExplorerResults | null>(null)
const lastSearch = ref<SearchRequestValue | null>(null)
const searchLoading = ref(false)
const searchError = ref('')
/** What answered the last search, and the engine's notice when the database answered for it. */
const answeredBy = ref('')
const searchNotice = ref('')
/** The last search's facets (a search engine's, SR5): type, tags and storage, with their counts. */
const facets = ref<SearchFacetValue[] | null>(null)
const filesFields = computed(() => searchModels.value.find(m => m.kind === 'Files')?.fields ?? [])
function chooseFacet(field: string, chosen: string) {
  searchValue.value = searchChooseFacet(searchValue.value, field, chosen)
  void runSearch(searchRequest(searchValue.value, name => searchModels.value.find(m => m.name === name)?.fields ?? []))
}
// The files, and the models whose records they're linked to (for a linked record's criteria).
const searchModels = computed(() => {
  const files = schema.value?.models.find(m => m.kind === 'Files')
  return (schema.value?.models ?? []).filter(m => m === files || (files?.linkable ?? []).includes(m.name))
})
async function openSearch() {
  searching.value = !searching.value
  if (!searching.value || schema.value) return
  try {
    schema.value = await api.searchSchema(props.projectId, session.environment)
  } catch (e) {
    searchError.value = errorText(e, 'What you can search couldn\'t be read.')
  }
}
/** A found file as the explorer lists it; what can be done to it is done in its folder. */
const foundItem = (hit: SearchHitValue): ExplorerItem => explorerItem({
  id: hit.id ?? '', name: String(hit.values.FileName ?? hit.title ?? ''), folder: false, size: Number(hit.values.Size ?? 0) || null,
  modifiedAt: (hit.values.UploadedAt as string | null) ?? null, mimeType: (hit.values.MimeType as string | null) ?? null,
  fileType: (hit.values.FileType as string | null) ?? null, can: { rename: false, move: false, delete: false }
})
async function runSearch(request: SearchRequestValue, more = false) {
  searchLoading.value = true
  searchError.value = ''
  try {
    const skip = more ? results.value?.items.length ?? 0 : 0
    const answer = await api.search(props.projectId, session.environment, { ...request, skip, take: 100 })
    answeredBy.value = searchedBy(answer)
    searchNotice.value = answer.notice ?? ''
    const group = answer.groups[0]
    if (!more) facets.value = group?.facets ?? null
    if (!group) return
    lastSearch.value = request
    const items = [...(more ? results.value?.items ?? [] : []), ...group.hits.map(foundItem)]
    results.value = { label: `Search results: ${group.total}${group.truncated ? '+' : ''}`, items, more: items.length < group.total }
    selection.value = []
  } catch (e) {
    searchError.value = errorText(e, 'The search couldn\'t be run.')
  } finally {
    searchLoading.value = false
  }
}
watch(() => session.environment, () => { schema.value = null; results.value = null; searching.value = false })
const title = computed(() => `${environmentName(session.environment)}'s files`)
</script>

<template>
  <div class="flex flex-col gap-4">
    <div class="flex items-center gap-4">
      <TabBar variant="line" v-model="view" :items="views" />
      <span class="text-sm text-muted-foreground ms-auto">{{ title }}</span>
    </div>
    <template v-if="view === 'browse' && scan">
      <Alert variant="info" v-if="scanning"><Icon name="loader-2" /><AlertTitle>{{ `Scanning ${scan.storage}…` }}</AlertTitle><AlertDescription>What's there already shows here when the scan is done.</AlertDescription></Alert>
      <Alert variant="warning" v-else-if="notScanned && !scan.pipeline"><Icon name="info-circle" /><AlertTitle>{{ `${scan.storage} isn't scanned` }}</AlertTitle><AlertDescription>Only what the app wrote shows here. To see what was there already, give it an Index pipeline: Create its Index pipeline in the storage's editor (File Storage › Storages), or the Index a storage template on the Pipelines page.</AlertDescription></Alert>
      <Alert variant="info" v-else-if="notScanned"><Icon name="info-circle" /><AlertTitle>{{ `${scan.storage} hasn't been scanned yet` }}</AlertTitle><AlertDescription>{{ `Only what the app wrote shows here. A scan (${scan.pipeline}, in the Worker) brings in what was there already.` }}
        
      </AlertDescription><AlertAction class="flex items-center gap-1">
          <Button v-if="canEdit" size="sm" @click="scanNow"><Spinner v-if="starting" /><Icon v-else name="refresh" />Scan now</Button>
        </AlertAction></Alert>
      <Alert variant="warning" v-else-if="scan.error"><Icon name="alert-triangle" /><AlertTitle>{{ `${scan.storage}'s last scan failed` }}</AlertTitle><AlertDescription>{{ scan.error }}
        
      </AlertDescription><AlertAction class="flex items-center gap-1">
          <Button v-if="canEdit && scan.pipeline" size="sm" @click="scanNow"><Spinner v-if="starting" /><Icon v-else name="refresh" />Scan again</Button>
        </AlertAction></Alert>
    </template>
    <div v-if="view === 'browse' && searching" class="rounded-xl border p-4">
      <Alert v-if="searchError" variant="destructive" class="mb-3"><Icon name="alert-circle" /><AlertTitle>{{ searchError }}</AlertTitle></Alert>
      <Alert v-else-if="searchNotice && results" variant="warning" class="mb-3"><Icon name="alert-triangle" /><AlertTitle>{{ searchNotice }}</AlertTitle></Alert>
      <SearchForm v-if="schema" v-model="searchValue" :models="searchModels" :searchable="['Files']" :loading="searchLoading"
        @search="runSearch($event)" @clear="results = null; facets = null" :facets="facets" />
      <SearchFacets v-if="schema && results" :facets="facets" :fields="filesFields" :value="searchValue" :disabled="searchLoading" class="mt-3"
        @choose="chooseFacet" />
      <Spinner v-else-if="!searchError" />
      <p v-if="schema && results && answeredBy" class="text-xs text-muted-foreground mt-2">{{ answeredBy }}</p>
    </div>
    <div v-if="view === 'browse'" class="file-explorer-page">
      <FileExplorer :key="explorerKey" v-model:location="location" v-model:selection="selection" :provider="provider" :menu="menu"
        storage-key="studio-files" :label="title" :results="results" @open="open" @close-results="results = null"
        @more-results="lastSearch && runSearch(lastSearch, true)">
        <template #toolbar>
          <Button :variant="searching ? 'secondary' : 'ghost'" size="sm" :aria-pressed="searching" @click="openSearch"><Icon name="search" />Search</Button>
        </template>
        <template #info="{ items }">
          <ExplorerInfo v-model:tab="infoTab" :project-id="projectId" :environment="session.environment" :items="items" :types="types"
            :can-edit="canEdit" @changed="explorerKey++" />
        </template>
      </FileExplorer>
    </div>
    <FilesPanel v-else :project-id="projectId" :can-edit="canEdit" :can-purge="canPurge" />
  </div>
</template>

<style scoped>
.file-explorer-page { height: calc(100vh - 13rem - var(--page-footer, 0px)); min-height: 28rem; }
</style>
