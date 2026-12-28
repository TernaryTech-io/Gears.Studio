<script setup lang="ts">
// A Database Data Source's connection string, with a Test button: Gears' server connects with
// the provider's driver and reports the server and database it reached, changing nothing (a
// SQLite file is opened read-only). Details fills the database's own fields (host, database,
// user, …) and builds the string (connectionStrings.ts); Connection string takes one pasted as it
// is. The value stays empty until the details are complete, or something is pasted. With `secret`
// and nothing filled in, it tests the environment's connection string from its Vault instead.
import { computed, ref, watch } from 'vue'
import { api, errorText, type ConnectionTest, type DatabaseProvider } from '../api'
import { connectionForms, initialValues, maskConnection, spanClass, valuesComplete, type ConnectionField, type ConnectionValues } from '../connectionStrings'
import { connectionExamples, providerLabels } from '../dataSources'
import { environmentName, session } from '../session'
import { Alert, AlertDescription, AlertTitle, Button, FormField, Icon, Input, SelectMenu, Spinner, Switch, Textarea } from '@ternarytech-io/gears-ui'
import Segmented from './Segmented.vue'

const props = defineProps<{
  projectId: string
  provider: DatabaseProvider
  /** The Vault secret to test when nothing is filled in. */
  secret?: string | null
  label?: string
  description?: string
}>()
const value = defineModel<string>({ default: '' })
const emit = defineEmits<{ tested: [result: ConnectionTest | null] }>()

type Mode = 'fields' | 'string'
const form = computed(() => connectionForms[props.provider])
const mode = ref<Mode>('fields')
const values = ref<ConnectionValues>(initialValues(props.provider))
const raw = ref('')
// What this field last set the value to, so its own changes aren't read back.
let emitted: string | null = null

const built = computed(() => form.value.build(values.value))
const complete = computed(() => valuesComplete(props.provider, values.value))
const current = computed(() => mode.value === 'fields' ? (complete.value ? built.value : '') : raw.value.trim())
/** Something is filled in: the details' own or a pasted string (an untouched form is the initial values). */
const touched = ref(false)

function send() {
  const next = touched.value ? current.value : ''
  emitted = next
  value.value = next
}

/** Reads a value set from outside (a reset, or one to start from) into the form. */
function load(connection: string) {
  const trimmed = connection.trim()
  touched.value = !!trimmed
  raw.value = trimmed
  const parsed = trimmed ? form.value.parse(trimmed) : null
  values.value = { ...initialValues(props.provider), ...(parsed ?? {}) }
  mode.value = trimmed && !parsed ? 'string' : 'fields'
}
load(value.value)
watch(value, next => { if (next !== emitted) load(next) })
watch(() => props.provider, () => { load(''); send() })

function setValue(key: string, next: unknown) {
  values.value = { ...values.value, [key]: typeof next === 'boolean' ? next : String(next ?? '') }
  touched.value = true
  send()
}
function setRaw(next: unknown) {
  raw.value = String(next ?? '')
  touched.value = true
  send()
}
function setMode(next: string | undefined) {
  if (!next || next === mode.value) return
  if (next === 'string' && touched.value) raw.value = built.value
  if (next === 'fields' && raw.value.trim()) {
    const parsed = form.value.parse(raw.value.trim())
    if (parsed) values.value = { ...initialValues(props.provider), ...parsed }
  }
  mode.value = next as Mode
  send()
}

const modes = [{ label: 'Details', value: 'fields', icon: 'forms' }, { label: 'Connection string', value: 'string', icon: 'code' }]
const shownFields = computed(() => form.value.fields.filter(f => f.shown?.(values.value) ?? true))
const fieldId = (field: ConnectionField) => `source-connection-${field.key}`
const mono = (field: ConnectionField) => field.key === 'path' || field.key === 'options' || field.key === 'endpoint'

// ---- Testing ----

const testing = ref(false)
const result = ref<ConnectionTest | null>(null)
const error = ref('')
watch([value, () => props.provider], () => {
  result.value = null
  error.value = ''
  emit('tested', null)
})

async function test() {
  testing.value = true
  result.value = null
  error.value = ''
  try {
    result.value = await api.testConnection(props.projectId, session.environment, props.provider, value.value.trim() || null, props.secret ?? null)
    emit('tested', result.value)
  } catch (e) {
    error.value = errorText(e, 'The connection couldn\'t be tested.')
    emit('tested', null)
  } finally {
    testing.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <div class="flex flex-wrap items-end justify-between gap-2">
      <div class="min-w-0">
        <div class="text-sm font-medium">{{ label ?? 'Connection' }}</div>
        <div class="text-sm text-muted-foreground">
          {{ description ?? `${environmentName(session.environment)}'s connection to the ${providerLabels[provider]} database. It's kept in the environment's Vault, never in git.` }}
        </div>
      </div>
      <Segmented :model-value="mode" :items="modes" aria-label="How to set the connection" @update:model-value="setMode" />
    </div>

    <div v-if="mode === 'fields'" class="grid grid-cols-12 gap-4">
      <FormField v-for="field in shownFields" :key="`${provider}-${field.key}`" :id="fieldId(field)" :class="spanClass[field.span]"
        :label="field.kind === 'switch' ? undefined : field.label" :required="field.required" :description="field.description" v-slot="{ attrs }">
        <label v-if="field.kind === 'switch'" class="flex items-center gap-2"><Switch :model-value="!!values[field.key]"
          @update:model-value="v => setValue(field.key, !!v)" /><span>{{ field.label }}</span></label>
        <SelectMenu v-else-if="field.kind === 'select'" :model-value="String(values[field.key] ?? '')" :items="field.items ?? []"
          @update:model-value="v => setValue(field.key, v)" />
        <Input v-bind="attrs" v-else :model-value="String(values[field.key] ?? '')" :type="field.kind === 'password' ? 'password' : 'text'"
          :inputmode="field.kind === 'port' ? 'numeric' : undefined" :placeholder="field.placeholder" spellcheck="false"
          :autocomplete="field.kind === 'password' ? 'new-password' : 'off'" :class="{ 'font-mono': mono(field) }"
          @update:model-value="v => setValue(field.key, v)" />
      </FormField>
      <div v-if="touched" class="col-span-12">
        <div class="text-sm text-muted-foreground mb-1">Connection string{{ complete ? '' : ': fill in the required fields' }}</div>
        <div class="connection-string">{{ maskConnection(built) }}</div>
      </div>
    </div>

    <FormField v-else label="Connection string" description="Pasted as it is." v-slot="{ attrs }">
      <Textarea v-bind="attrs" :model-value="raw" :rows="2" autoresize class="font-mono text-sm" spellcheck="false" autocomplete="off"
        :placeholder="connectionExamples[provider]" @update:model-value="setRaw" />
    </FormField>

    <div class="flex items-center gap-2">
      <Button variant="outline" size="sm"
        :disabled="!value.trim() && !secret" @click="test"><Spinner v-if="testing" /><Icon v-else name="plug-connected" />Test connection</Button>
      <span class="text-sm text-muted-foreground">From Gears' server, which must be able to reach the database.</span>
    </div>
    <Alert variant="success" v-if="result"><Icon name="circle-check" /><AlertTitle>{{ `Connected${result.database ? ` to ${result.database}` : ''} in ${result.milliseconds} ms.` }}</AlertTitle><AlertDescription>{{ result.serverVersion ? `${providerLabels[provider]} ${result.serverVersion}` : undefined }}</AlertDescription></Alert>
    <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>Gears couldn't connect.</AlertTitle><AlertDescription>{{ error }}</AlertDescription></Alert>
  </div>
</template>

<style scoped>
.connection-string {
  padding: 0.5rem 0.75rem;
  font-family: var(--font-mono);
  font-size: 0.75rem;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  background: var(--muted);
  border: 1px solid var(--border);
  border-radius: var(--radius);
}
</style>
