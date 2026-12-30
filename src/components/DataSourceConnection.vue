<script setup lang="ts">
// A database data source's Connection tab: how the environment selected in the top bar reaches it.
// Its connection string (or its connector's settings) is in the environment's Vault, shown on asking
// with its passwords hidden; Test connects with it from Gears' server, changing nothing. Change sets
// the environment's value; the access and the credential's name are part of the model, so those are
// changed in the Models draft.
import { computed, ref, watch } from 'vue'
import { api, errorText, type ConnectionTest, type DatabaseKind, type DataSourceModel, type VaultSecret } from '../api'
import { maskConnection } from '../connectionStrings'
import { accessItems, connectsTo, databaseMissing, isApiSource, providerLabels, secretDescription, settingsDescription } from '../dataSources'
import { changeDraft } from '../modelDraft'
import { environmentName, session } from '../session'
import {
  Alert, AlertDescription, AlertTitle, Badge, Button, ChoiceGroup, DataList, DataListItem, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, Icon, Spinner
} from '@ternarytech-io/gears-ui'
import ConnectionStringField from './ConnectionStringField.vue'
import ConnectorDatabaseForm from './ConnectorDatabaseForm.vue'
import SkeletonLines from './SkeletonLines.vue'

const props = defineProps<{
  projectId: string
  source: DataSourceModel
  /** The environment's Vault secrets (names only), and why it can't be read, if it can't. */
  secrets: VaultSecret[]
  vaultMessage: string | null
  /** The connectors' database kinds the environment knows. */
  kinds: DatabaseKind[]
  canEdit: boolean
}>()
/** `changed`: the connection or the draft was saved. `refresh`: the Vault's secrets and the kinds are wanted again. */
const emit = defineEmits<{ changed: []; refresh: [] }>()

const database = computed(() => props.source.database!)
const word = computed(() => database.value.connector ? 'connection settings' : 'connection string')
const kind = computed(() => {
  const key = database.value.connector?.toLowerCase()
  return key ? props.kinds.find(k => k.kind.toLowerCase() === key) ?? null : null
})
const hasValue = computed(() => !!props.secrets.find(s => s.name.toLowerCase() === database.value.secret.toLowerCase())?.hasValue)

// ---- The value, on asking ----
const shown = ref<string | null>(null)
const settingsShown = ref<{ label: string; value: string }[] | null>(null)
const showing = ref(false)
const error = ref('')
async function show() {
  showing.value = true
  error.value = ''
  const asked = `${props.source.name}:${session.environment}`
  try {
    if (database.value.connector) {
      const { settings } = await api.databaseLocation(props.projectId, session.environment, database.value.secret)
      if (asked !== `${props.source.name}:${session.environment}`) return
      settingsShown.value = Object.entries(settings).map(([name, value]) => ({
        label: kind.value?.settings.find(f => f.name === name)?.label ?? name, value: String(value ?? '')
      }))
    } else {
      const { value } = await api.revealSecret(props.projectId, session.environment, database.value.secret)
      if (asked !== `${props.source.name}:${session.environment}`) return
      shown.value = maskConnection(value ?? '')
    }
  } catch (e) {
    error.value = errorText(e, `The ${word.value} couldn't be read.`)
  } finally {
    showing.value = false
  }
}
function hide() {
  shown.value = null
  settingsShown.value = null
}

// ---- Testing what's saved ----
const testing = ref(false)
const tested = ref<ConnectionTest | null>(null)
const testError = ref('')
async function test() {
  testing.value = true
  tested.value = null
  testError.value = ''
  try {
    tested.value = await api.testDatabase(props.projectId, session.environment, database.value)
  } catch (e) {
    testError.value = errorText(e, 'The connection couldn\'t be tested.')
  } finally {
    testing.value = false
  }
}
function reset() {
  hide()
  error.value = ''
  tested.value = null
  testError.value = ''
}
// Another environment's connection is another value.
watch(() => session.environment, reset)

// ---- Changing it ----
const editOpen = ref(false)
const editString = ref('')
const editReadOnly = ref(true)
const editSaving = ref(false)
const editError = ref('')
const editAccess = computed<'read' | 'write'>({ get: () => editReadOnly.value ? 'read' : 'write', set: v => { editReadOnly.value = v === 'read' } })
// A connector's database: its settings in this environment, and its credential (a change to the draft).
const editSettings = ref<Record<string, unknown>>({})
const editCredential = ref('')
const editLoading = ref(false)
async function edit() {
  editString.value = ''
  editReadOnly.value = database.value.readOnly
  editError.value = ''
  editSettings.value = {}
  editCredential.value = database.value.credential ?? ''
  editOpen.value = true
  if (!database.value.connector) return
  if (!props.kinds.length) emit('refresh')
  editLoading.value = true
  try {
    const location = await api.databaseLocation(props.projectId, session.environment, database.value.secret)
    editSettings.value = location.connector ? { ...location.settings } : {}
  } catch (e) {
    editError.value = errorText(e, 'The connection\'s settings couldn\'t be read.')
  } finally {
    editLoading.value = false
  }
}
async function save() {
  const { name } = props.source
  const { connector, secret, readOnly } = database.value
  editSaving.value = true
  editError.value = ''
  try {
    const credential = editCredential.value || null
    if (connector)
      await api.saveDatabaseLocation(props.projectId, session.environment, secret, connector, editSettings.value, settingsDescription(name))
    else if (editString.value.trim())
      await api.setSecret(props.projectId, session.environment, secret, secretDescription(name), editString.value.trim())
    if (editReadOnly.value !== readOnly || (connector && credential !== (database.value.credential ?? null)))
      await changeDraft(props.projectId, document => {
        const found = document.dataSources.find(s => s.name === name)
        if (!found?.database) return
        found.database.readOnly = editReadOnly.value
        if (found.database.connector) found.database.credential = credential
      })
    editOpen.value = false
    reset()
    emit('changed')
  } catch (e) {
    editError.value = errorText(e, 'The connection couldn\'t be saved.')
  } finally {
    editSaving.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h4 class="font-medium">{{ environmentName(session.environment) }}'s connection</h4>
        <p class="text-sm text-muted-foreground">Each environment has its own, kept in its Vault and never in git.</p>
      </div>
      <div v-if="canEdit" class="flex items-center gap-2">
        <Button variant="outline" size="sm" :disabled="!hasValue || testing" @click="test"><Spinner v-if="testing" /><Icon v-else name="plug-connected" />Test connection</Button>
        <Button variant="outline" size="sm" @click="edit"><Icon name="settings" />{{ hasValue ? 'Change connection' : 'Set connection' }}</Button>
      </div>
    </div>

    <Alert variant="warning" v-if="vaultMessage"><Icon name="alert-triangle" /><AlertTitle>{{ environmentName(session.environment) }}'s Vault can't be read yet.</AlertTitle><AlertDescription>{{ vaultMessage }}</AlertDescription></Alert>
    <Alert variant="warning" v-else-if="!hasValue"><Icon name="alert-triangle" /><AlertTitle>{{ environmentName(session.environment) }} has no {{ word }} yet.</AlertTitle><AlertDescription>Set it to test the connection and read its tables.</AlertDescription></Alert>
    <Alert variant="success" v-if="tested"><Icon name="circle-check" /><AlertTitle>{{ `Connected${tested.database ? ` to ${tested.database}` : ''} in ${tested.milliseconds} ms.` }}</AlertTitle><AlertDescription v-if="tested.serverVersion">{{ database.provider === 'Api' ? `It has ${tested.serverVersion}.` : `${providerLabels[database.provider]} ${tested.serverVersion}` }}</AlertDescription></Alert>
    <Alert variant="destructive" v-if="testError"><Icon name="alert-circle" /><AlertTitle>Gears couldn't connect.</AlertTitle><AlertDescription>{{ testError }}</AlertDescription></Alert>

    <DataList>
      <DataListItem :label="isApiSource(source) ? 'API' : 'Database'" :value="connectsTo(source)" />
      <DataListItem label="Access" :value="database.readOnly ? 'Read-only' : 'Read and write'" />
      <DataListItem label="Vault secret"><code class="min-w-0 break-words">{{ database.secret }}</code><Badge v-if="hasValue" variant="success">Set</Badge></DataListItem>
      <DataListItem v-if="database.connector" label="Connects through" :value="kind?.name ?? database.connector" />
      <DataListItem v-if="database.credential" label="Credential"><code class="min-w-0 break-words">{{ database.credential }}</code></DataListItem>
    </DataList>

    <div v-if="canEdit && hasValue" class="flex flex-col gap-2">
      <div class="flex items-center gap-2">
        <h4 class="text-sm font-medium first-letter:uppercase">{{ word }}</h4>
        <Button v-if="shown === null && !settingsShown" variant="ghost" size="xs" :disabled="showing" @click="show"><Spinner v-if="showing" /><Icon v-else name="eye" />Show</Button>
        <Button v-else variant="ghost" size="xs" @click="hide"><Icon name="eye-off" />Hide</Button>
      </div>
      <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
      <code v-if="shown !== null" class="rounded-lg border bg-muted px-3 py-2 text-xs break-all whitespace-pre-wrap" data-testid="connection-shown">{{ shown }}</code>
      <DataList v-else-if="settingsShown"><DataListItem v-for="s in settingsShown" :key="s.label" :label="s.label" :value="s.value" /></DataList>
      <p v-else class="text-sm text-muted-foreground">{{ database.connector ? 'In the Vault.' : 'In the Vault. Its password stays hidden when it\'s shown.' }}</p>
    </div>

    <Dialog v-model:open="editOpen"><DialogContent class="sm:max-w-2xl"><DialogHeader><DialogTitle>{{ `${source.name}'s connection` }}</DialogTitle></DialogHeader>
      <div class="flex flex-col gap-4">
        <template v-if="database.connector">
          <SkeletonLines v-if="editLoading" :lines="3" />
          <Alert variant="warning" v-else-if="!kind"><Icon name="alert-triangle" /><AlertTitle>{{ `${environmentName(session.environment)} doesn't know the ${database.connector} database kind.` }}</AlertTitle><AlertDescription>Is its connector added and built? The connection's form comes from it.</AlertDescription></Alert>
          <ConnectorDatabaseForm v-else v-model:settings="editSettings" v-model:credential="editCredential" :project-id="projectId"
            :kind="kind" :secrets="secrets" @credential-added="emit('refresh')" />
          <p v-if="kind && editCredential !== (database.credential ?? '')" class="text-sm text-muted-foreground">
            The credential is part of the model: it changes in the Models draft, and takes effect when you save there.
          </p>
        </template>
        <ConnectionStringField v-else v-model="editString" :project-id="projectId" :provider="database.provider"
          :secret="hasValue ? database.secret : null" label="New connection"
          :description="`Replaces ${environmentName(session.environment)}'s value of the Vault secret ${database.secret}. Leave it blank to keep it; Test then tries the one saved.`" />
        <ChoiceGroup v-model="editAccess" :items="accessItems" variant="cards" :columns="2" legend="Access" />
        <p v-if="editReadOnly !== database.readOnly" class="text-sm text-muted-foreground">
          The access is part of the model: it changes in the Models draft, and takes effect when you save there.
        </p>
        <Alert variant="destructive" v-if="editError"><Icon name="alert-circle" /><AlertTitle>{{ editError }}</AlertTitle></Alert>
      </div>
      <DialogFooter>
        <Button variant="outline" @click="editOpen = false">Cancel</Button>
        <Button
          :disabled="editSaving || (database.connector
            ? !kind || editLoading || databaseMissing(kind, editSettings, editCredential).length > 0
            : !editString.trim() && editReadOnly === database.readOnly)" @click="save"><Spinner v-if="editSaving" /><Icon v-else name="check" />Save</Button>
      </DialogFooter></DialogContent></Dialog>
  </div>
</template>
