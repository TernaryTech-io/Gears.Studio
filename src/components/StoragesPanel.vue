<script setup lang="ts">
// The project's drives in the environment selected in the top bar: App files (the Project
// Database's own File Storage, always there), then each storage in .gears/storage.json, with
// whether its location is set here. Storages are added and saved in Development (a commit, no
// build) and promoted like the rest; each environment sets its own location, tests it, and makes
// a managed one's folder or bucket. Their files come with the File Explorer.
import { computed, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { Alert, AlertAction, AlertDescription, AlertTitle, Badge, Button, Card, DataTable, Icon, Spinner, useToast, type TableColumn } from '@ternarytech-io/gears-ui'
import { api, errorText, formatDate, type StorageKind, type StorageScanView, type StorageView } from '../api'
import StorageModal from './StorageModal.vue'
import StorageLocationModal from './StorageLocationModal.vue'
import { environmentName, session } from '../session'

const props = defineProps<{ projectId: string; canEdit: boolean }>()
const toast = useToast()

const storages = ref<StorageView[]>([])
const scans = ref<Record<string, StorageScanView>>({})
const kinds = ref<StorageKind[]>([])
const loading = ref(false)
const error = ref('')
const busy = ref<string | null>(null)
const inDevelopment = computed(() => session.environment === 'development')

async function load() {
  loading.value = true
  error.value = ''
  try {
    const [list, scanned] = await Promise.all([
      api.storages(props.projectId, session.environment),
      api.storageScans(props.projectId, session.environment).catch(() => [] as StorageScanView[])
    ])
    storages.value = list.storages
    kinds.value = list.kinds
    scans.value = Object.fromEntries(scanned.map(s => [s.storage.toLowerCase(), s]))
  } catch (e) {
    error.value = errorText(e, 'The storages couldn\'t be read.')
  } finally {
    loading.value = false
  }
}
watch(() => session.environment, load, { immediate: true })

const unset = computed(() => storages.value.filter(s => !s.locationSet).length)
const columns: TableColumn<StorageView>[] = [
  { key: 'name', label: 'Storage' },
  { key: 'kind', label: 'Kind' },
  { key: 'location', label: `In ${environmentName(session.environment)}` },
  { key: 'scan', label: 'Last scan' },
  { key: 'actions', label: '', align: 'end' }
]

// ---- Add, edit, remove (Development) ----
const editorOpen = ref(false)
const editing = ref<StorageView | null>(null)
function add() {
  editing.value = null
  editorOpen.value = true
}
function edit(view: StorageView) {
  editing.value = view
  editorOpen.value = true
}
async function saved(view: StorageView, added: boolean) {
  await load()
  // A new storage's next step: where it is here.
  if (added)
    locate(storages.value.find(s => s.storage.name === view.storage.name) ?? view)
}
async function remove(view: StorageView) {
  const name = view.storage.name
  const index = scanOf(view)?.pipeline
  if (!confirm(`Remove ${name} from Development? Other environments keep it until promoted. Its locations stay in each environment's vault.`
    + (index ? ` Its Index pipeline, ${index}, stays: delete it on the Pipelines page if it's no longer wanted.` : ''))) return
  busy.value = name
  try {
    await api.deleteStorage(props.projectId, name)
    await load()
  } catch (e) {
    error.value = errorText(e, `${name} couldn't be removed.`)
  } finally {
    busy.value = null
  }
}

// ---- Scans (connected storages): the last one here, and Scan now ----
const scanOf = (view: StorageView) => scans.value[view.storage.name.toLowerCase()] ?? null
async function scanNow(view: StorageView) {
  const name = view.storage.name
  busy.value = name
  try {
    const started = await api.scanStorage(props.projectId, session.environment, name)
    toast.add({ title: `Scanning ${name}.`, description: `${started.pipeline} is running in the Worker: its counts show here when it's done.`, color: 'success', icon: 'refresh' })
  } catch (e) {
    error.value = errorText(e, `${name} couldn't be scanned.`)
  } finally {
    busy.value = null
  }
}

// ---- Location, Test (this environment) ----
const locationOpen = ref(false)
const locating = ref<StorageView | null>(null)
function locate(view: StorageView) {
  locating.value = view
  locationOpen.value = true
}
async function test(view: StorageView) {
  const name = view.storage.name
  busy.value = name
  try {
    const result = await api.testStorage(props.projectId, session.environment, name)
    toast.add({
      title: result.succeeded ? `${name} works.` : `${name} doesn't work.`, description: result.message,
      color: result.succeeded ? 'success' : 'warning', icon: result.succeeded ? 'circle-check' : 'alert-triangle'
    })
  } catch (e) {
    error.value = errorText(e, `${name} couldn't be tested.`)
  } finally {
    busy.value = null
  }
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle><AlertAction><Button variant="ghost" size="icon-xs" aria-label="Dismiss" @click="error = ''"><Icon name="x" /></Button></AlertAction></Alert>
    <Alert variant="warning" v-if="unset"><Icon name="alert-triangle" /><AlertTitle>{{ `${unset} ${unset === 1 ? 'storage has' : 'storages have'} no location in ${environmentName(session.environment)}.` }}</AlertTitle><AlertDescription>{{ canEdit ? 'Set where each is here: a folder, or a bucket. Until then the app can\'t use it here.' : 'A Builder sets where each is here.' }}</AlertDescription></Alert>

    <Card class="gap-0 py-0">
      <div class="flex flex-wrap items-center gap-2 p-4">
        <span class="text-sm text-muted-foreground">{{ storages.length + 1 }} {{ storages.length ? 'drives' : 'drive' }}</span>
        <Button v-if="canEdit && inDevelopment" class="ms-auto" @click="add"><Icon name="plus" />Add storage</Button>
        <span v-else-if="canEdit" class="ms-auto text-sm text-muted-foreground">Storages are added in Development, and promoted here.</span>
      </div>
      <div class="flex items-start gap-4 px-4 pb-4 border-b">
        <Icon name="database" class="mt-1 text-muted-foreground size-4" />
        <div class="grow">
          <div class="font-medium">App files</div>
          <div class="text-sm text-muted-foreground">The Project Database's own File Storage: where File properties keep files until they're given a storage. Always there.</div>
        </div>
        <Button as-child variant="ghost" size="sm"><RouterLink :to="`/projects/${projectId}/files`">Files</RouterLink></Button>
        <Button as-child variant="ghost" size="sm"><RouterLink :to="`/projects/${projectId}/storage`">Usage</RouterLink></Button>
      </div>
      <div class="overflow-x-auto">
        <DataTable :rows="storages" :columns="columns" :row-key="r => r.storage.name" :loading="loading"
          :empty="inDevelopment ? 'No storages yet: add a folder, a share or a bucket.' : `${environmentName(session.environment)} has no storages yet: they come with promotion.`">
          <template #name-cell="{ row }">
            <div class="break-words"><span class="font-medium">{{ row.storage.name }}</span>
              <Badge :variant="row.storage.managed ? 'info' : 'secondary'" class="ms-1" :title="row.storage.managed ? 'Only Gears and the app write it' : 'Managed elsewhere'">{{ row.storage.managed ? 'Managed' : 'Connected' }}</Badge>
              <Badge variant="outline" v-if="row.storage.readOnly" class="ms-1"><Icon name="lock" />Read-only</Badge>
            </div>
            <div v-if="row.storage.description" class="text-sm text-muted-foreground">{{ row.storage.description }}</div>
            <div class="text-sm text-muted-foreground">
              <template v-if="row.storage.credential">Signs in with <code>{{ row.storage.credential }}</code>. </template>
              <template v-if="row.storage.maxUploadMb">Uploads up to {{ row.storage.maxUploadMb.toLocaleString() }} MB.</template>
            </div>
          </template>
          <template #kind-cell="{ row }">
            <template v-if="row.kind">
              <div>{{ row.kind.name }}</div>
              <div v-if="row.kind.connector" class="text-sm text-muted-foreground"><Icon name="plug-connected" size="sm" class="size-4" /> {{ row.kind.connector }}</div>
            </template>
            <Badge variant="warning" v-else title="This environment doesn't know this kind: is its connector added and built?"><Icon name="alert-triangle" />{{ row.storage.kind }}</Badge>
          </template>
          <template #location-cell="{ row }">
            <Badge variant="success" v-if="row.locationSet"><Icon name="map-pin" />Location set</Badge>
            <Badge variant="warning" v-else>No location</Badge>
          </template>
          <template #scan-cell="{ row }">
            <span v-if="row.storage.managed" class="text-sm text-muted-foreground">Not scanned: only Gears writes it.</span>
            <template v-else-if="scanOf(row)?.unavailable"><span class="text-sm text-muted-foreground">{{ scanOf(row)!.unavailable }}</span></template>
            <template v-else-if="scanOf(row)?.lastFinishedAt || scanOf(row)?.startedAt">
              <div class="text-sm whitespace-nowrap">
                <template v-if="scanOf(row)!.startedAt && !scanOf(row)!.finishedAt && !scanOf(row)!.error"><Icon name="loader-2" class="size-4" /> Running since {{ formatDate(scanOf(row)!.startedAt!) }}</template>
                <template v-else-if="scanOf(row)!.lastFinishedAt">{{ formatDate(scanOf(row)!.lastFinishedAt!) }}</template>
              </div>
              <div v-if="scanOf(row)!.lastFinishedAt" class="text-sm text-muted-foreground">
                {{ scanOf(row)!.seen.toLocaleString() }} seen · {{ scanOf(row)!.added.toLocaleString() }} new · {{ scanOf(row)!.changed.toLocaleString() }} changed · {{ scanOf(row)!.removed.toLocaleString() }} gone
              </div>
              <div v-if="scanOf(row)!.error" class="text-sm text-destructive" :title="scanOf(row)!.error!"><Icon name="alert-triangle" class="size-4" /> Failed: {{ scanOf(row)!.error }}</div>
            </template>
            <span v-else class="text-sm text-muted-foreground">Not scanned yet{{ scanOf(row)?.pipeline ? '' : ': it has no Index pipeline' }}.</span>
          </template>
          <template #actions-cell="{ row }">
            <div v-if="canEdit" class="flex justify-end gap-1">
              <Button v-if="!row.storage.managed && row.locationSet && scanOf(row)?.pipeline" variant="ghost" size="icon-sm" :aria-label="`Scan ${row.storage.name} now`"
                :title="`Scan now: ${scanOf(row)!.pipeline} in the Worker`" @click="scanNow(row)"><Spinner v-if="busy === row.storage.name" /><Icon v-else name="refresh" /></Button>
              <Button v-if="row.locationSet" variant="ghost" size="icon-sm"
                :aria-label="`Test ${row.storage.name}`" title="Test: open it and list its top" @click="test(row)"><Spinner v-if="busy === row.storage.name" /><Icon v-else name="plug-connected" /></Button>
              <Button variant="ghost" size="icon-sm" :disabled="!row.kind"
                :aria-label="`Location of ${row.storage.name}`" :title="`Where it is in ${environmentName(session.environment)}`" @click="locate(row)"><Icon name="map-pin" /></Button>
              <template v-if="inDevelopment">
                <Button variant="ghost" size="icon-sm" :aria-label="`Edit ${row.storage.name}`" title="Edit" @click="edit(row)"><Icon name="pencil" /></Button>
                <Button variant="ghost" size="icon-sm" :disabled="busy === row.storage.name"
                  :aria-label="`Remove ${row.storage.name}`" title="Remove" @click="remove(row)" class="text-destructive"><Icon name="trash" /></Button>
              </template>
            </div>
          </template>
        </DataTable>
      </div>
    </Card>

    <StorageModal v-model:open="editorOpen" :project-id="projectId" :storage="editing" :kinds="kinds" @saved="saved" />
    <StorageLocationModal v-model:open="locationOpen" :project-id="projectId" :storage="locating" @saved="load" />
  </div>
</template>
