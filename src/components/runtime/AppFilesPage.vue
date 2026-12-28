<script setup lang="ts">
// The app's built-in Files page (File-Storage-Plan S7 step 6): the File Explorer over the app's own
// storage routes (Gears.Data.Api's storage/… and files, through the proxy), so what someone sees
// and may do is the app's catalog's rules for them: their role and the categories' grants. It needs
// the app running; drives, folders, uploads, renames, moves and deletes are the explorer's own.
// Its details panel is the Studio's (Search-Plan SR2): Details, Metadata, Tags, Linked (Link to
// record… by search) and History, editable where the file's category lets them change it.
import { computed, ref, watch } from 'vue'
import { FileExplorer, useToast, type DropdownItem, type ExplorerItem, type ExplorerLocation, type ExplorerProvider } from '@ternarytech-io/gears-ui'
import { api, appAddress, type EnvironmentSlug, type ExplorerActionView, type RecordModel } from '../../api'
import ExplorerInfo from '../ExplorerInfo.vue'
import { appExplorerProvider } from '../../explorerProvider'
import { actionMenu, runAction } from '../../explorerActions'
import { viewExplorerFile } from '../../fileViewer'
import EmptyState from '../EmptyState.vue'
import SkeletonLines from '../SkeletonLines.vue'

const props = defineProps<{ projectId: string; environment: EnvironmentSlug; api: string; title: string; running: boolean; environmentName: string }>()

const address = ref<string | null>(null)
watch(() => [props.projectId, props.environment], async () => {
  address.value = null
  address.value = await appAddress(props.projectId, props.environment)
}, { immediate: true })
const provider = computed<ExplorerProvider | null>(() => address.value ? appExplorerProvider(props.projectId, props.environment, props.api, address.value) : null)
const location = ref<ExplorerLocation | null>(null)
const infoTab = ref<'details' | 'metadata' | 'tags' | 'links' | 'history'>('details')
// The file types, for Set file type…: none for someone given only the app, who can't read the project's model.
const types = ref<RecordModel[]>([])
watch(() => props.projectId, async () => {
  const model = await api.model(props.projectId).catch(() => null)
  types.value = (model?.document.models ?? []).filter(m => m.fileType && m.name).sort((a, b) => a.name.localeCompare(b.name))
}, { immediate: true })
// Changing a file's tags, links and type is Change on its category, which renaming it is too.
const canChange = (items: ExplorerItem[]) => items.length === 1 && !!items[0]!.can?.rename
const selection = ref<string[]>([])
watch(() => props.environment, () => { location.value = null; selection.value = [] })

// Run workflow…: the environment's Explorer actions this user may run, on the items chosen.
const actions = ref<ExplorerActionView[]>([])
watch(() => [props.projectId, props.environment] as const, async ([project, environment]) => {
  actions.value = await api.explorerActions(project, environment).catch(() => [])
}, { immediate: true })
const toast = useToast()
const reload = ref(0)
const menu = (items: ExplorerItem[]): DropdownItem[][] => actionMenu(actions.value, items, async (action, chosen) => {
  const outcome = await runAction(props.projectId, props.environment, action, chosen)
  toast.add({ ...outcome, icon: outcome.color === 'success' ? 'check' : 'alert-triangle' })
  reload.value++
})

// A file opens in the viewer, beside the others in its folder.
function open(item: ExplorerItem, at: ExplorerLocation) {
  // The app reads its own File Storage: the same files, shared from the environment.
  if (provider.value) void viewExplorerFile(provider.value, item, at, i => ({ projectId: props.projectId, environment: props.environment, fileId: i.id }))
}
</script>

<template>
  <EmptyState v-if="!running" icon="player-pause" :title="`The app isn't running in ${environmentName}.`"
    description="Files are read through the running app. A Builder starts it from the Environment section." />
  <div v-else-if="provider" class="app-files">
    <FileExplorer :key="`${environment}-${address}-${reload}`" v-model:location="location" v-model:selection="selection" :provider="provider" :menu="menu"
      :storage-key="`app-files-${projectId}`" :label="title" @open="open">
      <template #info="{ items }">
        <ExplorerInfo v-model:tab="infoTab" :project-id="projectId" :environment="environment" :items="items" :types="types" :can-edit="canChange(items)"
          @changed="reload++" />
      </template>
    </FileExplorer>
  </div>
  <SkeletonLines v-else :lines="6" />
</template>

<style scoped>
.app-files { height: calc(100vh - 12rem); min-height: 28rem; }
</style>
