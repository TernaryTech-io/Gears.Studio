<script setup lang="ts">
// Vault: the secrets and credentials of the environment selected in the top bar, stored in its
// Project Database with their values encrypted by the environment's key. The list never carries
// values; Builders and up add, change, reveal and delete secrets. Promotion brings the names to
// the next environment without values, to be set there. The app's code reads them by name
// (IGearsVault, in the API project's GearsVault.cs).
import { computed, ref, watch } from 'vue'
import { Alert, AlertAction, AlertDescription, AlertTitle, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, CodeView, CopyButton, DataTable, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, FormField, Icon, Input, InputGroup, InputGroupAddon, InputGroupInput, Spinner, Textarea, useToast, type TableColumn } from '@ternarytech-io/gears-ui'
import { api, errorText, formatDate, type VaultSecret } from '../api'
import CredentialModal from './CredentialModal.vue'
import { environmentName, session } from '../session'
import EmptyState from './EmptyState.vue'

const props = defineProps<{ projectId: string; canEdit: boolean }>()
const toast = useToast()

const secrets = ref<VaultSecret[]>([])
const unavailable = ref('')
const error = ref('')
const loading = ref(false)
const busy = ref<string | null>(null)
// The credential shapes the environment knows, by key: their names, and whether they have a test.
const shapeNames = ref<Record<string, { name: string; testable: boolean }>>({})
const shapeOf = (secret: VaultSecret) => secret.shape ? shapeNames.value[secret.shape.toLowerCase()] ?? null : null
// Values revealed on this page, by name; forgotten when the environment changes.
const revealed = ref<Record<string, string | null>>({})

async function load() {
  loading.value = true
  error.value = ''
  try {
    const listing = await api.vault(props.projectId, session.environment)
    unavailable.value = listing.available ? '' : listing.message ?? ''
    secrets.value = listing.secrets
    // Which credentials' shapes have a test, and what they're called.
    if (listing.secrets.some(s => s.shape)) {
      const known = await api.connectors(props.projectId, session.environment).catch(() => null)
      shapeNames.value = Object.fromEntries([...(known?.shapes ?? []), ...(known?.connectors ?? []).flatMap(i => i.credentials)]
        .map(s => [s.key.toLowerCase(), { name: s.name, testable: s.testable }]))
    }
  } catch (e) {
    error.value = errorText(e, 'The vault couldn\'t be read.')
  } finally {
    loading.value = false
  }
}
watch(() => session.environment, () => {
  revealed.value = {}
  load()
}, { immediate: true })

const search = ref('')
const shown = computed(() => {
  const text = search.value.trim().toLowerCase()
  return secrets.value.filter(s => !text || s.name.toLowerCase().includes(text) || (s.description ?? '').toLowerCase().includes(text))
})
const missing = computed(() => secrets.value.filter(s => !s.hasValue).length)

const columns: TableColumn<VaultSecret>[] = [
  { key: 'name', label: 'Name' },
  { key: 'value', label: 'Value' },
  { key: 'updatedAt', label: 'Updated' },
  { key: 'actions', label: '', align: 'end' }
]

// ---- Reveal ----
async function reveal(secret: VaultSecret) {
  busy.value = secret.name
  error.value = ''
  try {
    const result = await api.revealSecret(props.projectId, session.environment, secret.name)
    revealed.value = { ...revealed.value, [secret.name]: result.value }
  } catch (e) {
    error.value = errorText(e, `${secret.name}'s value couldn't be read.`)
  } finally {
    busy.value = null
  }
}
function hide(secret: VaultSecret) {
  const { [secret.name]: _, ...rest } = revealed.value
  revealed.value = rest
}

// ---- Add and edit ----
const editorOpen = ref(false)
const editing = ref<VaultSecret | null>(null)
const form = ref({ name: '', description: '', value: '' })
const saving = ref(false)
const formError = ref('')
function add() {
  editing.value = null
  form.value = { name: '', description: '', value: '' }
  formError.value = ''
  editorOpen.value = true
}
function edit(secret: VaultSecret) {
  // A credential is edited as its shape's form.
  if (secret.shape) {
    credentialName.value = secret.name
    credentialOpen.value = true
    return
  }
  editing.value = secret
  form.value = { name: secret.name, description: secret.description ?? '', value: '' }
  formError.value = ''
  editorOpen.value = true
}
async function save() {
  saving.value = true
  formError.value = ''
  try {
    const name = form.value.name.trim()
    // Editing with no new value keeps the current one.
    const value = form.value.value.length || !editing.value ? form.value.value : undefined
    await api.setSecret(props.projectId, session.environment, name, form.value.description.trim() || null, value)
    hide({ name } as VaultSecret)
    editorOpen.value = false
    toast.add({ title: editing.value ? `${name} is saved.` : `${name} is added.`, description: `In ${environmentName(session.environment)}'s vault.`, color: 'success', icon: 'check' })
    await load()
  } catch (e) {
    formError.value = errorText(e, 'The secret couldn\'t be saved.')
  } finally {
    saving.value = false
  }
}

// ---- Credentials: one secret of a shape's fields ----
const credentialOpen = ref(false)
const credentialName = ref<string | null>(null)
function addCredential() {
  credentialName.value = null
  credentialOpen.value = true
}
async function credentialSaved(name: string) {
  hide({ name } as VaultSecret)
  await load()
}
async function test(secret: VaultSecret) {
  busy.value = secret.name
  error.value = ''
  try {
    const result = await api.testCredential(props.projectId, session.environment, secret.name)
    toast.add({
      title: result.succeeded ? `${secret.name} signed in.` : `${secret.name} didn't sign in.`, description: result.message,
      color: result.succeeded ? 'success' : 'warning', icon: result.succeeded ? 'circle-check' : 'alert-triangle'
    })
  } catch (e) {
    error.value = errorText(e, `${secret.name} couldn't be tested.`)
  } finally {
    busy.value = null
  }
}

// ---- Delete ----
async function remove(secret: VaultSecret) {
  if (!confirm(`Delete ${secret.name} from ${environmentName(session.environment)}'s vault? Code that reads it gets nothing from then on. This can't be undone.`)) return
  busy.value = secret.name
  error.value = ''
  try {
    await api.deleteSecret(props.projectId, session.environment, secret.name)
    hide(secret)
    await load()
  } catch (e) {
    error.value = errorText(e, `${secret.name} couldn't be deleted.`)
  } finally {
    busy.value = null
  }
}

const example = `public class PaymentsController(IGearsVault vault) : ControllerBase
{
    [Authorize, HttpPost("charge")]
    public IActionResult Charge()
    {
        var apiKey = vault.Require("Stripe.ApiKey");
        ...
    }
}`
</script>

<template>
  <div class="flex flex-col gap-4">
    <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle><AlertAction><Button variant="ghost" size="icon-xs" aria-label="Dismiss" @click="error = ''"><Icon name="x" /></Button></AlertAction></Alert>

    <Card v-if="unavailable"><CardContent>
      <EmptyState icon="database-off" :title="`${environmentName(session.environment)} has no vault yet`" :description="unavailable" />
    </CardContent></Card>

    <template v-else>
      <Alert variant="warning" v-if="missing"><Icon name="alert-triangle" /><AlertTitle>{{ `${missing} ${missing === 1 ? 'secret has' : 'secrets have'} no value in ${environmentName(session.environment)}.` }}</AlertTitle><AlertDescription>{{ canEdit ? 'Promotion brings secrets\' names without their values. Set them here; until then the app gets nothing for them.' : 'A Builder sets them here; until then the app gets nothing for them.' }}</AlertDescription></Alert>

      <Card class="gap-0 py-0">
        <div class="flex flex-wrap gap-2 p-4">
          <InputGroup style="max-width: 22rem"><InputGroupAddon><Icon name="search" /></InputGroupAddon><InputGroupInput v-model="search" placeholder="Search names and descriptions" /></InputGroup>
          <span class="ms-auto text-sm text-muted-foreground self-center">
            {{ shown.length.toLocaleString() }} {{ shown.length === 1 ? 'secret' : 'secrets' }}
          </span>
          <Button v-if="canEdit" variant="outline" @click="addCredential"><Icon name="id-badge-2" />Add credential</Button>
          <Button v-if="canEdit" @click="add"><Icon name="plus" />Add secret</Button>
        </div>
        <div class="overflow-x-auto">
          <DataTable :rows="shown" :columns="columns" row-key="name" :loading="loading"
            :empty="search ? 'No secrets match.' : `${environmentName(session.environment)}'s vault is empty.`">
            <template #name-cell="{ row }">
              <div class="break-words"><span class="font-medium font-mono">{{ row.name }}</span>
                <Badge variant="info" v-if="row.shape" class="ms-1" title="A credential: its fields, as one secret"><Icon name="id-badge-2" />{{ shapeOf(row)?.name ?? row.shape }}</Badge>
              </div>
              <div v-if="row.description" class="text-sm text-muted-foreground">{{ row.description }}</div>
            </template>
            <template #value-cell="{ row }">
              <Badge variant="warning" v-if="!row.hasValue">Not set</Badge>
              <div v-else-if="row.name in revealed" class="flex items-center gap-1">
                <code class="break-words" style="white-space: pre-wrap; max-width: 28rem">{{ revealed[row.name] }}</code>
                <CopyButton icon-only :text="revealed[row.name] ?? ''" />
                <Button variant="ghost" size="icon-sm" aria-label="Hide the value" title="Hide" @click="hide(row)"><Icon name="eye-off" /></Button>
              </div>
              <div v-else class="flex items-center gap-1">
                <span class="text-muted-foreground" aria-label="Hidden">••••••••</span>
                <Button v-if="canEdit" variant="ghost" size="icon-sm"
                  :aria-label="`Reveal ${row.name}`" title="Reveal" @click="reveal(row)"><Spinner v-if="busy === row.name" /><Icon v-else name="eye" /></Button>
              </div>
            </template>
            <template #updatedAt-cell="{ row }">
              <div class="text-sm whitespace-nowrap">{{ row.updatedAt ? formatDate(row.updatedAt) : '—' }}</div>
              <div v-if="row.updatedBy" class="text-sm text-muted-foreground">{{ row.updatedBy }}</div>
            </template>
            <template #actions-cell="{ row }">
              <div v-if="canEdit" class="flex justify-end gap-1">
                <Button v-if="shapeOf(row)?.testable" variant="ghost" size="icon-sm"
                  :aria-label="`Test ${row.name}`" title="Test: sign in with it" @click="test(row)"><Spinner v-if="busy === row.name" /><Icon v-else name="plug-connected" /></Button>
                <Button variant="ghost" size="icon-sm" :aria-label="`Edit ${row.name}`" title="Edit" @click="edit(row)"><Icon name="pencil" /></Button>
                <Button variant="ghost" size="icon-sm" :disabled="busy === row.name"
                  :aria-label="`Delete ${row.name}`" title="Delete" @click="remove(row)" class="text-destructive"><Icon name="trash" /></Button>
              </div>
            </template>
          </DataTable>
        </div>
      </Card>

      <Card><CardHeader><CardTitle>Using secrets in the app</CardTitle><CardDescription>The app's code reads them by name; values are decrypted in the app, never sent to the browser.</CardDescription></CardHeader><CardContent>
        <p class="text-sm text-muted-foreground">
          Inject <code>IGearsVault</code> (in the API project's <code>GearsVault.cs</code>) and call <code>Get</code> or
          <code>Require</code>. Gears gives the app the environment's key when it starts the app.
        </p>
        <CodeView language="csharp" :code="example" class="mt-3" />
      </CardContent></Card>
    </template>

    <CredentialModal v-model:open="credentialOpen" :project-id="projectId" :name="credentialName" @saved="credentialSaved" />

    <Dialog v-model:open="editorOpen"><DialogContent class="sm:max-w-lg"><DialogHeader><DialogTitle>{{ editing ? `Edit ${editing.name}` : 'Add a secret' }}</DialogTitle></DialogHeader>
      <div class="flex flex-col gap-4">
        <Alert variant="destructive" v-if="formError"><Icon name="alert-circle" /><AlertTitle>{{ formError }}</AlertTitle></Alert>
        <FormField label="Name" description="Letters, digits, dots, dashes, underscores and colons, such as Stripe.ApiKey. Code reads it by this name." v-slot="{ attrs }">
          <Input v-bind="attrs" v-model="form.name" :disabled="!!editing" placeholder="Stripe.ApiKey" autofocus />
        </FormField>
        <FormField label="Description" description="What it's for. Promotion brings it to the next environment with the name." v-slot="{ attrs }">
          <Input v-bind="attrs" v-model="form.description" placeholder="The live API key for payments" />
        </FormField>
        <FormField label="Value" :description="editing ? (editing.hasValue ? 'Leave it empty to keep the current value.' : 'It has no value yet.') : 'Stored encrypted. It can be empty for now.'" v-slot="{ attrs }">
          <Textarea v-bind="attrs" v-model="form.value" :rows="3" autoresize class="font-mono" :placeholder="editing?.hasValue ? 'Unchanged' : ''" />
        </FormField>
      </div>
    <DialogFooter>
        <Button variant="ghost" @click="editorOpen = false">Cancel</Button>
        <Button :disabled="!form.name.trim()" @click="save"><Spinner v-if="saving" /><Icon v-else name="check" />{{ editing ? 'Save' : 'Add' }}</Button>
      </DialogFooter></DialogContent></Dialog>
  </div>
</template>
