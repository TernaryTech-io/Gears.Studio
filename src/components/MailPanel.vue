<script setup lang="ts">
// Mail: the mail server of the environment selected, which its workflows' Email
// nodes send through. Each environment has its own (Development can send to a mail catcher), kept
// by Gears rather than in git, so promotion doesn't bring it. The password is a secret in the
// environment's Vault, picked here by name. Builders and up set it up, save it
// from the footer bar, and send a test email to themselves. Changes not saved are kept in this
// browser, for each environment.
import { computed, ref, watch } from 'vue'
import { Alert, AlertAction, AlertDescription, AlertTitle, Button, Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle, FormField, Icon, Input, SelectMenu, Spinner, Switch, useToast } from '@ternarytech-io/gears-ui'
import { api, errorText, formatDate, type MailSecurity, type MailServerInfo, type MailServerSettings } from '../api'
import { draftKey, useEditorDraft } from '../editorDraft'
import { environmentName, session } from '../session'
import DraftNotice from './DraftNotice.vue'
import SaveBuildGroup from './SaveBuildGroup.vue'
import SectionActions from './SectionActions.vue'

const props = defineProps<{ projectId: string; canEdit: boolean }>()
const toast = useToast()

const info = ref<MailServerInfo | null>(null)
const secrets = ref<string[]>([])
const error = ref('')
const loading = ref(false)
const saving = ref(false)
const testing = ref(false)

const blank = (): MailServerSettings => ({ host: '', port: 587, security: 'Auto', user: null, passwordSecret: null, fromAddress: '', fromName: null })
const form = ref<MailServerSettings>(blank())
const signIn = ref(true)
/** The environment the form holds: the one selected, once its server is read. */
const read = ref<string | null>(null)

async function load() {
  const slug = session.environment
  loading.value = true
  error.value = ''
  info.value = null
  read.value = null
  try {
    const [server, vault] = await Promise.all([
      api.mailServer(props.projectId, slug),
      api.vault(props.projectId, slug).catch(() => null)
    ])
    // Another environment was selected meanwhile: its own load fills the form.
    if (slug !== session.environment) return
    info.value = server
    read.value = slug
    secrets.value = vault?.secrets.map(s => s.name) ?? []
    hold(saved.value)
    draft.check()
  } catch (e) {
    if (slug === session.environment) error.value = errorText(e, 'The mail server couldn\'t be read.')
  } finally {
    if (slug === session.environment) loading.value = false
  }
}

const environment = computed(() => environmentName(session.environment))
const configured = computed(() => !!info.value?.settings)
// What's saved, as the form holds it: a blank one, signing in, when there's no server yet.
interface Held { settings: MailServerSettings; signIn: boolean }
const saved = computed<Held>(() => {
  const settings = info.value?.settings
  return { settings: settings ? { ...settings } : blank(), signIn: settings ? !!settings.user : true }
})
const held = (): Held => ({ settings: form.value, signIn: signIn.value })
function hold(value: Held) {
  form.value = { ...value.settings }
  signIn.value = value.signIn
}
const dirty = computed(() => !!info.value && JSON.stringify(normalized(held())) !== JSON.stringify(normalized(saved.value)))
const draft = useEditorDraft<Held>(() => props.canEdit && read.value ? draftKey(props.projectId, 'mail', read.value) : null,
  held, () => info.value && JSON.stringify(saved.value), () => dirty.value, hold)
// Another environment's server: what was changed in the last one is kept first.
watch(() => session.environment, () => { draft.flush(); void load() })
void load()

function discard() {
  draft.clear()
  hold(saved.value)
  error.value = ''
}
/** Why it can't be saved yet, if it can't. */
const blocked = computed(() => {
  const s = normalized(held())
  if (!s.host) return 'The server needs a host name'
  if (!Number.isInteger(s.port) || s.port < 1 || s.port > 65535) return 'The port is 1 to 65535'
  return s.fromAddress ? '' : 'Emails need a from address'
})

const securityItems: { label: string; value: MailSecurity; description: string }[] = [
  { label: 'Automatic', value: 'Auto', description: 'TLS on port 465; otherwise STARTTLS when the server offers it' },
  { label: 'STARTTLS', value: 'StartTls', description: 'Required, usually on port 587' },
  { label: 'TLS', value: 'Tls', description: 'From the start, usually on port 465' },
  { label: 'None', value: 'None', description: 'Only for a mail catcher on this machine or network' }
]
const secretItems = computed(() => {
  const items: { label: string; value: string; icon?: string; description?: string }[] = secrets.value.map(name => ({ label: name, value: name, icon: 'key' }))
  const current = form.value.passwordSecret
  if (current && !secrets.value.includes(current))
    items.unshift({ label: current, value: current, icon: 'alert-triangle', description: `Not in ${environment.value}'s Vault` })
  return [{ label: 'None', value: '' }, ...items]
})

function normalized({ settings: f, signIn }: Held): MailServerSettings {
  return {
    host: f.host.trim(),
    port: Number(f.port) || 0,
    security: f.security,
    user: signIn && f.user?.trim() ? f.user.trim() : null,
    passwordSecret: signIn && f.user?.trim() && f.passwordSecret ? f.passwordSecret : null,
    fromAddress: f.fromAddress.trim(),
    fromName: f.fromName?.trim() || null
  }
}

async function save() {
  const slug = session.environment
  saving.value = true
  error.value = ''
  try {
    const result = await api.saveMailServer(props.projectId, slug, normalized(held()))
    toast.add({ title: 'The mail server is saved.', description: `${environmentName(slug)}'s Email nodes send through it.`, color: 'success', icon: 'check' })
    // Another environment was selected meanwhile: the form holds its server now.
    if (slug !== session.environment) return
    info.value = result
    hold(saved.value)
    draft.clear()
  } catch (e) {
    error.value = errorText(e, 'The mail server couldn\'t be saved.')
  } finally {
    saving.value = false
  }
}

async function test() {
  testing.value = true
  error.value = ''
  try {
    const sent = await api.testMailServer(props.projectId, session.environment)
    toast.add({ title: `A test email is on its way to ${sent.to}.`, description: `${sent.server} took it.`, color: 'success', icon: 'mail-check' })
  } catch (e) {
    error.value = errorText(e, 'The test email couldn\'t be sent.')
  } finally {
    testing.value = false
  }
}

async function remove() {
  if (!confirm(`Remove ${environment.value}'s mail server? Its workflows' Email nodes fail until one is set up again.`)) return
  saving.value = true
  error.value = ''
  try {
    await api.deleteMailServer(props.projectId, session.environment)
    draft.clear()
    await load()
  } catch (e) {
    error.value = errorText(e, 'The mail server couldn\'t be removed.')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <SectionActions v-if="canEdit" :status="!info ? undefined : dirty ? blocked || 'Unsaved changes' : configured ? 'Saved' : 'No mail server yet'">
    <SaveBuildGroup :project-id="projectId" :dirty="dirty" :busy="saving" :save-disabled="!!blocked || loading" @save="save" @discard="discard" />
  </SectionActions>

  <div class="flex flex-col gap-4">
    <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle><AlertAction><Button variant="ghost" size="icon-xs" aria-label="Dismiss" @click="error = ''"><Icon name="x" /></Button></AlertAction></Alert>
    <Alert variant="warning" v-if="info?.problem"><Icon name="alert-triangle" /><AlertTitle>{{ info.problem }}</AlertTitle><AlertDescription>Set its value in the Vault (Environment › Vault) for this environment.</AlertDescription></Alert>

    <DraftNotice :draft="draft" what="the mail server" @discard="discard" />

    <Card data-testid="mail-server"><CardHeader><CardTitle>Mail server</CardTitle><CardDescription>{{ !info ? undefined : configured ? `${environment}'s Email nodes send through it.` : `${environment} has no mail server yet, so its Email nodes fail. Set one up here.` }}</CardDescription></CardHeader><CardContent>
      <p v-if="!info" class="text-sm text-muted-foreground">{{ loading ? 'Loading…' : '' }}</p>
      <div v-else class="grid grid-cols-12 gap-4">
        <div class="col-span-12 md:col-span-8">
          <FormField label="Server" description="The SMTP server's host name." required v-slot="{ attrs }">
            <Input v-bind="attrs" v-model="form.host" placeholder="smtp.example.com" :disabled="!canEdit || loading" />
          </FormField>
        </div>
        <div class="col-span-12 md:col-span-4">
          <FormField label="Port" description="Usually 587, or 465." required v-slot="{ attrs }">
            <Input v-bind="attrs" v-model.number="form.port" type="number" min="1" max="65535" :disabled="!canEdit || loading" />
          </FormField>
        </div>
        <div class="col-span-12 md:col-span-8">
          <FormField label="Security">
            <SelectMenu v-model="form.security" :items="securityItems" :disabled="!canEdit || loading" aria-label="Security" />
          </FormField>
        </div>
        <div class="col-span-12">
          <label class="flex items-center gap-2"><Switch v-model="signIn" :disabled="!canEdit || loading" /><span>Sign in to the server</span></label>
        </div>
        <template v-if="signIn">
          <div class="col-span-12 md:col-span-6">
            <FormField label="User" v-slot="{ attrs }">
              <Input v-bind="attrs" :model-value="form.user ?? ''" placeholder="orders@example.com" :disabled="!canEdit || loading" @update:model-value="v => form.user = String(v ?? '')" />
            </FormField>
          </div>
          <div class="col-span-12 md:col-span-6">
            <FormField label="Password" :description="`A secret in ${environment}'s Vault: each environment has its own.`">
              <SelectMenu :model-value="form.passwordSecret ?? ''" :items="secretItems" :disabled="!canEdit || loading" aria-label="Password"
                @update:model-value="v => form.passwordSecret = v ? String(v) : null" />
            </FormField>
          </div>
        </template>
        <div class="col-span-12 md:col-span-6">
          <FormField label="From address" description="The address emails come from." required v-slot="{ attrs }">
            <Input v-bind="attrs" v-model="form.fromAddress" placeholder="orders@example.com" :disabled="!canEdit || loading" />
          </FormField>
        </div>
        <div class="col-span-12 md:col-span-6">
          <FormField label="From name" v-slot="{ attrs }">
            <Input v-bind="attrs" :model-value="form.fromName ?? ''" placeholder="Example Shop" :disabled="!canEdit || loading" @update:model-value="v => form.fromName = String(v ?? '')" />
          </FormField>
        </div>
      </div>
      <div v-if="info?.updatedAt" class="text-sm text-muted-foreground mt-4">
        Changed {{ formatDate(info.updatedAt) }}<template v-if="info.updatedBy"> by {{ info.updatedBy }}</template>.
      </div>
      
    </CardContent><CardFooter class="border-t" v-if="canEdit">
        <div class="flex w-full flex-wrap gap-2">
          <Button variant="outline" :disabled="!configured || dirty || testing"
            :title="dirty ? 'Save first' : 'Sends a test email to you'" @click="test"><Spinner v-if="testing" /><Icon v-else name="send" />Send a test email</Button>
          <Button v-if="configured" variant="ghost" class="ms-auto text-destructive" :disabled="saving" @click="remove"><Icon name="trash" />Remove</Button>
        </div>
      </CardFooter></Card>

    <Card><CardHeader><CardTitle>Sending from a workflow</CardTitle></CardHeader><CardContent>
      <p class="text-sm text-muted-foreground mb-2">
        A workflow's <strong>Email</strong> node sends through the mail server of the environment it runs in, so
        Development can send to a test inbox and Production to customers. An Execute step never sends: it shows what a run would send.
      </p>
      <p class="text-sm text-muted-foreground">
        For Development, a mail catcher such as Mailpit on <code>localhost</code> port <code>1025</code>, with Security set to None
        and no sign-in, keeps test emails from leaving the machine.
      </p>
    </CardContent></Card>
  </div>
</template>
