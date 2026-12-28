<script setup lang="ts">
// A storage's definition in .gears/storage.json, saved to Development as a commit (no build):
// its kind (Gears' folders, or a connector's), its name, managed or connected, read-only, its
// upload limit, and the credential it signs in with. The name and kind can't change once it's
// added: its files are recorded under its name. Where it is in each environment is its location,
// set apart (StorageLocationModal). A connected storage is scanned by its Index pipeline, with
// these filters: only some folders, name patterns to take or leave, and hidden and temporary files.
// When no pipeline scans it yet, saving can make its Index pipeline, scanning hourly, daily or
// only on Scan now. The storage, its scans and its folder rules have a tab each; the tab's content
// scrolls between the tabs and the buttons.
import { computed, ref, watch } from 'vue'
import { Alert, AlertDescription, AlertTitle, Button, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, FormField, Icon, Input, SelectMenu, Spinner, Switch, Textarea, useToast } from '@ternarytech-io/gears-ui'
import { api, errorText, shapeKeys, type IndexSchedule, type StorageKind, type StorageView, type VaultSecret } from '../api'
import CredentialModal from './CredentialModal.vue'
import TabBar from './TabBar.vue'
import type { TabItem } from '../tabs'
import { environmentName, session } from '../session'

const props = defineProps<{ projectId: string; storage: StorageView | null; kinds: StorageKind[] }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ saved: [view: StorageView, added: boolean] }>()
const toast = useToast()

const form = ref({ kind: '', name: '', description: '', managed: true, readOnly: false, maxUploadMb: '' as string | number, credential: '' })
/** The scan filters (storage.json's scan), as the form edits them: one folder or pattern a line. */
const scan = ref({ folders: '', include: '', exclude: '', skipHidden: true, skipTemporary: true })
const lines = (text: string) => text.split(/[\r\n,]+/).map(l => l.trim()).filter(Boolean)
const listOf = (value: unknown) => Array.isArray(value) ? value.map(String).join('\n') : ''
const secrets = ref<VaultSecret[]>([])
/** Its folder rules (storage.json's rules, File-Storage-Plan S6b step 6): files arriving with no type under a path get a file type, the first match winning. */
const rules = ref<{ path: string; fileType: string }[]>([])
const fileTypes = ref<string[]>([])
const fileTypeItems = computed(() => [{ label: 'Pick a file type', value: '' }, ...fileTypes.value.map(t => ({ label: t, value: t }))])
/** Its Index pipeline, made on saving when nothing scans it yet. */
const index = ref<{ create: boolean; schedule: Exclude<IndexSchedule, 'none'>; at: string }>({ create: true, schedule: 'hourly', at: '02:00' })
const scheduleItems = [
  { label: 'Every hour', value: 'hourly' },
  { label: 'Each day', value: 'daily' },
  { label: 'Only on Scan now', value: 'manual', description: 'From the Storages page or the File Explorer' }
]
/** The pipeline that scans it already (Development's), if any. */
const indexPipeline = computed(() => props.storage?.indexPipeline ?? null)
const saving = ref(false)
const error = ref('')
const editing = computed(() => !!props.storage)

// A tab for each part: the storage itself, its scans and its folder rules. Only a connected storage
// is scanned, so Scans is off while the app manages it.
const tab = ref('storage')
const tabs = computed<TabItem[]>(() => [
  { label: 'Storage', value: 'storage', icon: 'database' },
  { label: 'Scans', value: 'scans', icon: 'refresh', disabled: form.value.managed },
  { label: 'Folder rules', value: 'rules', icon: 'folders', badge: rules.value.length || undefined }
])
watch(() => form.value.managed, managed => { if (managed && tab.value === 'scans') tab.value = 'storage' })

async function loadSecrets() {
  secrets.value = await api.vault(props.projectId, session.environment).then(v => v.secrets).catch(() => [])
}

watch(open, value => {
  if (!value) return
  error.value = ''
  tab.value = 'storage'
  const s = props.storage?.storage
  form.value = s
    ? { kind: s.kind, name: s.name, description: s.description ?? '', managed: s.managed, readOnly: s.readOnly, maxUploadMb: s.maxUploadMb ?? '', credential: s.credential ?? '' }
    : { kind: '', name: '', description: '', managed: true, readOnly: false, maxUploadMb: '', credential: '' }
  const filters = s?.scan ?? {}
  scan.value = {
    folders: listOf(filters.folders), include: listOf(filters.include), exclude: listOf(filters.exclude),
    skipHidden: filters.skipHidden !== false, skipTemporary: filters.skipTemporary !== false
  }
  index.value = { create: true, schedule: 'hourly', at: '02:00' }
  rules.value = Array.isArray(s?.rules)
    ? (s!.rules as { path?: unknown; fileType?: unknown }[]).map(r => ({ path: String(r.path ?? ''), fileType: String(r.fileType ?? '') }))
    : []
  loadSecrets()
  void api.model(props.projectId).then(m => { fileTypes.value = m.document.models.filter(x => x.fileType && x.name).map(x => x.name).sort() }).catch(() => undefined)
}, { immediate: true })
function addRule() {
  rules.value.push({ path: '', fileType: fileTypes.value[0] ?? '' })
}
function moveRule(index: number, by: number) {
  const to = index + by
  if (to < 0 || to >= rules.value.length) return
  const [rule] = rules.value.splice(index, 1)
  rules.value.splice(to, 0, rule!)
}

const kind = computed(() => props.kinds.find(k => k.kind.toLowerCase() === form.value.kind.toLowerCase()) ?? null)
const kindItems = computed(() => [
  { label: 'Pick a kind', value: '' },
  ...props.kinds.map(k => ({ label: k.name, value: k.kind, description: k.connector ? `From the ${k.connector} connector` : 'Gears\' own', icon: k.connector ? 'plug-connected' : 'folder' }))
])
// The credentials of the kind's shape in this environment's vault (the name is the same in every environment).
const credentialItems = computed(() => {
  const shapes = shapeKeys(kind.value?.credentials)
  const listed = secrets.value.filter(s => shapes.some(k => k.toLowerCase() === s.shape?.toLowerCase())).map(s => ({ label: s.name, value: s.name, description: s.description ?? undefined }))
  if (form.value.credential && !listed.some(i => i.value === form.value.credential))
    listed.unshift({ label: form.value.credential, value: form.value.credential, description: `Not in ${environmentName(session.environment)}'s vault` })
  return [{ label: listed.length ? 'Pick a credential' : 'None of this kind yet', value: '' }, ...listed]
})
watch(() => form.value.managed, managed => { if (managed) form.value.readOnly = false })

const missing = computed(() => [
  ...(form.value.name.trim() ? [] : ['a name']),
  ...(kind.value ? [] : ['a kind']),
  ...(kind.value?.credentials && !form.value.credential ? ['a credential'] : [])
])

async function save() {
  saving.value = true
  error.value = ''
  try {
    const limit = form.value.maxUploadMb === '' ? null : Number(form.value.maxUploadMb)
    const storage = {
      name: form.value.name.trim(), kind: form.value.kind, description: form.value.description.trim() || null,
      managed: form.value.managed, readOnly: form.value.readOnly, maxUploadMb: limit, credential: form.value.credential || null,
      scan: form.value.managed ? props.storage?.storage.scan ?? null : {
        folders: lines(scan.value.folders), include: lines(scan.value.include), exclude: lines(scan.value.exclude),
        skipHidden: scan.value.skipHidden, skipTemporary: scan.value.skipTemporary
      },
      // An empty list clears them.
      rules: rules.value.filter(r => r.path.trim() || r.fileType).map(r => ({ path: r.path.trim(), fileType: r.fileType }))
    }
    // Its Index pipeline, when it's connected and nothing scans it yet.
    const indexing = form.value.managed || indexPipeline.value ? undefined
      : { schedule: index.value.create ? index.value.schedule : 'none' as const, at: index.value.at || null }
    const view = editing.value ? await api.saveStorage(props.projectId, storage, indexing) : await api.addStorage(props.projectId, storage, indexing)
    const made = !indexPipeline.value && view.indexPipeline
    toast.add({
      title: `${view.storage.name} is ${editing.value ? 'saved' : 'added'}.`,
      description: `Committed to Development: no build needed.${made ? ` ${view.indexPipeline} scans it: Scan now on the Storages page, with the Worker running, brings in what's there.` : ''}`,
      color: 'success', icon: 'check'
    })
    emit('saved', view, !editing.value)
    open.value = false
  } catch (e) {
    error.value = errorText(e, 'The storage couldn\'t be saved.')
  } finally {
    saving.value = false
  }
}

// ---- A credential added from here ----
const credentialOpen = ref(false)
async function credentialSaved(name: string) {
  await loadSecrets()
  form.value.credential = name
}
</script>

<template>
  <!-- One height for every tab, so it doesn't jump as they change, and never taller than the window. -->
  <Dialog v-model:open="open"><DialogContent class="flex h-[min(48rem,calc(100svh-2rem))] flex-col sm:max-w-2xl">
    <DialogHeader><DialogTitle>{{ editing ? `Edit ${storage?.storage.name}` : 'Add a storage' }}</DialogTitle></DialogHeader>
    <TabBar v-model="tab" :items="tabs" />
    <!-- The tab's content scrolls, between the tabs and the buttons, when it's taller than the window. -->
    <div class="-mx-6 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6">
      <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
      <template v-if="tab === 'storage'">
        <FormField label="Kind" description="What it is: a folder or share, a bucket, or a connector's storage.">
          <SelectMenu v-model="form.kind" :items="kindItems" :disabled="editing" aria-label="Kind" />
        </FormField>
        <p v-if="kind?.description" class="text-sm text-muted-foreground">{{ kind.description }}</p>
        <FormField label="Name" description="The drive's name, and what its files are recorded under, so it can't change later. Letters, digits, dashes and underscores." v-slot="{ attrs }">
          <Input v-bind="attrs" v-model="form.name" :disabled="editing" placeholder="Archive" />
        </FormField>
        <FormField label="Description" v-slot="{ attrs }">
          <Input v-bind="attrs" v-model="form.description" placeholder="Orders older than a year" />
        </FormField>
        <label class="flex items-start gap-2"><Switch class="mt-0.5" v-model="form.managed" /><span>Managed by the app<span class="block text-sm text-muted-foreground">{{ form.managed ? 'Only Gears and the app write it, and Gears can make its folder or bucket in each environment.' : 'Connected: it\'s managed elsewhere, and other systems and people write it too. Gears points at what\'s there.' }}</span></span></label>
        <label class="flex items-start gap-2"><Switch class="mt-0.5" v-model="form.readOnly" :disabled="form.managed" /><span>Read-only<span class="block text-sm text-muted-foreground">{{ form.managed ? 'A storage the app manages is written by it.' : 'Gears and the app only read it: uploads, moves and deletes are refused.' }}</span></span></label>
        <FormField label="Largest upload (MB)" description="Leave it empty for no limit of its own." v-slot="{ attrs }">
          <Input v-bind="attrs" type="number" :model-value="String(form.maxUploadMb)" min="1" placeholder="No limit" @update:model-value="v => form.maxUploadMb = v ?? ''" />
        </FormField>
        <FormField v-if="kind?.credentials" label="Credential" required
          :description="`The vault credential it signs in with. Each environment's vault has its own of this name.`">
          <div class="flex gap-1">
            <SelectMenu class="grow" v-model="form.credential" :items="credentialItems" aria-label="Credential" />
            <Button variant="outline" title="Add a credential to this environment's vault" @click="credentialOpen = true"><Icon name="plus" />New</Button>
          </div>
        </FormField>
      </template>
      <template v-else-if="tab === 'scans'">
        <p class="text-sm text-muted-foreground">
          A scan finds what's new, changed and gone, so the File Explorer shows what was there already, not only what the app wrote. It takes in what these
          filters leave; a file it already has is marked Missing when it's gone, whatever they say.
        </p>
        <p v-if="indexPipeline" class="text-sm"><Icon name="refresh" class="me-1 inline size-4 align-[-0.1875rem] text-muted-foreground" />Scanned by <strong>{{ indexPipeline }}</strong>: change when it runs on the Pipelines page.</p>
        <template v-else>
          <label class="flex items-start gap-2"><Switch class="mt-0.5" v-model="index.create" /><span>Create its Index pipeline<span class="block text-sm text-muted-foreground">{{ index.create ? 'A pipeline in the System group that scans it, with Scan now on the Storages page and in the File Explorer.' : 'Nothing scans it: the File Explorer shows only what the app writes. A pipeline can be made later, here or from the Index a storage template.' }}</span></span></label>
          <div v-if="index.create" class="flex gap-2 items-end">
            <FormField label="Scan" class="flex-1">
              <SelectMenu v-model="index.schedule" :items="scheduleItems" aria-label="How often it scans" />
            </FormField>
            <FormField v-if="index.schedule === 'daily'" label="At" v-slot="{ attrs }">
              <Input v-bind="attrs" v-model="index.at" placeholder="02:00" aria-label="Time of day" style="width: 7rem" />
            </FormField>
          </div>
        </template>
        <FormField label="Only these folders" description="One a line, from the storage's root (/Projects). Every folder when it's empty." v-slot="{ attrs }">
          <Textarea v-bind="attrs" v-model="scan.folders" :rows="2" placeholder="/Projects" />
        </FormField>
        <FormField label="Only files named" description="Patterns with * and ?, one a line (*.pdf). Every file when it's empty." v-slot="{ attrs }">
          <Textarea v-bind="attrs" v-model="scan.include" :rows="2" placeholder="*.pdf" />
        </FormField>
        <FormField label="Leave out" description="Files and folders whose names match, one a line (*.bak, node_modules), and what's in such a folder." v-slot="{ attrs }">
          <Textarea v-bind="attrs" v-model="scan.exclude" :rows="2" placeholder="*.bak" />
        </FormField>
        <label class="flex items-start gap-2"><Switch class="mt-0.5" v-model="scan.skipHidden" /><span>Leave out hidden files<span class="block text-sm text-muted-foreground">Hidden by the storage, or named with a leading dot.</span></span></label>
        <label class="flex items-start gap-2"><Switch class="mt-0.5" v-model="scan.skipTemporary" /><span>Leave out temporary files<span class="block text-sm text-muted-foreground">Office's ~$ files, *.tmp, partial downloads, Thumbs.db, .DS_Store.</span></span></label>
      </template>
      <template v-else>
        <p class="text-sm text-muted-foreground">
          Files that arrive with no type, uploaded or found by a scan, get the file type of the first rule their path matches. A folder (/Invoices) holds
          everything under it; a pattern uses * for any name, ** for any folders and ? for one character (/Invoices/**/*.pdf).
        </p>
        <div v-for="(rule, i) in rules" :key="i" class="flex items-center gap-2">
          <Input v-model="rule.path" placeholder="/Invoices" class="flex-1" :aria-label="`Rule ${i + 1}'s path`" />
          <SelectMenu v-model="rule.fileType" :items="fileTypeItems" :aria-label="`Rule ${i + 1}'s file type`" class="w-48 shrink-0" />
          <Button variant="ghost" size="icon-sm" :disabled="i === 0" aria-label="Move up" @click="moveRule(i, -1)"><Icon name="arrow-up" /></Button>
          <Button variant="ghost" size="icon-sm" :aria-label="`Remove rule ${i + 1}`" @click="rules.splice(i, 1)"><Icon name="x" /></Button>
        </div>
        <div>
          <Button variant="ghost" size="sm" :disabled="!fileTypes.length"
            :title="fileTypes.length ? undefined : 'Mark a model as a file type in the Model Builder first.'" @click="addRule"><Icon name="plus" />Add a rule</Button>
        </div>
      </template>
      <Alert variant="info" v-if="session.environment !== 'development'"><Icon name="info-circle" /><AlertTitle>Storages are saved to Development.</AlertTitle><AlertDescription>{{ `Promotion brings them to ${environmentName(session.environment)}.` }}</AlertDescription></Alert>
    </div>
    <DialogFooter>
      <Button variant="ghost" @click="open = false">Cancel</Button>
      <Button :disabled="missing.length > 0"
        :title="missing.length ? `It needs ${missing.join(', ')}.` : undefined" @click="save"><Spinner v-if="saving" /><Icon v-else name="check" />{{ editing ? 'Save' : 'Add' }}</Button>
    </DialogFooter></DialogContent></Dialog>
  <CredentialModal v-model:open="credentialOpen" :project-id="projectId" :name="null" @saved="credentialSaved" />
</template>
