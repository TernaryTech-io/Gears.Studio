<script setup lang="ts">
// A storage's definition (.gears/storage.json), as the Storages page edits it, a part to a tab:
// the storage itself (its kind, name, managed or connected, read-only, upload limit and
// credential), its scans' filters and Index pipeline, and its folder rules. The name and kind
// can't change once it's added: its files are recorded under its name. The page saves it.
import { computed, ref, watch } from 'vue'
import { Button, FormField, Icon, Input, SelectMenu, Switch, Textarea } from '@ternarytech-io/gears-ui'
import { api, shapeKeys, type StorageKind, type VaultSecret } from '../api'
import { environmentName, session } from '../session'
import type { StorageForm } from '../storageForm'
import CredentialModal from './CredentialModal.vue'

const props = defineProps<{
  projectId: string
  part: 'storage' | 'scans' | 'rules'
  kinds: StorageKind[]
  /** Added already: its name and kind stay. */
  added: boolean
  /** It was the app's own when it was read: connecting it offers it an Index pipeline. */
  wasManaged: boolean
  /** The pipeline that scans it already (Development's), if any. */
  indexPipeline: string | null
  disabled: boolean
}>()
const form = defineModel<StorageForm>({ required: true })

const kind = computed(() => props.kinds.find(k => k.kind.toLowerCase() === form.value.kind.toLowerCase()) ?? null)
const kindItems = computed(() => {
  const items = props.kinds.map(k => ({ label: k.name, value: k.kind, description: k.connector ? `From the ${k.connector} connector` : 'Gears\' own', icon: k.connector ? 'plug-connected' : 'folder' }))
  // One this environment doesn't know is still said.
  return form.value.kind && !kind.value ? [{ label: form.value.kind, value: form.value.kind }, ...items] : items
})
function setManaged(managed: boolean) {
  form.value.managed = managed
  if (managed) form.value.readOnly = false
  if (props.added) form.value.index.create = !managed && props.wasManaged && !props.indexPipeline
}

// The credentials of the kind's shape in this environment's vault (the name is the same in every environment).
const secrets = ref<VaultSecret[]>([])
async function loadSecrets() {
  secrets.value = await api.vault(props.projectId, session.environment).then(v => v.secrets).catch(() => [])
}
watch(() => session.environment, loadSecrets, { immediate: true })
const credentialItems = computed(() => {
  const shapes = shapeKeys(kind.value?.credentials)
  const listed = secrets.value.filter(s => shapes.some(k => k.toLowerCase() === s.shape?.toLowerCase())).map(s => ({ label: s.name, value: s.name, description: s.description ?? undefined }))
  if (form.value.credential && !listed.some(i => i.value === form.value.credential))
    listed.unshift({ label: form.value.credential, value: form.value.credential, description: `Not in ${environmentName(session.environment)}'s vault` })
  return [{ label: listed.length ? 'Pick a credential' : 'None of this kind yet', value: '' }, ...listed]
})
const credentialOpen = ref(false)
async function credentialSaved(name: string) {
  await loadSecrets()
  form.value.credential = name
}

const scheduleItems = [
  { label: 'Every hour', value: 'hourly' },
  { label: 'Each day', value: 'daily' },
  { label: 'Only on Scan now', value: 'manual', description: 'From this page or the File Explorer' }
]

const fileTypes = ref<string[]>([])
void api.model(props.projectId).then(m => { fileTypes.value = m.document.models.filter(x => x.fileType && x.name).map(x => x.name).sort() }).catch(() => undefined)
/** The file types a rule can give: its own is listed though its model has gone. */
const fileTypeItems = (own: string) => [{ label: 'Pick a file type', value: '' },
  ...[...fileTypes.value, ...(own && !fileTypes.value.includes(own) ? [own] : [])].map(t => ({ label: t, value: t }))]
function addRule() {
  form.value.rules.push({ path: '', fileType: fileTypes.value[0] ?? '' })
}
function raiseRule(index: number) {
  const [rule] = form.value.rules.splice(index, 1)
  form.value.rules.splice(index - 1, 0, rule!)
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <template v-if="part === 'storage'">
      <FormField label="Name" description="The drive's name, and what its files are recorded under, so it can't change later. Letters, digits, dashes and underscores." v-slot="{ attrs }">
        <Input v-bind="attrs" v-model="form.name" :disabled="added || disabled" placeholder="Archive" />
      </FormField>
      <FormField label="Kind" :description="kind?.description ?? 'What it is: a folder or share, a bucket, or a connector\'s storage.'">
        <SelectMenu v-model="form.kind" :items="kindItems" placeholder="Pick a kind" :disabled="added || disabled" aria-label="Kind" />
      </FormField>
      <FormField label="Description" v-slot="{ attrs }">
        <Input v-bind="attrs" v-model="form.description" :disabled="disabled" placeholder="Orders older than a year" />
      </FormField>
      <label class="flex items-start gap-2 text-sm"><Switch class="mt-0.5" :model-value="form.managed" :disabled="disabled" @update:model-value="v => setManaged(!!v)" /><span>Managed by the app<span class="block text-sm text-muted-foreground">{{ form.managed ? 'Only Gears and the app write it, and Gears can make its folder or bucket in each environment.' : 'Connected: it\'s managed elsewhere, and other systems and people write it too. Gears points at what\'s there.' }}</span></span></label>
      <label class="flex items-start gap-2 text-sm"><Switch class="mt-0.5" v-model="form.readOnly" :disabled="form.managed || disabled" /><span>Read-only<span class="block text-sm text-muted-foreground">{{ form.managed ? 'A storage the app manages is written by it.' : 'Gears and the app only read it: uploads, moves and deletes are refused.' }}</span></span></label>
      <FormField label="Largest upload (MB)" description="Leave it empty for no limit of its own." v-slot="{ attrs }">
        <Input v-bind="attrs" type="number" :model-value="form.maxUploadMb" min="1" placeholder="No limit" :disabled="disabled" @update:model-value="v => form.maxUploadMb = String(v ?? '')" />
      </FormField>
      <FormField v-if="kind?.credentials || form.credential" label="Credential" required
        description="The vault credential it signs in with. Each environment's vault has its own of this name.">
        <div class="flex gap-1">
          <SelectMenu class="grow" v-model="form.credential" :items="credentialItems" :disabled="disabled" aria-label="Credential" />
          <Button v-if="!disabled" variant="outline" title="Add a credential to this environment's vault" @click="credentialOpen = true"><Icon name="plus" />New</Button>
        </div>
      </FormField>
      <CredentialModal v-model:open="credentialOpen" :project-id="projectId" :name="null" @saved="credentialSaved" />
    </template>

    <template v-else-if="part === 'scans'">
      <p class="text-sm text-muted-foreground">
        A scan finds what's new, changed and gone, so the File Explorer shows what was there already, not only what the app wrote. It takes in what these
        filters leave; a file it already has is marked Missing when it's gone, whatever they say.
      </p>
      <p v-if="indexPipeline" class="text-sm"><Icon name="refresh" class="me-1 inline size-4 align-[-0.1875rem] text-muted-foreground" />Scanned by <strong>{{ indexPipeline }}</strong>: change when it runs on the Pipelines page.</p>
      <template v-else>
        <label class="flex items-start gap-2 text-sm"><Switch class="mt-0.5" v-model="form.index.create" :disabled="disabled" /><span>Create its Index pipeline<span class="block text-sm text-muted-foreground">{{ form.index.create ? 'A pipeline in the System group that scans it, with Scan now here and in the File Explorer.' : 'Nothing scans it: the File Explorer shows only what the app writes. A pipeline can be made later, here or from the Index a storage template.' }}</span></span></label>
        <div v-if="form.index.create" class="flex items-end gap-2">
          <FormField label="Scan" class="flex-1">
            <SelectMenu v-model="form.index.schedule" :items="scheduleItems" :disabled="disabled" aria-label="How often it scans" />
          </FormField>
          <FormField v-if="form.index.schedule === 'daily'" label="At" v-slot="{ attrs }">
            <Input v-bind="attrs" v-model="form.index.at" :disabled="disabled" placeholder="02:00" aria-label="Time of day" style="width: 7rem" />
          </FormField>
        </div>
      </template>
      <FormField label="Only these folders" description="One a line, from the storage's root (/Projects). Every folder when it's empty." v-slot="{ attrs }">
        <Textarea v-bind="attrs" v-model="form.scan.folders" :rows="2" :disabled="disabled" placeholder="/Projects" />
      </FormField>
      <FormField label="Only files named" description="Patterns with * and ?, one a line (*.pdf). Every file when it's empty." v-slot="{ attrs }">
        <Textarea v-bind="attrs" v-model="form.scan.include" :rows="2" :disabled="disabled" placeholder="*.pdf" />
      </FormField>
      <FormField label="Leave out" description="Files and folders whose names match, one a line (*.bak, node_modules), and what's in such a folder." v-slot="{ attrs }">
        <Textarea v-bind="attrs" v-model="form.scan.exclude" :rows="2" :disabled="disabled" placeholder="*.bak" />
      </FormField>
      <label class="flex items-start gap-2 text-sm"><Switch class="mt-0.5" v-model="form.scan.skipHidden" :disabled="disabled" /><span>Leave out hidden files<span class="block text-sm text-muted-foreground">Hidden by the storage, or named with a leading dot.</span></span></label>
      <label class="flex items-start gap-2 text-sm"><Switch class="mt-0.5" v-model="form.scan.skipTemporary" :disabled="disabled" /><span>Leave out temporary files<span class="block text-sm text-muted-foreground">Office's ~$ files, *.tmp, partial downloads, Thumbs.db, .DS_Store.</span></span></label>
    </template>

    <template v-else>
      <p class="text-sm text-muted-foreground">
        Files that arrive with no type, uploaded or found by a scan, get the file type of the first rule their path matches. A folder (/Invoices) holds
        everything under it; a pattern uses * for any name, ** for any folders and ? for one character (/Invoices/**/*.pdf).
      </p>
      <p v-if="!form.rules.length" class="text-sm">No folder rules.</p>
      <div v-for="(rule, i) in form.rules" :key="i" class="flex flex-wrap items-center gap-2">
        <Input v-model="rule.path" placeholder="/Invoices" class="basis-full sm:flex-1" :disabled="disabled" :aria-label="`Rule ${i + 1}'s path`" />
        <SelectMenu v-model="rule.fileType" :items="fileTypeItems(rule.fileType)" :disabled="disabled" :aria-label="`Rule ${i + 1}'s file type`" class="w-48 shrink-0" />
        <template v-if="!disabled">
          <Button variant="ghost" size="icon-sm" :disabled="i === 0" :aria-label="`Move rule ${i + 1} up`" title="Move up" @click="raiseRule(i)"><Icon name="arrow-up" /></Button>
          <Button variant="ghost" size="icon-sm" :aria-label="`Remove rule ${i + 1}`" @click="form.rules.splice(i, 1)"><Icon name="x" /></Button>
        </template>
      </div>
      <div v-if="!disabled">
        <Button variant="outline" size="sm" :disabled="!fileTypes.length"
          :title="fileTypes.length ? undefined : 'Mark a model as a file type in Data Models first.'" @click="addRule"><Icon name="plus" />Add a rule</Button>
      </div>
    </template>
  </div>
</template>
