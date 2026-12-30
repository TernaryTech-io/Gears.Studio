<script setup lang="ts">
// A database a connector resolves (a connector's database kind): its settings in the environment
// selected in the top bar, drawn from the kind's settings class, and the Vault credential it signs
// in with (one name, each environment's own value). Test resolves the connection with these
// settings, from Gears' server, and connects, changing nothing.
import { computed, ref, watch } from 'vue'
import { api, errorText, shapeKeys, type ConnectionTest, type DatabaseKind, type VaultSecret } from '../api'
import CredentialModal from './CredentialModal.vue'
import NumberInput from './NumberInput.vue'
import OptionPicker from './pipelines/OptionPicker.vue'
import { databaseMissing, providerLabels } from '../dataSources'
import { fieldsBefore, shownFields } from '../storageForm'
import { environmentName, session } from '../session'
import { Alert, AlertDescription, AlertTitle, Button, FormField, Icon, Input, SelectMenu, Spinner, Switch } from '@ternarytech-io/gears-ui'

const props = defineProps<{ projectId: string; kind: DatabaseKind; secrets: VaultSecret[] }>()
const settings = defineModel<Record<string, unknown>>('settings', { default: () => ({}) })
const credential = defineModel<string>('credential', { default: '' })
const emit = defineEmits<{ tested: [result: ConnectionTest | null]; credentialAdded: [name: string] }>()

const fields = computed(() => shownFields(props.kind.settings, settings.value))
/** An API's own tables (a spreadsheet's sheets), with no database behind them. */
const isApi = computed(() => props.kind.provider === 'Api')
// What an options source reads: the credential, and the settings so far.
const pickSettings = computed(() => ({ ...settings.value, credential: credential.value || null }))
const credentialItems = computed(() => {
  const shapes = shapeKeys(props.kind.credentials)
  const listed = props.secrets.filter(s => shapes.some(k => k.toLowerCase() === s.shape?.toLowerCase())).map(s => ({ label: s.name, value: s.name, description: s.description ?? undefined }))
  if (credential.value && !listed.some(i => i.value === credential.value))
    listed.unshift({ label: credential.value, value: credential.value, description: `Not in ${environmentName(session.environment)}'s Vault` })
  return [{ label: listed.length ? 'Pick a credential' : 'None of this kind yet', value: '' }, ...listed]
})
/** What's missing before it can connect: the required settings, and the credential. */
const missing = computed(() => databaseMissing(props.kind, settings.value, credential.value))
function choiceItems(options: string[] | null | undefined) {
  return (options ?? []).map(o => ({ label: o.charAt(0).toUpperCase() + o.slice(1).replace(/([a-z])([A-Z])/g, '$1 $2'), value: o }))
}

// The kind's defaults fill what isn't set.
watch(() => props.kind, kind => {
  const filled = { ...settings.value }
  for (const f of kind.settings)
    if (filled[f.name] === undefined && f.default !== undefined && f.default !== null) filled[f.name] = f.default
  settings.value = filled
}, { immediate: true })

const testing = ref(false)
const result = ref<ConnectionTest | null>(null)
const error = ref('')
watch([settings, credential], () => { result.value = null; error.value = ''; emit('tested', null) }, { deep: true })
async function test() {
  testing.value = true
  result.value = null
  error.value = ''
  try {
    result.value = await api.testConnection(props.projectId, session.environment, props.kind.provider, null, null,
      { connector: props.kind.kind, settings: settings.value, credential: credential.value || null })
    emit('tested', result.value)
  } catch (e) {
    error.value = errorText(e, 'The connection couldn\'t be tested.')
  } finally {
    testing.value = false
  }
}

const credentialOpen = ref(false)
function credentialSaved(name: string) {
  credential.value = name
  emit('credentialAdded', name)
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <p v-if="isApi" class="text-sm text-muted-foreground">{{ kind.name }}{{ kind.connector ? `, from the ${kind.connector} connector` : '' }}. {{ kind.description }}</p>
    <p v-else class="text-sm text-muted-foreground">
      {{ kind.name }}{{ kind.connector ? `, from the ${kind.connector} connector` : '' }}: it gives Gears a {{ providerLabels[kind.provider] }}
      connection from these settings{{ kind.credentials ? ' and the credential' : '' }}, and gives a new one before it expires.
      {{ kind.description }}
    </p>
    <FormField v-if="kind.credentials" label="Credential" required
      description="The Vault credential it signs in with. Each environment's Vault has its own of this name.">
      <div class="flex gap-2">
        <SelectMenu v-model="credential" class="grow" :items="credentialItems" aria-label="Credential" />
        <Button variant="outline" title="Add a credential to this environment's Vault" @click="credentialOpen = true"><Icon name="plus" />New</Button>
      </div>
    </FormField>
    <template v-for="f in fields" :key="f.name">
      <label v-if="f.type === 'boolean'" class="flex items-start gap-2"><Switch class="mt-0.5" :model-value="!!settings[f.name]"
        @update:model-value="v => settings = { ...settings, [f.name]: v }" /><span>{{ f.label }}<span class="block text-sm text-muted-foreground">{{ f.description ?? undefined }}</span></span></label>
      <FormField v-else :label="f.label" :required="f.required" :description="f.description ?? undefined" v-slot="{ attrs }">
        <OptionPicker v-if="f.picks === 'option' && f.source" :project-id="projectId" :environment="session.environment" :source="f.source"
          :settings="pickSettings" :after="fieldsBefore(fields, f)" :label="f.label" :model-value="(settings[f.name] as string | undefined) ?? ''"
          @update:model-value="v => settings = { ...settings, [f.name]: v }" />
        <SelectMenu v-else-if="f.type === 'choice'" :model-value="(settings[f.name] as string | undefined) ?? ''" :items="choiceItems(f.options)" :aria-label="f.label"
          @update:model-value="v => settings = { ...settings, [f.name]: v }" />
        <NumberInput v-else-if="f.type === 'number'" :model-value="settings[f.name] as number | undefined"
          @update:model-value="v => settings = { ...settings, [f.name]: v ?? undefined }" />
        <Input v-bind="attrs" v-else :model-value="(settings[f.name] as string | undefined) ?? ''" :aria-label="f.label"
          @update:model-value="v => settings = { ...settings, [f.name]: v }" />
      </FormField>
    </template>
    <div class="flex items-center gap-2">
      <Button variant="outline" :disabled="missing.length > 0"
        :title="missing.length ? `It needs ${missing.join(', ')}.` : undefined" @click="test"><Spinner v-if="testing" /><Icon v-else name="plug-connected" />Test</Button>
      <span class="text-sm text-muted-foreground">{{ isApi ? 'From Gears\' server. Nothing is changed.' : 'From Gears\' server, which must be able to reach the database.' }}</span>
    </div>
    <Alert variant="success" v-if="result"><Icon name="circle-check" /><AlertTitle>{{ `Connected${result.database ? ` to ${result.database}` : ''} in ${result.milliseconds} ms.` }}</AlertTitle><AlertDescription>{{ result.serverVersion ? isApi ? `It has ${result.serverVersion}.` : `${providerLabels[kind.provider]} ${result.serverVersion}.` : undefined }}</AlertDescription></Alert>
    <Alert variant="destructive" v-if="error"><Icon name="plug-connected-x" /><AlertTitle>It doesn't connect.</AlertTitle><AlertDescription>{{ error }}</AlertDescription></Alert>
    <CredentialModal v-model:open="credentialOpen" :project-id="projectId" :name="null"
      :suggested="kind.credentials ? { name: '', shape: kind.credentials } : null" @saved="credentialSaved" />
  </div>
</template>
