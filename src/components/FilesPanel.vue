<script setup lang="ts">
// Files: the Project Database file store of the environment selected in the top bar, read by the
// Gears server straight from the store. Upload (with tags), download, tag, and delete: a deleted
// file is hidden and kept until it's purged. Until the Recycle Bin exists, the Deleted tab is
// where deleted files are restored or purged. Editors and up upload, tag, delete and restore;
// Builders and up purge.
import { computed, ref, watch } from 'vue'
import { Alert, AlertAction, AlertDescription, AlertTitle, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, DataTable, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, FileUpload, FormField, Icon, InputGroup, InputGroupAddon, InputGroupInput, InputTags, SelectMenu, Spinner, useToast, type TableColumn } from '@ternarytech-io/gears-ui'
import { api, errorText, formatDate, hasFileStatus, type RecordModel, type StoredFile } from '../api'
import FileTypeModal from './FileTypeModal.vue'
import { fileSize, fileType, fileTypeLabel } from '../files'
import { viewLinks } from '../fileViewer'
import { environmentName, session } from '../session'
import type { TabItem } from '../tabs'
import EmptyState from './EmptyState.vue'
import TabBar from './TabBar.vue'

const props = defineProps<{ projectId: string; canEdit: boolean; canPurge: boolean }>()
const toast = useToast()

const files = ref<StoredFile[]>([])
/** The project's file types (models marked as file types), for classifying. */
const fileTypes = ref<RecordModel[]>([])
const deleted = ref<StoredFile[]>([])
const tags = ref<string[]>([])
const error = ref('')
const unavailable = ref('')
const loading = ref(false)
const busy = ref<string | null>(null)
const pageSize = 25
const page = ref(1)

async function load() {
  loading.value = true
  error.value = ''
  unavailable.value = ''
  try {
    const totals = await api.fileTotals(props.projectId, session.environment)
    if (!totals.available) {
      unavailable.value = totals.message ?? ''
      files.value = deleted.value = tags.value = []
      return
    }
    let model: Awaited<ReturnType<typeof api.model>> | null
    ;[files.value, deleted.value, tags.value, model] = await Promise.all([
      api.files(props.projectId, session.environment),
      api.files(props.projectId, session.environment, true),
      api.fileTags(props.projectId, session.environment),
      api.model(props.projectId).catch(() => null)
    ])
    fileTypes.value = (model?.document.models ?? []).filter(m => m.fileType && m.name).sort((a, b) => a.name.localeCompare(b.name))
  } catch (e) {
    error.value = errorText(e, 'The files couldn\'t be read.')
  } finally {
    loading.value = false
  }
}
watch(() => session.environment, () => {
  page.value = 1
  load()
}, { immediate: true })

// ---- File types (S5): Unclassified, or a file type with its fields ----
const typeOpen = ref(false)
const typing = ref<StoredFile | null>(null)
function classify(file: StoredFile) {
  typing.value = file
  typeOpen.value = true
}

// ---- Upload ----
const chosen = ref<File[]>([])
const uploadTags = ref<string[]>([])
const uploading = ref(false)
async function upload() {
  if (!chosen.value.length) return
  uploading.value = true
  error.value = ''
  let done = 0
  try {
    for (const file of chosen.value) {
      await api.uploadFile(props.projectId, session.environment, file, uploadTags.value)
      done++
    }
    toast.add({ title: done === 1 ? `${chosen.value[0].name} is uploaded.` : `${done} files are uploaded.`,
      description: `They're in ${environmentName(session.environment)}'s file store.`, color: 'success', icon: 'check' })
    chosen.value = []
    uploadTags.value = []
  } catch (e) {
    error.value = errorText(e, 'The files couldn\'t all be uploaded.')
  } finally {
    uploading.value = false
    await load()
  }
}

// ---- Which files: tabs, a search, and a tag ----
type Tab = 'all' | 'sources' | 'orphaned' | 'missing' | 'deleted'
const tab = ref<Tab>('all')
const search = ref('')
const tagFilter = ref<string | undefined>(undefined)
const tabs = computed<TabItem[]>(() => [
  { value: 'all', label: 'All files', badge: files.value.length },
  { value: 'sources', label: 'Data source files', badge: files.value.filter(f => f.dataSource).length },
  { value: 'orphaned', label: 'Orphaned', badge: files.value.filter(f => hasFileStatus(f, 'Orphaned')).length },
  { value: 'missing', label: 'Missing', badge: files.value.filter(f => hasFileStatus(f, 'Missing')).length },
  { value: 'deleted', label: 'Deleted', badge: deleted.value.length }
])
const tagItems = computed(() => [{ value: undefined, label: 'Any tag' }, ...tags.value.map(t => ({ value: t, label: t }))])
const shown = computed(() => {
  const list = tab.value === 'deleted' ? deleted.value
    : tab.value === 'sources' ? files.value.filter(f => f.dataSource)
      : tab.value === 'orphaned' ? files.value.filter(f => hasFileStatus(f, 'Orphaned'))
        : tab.value === 'missing' ? files.value.filter(f => hasFileStatus(f, 'Missing'))
        : files.value
  const text = search.value.trim().toLowerCase()
  return list.filter(f =>
    (!tagFilter.value || f.tags.some(t => t.toLowerCase() === tagFilter.value!.toLowerCase()))
    && (!text || f.fileName.toLowerCase().includes(text) || f.tags.some(t => t.toLowerCase().includes(text)) || (f.dataSource ?? '').toLowerCase().includes(text)))
})
watch([tab, search, tagFilter], () => (page.value = 1))

const pageRows = computed(() => shown.value.slice((page.value - 1) * pageSize, page.value * pageSize))

const columns = computed<TableColumn<StoredFile>[]>(() => [
  { key: 'fileName', label: 'File' },
  { key: 'size', label: 'Size', align: 'end' },
  { key: 'tags', label: 'Tags' },
  tab.value === 'deleted'
    ? { key: 'deletedAt', label: 'Deleted' }
    : { key: 'uploadedAt', label: 'Uploaded' },
  { key: 'actions', label: '', align: 'end' }
])

// ---- Tags ----
const editing = ref<StoredFile | null>(null)
const editingTags = ref<string[]>([])
const tagsOpen = ref(false)
function editTags(file: StoredFile) {
  editing.value = file
  editingTags.value = [...file.tags]
  tagsOpen.value = true
}
async function saveTags() {
  if (!editing.value) return
  const file = editing.value
  await act(file, () => api.setFileTags(props.projectId, session.environment, file.id, editingTags.value), `${file.fileName}'s tags couldn't be saved.`)
  tagsOpen.value = false
}

// ---- Delete, restore, purge ----
async function act(file: StoredFile, action: () => Promise<unknown>, failed: string) {
  busy.value = file.id
  error.value = ''
  try {
    await action()
    await load()
  } catch (e) {
    error.value = errorText(e, failed)
  } finally {
    busy.value = null
  }
}
function remove(file: StoredFile) {
  const note = file.dataSource ? ` It's ${file.dataSource}'s file, which can't be loaded until a file is uploaded again or this one is restored.` : ''
  if (!confirm(`Delete ${file.fileName}? It's hidden, and kept until it's purged.${note}`)) return
  act(file, () => api.deleteFile(props.projectId, session.environment, file.id), `${file.fileName} couldn't be deleted.`)
}
const restore = (file: StoredFile) =>
  act(file, () => api.restoreFile(props.projectId, session.environment, file.id), `${file.fileName} couldn't be restored.`)
function purge(file: StoredFile) {
  if (!confirm(`Purge ${file.fileName}? Its content is removed for good; this can't be undone.`)) return
  act(file, () => api.purgeFile(props.projectId, session.environment, file.id), `${file.fileName} couldn't be purged.`)
}
const download = (file: StoredFile) => api.fileContentUrl(props.projectId, session.environment, file.id)
// A file opens in the viewer, beside the others on the page.
function view(file: StoredFile) {
  viewLinks(pageRows.value.map(f => ({ id: f.id, name: f.fileName, href: download(f), size: f.size, type: f.mimeType })), file.id)
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle><AlertAction><Button variant="ghost" size="icon-xs" aria-label="Dismiss" @click="error = ''"><Icon name="x" /></Button></AlertAction></Alert>

    <Card v-if="unavailable"><CardContent>
      <EmptyState icon="database-off" :title="`${environmentName(session.environment)} has no file store yet`" :description="unavailable" />
    </CardContent></Card>

    <template v-else>
      <Card v-if="canEdit"><CardHeader><CardTitle>Upload</CardTitle><CardDescription>{{ `To ${environmentName(session.environment)}'s file store` }}</CardDescription></CardHeader><CardContent>
        <div class="grid grid-cols-12 gap-4 items-end">
          <div class="col-span-12 lg:col-span-7">
            <FileUpload v-model="chosen" multiple label="Drop files here, or click to choose" description="Up to 100 MB each" icon="upload" />
          </div>
          <div class="col-span-12 lg:col-span-5 flex flex-col gap-2">
            <FormField label="Tags" description="Given to every file in this upload. Press Enter after each.">
              <InputTags v-model="uploadTags" placeholder="Invoice, 2026…" />
            </FormField>
            <div>
              <Button
                :disabled="!chosen.length" @click="upload"><Spinner v-if="uploading" /><Icon v-else name="upload" />{{ chosen.length > 1 ? `Upload ${chosen.length} files` : 'Upload' }}</Button>
            </div>
          </div>
        </div>
      </CardContent></Card>

      <Card class="gap-0 pb-0"><CardHeader class="border-b">
          <div class="flex flex-wrap items-center gap-2 w-full p-4 pb-0">
            <TabBar variant="line" v-model="tab" :items="tabs" />
          </div>
        </CardHeader>
        <div class="flex flex-wrap gap-2 p-4">
          <InputGroup style="max-width: 22rem"><InputGroupAddon><Icon name="search" /></InputGroupAddon><InputGroupInput v-model="search" placeholder="Search names, tags and data sources" /></InputGroup>
          <SelectMenu v-if="tags.length" v-model="tagFilter" :items="tagItems" style="max-width: 14rem" />
          <span class="ms-auto text-sm text-muted-foreground self-center">
            {{ shown.length.toLocaleString() }} {{ shown.length === 1 ? 'file' : 'files' }} · {{ fileSize(shown.reduce((n, f) => n + f.size, 0)) }}
          </span>
        </div>
        <Alert variant="info" v-if="tab === 'deleted'" class="mx-4 mb-4"><Icon name="trash" /><AlertTitle>Deleted files are hidden everywhere else, and kept until they're purged.</AlertTitle><AlertDescription>Restore puts a file back as it was. Purging removes it for good.</AlertDescription></Alert>
        <Alert variant="info" v-if="tab === 'orphaned'" class="mx-4 mb-4"><Icon name="link-off" /><AlertTitle>Files that were attached to records and no longer are.</AlertTitle><AlertDescription>Files are attached to records once models have File properties; until then this list stays empty.</AlertDescription></Alert>
        <Alert variant="warning" v-if="tab === 'missing'" class="mx-4 mb-4"><Icon name="file-alert" /><AlertTitle>Files a scan found gone from their storage.</AlertTitle><AlertDescription>They keep their details and links. A file that comes back is no longer Missing after the next scan; one that's gone for good can be deleted.</AlertDescription></Alert>
        <div class="overflow-x-auto">
          <DataTable :rows="pageRows" :columns="columns" row-key="id" :loading="loading" manual :total="shown.length" :page-size="pageSize" v-model:page="page"
            :empty="search || tagFilter ? 'No files match.' : tab === 'deleted' ? 'Nothing is deleted.' : 'No files here yet.'">
            <template #fileName-cell="{ row }">
              <a v-if="tab !== 'deleted'" :href="download(row)" class="font-medium break-words block" @click.prevent="view(row)">{{ row.fileName }}</a>
              <div v-else class="font-medium break-words">{{ row.fileName }}</div>
              <div class="text-sm text-muted-foreground">
                {{ fileType(row.mimeType) }}
                <template v-if="row.storage"> · <Icon name="server-2" class="size-4" /> in {{ row.storage }}</template>
                <template v-if="row.dataSource"> · <Icon name="plug-connected" class="size-4" /> {{ row.dataSource }}'s file</template>
                <template v-if="hasFileStatus(row, 'Attached')"> · attached</template>
                <template v-if="row.fileType"> · <Icon name="file-description" class="size-4" /> {{ fileTypeLabel(row.fileType) }}</template>
                <span v-if="hasFileStatus(row, 'Missing')" class="text-warning"> · <Icon name="file-alert" class="size-4" /> missing</span>
              </div>
            </template>
            <template #size-cell="{ row }"><span class="whitespace-nowrap">{{ fileSize(row.size) }}</span></template>
            <template #tags-cell="{ row }">
              <div class="flex flex-wrap items-center gap-1">
                <Badge variant="secondary" v-for="t in row.tags" :key="t">{{ t }}</Badge>
                <Button v-if="canEdit && tab !== 'deleted'" variant="ghost" size="icon-sm"
                  :aria-label="`Edit ${row.fileName}'s tags`" :title="row.tags.length ? 'Edit tags' : 'Add tags'" @click="editTags(row)"><Icon name="tag" /></Button>
              </div>
            </template>
            <template #uploadedAt-cell="{ row }">
              <div class="text-sm whitespace-nowrap">{{ row.uploadedAt ? formatDate(row.uploadedAt) : '—' }}</div>
              <div v-if="row.uploadedBy" class="text-sm text-muted-foreground">{{ row.uploadedBy }}</div>
            </template>
            <template #deletedAt-cell="{ row }">
              <div class="text-sm whitespace-nowrap">{{ row.deletedAt ? formatDate(row.deletedAt) : '—' }}</div>
              <div v-if="row.deletedBy" class="text-sm text-muted-foreground">{{ row.deletedBy }}</div>
            </template>
            <template #actions-cell="{ row }">
              <div class="flex justify-end gap-1">
                <Button v-if="tab !== 'deleted'" variant="ghost" size="icon-sm" :aria-label="`Type of ${row.fileName}`"
                  :title="`${fileTypeLabel(row.fileType)}: ${canEdit ? 'set its type and fields' : 'its type and fields'}`" @click="classify(row)"><Icon name="file-description" /></Button>
                <Button variant="ghost" size="icon-sm" as="a" :href="download(row)" :aria-label="`Download ${row.fileName}`" title="Download"><Icon name="download" /></Button>
                <template v-if="tab === 'deleted'">
                  <Button v-if="canEdit" variant="outline" size="sm" @click="restore(row)"><Spinner v-if="busy === row.id" /><Icon v-else name="restore" />Restore</Button>
                  <Button v-if="canPurge" variant="ghost" size="sm" :disabled="busy === row.id" @click="purge(row)" class="text-destructive"><Icon name="trash-x" />Purge</Button>
                </template>
                <Button v-else-if="canEdit" variant="ghost" size="icon-sm"
                  :aria-label="`Delete ${row.fileName}`" title="Delete" @click="remove(row)" class="text-destructive"><Spinner v-if="busy === row.id" /><Icon v-else name="trash" /></Button>
              </div>
            </template>
          </DataTable>
        </div>
      </Card>
    </template>

    <FileTypeModal v-model:open="typeOpen" :project-id="projectId" :file="typing" :types="fileTypes" :can-edit="canEdit" @saved="load" />
    <Dialog v-model:open="tagsOpen"><DialogContent class="sm:max-w-sm"><DialogHeader><DialogTitle>{{ editing ? `${editing.fileName}'s tags` : 'Tags' }}</DialogTitle></DialogHeader>
      <FormField label="Tags" description="Press Enter after each. Tags are for finding and grouping files.">
        <InputTags v-model="editingTags" placeholder="Add a tag" />
      </FormField>
      <div v-if="tags.length" class="flex flex-wrap gap-1 mt-2">
        <span class="text-sm text-muted-foreground me-1">Used:</span>
        <Button v-for="t in tags.filter(t => !editingTags.some(e => e.toLowerCase() === t.toLowerCase()))" :key="t" variant="outline" size="sm" @click="editingTags = [...editingTags, t]">{{ t }}</Button>
      </div>
    <DialogFooter>
        <Button variant="ghost" @click="tagsOpen = false">Cancel</Button>
        <Button @click="saveTags"><Spinner v-if="!!busy" /><Icon v-else name="check" />Save tags</Button>
      </DialogFooter></DialogContent></Dialog>
  </div>
</template>
