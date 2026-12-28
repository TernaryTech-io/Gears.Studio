<script setup lang="ts">
// The File Explorer's info panel (File-Storage-Plan S7 step 5): for one file, its Details (size,
// kind, drive and path, status, who added it), Metadata (its file type and fields, set with the
// file type dialog), Tags, Linked records (by their titles; Link to record… finds one with the
// search form, Search-Plan SR2) and History; for a folder, its Details and History; for several,
// how many. `tab` lets the explorer's menu open a tab. The app's Files page uses it too.
// `types` (the file types, for the file type dialog) are empty for someone who can't read the
// project's model: they see a file's type and fields, and can't set them.
import { computed, ref, watch } from 'vue'
import type { ExplorerItem } from '@ternarytech-io/gears-ui'
import {
  api, errorText, formatDate, type EnvironmentSlug, type ExplorerDetailsView, type ExplorerEventView, type FileClassification, type RecordModel, type StoredFile
} from '../api'
import { fileSize, fileTypeLabel } from '../files'
import FileTypeModal from './FileTypeModal.vue'
import LinkRecordDialog from './LinkRecordDialog.vue'
import { Alert, AlertTitle, Button, Icon, InputTags, Spinner } from '@ternarytech-io/gears-ui'
import SkeletonLines from './SkeletonLines.vue'
import TabBar from './TabBar.vue'

const props = defineProps<{ projectId: string; environment: EnvironmentSlug; items: ExplorerItem[]; types: RecordModel[]; canEdit: boolean }>()
const tab = defineModel<'details' | 'metadata' | 'tags' | 'links' | 'history'>('tab', { default: 'details' })
const emit = defineEmits<{ changed: [] }>()

const item = computed(() => props.items.length === 1 ? props.items[0]! : null)
const details = ref<ExplorerDetailsView | null>(null)
const history = ref<ExplorerEventView[]>([])
const classification = ref<FileClassification | null>(null)
const loading = ref(false)
const error = ref('')

async function load() {
  details.value = null
  history.value = []
  classification.value = null
  error.value = ''
  if (!item.value) return
  loading.value = true
  try {
    const id = item.value.id
    const [d, h, c] = await Promise.all([
      api.explorerDetails(props.projectId, props.environment, id),
      api.explorerHistory(props.projectId, props.environment, id),
      item.value.folder ? Promise.resolve(null) : api.fileType(props.projectId, props.environment, id).catch(() => null)
    ])
    if (item.value?.id !== id) return
    details.value = d
    history.value = h
    classification.value = c
    tags.value = [...d.tags]
    void titlesOf(d.links)
  } catch (e) {
    error.value = errorText(e, 'Its details couldn\'t be read.')
  } finally {
    loading.value = false
  }
}
watch(() => [item.value?.id, props.environment], load, { immediate: true })
watch(item, i => { if (i?.folder && !['details', 'history'].includes(tab.value)) tab.value = 'details' })

const tabs = computed(() => item.value?.folder
  ? [{ value: 'details', label: 'Details' }, { value: 'history', label: 'History' }]
  : [{ value: 'details', label: 'Details' }, { value: 'metadata', label: 'Metadata' }, { value: 'tags', label: 'Tags' }, { value: 'links', label: 'Linked' }, { value: 'history', label: 'History' }])

// ---- Metadata: the file type dialog ----
const typeOpen = ref(false)
const asStored = computed(() => item.value ? ({ id: item.value.id, fileName: item.value.name } as StoredFile) : null)
const fields = computed(() => Object.entries(classification.value?.values ?? {}).filter(([, v]) => v !== null && v !== ''))

// ---- Tags ----
const tags = ref<string[]>([])
const tagsDirty = computed(() => JSON.stringify(tags.value) !== JSON.stringify(details.value?.tags ?? []))
const saving = ref(false)
async function saveTags() {
  if (!item.value) return
  saving.value = true
  error.value = ''
  try {
    await api.setFileTags(props.projectId, props.environment, item.value.id, tags.value)
    await load()
    emit('changed')
  } catch (e) {
    error.value = errorText(e, 'The tags couldn\'t be saved.')
  } finally {
    saving.value = false
  }
}

// ---- Linked records: by their titles, found with the search (a model the caller can't search keeps its ids) ----
const linkOpen = ref(false)
const titles = ref<Record<string, string>>({})
async function titlesOf(links: { model: string; record: string }[]) {
  const found: Record<string, string> = {}
  const models = [...new Set(links.map(l => l.model))]
  await Promise.all(models.map(async model => {
    const ids = [...new Set(links.filter(l => l.model === model).map(l => l.record))]
    try {
      const result = await api.search(props.projectId, props.environment, {
        text: null, take: 100,
        targets: [{ model, filter: { logic: 'And', children: [{ kind: 'condition', field: 'Id', operator: 'In', values: ids }] }, linked: null }]
      })
      for (const hit of result.groups[0]?.hits ?? []) if (hit.id && hit.title) found[`${model}:${hit.id}`] = hit.title
    } catch { /* Not searchable for them: the id stays. */ }
  }))
  titles.value = found
}
function linked() {
  void load()
  emit('changed')
}
async function unlink(model: string, record: string, property: string | null) {
  if (!item.value) return
  error.value = ''
  try {
    await api.unlinkFile(props.projectId, props.environment, item.value.id, model, record, property)
    await load()
  } catch (e) {
    error.value = errorText(e, 'The link couldn\'t be taken off.')
  }
}

const sourceMetadata = computed(() => Object.entries(details.value?.metadata ?? {}).filter(([k]) => !k.startsWith('gears.')).sort(([a], [b]) => a.localeCompare(b)))
</script>

<template>
  <div class="explorer-info text-sm">
    <div v-if="!items.length" class="p-4 text-muted-foreground">Choose a file or folder to see its details.</div>
    <div v-else-if="!item" class="p-4">
      <div class="font-medium">{{ items.length }} chosen</div>
      <div class="text-muted-foreground">{{ fileSize(items.reduce((sum, i) => sum + (i.size ?? 0), 0)) }} in files</div>
    </div>
    <template v-else>
      <div class="p-4 pb-2">
        <div class="font-medium break-words">{{ item.name }}</div>
        <div class="text-muted-foreground">{{ item.folder ? 'Folder' : item.kind }}</div>
      </div>
      <TabBar variant="line" v-model="tab" :items="tabs" class="px-2" />
      <Alert variant="destructive" v-if="error" class="m-2"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
      <SkeletonLines v-if="loading && !details" :lines="4" class="p-4" />
      <div v-else-if="details" class="p-4 flex flex-col gap-2">
        <template v-if="tab === 'details'">
          <dl class="explorer-info-list">
            <template v-if="!item.folder"><dt>Size</dt><dd>{{ fileSize(item.size ?? 0) }}</dd></template>
            <dt>Drive</dt><dd>{{ details.drive || 'App files' }}</dd>
            <template v-if="details.path"><dt>Path</dt><dd class="break-words">{{ details.path }}</dd></template>
            <template v-if="!item.folder"><dt>Type</dt><dd>{{ item.mimeType }}</dd></template>
            <dt>Status</dt><dd>{{ details.status }}</dd>
            <template v-if="details.uploadedAt"><dt>Added</dt><dd>{{ formatDate(details.uploadedAt) }}<span v-if="details.uploadedBy"> by {{ details.uploadedBy }}</span></dd></template>
            <template v-if="item.modifiedAt"><dt>Changed</dt><dd>{{ formatDate(item.modifiedAt) }}</dd></template>
          </dl>
          <template v-if="sourceMetadata.length">
            <div class="font-medium mt-2">Metadata</div>
            <dl class="explorer-info-list">
              <template v-for="[k, v] in sourceMetadata" :key="k"><dt class="break-words">{{ k }}</dt><dd class="break-words">{{ v }}</dd></template>
            </dl>
          </template>
        </template>
        <template v-else-if="tab === 'metadata'">
          <div class="flex items-center gap-2">
            <Icon name="file-description" class="text-muted-foreground size-4" />
            <span class="font-medium flex-1">{{ fileTypeLabel(classification?.type === 'Unclassified' ? null : classification?.type) }}</span>
            <Button variant="outline" size="sm" @click="typeOpen = true">{{ canEdit ? 'Set file type…' : 'Open' }}</Button>
          </div>
          <dl v-if="fields.length" class="explorer-info-list">
            <template v-for="[k, v] in fields" :key="k"><dt>{{ k }}</dt><dd class="break-words">{{ v }}</dd></template>
          </dl>
          <div v-else class="text-muted-foreground">No fields filled in.</div>
        </template>
        <template v-else-if="tab === 'tags'">
          <InputTags v-model="tags" :disabled="!canEdit" placeholder="Type a tag, then Enter" />
          <div v-if="canEdit"><Button size="sm" :disabled="!tagsDirty" @click="saveTags"><Spinner v-if="saving" />Save tags</Button></div>
        </template>
        <template v-else-if="tab === 'links'">
          <div v-if="!details.links.length" class="text-muted-foreground">Not linked to any record.</div>
          <div v-for="l in details.links" :key="`${l.model}:${l.record}:${l.property}`" class="flex items-center gap-2 border rounded-md px-2 py-1">
            <Icon name="link" class="text-muted-foreground size-4" />
            <span class="flex-1 min-w-0">
              <span class="block truncate"><span class="text-muted-foreground">{{ l.model }}</span> {{ titles[`${l.model}:${l.record}`] ?? l.record }}</span>
              <span v-if="l.property" class="block text-muted-foreground truncate">as {{ l.property }}</span>
            </span>
            <Button v-if="canEdit" variant="ghost" size="icon-sm" :aria-label="`Unlink ${l.model} ${l.record}`" @click="unlink(l.model, l.record, l.property)"><Icon name="unlink" /></Button>
          </div>
          <div v-if="canEdit" class="mt-1"><Button variant="outline" size="sm" @click="linkOpen = true"><Icon name="link" />Link to record…</Button></div>
        </template>
        <template v-else-if="tab === 'history'">
          <div v-if="!history.length" class="text-muted-foreground">Nothing yet.</div>
          <div v-for="(e, i) in [...history].reverse()" :key="i" class="explorer-info-event">
            <span class="font-medium capitalize">{{ e.action }}</span>
            <span class="text-muted-foreground"> · {{ formatDate(e.at) }}<span v-if="e.by"> · {{ e.by }}</span></span>
            <div v-if="e.detail" class="text-muted-foreground break-words">{{ e.detail }}</div>
          </div>
        </template>
      </div>
    </template>
    <FileTypeModal v-model:open="typeOpen" :project-id="projectId" :file="asStored" :types="types" :can-edit="canEdit && types.length > 0" @saved="load(); emit('changed')" />
    <LinkRecordDialog v-if="item && details" v-model:open="linkOpen" :project-id="projectId" :environment="environment" :file-id="item.id" :file-name="item.name"
      :linked="details.links" @linked="linked" />
  </div>
</template>

<style scoped>
.explorer-info-list { display: grid; grid-template-columns: auto 1fr; gap: .25rem .75rem; }
.explorer-info-list dt { color: var(--muted-foreground); font-weight: normal; }
.explorer-info-list dd { margin: 0; }
.explorer-info-event { padding-block: .25rem; border-bottom: 1px solid var(--border); }
</style>
