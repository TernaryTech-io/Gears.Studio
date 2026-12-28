<script setup lang="ts">
// Where a storage is in the selected environment, in a dialog, for the import's page: its kind's
// settings (StorageLocationForm), kept as one Vault secret (Storage.{name}). Test opens it and lists
// its top; Create makes a managed one's folder or bucket. The Storages page has it as a tab.
import { computed, ref, watch } from 'vue'
import { Alert, AlertDescription, AlertTitle, Button, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, Icon, Spinner, useToast } from '@ternarytech-io/gears-ui'
import { api, errorText, type CredentialTestResult, type StorageView } from '../api'
import { environmentName, session } from '../session'
import { locationMissing, type LocationValues } from '../storageForm'
import SkeletonLines from './SkeletonLines.vue'
import StorageLocationForm from './StorageLocationForm.vue'

const props = defineProps<{ projectId: string; storage: StorageView | null }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ saved: [] }>()
const toast = useToast()

const values = ref<LocationValues>({})
const set = ref(false)
const loading = ref(false)
const saving = ref(false)
const working = ref<'test' | 'create' | null>(null)
const error = ref('')
const result = ref<CredentialTestResult | null>(null)

const name = computed(() => props.storage?.storage.name ?? '')
const kind = computed(() => props.storage?.kind ?? null)
const canCreate = computed(() => !!props.storage?.storage.managed && !!kind.value?.creatable)
const missing = computed(() => props.storage ? locationMissing(props.storage, values.value) : [])

watch(open, async value => {
  if (!value || !props.storage) return
  loading.value = true
  error.value = ''
  result.value = null
  try {
    const location = await api.storageLocation(props.projectId, session.environment, name.value)
    values.value = { ...location.settings }
    set.value = location.set
  } catch (e) {
    error.value = errorText(e, 'The location couldn\'t be read.')
  } finally {
    loading.value = false
  }
}, { immediate: true })

async function save(quiet = false) {
  saving.value = true
  error.value = ''
  try {
    const location = await api.saveStorageLocation(props.projectId, session.environment, name.value, values.value)
    values.value = { ...location.settings }
    set.value = true
    emit('saved')
    if (!quiet)
      toast.add({ title: `${name.value}'s location is saved.`, description: `In ${environmentName(session.environment)}'s vault.`, color: 'success', icon: 'check' })
    return true
  } catch (e) {
    error.value = errorText(e, 'The location couldn\'t be saved.')
    return false
  } finally {
    saving.value = false
  }
}

async function run(what: 'test' | 'create') {
  result.value = null
  if (!await save(true)) return
  working.value = what
  try {
    if (what === 'test')
      result.value = await api.testStorage(props.projectId, session.environment, name.value)
    else {
      const made = await api.createStorage(props.projectId, session.environment, name.value)
      result.value = { succeeded: true, message: made.message }
    }
  } catch (e) {
    result.value = { succeeded: false, message: errorText(e, what === 'test' ? 'The test couldn\'t run.' : 'It couldn\'t be made.') }
  } finally {
    working.value = null
  }
}
</script>

<template>
  <Dialog v-model:open="open"><DialogContent class="sm:max-w-lg"><DialogHeader><DialogTitle>{{ `Where ${name} is in ${environmentName(session.environment)}` }}</DialogTitle></DialogHeader>
    <div class="flex flex-col gap-4">
      <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
      <SkeletonLines v-if="loading" :lines="3" />
      <template v-else-if="storage">
        <StorageLocationForm v-model="values" :project-id="projectId" :environment="session.environment" :storage="storage" />
        <Alert v-if="result" :variant="result.succeeded ? 'success' : 'warning'"><Icon :name="result.succeeded ? 'circle-check' : 'alert-triangle'" /><AlertTitle>{{ result.succeeded ? 'It worked.' : 'It didn\'t work.' }}</AlertTitle><AlertDescription>{{ result.message }}</AlertDescription></Alert>
      </template>
    </div>
  <DialogFooter>
      <Button variant="ghost" @click="open = false">Cancel</Button>
      <Button v-if="canCreate" variant="outline"
        :disabled="!kind || missing.length > 0 || saving" title="Make its folder or bucket, when it isn't there" @click="run('create')"><Spinner v-if="working === 'create'" /><Icon v-else name="folder-plus" />Save and create</Button>
      <Button variant="outline"
        :disabled="!kind || missing.length > 0 || saving" @click="run('test')"><Spinner v-if="working === 'test'" /><Icon v-else name="plug-connected" />Save and test</Button>
      <Button :disabled="!kind || missing.length > 0"
        :title="missing.length ? `It needs ${missing.join(', ')}.` : undefined" @click="async () => { if (await save()) open = false }"><Spinner v-if="saving && !working" /><Icon v-else name="check" />{{ set ? 'Save' : 'Set' }}</Button>
    </DialogFooter></DialogContent></Dialog>
</template>
