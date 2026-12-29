<script setup lang="ts">
// File Storage › Storages: the project's drives, listed in the section's panel as File Categories
// lists its own: each storage in .gears/storage.json, then App files (the Project Database's own
// File Storage, always there). The one chosen (`?storage=`) has a tab (`?tab=`) for where it is in
// the environment selected (StorageLocationForm), then its definition's parts (StorageSettings):
// the storage, its scans and its folder rules.
//
// Storages are added and changed in Development (a commit, no build) and promoted like the rest,
// so another environment shows its own as they are there. Each environment sets its own location,
// kept in its Vault. Save saves every storage changed, then every location. What's saved before one
// fails stays saved, and the rest is still there to save again. Unsaved definitions are kept in
// this browser (editorDraft.ts); locations aren't, as they're the Vault's.
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { Alert, AlertAction, AlertDescription, AlertTitle, Badge, Button, Icon, InputGroup, InputGroupAddon, InputGroupInput, PanelList, SectionLayout, Spinner, useToast, type PanelListItem } from '@ternarytech-io/gears-ui'
import { api, errorText, formatDate, type CredentialTestResult, type EnvironmentSlug, type StorageList, type StorageScanView, type StorageView } from '../api'
import { draftKey, useEditorDraft } from '../editorDraft'
import { keepDraft } from '../modelDraft'
import { projectSaved } from '../projectBuild'
import { environmentName, session } from '../session'
import { locationMissing, storageDefinition, storageForm, storageMissing, type LocationValues, type StorageForm } from '../storageForm'
import type { TabItem } from '../tabs'
import DraftNotice from './DraftNotice.vue'
import EmptyState from './EmptyState.vue'
import SaveBuildGroup from './SaveBuildGroup.vue'
import SectionActions from './SectionActions.vue'
import SectionColumn from './SectionColumn.vue'
import SkeletonLines from './SkeletonLines.vue'
import StorageLocationForm from './StorageLocationForm.vue'
import StorageSettings from './StorageSettings.vue'
import TabBar from './TabBar.vue'

const props = defineProps<{ projectId: string; canEdit: boolean }>()
const toast = useToast()
const route = useRoute()
const router = useRouter()

const development = 'development' as EnvironmentSlug
const environment = computed(() => session.environment)
const envName = computed(() => environmentName(environment.value))
const inDevelopment = computed(() => environment.value === development)

// ---- What's saved: Development's storages, which are edited, and the environment's own ----
/** A storage being edited: `key` is its name, or `$new-1` for a new one (which no name can be). */
interface Row { key: string; form: StorageForm }
const edited = ref<StorageList | null>(null)
const here = ref<StorageList | null>(null)
const scans = ref<StorageScanView[]>([])
const rows = ref<Row[]>([])
const saving = ref(false)
const error = ref('')

const isNew = (key: string) => key.startsWith('$new-')
const copy = (list: StorageView[]): Row[] => list.map(v => ({ key: v.storage.name, form: storageForm(v.storage) }))
const savedRows = computed(() => copy(edited.value?.storages ?? []))
const savedOf = (key: string) => edited.value?.storages.find(v => v.storage.name === key)
const changed = (row: Row) => {
  const was = savedRows.value.find(r => r.key === row.key)
  return !was || JSON.stringify(was.form) !== JSON.stringify(row.form)
}
const changedRows = computed(() => rows.value.filter(changed))

/** Reads what's saved, keeping the unsaved changes, but for those just saved (`done`). */
async function load(done: string[] = []) {
  const slug = environment.value
  try {
    const dev = await api.storages(props.projectId, development)
    const [list, scanned] = await Promise.all([
      slug === development ? dev : api.storages(props.projectId, slug),
      api.storageScans(props.projectId, slug).catch(() => [] as StorageScanView[])
    ])
    if (slug !== environment.value) return
    const kept = edited.value ? changedRows.value.filter(r => !done.includes(r.key)) : []
    const first = !edited.value
    edited.value = dev
    here.value = list
    scans.value = scanned
    rows.value = [...copy(dev.storages).map(r => kept.find(k => k.key === r.key) ?? r), ...kept.filter(k => isNew(k.key))]
    if (first) draft.check()
  } catch (e) {
    if (slug === environment.value) error.value = errorText(e, 'The storages couldn\'t be read.')
  }
}
const draft = useEditorDraft<Row[]>(() => props.canEdit && edited.value ? draftKey(props.projectId, 'storages') : null,
  () => rows.value, () => edited.value ? JSON.stringify(savedRows.value) : null, () => changedRows.value.length > 0, value => { rows.value = value })
watch(environment, () => { here.value = null; tested.value = null; void load() })

// ---- The list, and the one chosen: `?storage=`, else the first ----
const appFiles = '$app-files'
/** The storages listed: Development's as they're edited, another environment's as it has them. */
const listed = computed(() => inDevelopment.value
  ? rows.value.map(r => ({ key: r.key, label: r.form.name.trim() || 'New storage', view: here.value?.storages.find(v => v.storage.name === r.key) ?? null, changed: changed(r) }))
  : (here.value?.storages ?? []).map(view => ({ key: view.storage.name, label: view.storage.name, view, changed: false })))
const search = ref('')
const found = (name: string) => name.toLowerCase().includes(search.value.trim().toLowerCase())
const items = computed<PanelListItem<string>[]>(() => listed.value.filter(s => found(s.label)).map(s => {
  const unset = !!s.view && !s.view.locationSet
  return {
    value: s.key, label: s.label, icon: unset ? 'map-pin-off' : 'server-2',
    trailing: s.changed || pendingAt(environment.value, s.key) ? 'Unsaved' : unset ? 'No location' : s.view?.kind?.name ?? s.view?.storage.kind,
    title: s.view?.storage.description ?? undefined
  }
}))
const selected = computed(() => {
  const key = route.query.storage
  if (key === appFiles) return appFiles
  return listed.value.find(s => s.key === key)?.key ?? listed.value[0]?.key ?? null
})
function select(key: string | undefined, to?: string) {
  return router.replace({ query: { ...route.query, storage: key, tab: to ?? route.query.tab } })
}
const row = computed(() => inDevelopment.value ? rows.value.find(r => r.key === selected.value) ?? null : null)
const view = computed(() => here.value?.storages.find(v => v.storage.name === selected.value) ?? null)
/** Its definition: being edited in Development, only shown elsewhere. */
const form = computed<StorageForm | null>(() => row.value?.form ?? (view.value ? storageForm(view.value.storage) : null))
const canDefine = computed(() => props.canEdit && inDevelopment.value)

const tabs = computed<TabItem[]>(() => [
  { label: 'Location', value: 'location', icon: 'map-pin', disabled: !view.value },
  { label: 'Storage', value: 'storage', icon: 'database' },
  { label: 'Scans', value: 'scans', icon: 'refresh', disabled: form.value?.managed },
  { label: 'Folder rules', value: 'rules', icon: 'folders', badge: form.value?.rules.length || undefined }
])
const tab = computed({
  // A new one has no location until it's saved, and one the app manages isn't scanned.
  get: () => tabs.value.find(t => t.value === route.query.tab && !t.disabled)?.value ?? tabs.value.find(t => !t.disabled)!.value,
  set: value => { router.replace({ query: { ...route.query, tab: value } }) }
})

// ---- Its location in the environment ----
interface Location { environment: EnvironmentSlug; name: string; saved: string; values: LocationValues }
const locations = ref<Location[]>([])
const locationError = ref('')
const pending = computed(() => locations.value.filter(l => JSON.stringify(l.values) !== l.saved))
const pendingAt = (slug: EnvironmentSlug, name: string) => pending.value.some(l => l.environment === slug && l.name === name)
const location = computed(() => locations.value.find(l => l.environment === environment.value && l.name === selected.value) ?? null)
/** Other environments with locations to save: Save saves them too, so the page says so. */
const otherLocations = computed(() => [...new Set(pending.value.filter(l => l.environment !== environment.value).map(l => environmentName(l.environment)))])
async function readLocation() {
  const [slug, name] = [environment.value, view.value?.storage.name]
  locationError.value = ''
  if (!props.canEdit || tab.value !== 'location' || !name || !view.value?.kind || location.value) return
  try {
    const { settings } = await api.storageLocation(props.projectId, slug, name)
    if (!locations.value.some(l => l.environment === slug && l.name === name)) locations.value.push({ environment: slug, name, saved: JSON.stringify(settings), values: { ...settings } })
  } catch (e) {
    if (slug === environment.value && name === selected.value) locationError.value = errorText(e, 'The location couldn\'t be read.')
  }
}
watch([environment, selected, view, tab], readLocation)
async function saveLocation(l: Location) {
  const { settings } = await api.saveStorageLocation(props.projectId, l.environment, l.name, l.values)
  Object.assign(l, { saved: JSON.stringify(settings), values: { ...settings } })
  const there = l.environment === environment.value ? here.value?.storages.find(v => v.storage.name === l.name) : null
  if (there) there.locationSet = true
}
const lacking = computed(() => view.value && location.value ? locationMissing(view.value, location.value.values) : [])

/** Test opens it and lists its top; Create makes a managed one's folder or bucket. Either saves the location first. */
const working = ref<'test' | 'create' | 'scan' | 'remove' | null>(null)
const tested = ref<CredentialTestResult | null>(null)
watch(selected, () => { tested.value = null })
const unsavedLocation = computed(() => !view.value?.locationSet || pendingAt(environment.value, selected.value ?? ''))
async function run(what: 'test' | 'create') {
  const l = location.value
  if (!l) return
  working.value = what
  tested.value = null
  let result: CredentialTestResult
  try {
    if (unsavedLocation.value) await saveLocation(l)
    result = what === 'test' ? await api.testStorage(props.projectId, l.environment, l.name)
      : { succeeded: true, message: (await api.createStorage(props.projectId, l.environment, l.name)).message }
  } catch (e) {
    result = { succeeded: false, message: errorText(e, what === 'test' ? 'The test couldn\'t run.' : 'It couldn\'t be made.') }
  } finally {
    working.value = null
  }
  if (l === location.value) tested.value = result
}

// ---- Its scans ----
const scan = computed(() => scans.value.find(s => s.storage.toLowerCase() === selected.value?.toLowerCase()) ?? null)
const scanning = computed(() => !!scan.value?.startedAt && !scan.value.finishedAt && !scan.value.error)
async function scanNow() {
  const name = view.value!.storage.name
  working.value = 'scan'
  try {
    const started = await api.scanStorage(props.projectId, environment.value, name)
    toast.add({ title: `Scanning ${name}.`, description: `${started.pipeline} is running in the Worker: its counts show here when it's done.`, color: 'success', icon: 'refresh' })
    scans.value = await api.storageScans(props.projectId, environment.value).catch(() => scans.value)
  } catch (e) {
    error.value = errorText(e, `${name} couldn't be scanned.`)
  } finally {
    working.value = null
  }
}

// ---- New, remove, discard, save ----
function add() {
  search.value = ''
  let n = 1
  while (rows.value.some(r => r.key === `$new-${n}`)) n++
  rows.value.push({ key: `$new-${n}`, form: storageForm() })
  select(`$new-${n}`, 'storage')
}
async function remove() {
  const r = row.value!
  const next = rows.value[rows.value.indexOf(r) + 1] ?? rows.value[rows.value.indexOf(r) - 1]
  if (!isNew(r.key)) {
    const index = savedOf(r.key)?.indexPipeline
    if (!confirm(`Remove ${r.key} from Development? Other environments keep it until promoted. Its locations stay in each environment's vault.`
      + (index ? ` Its Index pipeline, ${index}, stays: delete it on the Pipelines page if it's no longer wanted.` : ''))) return
    working.value = 'remove'
    try {
      await keepDraft(props.projectId, () => {}, () => api.deleteStorage(props.projectId, r.key))
      locations.value = locations.value.filter(l => l.name !== r.key || l.environment !== development)
      await load([r.key])
      draft.flush()
      void projectSaved(props.projectId)
    } catch (e) {
      error.value = errorText(e, `${r.key} couldn't be removed.`)
      return
    } finally {
      working.value = null
    }
  } else rows.value = rows.value.filter(x => x.key !== r.key)
  await select(next?.key)
}
function discard() {
  draft.clear()
  rows.value = copy(edited.value?.storages ?? [])
  for (const l of locations.value) l.values = JSON.parse(l.saved)
  error.value = ''
  tested.value = null
}

const dirty = computed(() => changedRows.value.length > 0 || pending.value.length > 0)
/** What stops a save: the first changed storage or location with something missing. */
const blocked = computed(() => {
  for (const r of changedRows.value) {
    const missing = storageMissing(r.form, edited.value?.kinds ?? [])
    if (missing.length) return `${r.form.name.trim() || 'The new storage'} needs ${missing.join(', ')}`
  }
  for (const l of pending.value.filter(l => l.environment === environment.value)) {
    const v = here.value?.storages.find(x => x.storage.name === l.name)
    const missing = v ? locationMissing(v, l.values) : []
    if (missing.length) return `${l.name}'s location needs ${missing.join(', ')}`
  }
  return ''
})

async function save() {
  saving.value = true
  error.value = ''
  const done: string[] = []
  let at = ''
  let landed: string | null = null
  try {
    for (const r of changedRows.value) {
      at = r.form.name.trim()
      const was = savedOf(r.key)
      const definition = storageDefinition(r.form, was?.storage)
      // Its Index pipeline, when it's connected and nothing scans it yet.
      const index = r.form.managed || was?.indexPipeline ? undefined
        : { schedule: r.form.index.create ? r.form.index.schedule : 'none' as const, at: r.form.index.at || null }
      const saved = await keepDraft(props.projectId, () => {}, () => was ? api.saveStorage(props.projectId, definition, index) : api.addStorage(props.projectId, definition, index))
      done.push(r.key)
      if (r.key === selected.value && !was) landed = saved.storage.name
      if (saved.indexPipeline && !was?.indexPipeline)
        toast.add({ title: `${saved.indexPipeline} scans ${saved.storage.name}.`, description: 'Scan now, with the Worker running, brings in what\'s there.', color: 'success', icon: 'refresh' })
    }
    for (const l of [...pending.value]) {
      at = `${l.name}'s location`
      await saveLocation(l)
    }
    toast.add({ title: 'Saved the storages.', color: 'success', icon: 'check' })
  } catch (e) {
    error.value = `${at}: ${errorText(e, 'it couldn\'t be saved.')}`
  } finally {
    if (done.length) {
      await load(done)
      void projectSaved(props.projectId)
    }
    // A new storage's next step: where it is here.
    if (landed) await select(landed, 'location')
    if (changedRows.value.length) draft.flush()
    else draft.clear()
    saving.value = false
  }
}

void load().then(readLocation)
</script>

<template>
  <SectionLayout title="Storages">
    <template #panel-header>
      <div class="flex flex-col gap-2 p-4 border-b">
        <Button size="sm" class="w-full" :disabled="!canDefine || !here || saving" :title="canEdit && !inDevelopment ? 'Storages are added in Development, and promoted here.' : undefined" @click="add"><Icon name="plus" />New storage</Button>
        <InputGroup v-if="listed.length" class="h-8"><InputGroupAddon><Icon name="search" /></InputGroupAddon><InputGroupInput v-model="search" placeholder="Search storages…" aria-label="Search storages" /></InputGroup>
      </div>
    </template>
    <template #panel>
      <p v-if="!here" class="p-4 text-sm text-muted-foreground">{{ error ? 'Not read.' : 'Loading…' }}</p>
      <template v-else>
        <p v-if="!listed.length" class="p-4 text-sm text-muted-foreground">{{ inDevelopment ? 'No storages yet. A storage is a folder, a share or a bucket the project keeps files in.' : `${envName} has no storages yet: they come with promotion.` }}</p>
        <p v-else-if="!items.length" class="p-4 text-sm text-muted-foreground">No storages match.</p>
        <PanelList v-else data-testid="storages" :model-value="selected ?? undefined" :items="items" @update:model-value="key => select(key)" />
        <PanelList data-testid="storages-built-in" heading="Built in" class="border-t" :model-value="selected ?? undefined" :items="[{ value: appFiles, label: 'App files', icon: 'database' }]" @update:model-value="key => select(key)" />
        <p v-if="!inDevelopment" class="px-4 pb-4 text-sm text-muted-foreground">Storages are added and changed in Development, and promoted here. {{ envName }} sets where each one is.</p>
      </template>
    </template>

    <SectionActions v-if="canEdit" :status="here ? (dirty ? blocked || 'Unsaved changes' : 'Saved') : undefined">
      <SaveBuildGroup :project-id="projectId" :dirty="dirty" :busy="saving" :save-disabled="!!blocked" @save="save" @discard="discard" />
    </SectionActions>

    <SectionColumn>
      <Alert variant="destructive" v-if="error" class="shrink-0"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle><AlertAction><Button variant="ghost" size="icon-xs" aria-label="Dismiss" @click="error = ''"><Icon name="x" /></Button></AlertAction></Alert>
      <DraftNotice :draft="draft" what="the storages" class="shrink-0" @discard="discard" />
      <Alert variant="warning" v-if="otherLocations.length" class="shrink-0"><Icon name="alert-triangle" /><AlertTitle>Unsaved locations in {{ otherLocations.join(', ') }} are saved too.</AlertTitle></Alert>

      <section v-if="here" class="flex flex-col rounded-2xl bg-card text-card-foreground ring-1 ring-foreground/10" aria-label="Storage">
        <div v-if="selected === appFiles" class="flex flex-col gap-4 p-6">
          <div>
            <h3 class="font-heading text-base font-medium">App files</h3>
            <p class="mt-1 text-sm text-muted-foreground">The Project Database's own File Storage: where File properties keep files until they're given a storage. It's always there, with nothing to set up.</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <Button as-child variant="outline" size="sm"><RouterLink :to="`/projects/${projectId}/files`"><Icon name="folders" />Files</RouterLink></Button>
            <Button as-child variant="outline" size="sm"><RouterLink :to="`/projects/${projectId}/storage`"><Icon name="chart-pie" />Usage</RouterLink></Button>
          </div>
        </div>

        <EmptyState v-else-if="!form" icon="server-2" title="No storages yet" class="mx-auto flex-none"
          :description="inDevelopment ? 'Add a folder, a share or a bucket for the project to keep files in. Until then they\'re kept in App files.' : `Storages are added in Development, and come to ${envName} with promotion.`">
          <Button v-if="canDefine" @click="add"><Icon name="plus" />New storage</Button>
        </EmptyState>

        <template v-else>
          <div class="flex shrink-0 flex-wrap items-start justify-between gap-4 p-6 pb-4">
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <h3 class="font-heading text-base font-medium break-all">{{ form.name.trim() || 'New storage' }}</h3>
                <Badge :variant="form.managed ? 'info' : 'secondary'" :title="form.managed ? 'Only Gears and the app write it' : 'Managed elsewhere'">{{ form.managed ? 'Managed' : 'Connected' }}</Badge>
                <Badge variant="outline" v-if="form.readOnly"><Icon name="lock" />Read-only</Badge>
                <Badge variant="warning" v-if="view && !view.locationSet">No location in {{ envName }}</Badge>
              </div>
              <p v-if="form.description" class="mt-1 text-sm text-muted-foreground">{{ form.description }}</p>
            </div>
            <Button v-if="canDefine" variant="ghost" size="sm" class="text-destructive" :disabled="saving || !!working" @click="remove"><Spinner v-if="working === 'remove'" /><Icon v-else name="trash" />Remove</Button>
          </div>
          <div class="shrink-0 border-b px-6"><TabBar variant="line" v-model="tab" :items="tabs" /></div>
          <fieldset :key="`${environment}:${selected}`" class="flex min-w-0 flex-col gap-4 p-6" :disabled="saving">
            <template v-if="tab === 'location' && view">
              <p v-if="!canEdit" class="text-sm">{{ view.locationSet ? `Its location is set in ${envName}.` : `It has no location in ${envName} yet: a Builder sets it.` }}</p>
              <template v-else>
                <Alert variant="destructive" v-if="locationError"><Icon name="alert-circle" /><AlertTitle>{{ locationError }}</AlertTitle></Alert>
                <Alert variant="warning" v-if="!view.locationSet && view.kind"><Icon name="map-pin-off" /><AlertTitle>It has no location in {{ envName }} yet.</AlertTitle><AlertDescription>Until it's set and saved, the app can't use it here.</AlertDescription></Alert>
                <SkeletonLines v-if="view.kind && !location && !locationError" :lines="3" />
                <StorageLocationForm v-else-if="location || !view.kind" :project-id="projectId" :environment="environment" :storage="view" :model-value="location?.values ?? {}"
                  @update:model-value="v => { if (location) location.values = v }" />
                <div v-if="location" class="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" :disabled="!!working || lacking.length > 0" :title="lacking.length ? `It needs ${lacking.join(', ')}.` : 'Opens it and lists its top'"
                    @click="run('test')"><Spinner v-if="working === 'test'" /><Icon v-else name="plug-connected" />{{ unsavedLocation ? 'Save and test' : 'Test' }}</Button>
                  <Button v-if="view.storage.managed && view.kind?.creatable" variant="outline" size="sm" :disabled="!!working || lacking.length > 0" title="Makes its folder or bucket, when it isn't there"
                    @click="run('create')"><Spinner v-if="working === 'create'" /><Icon v-else name="folder-plus" />{{ unsavedLocation ? 'Save and create' : 'Create' }}</Button>
                </div>
                <Alert v-if="tested" :variant="tested.succeeded ? 'success' : 'warning'"><Icon :name="tested.succeeded ? 'circle-check' : 'alert-triangle'" /><AlertTitle>{{ tested.succeeded ? 'It worked.' : 'It didn\'t work.' }}</AlertTitle><AlertDescription>{{ tested.message }}</AlertDescription></Alert>
              </template>
            </template>

            <template v-else>
              <Alert variant="info" v-if="canEdit && !inDevelopment"><Icon name="info-circle" /><AlertTitle>This is changed in Development.</AlertTitle><AlertDescription>Promotion brings the change to {{ envName }}.</AlertDescription></Alert>
              <!-- Its last scan here, and Scan now -->
              <div v-if="tab === 'scans' && view && !view.storage.managed" class="flex flex-wrap items-center justify-between gap-4 rounded-lg border p-4" data-testid="last-scan">
                <div class="min-w-0 text-sm">
                  <div class="font-medium">Last scan in {{ envName }}</div>
                  <div v-if="scan?.unavailable" class="text-muted-foreground">{{ scan.unavailable }}</div>
                  <template v-else-if="scan?.lastFinishedAt || scan?.startedAt">
                    <div v-if="scanning" class="text-muted-foreground">Running since {{ formatDate(scan.startedAt!) }}</div>
                    <div v-if="scan.lastFinishedAt" class="text-muted-foreground">
                      {{ formatDate(scan.lastFinishedAt) }}: {{ scan.seen.toLocaleString() }} seen · {{ scan.added.toLocaleString() }} new · {{ scan.changed.toLocaleString() }} changed · {{ scan.removed.toLocaleString() }} gone
                    </div>
                    <div v-if="scan.error" class="break-words text-destructive">Failed: {{ scan.error }}</div>
                  </template>
                  <div v-else class="text-muted-foreground">Not scanned yet{{ scan?.pipeline ? '' : ': it has no Index pipeline' }}.</div>
                </div>
                <Button v-if="canEdit && view.locationSet && scan?.pipeline" variant="outline" size="sm" :disabled="!!working" :title="`Runs ${scan.pipeline} in the Worker`" @click="scanNow"><Spinner v-if="working === 'scan'" /><Icon v-else name="refresh" />Scan now</Button>
              </div>
              <StorageSettings :part="tab as 'storage' | 'scans' | 'rules'" :model-value="form" :project-id="projectId" :kinds="(inDevelopment ? edited : here)?.kinds ?? []" :added="!row || !isNew(row.key)"
                :was-managed="!!savedOf(selected!)?.storage.managed" :index-pipeline="(inDevelopment ? savedOf(selected!) : view)?.indexPipeline ?? null" :disabled="!canDefine" />
            </template>
          </fieldset>
        </template>
      </section>
    </SectionColumn>
  </SectionLayout>
</template>
