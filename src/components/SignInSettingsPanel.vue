<script setup lang="ts">
// Administration › Authentication › Settings (Authentication plan, AU3; once its own Sign-in
// page): the identity providers people sign in to the Studio with, and whether passwords are for
// break-glass admins only. An OpenID Connect provider is set up from its issuer (checked against
// its discovery document), the client id and secret Gears is registered under there, and the
// redirect URI shown here; the secret is never shown again. A SAML provider (AU6, Department and
// Enterprise) is set up from its metadata, and Gears' own metadata is registered there. Google,
// Microsoft Entra ID and GitHub (AU7) start from presets: Google and Entra are OpenID Connect
// providers with their own rules, and GitHub is OAuth.
import { computed, onMounted, ref } from 'vue'
import { Alert, AlertDescription, AlertTitle, Badge, Button, Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle, DataTable, Dropdown, FormField, Icon, Input, Spinner, Switch, Textarea, useToast, type DropdownItem, type TableColumn } from '@ternarytech-io/gears-ui'
import { api, errorText, type Discovery, type IdentityProvider, type IdentityProviderInput, type IdentityProviderKind, type IdentityProviderVendor, type SamlMetadata } from '../api'
import { session } from '../session'
import GroupMappingsPanel from './GroupMappingsPanel.vue'
import ScimPanel from './ScimPanel.vue'

interface Form {
  name: string; slug: string; enabled: boolean; issuer: string; clientId: string; clientSecret: string; scopes: string
  emailClaim: string; nameClaim: string; groupsClaim: string; justInTime: boolean; linkByVerifiedEmail: boolean
  allowedDomains: string; requiredAmr: string; acrValues: string; allowUnmapped: boolean; signOutAtProvider: boolean
  kind: IdentityProviderKind
  samlMetadataUrl: string; samlSsoUrl: string; samlSloUrl: string; samlCertificates: string; subjectAttribute: string; trustEmails: boolean
  vendor: IdentityProviderVendor; allowedTenants: string
}
type Preset = 'oidc' | 'google' | 'entra' | 'github' | 'saml'

const toast = useToast()
const providers = ref<IdentityProvider[]>([])
const breakGlassOnly = ref(false)
const ssoTokenDays = ref(90)
const requireSecondFactor = ref(false)
const savedTokenDays = ref(90)
const redirectBase = ref('')
const error = ref('')
const editing = ref<IdentityProvider | 'new' | null>(null)
const form = ref<Form>(blank('oidc'))
const formError = ref('')
const busy = ref(false)
const checking = ref(false)
const discovery = ref<Discovery | null>(null)

function blank(preset: Preset): Form {
  const kind: IdentityProviderKind = preset === 'saml' ? 'Saml' : preset === 'github' ? 'GitHub' : 'Oidc'
  const form: Form = {
    name: '', slug: '', enabled: true, issuer: '', clientId: '', clientSecret: '', scopes: 'openid profile email',
    emailClaim: 'email', nameClaim: 'name', groupsClaim: 'groups', justInTime: false, linkByVerifiedEmail: false,
    allowedDomains: '', requiredAmr: '', acrValues: '', allowUnmapped: false,
    // On for an organization's own OpenID Connect provider; Google and GitHub sign people out of
    // everything. SAML's single logout is off until it's set up at the provider too.
    signOutAtProvider: preset === 'oidc' || preset === 'entra',
    kind, samlMetadataUrl: '', samlSsoUrl: '', samlSloUrl: '', samlCertificates: '', subjectAttribute: '', trustEmails: false,
    vendor: 'Generic', allowedTenants: ''
  }
  if (preset === 'google')
    Object.assign(form, { name: 'Google', slug: 'google', issuer: 'https://accounts.google.com', vendor: 'Google', groupsClaim: 'hd' })
  else if (preset === 'entra')
    Object.assign(form, { name: 'Microsoft', slug: 'entra', issuer: 'https://login.microsoftonline.com/{tenant}/v2.0', vendor: 'Entra' })
  else if (preset === 'github')
    Object.assign(form, { name: 'GitHub', slug: 'github', issuer: 'https://github.com', scopes: 'read:user user:email read:org' })
  return form
}

/** Google's and Entra's issuers say whose provider it is; otherwise it stays what it was. */
function vendorOf(issuer: string, was: IdentityProviderVendor): IdentityProviderVendor {
  try {
    const host = new URL(issuer).host.toLowerCase()
    return host === 'accounts.google.com' ? 'Google' : host === 'login.microsoftonline.com' ? 'Entra' : was
  } catch {
    return was
  }
}
/** An Entra issuer anyone's tenant signs in to: organizations or common. */
const entraMultiTenant = computed(() => form.value.kind === 'Oidc' && vendorOf(form.value.issuer, form.value.vendor) === 'Entra'
  && /^\/(organizations|common)\//i.test((() => { try { return new URL(form.value.issuer).pathname } catch { return '' } })()))
const isGitHub = computed(() => form.value.kind === 'GitHub')
const isGoogle = computed(() => form.value.kind === 'Oidc' && vendorOf(form.value.issuer, form.value.vendor) === 'Google')

const addItems = computed<DropdownItem[][]>(() => [
  [
    { label: 'OpenID Connect', description: 'Pocket ID, Keycloak, Okta, Auth0 and others', icon: 'id', onSelect: () => add('oidc') },
    { label: 'Google', description: 'Google accounts and Workspace', icon: 'brand-google', onSelect: () => add('google') },
    { label: 'Microsoft Entra ID', description: 'Work and school accounts', icon: 'brand-windows', onSelect: () => add('entra') },
    { label: 'GitHub', description: 'github.com or GitHub Enterprise Server', icon: 'brand-github', onSelect: () => add('github') }
  ],
  [
    { label: 'SAML 2.0', icon: 'certificate', disabled: !samlIncluded.value, onSelect: () => add('saml'),
      description: samlIncluded.value ? 'FusionAuth, ADFS, Shibboleth and others' : 'Comes with the Department and Enterprise editions' }
  ]
])
const formTitle = computed(() => {
  if (editing.value !== 'new') return `Edit ${editing.value?.name ?? ''}`
  if (isSaml.value) return 'Add a SAML 2.0 provider'
  if (isGitHub.value) return 'Add GitHub'
  const vendor = vendorOf(form.value.issuer, form.value.vendor)
  return vendor === 'Google' ? 'Add Google' : vendor === 'Entra' ? 'Add Microsoft Entra ID' : 'Add an OpenID Connect provider'
})

/** SAML comes with the Department and Enterprise editions. */
const samlIncluded = computed(() => ['department', 'enterprise'].includes((session.license?.edition ?? '').toLowerCase()))
const isSaml = computed(() => form.value.kind === 'Saml')
const metadataXml = ref('')
const reading = ref(false)
const metadata = ref<SamlMetadata | null>(null)

/** Reads the provider's metadata, from its address or as pasted, and fills in what it says. */
async function readMetadata(pasted: boolean) {
  reading.value = true
  metadata.value = null
  formError.value = ''
  try {
    const read = await api.samlMetadata(pasted ? { xml: metadataXml.value } : { url: form.value.samlMetadataUrl.trim() })
    metadata.value = read
    if (read.ok) {
      const f = form.value
      f.issuer = read.entityId ?? f.issuer
      f.samlSsoUrl = read.ssoUrl ?? f.samlSsoUrl
      f.samlSloUrl = read.sloUrl ?? ''
      f.samlCertificates = read.certificates
      if (pasted) f.samlMetadataUrl = ''
    }
  } catch (e) {
    formError.value = errorText(e, 'The metadata couldn\'t be read.')
  } finally {
    reading.value = false
  }
}

const columns: TableColumn<IdentityProvider>[] = [
  { key: 'name', label: 'Provider' },
  { key: 'issuer', label: 'Issuer' },
  { key: 'signIn', label: 'New people' },
  { key: 'links', label: 'Linked users', align: 'end' },
  { key: 'mappings', label: 'Mappings', align: 'end' },
  { key: 'actions', label: '', align: 'end' }
]

async function load() {
  try {
    const [list, settings] = await Promise.all([api.identityProviders(), api.signInSettings()])
    providers.value = list
    breakGlassOnly.value = settings.passwordsForBreakGlassOnly
    requireSecondFactor.value = settings.requireSecondFactorForBreakGlass
    ssoTokenDays.value = savedTokenDays.value = settings.ssoTokenDays
    redirectBase.value = settings.redirectBase
  } catch (e) {
    error.value = errorText(e, 'The sign-in settings couldn\'t be read.')
  }
}
onMounted(load)

function add(preset: Preset) {
  editing.value = 'new'
  form.value = blank(preset)
  slugTouched.value = false
  formError.value = ''
  discovery.value = null
  metadata.value = null
  metadataXml.value = ''
}
function edit(p: IdentityProvider) {
  editing.value = p
  form.value = {
    name: p.name, slug: p.slug, enabled: p.enabled, issuer: p.issuer, clientId: p.clientId, clientSecret: '', scopes: p.scopes,
    emailClaim: p.emailClaim, nameClaim: p.nameClaim, groupsClaim: p.groupsClaim, justInTime: p.justInTime, linkByVerifiedEmail: p.linkByVerifiedEmail,
    allowedDomains: p.allowedDomains ?? '', requiredAmr: p.requiredAmr ?? '', acrValues: p.acrValues ?? '', allowUnmapped: p.allowUnmapped,
    signOutAtProvider: p.signOutAtProvider,
    kind: p.kind, samlMetadataUrl: p.saml?.metadataUrl ?? '', samlSsoUrl: p.saml?.ssoUrl ?? '', samlSloUrl: p.saml?.sloUrl ?? '',
    samlCertificates: p.saml?.certificates ?? '', subjectAttribute: p.saml?.subjectAttribute ?? '', trustEmails: p.saml?.trustEmails ?? false,
    vendor: p.vendor ?? 'Generic', allowedTenants: p.allowedTenants ?? ''
  }
  formError.value = ''
  discovery.value = null
  metadata.value = null
  metadataXml.value = ''
}

/** A slug from the name, until one's typed. */
function nameChanged() {
  if (editing.value === 'new' && !slugTouched.value)
    form.value.slug = form.value.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
}
const slugTouched = ref(false)

/** The provider being edited, once it's saved (mappings need its id). */
const saved = computed(() => editing.value !== null && editing.value !== 'new' ? editing.value : null)
const hasSecret = computed(() => editing.value !== null && editing.value !== 'new' && editing.value.hasSecret)
const redirectUri = computed(() => `${redirectBase.value}/api/auth/sso/${form.value.slug || '…'}/callback`)
// What to register at the provider for logout (AU5).
const logoutUris = computed(() => [
  { label: 'Post-logout redirect URI', value: `${redirectBase.value}/login`, description: 'Where its sign-out page sends people back to.' },
  { label: 'Back-channel logout URI', value: `${redirectBase.value}/api/auth/sso/${form.value.slug || '…'}/backchannel`, description: 'Its server posts here when someone signs out there. The one to rely on.' },
  { label: 'Front-channel logout URI', value: `${redirectBase.value}/api/auth/sso/${form.value.slug || '…'}/frontchannel`, description: 'For providers without back-channel logout (Entra). Best effort: browsers often block it.' }
])

function input(): IdentityProviderInput {
  const f = form.value
  const text = (value: string) => value.trim() || null
  return {
    name: f.name.trim(), slug: f.slug.trim(), enabled: f.enabled, issuer: f.issuer.trim(), clientId: f.clientId.trim(), clientSecret: text(f.clientSecret),
    scopes: text(f.scopes), emailClaim: text(f.emailClaim), nameClaim: text(f.nameClaim), groupsClaim: text(f.groupsClaim),
    justInTime: f.justInTime, linkByVerifiedEmail: f.linkByVerifiedEmail, allowedDomains: text(f.allowedDomains), requiredAmr: text(f.requiredAmr), acrValues: text(f.acrValues),
    allowUnmapped: f.allowUnmapped, signOutAtProvider: f.signOutAtProvider, kind: f.kind,
    vendor: f.kind === 'Oidc' ? vendorOf(f.issuer, f.vendor) : null, allowedTenants: entraMultiTenant.value ? text(f.allowedTenants) : null,
    ...(f.kind === 'GitHub' ? { requiredAmr: null, acrValues: null, signOutAtProvider: false, emailClaim: null, nameClaim: null, groupsClaim: null } : {}),
    ...(f.kind === 'Saml'
      ? {
          samlMetadataUrl: text(f.samlMetadataUrl), samlSsoUrl: text(f.samlSsoUrl), samlSloUrl: text(f.samlSloUrl),
          samlCertificates: text(f.samlCertificates), subjectAttribute: text(f.subjectAttribute), trustEmails: f.trustEmails,
          clientSecret: null, scopes: null, requiredAmr: null, acrValues: null
        }
      : {})
  }
}

// What a SAML provider is told about Gears: its entity id (by default its metadata's address),
// where answers go, its metadata, and its single logout.
const samlUris = computed(() => {
  const slug = form.value.slug || '…'
  return [
    { label: 'Gears\' metadata', value: `${redirectBase.value}/api/auth/sso/${slug}/metadata`, description: 'Give the provider this address, or the file at it: it has everything below, and Gears\' certificate.' },
    { label: 'Assertion consumer service (ACS)', value: `${redirectBase.value}/api/auth/sso/${slug}/acs`, description: 'Where the provider posts its answers (HTTP-POST).' },
    ...(form.value.signOutAtProvider ? [{ label: 'Single logout', value: `${redirectBase.value}/api/auth/sso/${slug}/slo`, description: 'Where its logout requests and answers go (HTTP-Redirect).' }] : [])
  ]
})
const defaultEntityId = computed(() => `${redirectBase.value}/api/auth/sso/${form.value.slug || '…'}/metadata`)

async function save() {
  busy.value = true
  formError.value = ''
  try {
    if (editing.value === 'new') await api.createIdentityProvider(input())
    else if (editing.value) await api.updateIdentityProvider(editing.value.id, input())
    toast.add({ title: `${form.value.name} is saved.`, color: 'success', icon: 'check' })
    editing.value = null
    await load()
  } catch (e) {
    formError.value = errorText(e, 'The identity provider couldn\'t be saved.')
  } finally {
    busy.value = false
  }
}

async function check() {
  checking.value = true
  discovery.value = null
  formError.value = ''
  try {
    discovery.value = await api.discover(form.value.issuer.trim())
  } catch (e) {
    formError.value = errorText(e, 'The issuer couldn\'t be checked.')
  } finally {
    checking.value = false
  }
}

async function remove(p: IdentityProvider) {
  const users = p.links ? ` ${p.links} user${p.links === 1 ? ' is' : 's are'} linked to it; anyone without a password or another link won't be able to sign in.` : ''
  if (!confirm(`Remove ${p.name}?${users} Turning it off keeps the links.`)) return
  error.value = ''
  try {
    await api.deleteIdentityProvider(p.id)
    await load()
  } catch (e) {
    error.value = errorText(e, 'The identity provider couldn\'t be removed.')
  }
}

async function setBreakGlassOnly(on: boolean) {
  error.value = ''
  try {
    breakGlassOnly.value = (await api.saveSignInSettings({ passwordsForBreakGlassOnly: on })).passwordsForBreakGlassOnly
  } catch (e) {
    breakGlassOnly.value = !on
    error.value = errorText(e, 'The setting couldn\'t be saved.')
  }
}

/** Break-glass admins sign in with an authenticator's code too (AU10). */
async function setRequireSecondFactor(on: boolean) {
  error.value = ''
  try {
    requireSecondFactor.value = (await api.saveSignInSettings({ requireSecondFactorForBreakGlass: on })).requireSecondFactorForBreakGlass
    // You may be one: then the Studio asks you to set it up.
    if (on) session.user = await api.me()
  } catch (e) {
    requireSecondFactor.value = !on
    error.value = errorText(e, 'The setting couldn\'t be saved.')
  }
}

/** How long access tokens last for identity-provider users (AU8). */
async function saveTokenDays() {
  error.value = ''
  try {
    const settings = await api.saveSignInSettings({ ssoTokenDays: Number(ssoTokenDays.value) })
    ssoTokenDays.value = savedTokenDays.value = settings.ssoTokenDays
    toast.add({ title: 'Saved.', color: 'success', icon: 'check' })
  } catch (e) {
    error.value = errorText(e, 'The setting couldn\'t be saved.')
  }
}

async function copy(text: string) {
  await navigator.clipboard.writeText(text)
  toast.add({ title: 'Copied.', color: 'success', icon: 'copy' })
}
// Examples for the address fields: in the script, as vue-tsc loses a FormField's slot props (attrs) when a // is in the field's tag.
const metadataExample = 'https://auth.example.com/samlv2/metadata/…'
const githubExample = 'https://github.com'
const issuerExample = 'https://id.example.com'
</script>

<template>
  <div class="flex flex-col gap-4">
    <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>

    <Card><CardHeader><CardTitle>Passwords</CardTitle><CardDescription>Who signs in with a password, and whether break-glass admins need a code too.</CardDescription></CardHeader><CardContent>
      <label class="flex items-center gap-2"><Switch :model-value="breakGlassOnly" @update:model-value="setBreakGlassOnly" /><span>Only break-glass admins sign in with a password</span></label>
      <p class="text-muted-foreground text-sm mt-2">
        Everyone else signs in through an identity provider. Break-glass admins always keep their password, so someone can sign in when a provider is down.
      </p>
      <label class="mt-4 flex items-center gap-2"><Switch :model-value="requireSecondFactor" @update:model-value="setRequireSecondFactor"
        data-testid="require-second-factor" /><span>Break-glass admins need a second factor</span></label>
      <p class="text-muted-foreground text-sm mt-2">
        A code from an authenticator app, after the password. One without an authenticator sets it up at their next sign-in, before anything else.
        Anyone else with a password can turn one on from Account.
      </p>
    </CardContent></Card>

    <Card><CardHeader><CardTitle>Access tokens</CardTitle><CardDescription>How long the CLI's tokens last.</CardDescription></CardHeader><CardContent>
      <FormField label="Tokens for people who sign in through an identity provider last"
        description="Their CLI tokens (gears login, or made on the Account page) stop working after this many days, so someone removed at the provider loses access in time. Older tokens stop too. Break-glass admins' tokens aren't limited." v-slot="{ attrs }">
        <div class="flex items-center gap-2">
          <Input v-bind="attrs" v-model="ssoTokenDays" type="number" min="1" max="365" class="w-auto" aria-label="Days" />
          <span>days</span>
          <Button variant="outline" :disabled="Number(ssoTokenDays) === savedTokenDays" @click="saveTokenDays">Save</Button>
        </div>
      </FormField>
    </CardContent></Card>

    <Card class="gap-0 pb-0"><CardHeader class="border-b">
        <CardTitle>Identity providers</CardTitle>
        <CardDescription>Each one is a button on the sign-in page. People link one from their Account page, or an admin lets it create users.</CardDescription>
        <CardAction v-if="editing === null"><Dropdown :items="addItems" align="end" icon="plus" label="Add a provider" color="primary" /></CardAction>
      </CardHeader>
      <DataTable :rows="providers" :columns="columns" empty="No identity providers yet." flush>
        <template #name-cell="{ row }">
          <div class="flex items-center gap-2">
            <span class="font-medium">{{ row.name }}</span>
            <Badge :variant="row.enabled ? 'success' : 'secondary'">{{ row.enabled ? 'On' : 'Off' }}</Badge>
            <Badge variant="secondary" v-if="row.kind === 'Saml'">SAML</Badge>
            <Badge variant="secondary" v-else-if="row.kind === 'GitHub'">GitHub</Badge>
            <Badge variant="secondary" v-else-if="row.vendor !== 'Generic'">{{ row.vendor === 'Entra' ? 'Entra ID' : row.vendor }}</Badge>
            <Badge variant="warning" v-if="!row.included">Not in this edition</Badge>
          </div>
          <div class="text-muted-foreground text-sm font-mono">{{ row.slug }}</div>
        </template>
        <template #issuer-cell="{ row }"><span class="font-mono text-sm">{{ row.issuer }}</span></template>
        <template #signIn-cell="{ row }">
          <span class="text-sm">{{ [row.justInTime ? 'Created at first sign-in' : null, row.linkByVerifiedEmail ? 'Linked by verified email' : null].filter(Boolean).join(', ') || 'Linked by hand' }}</span>
        </template>
        <template #links-cell="{ row }">{{ row.links }}</template>
        <template #mappings-cell="{ row }">{{ row.mappings }}</template>
        <template #actions-cell="{ row }">
          <div class="flex justify-end gap-1">
            <Button variant="ghost" size="sm" :aria-label="`Edit ${row.name}`" @click="edit(row)"><Icon name="pencil" />Edit</Button>
            <Button variant="ghost" size="sm" :aria-label="`Remove ${row.name}`" @click="remove(row)" class="text-destructive"><Icon name="trash" />Remove</Button>
          </div>
        </template>
      </DataTable>
    </Card>

    <Card v-if="editing"><CardHeader><CardTitle>{{ formTitle }}</CardTitle></CardHeader><CardContent>
      <Alert variant="destructive" v-if="formError" class="mb-4" style="white-space: pre-line"><Icon name="alert-circle" /><AlertTitle>{{ formError }}</AlertTitle></Alert>
      <div class="flex flex-col gap-4">
        <div class="flex gap-4">
          <FormField label="Name" description="On the sign-in button." required class="flex-1" v-slot="{ attrs }">
            <Input v-bind="attrs" v-model="form.name" aria-label="Name" @update:model-value="nameChanged" />
          </FormField>
          <FormField label="Slug" description="In its addresses." required class="flex-1" v-slot="{ attrs }">
            <Input v-bind="attrs" v-model="form.slug" class="font-mono" aria-label="Slug" @update:model-value="slugTouched = true" />
          </FormField>
        </div>

        <template v-if="isSaml">
          <FormField label="The provider's metadata" description="Its address (FusionAuth: Tenants › SAML, or the application's SAML tab), to fill in what follows." v-slot="{ attrs }">
            <div class="flex gap-2">
              <Input v-bind="attrs" v-model="form.samlMetadataUrl" class="font-mono flex-1" :placeholder="metadataExample" aria-label="Metadata address" />
              <Button variant="outline" :disabled="!form.samlMetadataUrl.trim()" @click="readMetadata(false)"><Spinner v-if="reading" /><Icon v-else name="download" />Read</Button>
            </div>
          </FormField>
          <details>
            <summary class="text-muted-foreground">Or paste the metadata</summary>
            <div class="flex flex-col gap-2 mt-2">
              <Textarea v-model="metadataXml" :rows="5" class="font-mono text-sm" aria-label="Metadata XML" />
              <div><Button variant="outline" :disabled="!metadataXml.trim()" @click="readMetadata(true)"><Spinner v-if="reading" /><Icon v-else name="file-import" />Read</Button></div>
            </div>
          </details>
          <Alert variant="success" v-if="metadata?.ok"><Icon name="check" /><AlertTitle>The metadata has what Gears needs.</AlertTitle><AlertDescription>{{ `${metadata.certificateDetails.length} signing certificate${metadata.certificateDetails.length === 1 ? '' : 's'}; ${metadata.sloUrl ? 'single logout offered' : 'no single logout'}.` }}</AlertDescription></Alert>
          <Alert variant="destructive" v-else-if="metadata"><Icon name="alert-circle" /><AlertTitle>The metadata isn't ready for Gears.</AlertTitle><AlertDescription>{{ metadata.problems.join(' ') }}</AlertDescription></Alert>

          <FormField label="The provider's entity id" required v-slot="{ attrs }">
            <Input v-bind="attrs" v-model="form.issuer" class="font-mono" aria-label="Entity id" />
          </FormField>
          <FormField label="Single sign-on address" description="HTTP-Redirect: Gears sends its signed requests here." required v-slot="{ attrs }">
            <Input v-bind="attrs" v-model="form.samlSsoUrl" class="font-mono" aria-label="Single sign-on address" />
          </FormField>
          <FormField label="Signing certificates" description="Base64 or PEM. Gears trusts only these: when the provider changes its certificate, read its metadata again." required v-slot="{ attrs }">
            <Textarea v-bind="attrs" v-model="form.samlCertificates" :rows="3" class="font-mono text-sm" aria-label="Signing certificates" />
          </FormField>
          <ul v-if="saved?.saml?.certificateDetails.length && form.samlCertificates === saved.saml.certificates" class="text-sm text-muted-foreground">
            <li v-for="c in saved.saml.certificateDetails" :key="c.thumbprint">{{ c.subject }}, until {{ new Date(c.notAfter).toLocaleDateString() }}</li>
          </ul>

          <FormField label="Gears' entity id" :description="`What the provider knows Gears by. Empty for ${defaultEntityId}.`" v-slot="{ attrs }">
            <Input v-bind="attrs" v-model="form.clientId" class="font-mono" :placeholder="defaultEntityId" aria-label="Gears' entity id" />
          </FormField>
          <FormField v-for="uri in samlUris" :key="uri.label" :label="uri.label" :description="uri.description" v-slot="{ attrs }">
            <div class="flex gap-2">
              <Input v-bind="attrs" :model-value="uri.value" readonly class="font-mono flex-1" :aria-label="uri.label" />
              <Button variant="outline" :disabled="!form.slug" @click="copy(uri.value)"><Icon name="copy" />Copy</Button>
            </div>
          </FormField>

          <label class="flex items-start gap-2"><Switch class="mt-0.5" v-model="form.signOutAtProvider" /><span>Single logout<span class="block text-sm text-muted-foreground">Signing out of Gears signs out at the provider, and the provider's signed logout requests end Gears sessions. Register the single logout address there too.</span></span></label>
          <FormField v-if="form.signOutAtProvider" label="The provider's single logout address" description="HTTP-Redirect." required v-slot="{ attrs }">
            <Input v-bind="attrs" v-model="form.samlSloUrl" class="font-mono" aria-label="The provider's single logout address" />
          </FormField>
          <label class="flex items-start gap-2"><Switch class="mt-0.5" v-model="form.trustEmails" /><span>Count its emails as verified<span class="block text-sm text-muted-foreground">SAML doesn't say whether an email is the user's. Turn this on only if the provider checks them: linking by email and email domains need it.</span></span></label>
        </template>

        <template v-else>
        <FormField v-if="isGitHub" label="GitHub's address" required
          description="https://github.com, or your GitHub Enterprise Server. Register an OAuth app there (Settings › Developer settings › OAuth Apps) with the redirect URI below." v-slot="{ attrs }">
          <Input v-bind="attrs" v-model="form.issuer" class="font-mono" :placeholder="githubExample" aria-label="GitHub's address" />
        </FormField>
        <template v-else>
        <FormField label="Issuer" required
          :description="isGoogle ? 'Register Gears in the Google Cloud console (APIs & Services › Credentials › OAuth client ID, a web application).'
            : 'The provider\'s address, as its discovery document names it (Pocket ID: its URL; Entra: https://login.microsoftonline.com/{tenant id}/v2.0, or organizations for any tenant).'" v-slot="{ attrs }">
          <div class="flex gap-2">
            <Input v-bind="attrs" v-model="form.issuer" class="font-mono flex-1" :placeholder="issuerExample" aria-label="Issuer" />
            <Button variant="outline" :disabled="!form.issuer.trim()" @click="check"><Spinner v-if="checking" /><Icon v-else name="plug-connected" />Check</Button>
          </div>
        </FormField>
        <Alert variant="success" v-if="discovery?.ok"><Icon name="check" /><AlertTitle>The provider answers, and offers what Gears needs.</AlertTitle><AlertDescription>{{ `${discovery.keys} signing key${discovery.keys === 1 ? '' : 's'}; ${discovery.pkce ? 'PKCE' : 'no PKCE'}; logout: ${[discovery.backChannelLogout ? 'back-channel' : null, discovery.frontChannelLogout ? 'front-channel' : null, discovery.endSessionEndpoint ? 'sign-out page' : null].filter(Boolean).join(', ') || 'none'}.` }}</AlertDescription></Alert>
        <Alert variant="destructive" v-else-if="discovery"><Icon name="alert-circle" /><AlertTitle>The provider isn't ready for Gears.</AlertTitle><AlertDescription>{{ discovery.problems.join(' ') }}</AlertDescription></Alert>
        <FormField v-if="entraMultiTenant" label="Allowed tenants" required
          description="The directory (tenant) ids whose people may sign in, separated by spaces. Tokens from any other tenant are refused." v-slot="{ attrs }">
          <Input v-bind="attrs" v-model="form.allowedTenants" class="font-mono" placeholder="00000000-0000-0000-0000-000000000000" aria-label="Allowed tenants" />
        </FormField>
        <Alert variant="info" v-if="form.vendor === 'Entra' || vendorOf(form.issuer, form.vendor) === 'Entra'"><Icon name="info-circle" /><AlertTitle>Entra: people are known by their object id.</AlertTitle><AlertDescription>For groups, add the groups claim in the app's Token configuration (group ids). Past 200 groups Gears reads them from Microsoft Graph, which needs the GroupMember.Read.All permission.</AlertDescription></Alert>
        <Alert variant="info" v-if="isGoogle"><Icon name="info-circle" /><AlertTitle>Google: the groups are the Workspace domain.</AlertTitle><AlertDescription>Google sends no groups. Map the Workspace domain (the hd claim, such as example.com) to roles; personal Gmail accounts have none.</AlertDescription></Alert>
        </template>
        <Alert variant="info" v-if="isGitHub"><Icon name="info-circle" /><AlertTitle>GitHub: people are known by their user id.</AlertTitle><AlertDescription>Their groups are their organizations (acme) and teams (acme/ops). The read:org scope is needed for them, and an organization may need to grant the app access.</AlertDescription></Alert>

        <FormField label="Redirect URI" description="Register this at the provider, for the client below." v-slot="{ attrs }">
          <div class="flex gap-2">
            <Input v-bind="attrs" :model-value="redirectUri" readonly class="font-mono flex-1" aria-label="Redirect URI" />
            <Button variant="outline" :disabled="!form.slug" @click="copy(redirectUri)"><Icon name="copy" />Copy</Button>
          </div>
        </FormField>
        <div class="flex gap-4">
          <FormField label="Client ID" required class="flex-1" v-slot="{ attrs }">
            <Input v-bind="attrs" v-model="form.clientId" class="font-mono" autocomplete="off" aria-label="Client ID" />
          </FormField>
          <FormField label="Client secret" :description="hasSecret ? 'Saved: empty keeps it.' : 'Gears signs in as a confidential client.'" class="flex-1" v-slot="{ attrs }">
            <Input v-bind="attrs" v-model="form.clientSecret" type="password" autocomplete="off" :placeholder="hasSecret ? '••••••••' : ''" aria-label="Client secret" />
          </FormField>
        </div>

        <details v-if="!isGitHub">
          <summary class="text-muted-foreground">Logout</summary>
          <div class="flex flex-col gap-4 mt-4">
            <label class="flex items-start gap-2"><Switch class="mt-0.5" v-model="form.signOutAtProvider" /><span>Signing out of Gears signs out at the provider too<span class="block text-sm text-muted-foreground">Goes on to its sign-out page. Turn it off for providers people use for more than Gears, such as Google.</span></span></label>
            <FormField v-for="uri in logoutUris" :key="uri.label" :label="uri.label" :description="uri.description" v-slot="{ attrs }">
              <div class="flex gap-2">
                <Input v-bind="attrs" :model-value="uri.value" readonly class="font-mono flex-1" :aria-label="uri.label" />
                <Button variant="outline" :disabled="!form.slug" @click="copy(uri.value)"><Icon name="copy" />Copy</Button>
              </div>
            </FormField>
          </div>
        </details>
        </template>

        <label class="flex items-center gap-2"><Switch v-model="form.justInTime" /><span>Create a Gears user at someone's first sign-in</span></label>
        <label v-if="form.justInTime" class="flex items-start gap-2"><Switch class="mt-0.5" v-model="form.allowUnmapped" /><span>Let in people it created whose groups match no mapping<span class="block text-sm text-muted-foreground">Off: once it has group mappings, only people in a mapped group are created and let in. People linked by hand always are.</span></span></label>
        <label class="flex items-center gap-2"><Switch v-model="form.linkByVerifiedEmail" /><span>Link an existing user with the same verified email</span></label>
        <FormField label="Allowed email domains"
          description="For new users and linking by email: example.com, example.org. Needed for linking by email. At providers anyone can join (Google, GitHub, Entra for any tenant), new users need a domain here or a mapped group. With domains, the email must be verified (Google: the Workspace domain)." v-slot="{ attrs }">
          <Input v-bind="attrs" v-model="form.allowedDomains" placeholder="example.com" aria-label="Allowed email domains" />
        </FormField>

        <details>
          <summary class="text-muted-foreground">{{ isSaml ? 'Attributes' : isGitHub ? 'Scopes' : 'Claims, scopes and a second factor' }}</summary>
          <div class="flex flex-col gap-4 mt-4">
            <FormField v-if="!isSaml" label="Scopes" v-slot="{ attrs }">
              <Input v-bind="attrs" v-model="form.scopes" class="font-mono" aria-label="Scopes" />
            </FormField>
            <div v-if="!isGitHub" class="flex gap-4">
              <FormField :label="isSaml ? 'Email attribute' : 'Email claim'" class="flex-1" v-slot="{ attrs }"><Input v-bind="attrs" v-model="form.emailClaim" class="font-mono" aria-label="Email claim" /></FormField>
              <FormField :label="isSaml ? 'Name attribute' : 'Name claim'" class="flex-1" v-slot="{ attrs }"><Input v-bind="attrs" v-model="form.nameClaim" class="font-mono" aria-label="Name claim" /></FormField>
              <FormField :label="isSaml ? 'Groups attribute' : 'Groups claim'" class="flex-1" v-slot="{ attrs }"><Input v-bind="attrs" v-model="form.groupsClaim" class="font-mono" aria-label="Groups claim" /></FormField>
            </div>
            <FormField v-if="isSaml" label="Subject attribute"
              description="The attribute holding the user's immutable id. Empty for the persistent NameID (FusionAuth: the user's id). Never an email." v-slot="{ attrs }">
              <Input v-bind="attrs" v-model="form.subjectAttribute" class="font-mono" aria-label="Subject attribute" />
            </FormField>
            <template v-if="!isSaml && !isGitHub">
            <FormField label="Require a second factor (amr)" description="A token must carry one of these amr values, such as mfa, otp or hwk. Empty for no requirement." v-slot="{ attrs }">
              <Input v-bind="attrs" v-model="form.requiredAmr" class="font-mono" aria-label="Required amr values" />
            </FormField>
            <FormField label="acr_values" description="Asked of the provider at sign-in, if it needs one for a second factor." v-slot="{ attrs }">
              <Input v-bind="attrs" v-model="form.acrValues" class="font-mono" aria-label="acr_values" />
            </FormField>
            </template>
          </div>
        </details>

        <label class="flex items-center gap-2"><Switch v-model="form.enabled" /><span>On: show it on the sign-in page</span></label>

        <GroupMappingsPanel v-if="saved" :key="saved.id" :provider-id="saved.id" :groups-claim="form.groupsClaim || 'groups'"
          class="border-t pt-4" @changed="load" />
        <ScimPanel v-if="saved" :key="`scim-${saved.id}`" :provider="saved" class="border-t pt-4" @changed="load" />
        <p v-if="!saved" class="text-muted-foreground text-sm">Save the provider to map its groups to Gears groups and admin, and to provision over SCIM.</p>
      </div>
      <div class="flex justify-end gap-2 mt-4">
        <Button variant="ghost" @click="editing = null">Cancel</Button>
        <Button @click="save"><Spinner v-if="busy" /><Icon v-else name="device-floppy" />Save</Button>
      </div>
    </CardContent></Card>
  </div>
</template>
