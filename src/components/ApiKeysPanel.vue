<script setup lang="ts">
// The API Builder's Api Keys, for the environment selected in the top bar: keys that call its app's
// API from outside the Studio, through Gears (Authorization: Bearer gak_…). Each member makes and
// revokes their own user keys, which act as them within their role; Builders make service keys for
// services and automations; Owners also see and revoke everyone's. A key is shown once, when it's
// made; only its first characters are kept to recognize it. The Api Endpoints limit what keys reach.
// User keys and service keys have a tab each (`?tab=`); only Builders, who make service keys, have the second.
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Alert, AlertAction, AlertDescription, AlertTitle, Button, Card, CardDescription, CardHeader, CardTitle, CopyButton, DataTable, FormField, Icon, Input, Spinner, useToast, type TableColumn } from '@ternarytech-io/gears-ui'
import { api, errorText, formatDate, type ApiKey, type ApiKeyKind } from '../api'
import { environmentName, session } from '../session'
import { apiBase } from '../apiAddress'
import type { TabItem } from '../tabs'
import TabBar from './TabBar.vue'

const props = defineProps<{ projectId: string; canBuild: boolean; isOwner: boolean }>()
const toast = useToast()
const route = useRoute()
const router = useRouter()

const tabs: TabItem[] = [
  { label: 'User Keys', value: 'user', icon: 'user' },
  { label: 'Service Keys', value: 'service', icon: 'server' }
]
// The address keeps the tab, so a reload or a shared link opens it.
const tab = computed({
  get: () => props.canBuild && route.query.tab === 'service' ? 'service' : 'user',
  set: value => { router.replace({ query: { ...route.query, tab: value === 'user' ? undefined : value } }) }
})

const keys = ref<ApiKey[]>([])
const loading = ref(false)
const error = ref('')

async function load() {
  loading.value = true
  error.value = ''
  try {
    keys.value = await api.apiKeys(props.projectId, session.environment)
  } catch (e) {
    error.value = errorText(e, 'The keys couldn\'t be read.')
  } finally {
    loading.value = false
  }
}
const mine = computed(() => keys.value.filter(k => k.kind === 'User' && k.mine))
const services = computed(() => keys.value.filter(k => k.kind === 'Service'))
const others = computed(() => keys.value.filter(k => k.kind === 'User' && !k.mine))

// ---- Making a key: shown once ----
const names = ref<Record<ApiKeyKind, string>>({ User: '', Service: '' })
const created = ref<{ kind: ApiKeyKind; name: string; key: string } | null>(null)
const busy = ref<string | null>(null)
// Another environment: its keys, and the key just made is no longer shown.
watch(() => [props.projectId, session.environment], () => {
  created.value = null
  load()
}, { immediate: true })
async function create(kind: ApiKeyKind) {
  busy.value = kind
  error.value = ''
  try {
    const made = await api.createApiKey(props.projectId, session.environment, kind, names.value[kind])
    created.value = { kind, name: made.record.name, key: made.key }
    names.value[kind] = ''
    await load()
  } catch (e) {
    error.value = errorText(e, 'The key couldn\'t be made.')
  } finally {
    busy.value = null
  }
}
async function revoke(key: ApiKey) {
  if (!confirm(`Revoke ${key.name}? Anything using it stops working.`)) return
  busy.value = key.id
  error.value = ''
  try {
    await api.revokeApiKey(props.projectId, session.environment, key.id)
    if (created.value?.name === key.name) created.value = null
    await load()
    toast.add({ title: `Revoked ${key.name}.`, color: 'success' })
  } catch (e) {
    error.value = errorText(e, 'The key couldn\'t be revoked.')
  } finally {
    busy.value = null
  }
}

/**
 * The example: the environment's API at /{environment}/api/{interface}/{model} (apiAddress.ts; the
 * key names the project), with one of the environment's models (its route, api/{interface}/{model}),
 * or placeholders before anything is deployed there.
 */
const firstRoute = ref<string | null>(null)
watch(() => [props.projectId, session.environment] as const, async ([id, environment]) => {
  try {
    firstRoute.value = (await api.runtime(id, environment)).models[0]?.route ?? null
  } catch {
    firstRoute.value = null
  }
}, { immediate: true })
const address = computed(() => firstRoute.value
  ? `${apiBase(session.environment)}/${firstRoute.value.replace(/^api\//, '')}`
  : `${apiBase(session.environment)}/{interface}/{model}`)
const example = computed(() => created.value ? `curl -H "Authorization: Bearer ${created.value.key}" ${address.value}` : '')

const columns = (maker: boolean): TableColumn<ApiKey>[] => [
  { key: 'name', label: 'Name' },
  { key: 'prefix', label: 'Key' },
  ...(maker ? [{ key: 'createdBy', label: 'Made by' }] : []),
  { key: 'createdAt', label: 'Made' },
  { key: 'lastUsed', label: 'Last used' },
  { key: 'actions', label: '', align: 'end' as const }
]
</script>

<template>
  <div class="flex flex-col gap-4">
    <TabBar v-if="canBuild" v-model="tab" :items="tabs" />
    <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle><AlertAction><Button variant="ghost" size="icon-xs" aria-label="Dismiss" @click="error = ''"><Icon name="x" /></Button></AlertAction></Alert>

    <Alert variant="success" v-if="created"><Icon name="key" /><AlertTitle>{{ `Copy ${created.name} now. It won't be shown again.` }}</AlertTitle><AlertDescription>
      <div class="flex flex-col gap-2 mt-2">
        <div class="flex flex-wrap items-center gap-2">
          <code class="break-words">{{ created.key }}</code>
          <CopyButton variant="outline" icon-only size="icon-sm" :text="created.key" />
        </div>
        <div class="text-sm">
          Send it as <code>Authorization: Bearer …</code> to {{ environmentName(session.environment) }}'s app, for example:
          <code class="block break-words mt-1">{{ example }}</code>
        </div>
      </div>
    </AlertDescription><AlertAction><Button variant="ghost" size="icon-xs" aria-label="Dismiss" @click="created = null"><Icon name="x" /></Button></AlertAction></Alert>

    <Card v-if="tab === 'user'" class="gap-0 pb-0" data-testid="user-keys"><CardHeader class="border-b">
        <div class="w-full">
          <h3 class="font-heading text-base font-medium">Your keys</h3>
          <p class="text-sm text-muted-foreground">
            For your own scripts. They act as you, within your role on the project, and reach only what the Api Endpoints offer,
            in {{ environmentName(session.environment) }}.
          </p>
          <form class="flex flex-wrap items-end gap-2 mt-4" @submit.prevent="create('User')">
            <FormField label="Name" required class="flex-1" style="min-width: 15rem" v-slot="{ attrs }">
              <Input v-bind="attrs" v-model="names.User" placeholder="e.g. nightly export" required />
            </FormField>
            <Button type="submit"><Spinner v-if="busy === 'User'" /><Icon v-else name="plus" />Make a key</Button>
          </form>
        </div>
      </CardHeader>
      <DataTable :rows="mine" :columns="columns(false)" row-key="id" :loading="loading" :empty="`You have no keys for ${environmentName(session.environment)}.`" flush>
        <template #name-cell="{ row }"><span class="font-medium">{{ row.name }}</span></template>
        <template #prefix-cell="{ row }"><code class="text-muted-foreground">{{ row.prefix }}…</code></template>
        <template #createdAt-cell="{ row }">{{ formatDate(row.createdAt) }}</template>
        <template #lastUsed-cell="{ row }">{{ row.lastUsed ? formatDate(row.lastUsed) : 'Never' }}</template>
        <template #actions-cell="{ row }">
          <Button variant="ghost" size="sm" type="button" @click="revoke(row)" class="text-destructive"><Spinner v-if="busy === row.id" /><Icon v-else name="trash" />Revoke</Button>
        </template>
      </DataTable>
    </Card>

    <Card v-else class="gap-0 pb-0" data-testid="service-keys"><CardHeader class="border-b">
        <div class="w-full">
          <h3 class="font-heading text-base font-medium">Service keys</h3>
          <p class="text-sm text-muted-foreground">
            For a service or automation, not a person. They reach only what the Api Endpoints offer, in {{ environmentName(session.environment) }},
            and the app sees the service rather than a user.
          </p>
          <form class="flex flex-wrap items-end gap-2 mt-4" @submit.prevent="create('Service')">
            <FormField label="Name" required class="flex-1" style="min-width: 15rem" v-slot="{ attrs }">
              <Input v-bind="attrs" v-model="names.Service" placeholder="e.g. order sync" required />
            </FormField>
            <Button type="submit"><Spinner v-if="busy === 'Service'" /><Icon v-else name="plus" />Make a service key</Button>
          </form>
        </div>
      </CardHeader>
      <DataTable :rows="services" :columns="columns(true)" row-key="id" :loading="loading" :empty="`${environmentName(session.environment)} has no service keys.`" flush>
        <template #name-cell="{ row }"><span class="font-medium">{{ row.name }}</span></template>
        <template #prefix-cell="{ row }"><code class="text-muted-foreground">{{ row.prefix }}…</code></template>
        <template #createdAt-cell="{ row }">{{ formatDate(row.createdAt) }}</template>
        <template #lastUsed-cell="{ row }">{{ row.lastUsed ? formatDate(row.lastUsed) : 'Never' }}</template>
        <template #actions-cell="{ row }">
          <Button variant="ghost" size="sm" type="button" @click="revoke(row)" class="text-destructive"><Spinner v-if="busy === row.id" /><Icon v-else name="trash" />Revoke</Button>
        </template>
      </DataTable>
    </Card>

    <Card v-if="tab === 'user' && isOwner && others.length" class="gap-0 pb-0" data-testid="members-keys"><CardHeader class="border-b"><CardTitle>Members' keys</CardTitle><CardDescription>Other members' own keys. As an Owner you can revoke them.</CardDescription></CardHeader>
      <DataTable :rows="others" :columns="columns(true)" row-key="id" flush>
        <template #name-cell="{ row }"><span class="font-medium">{{ row.name }}</span></template>
        <template #prefix-cell="{ row }"><code class="text-muted-foreground">{{ row.prefix }}…</code></template>
        <template #createdAt-cell="{ row }">{{ formatDate(row.createdAt) }}</template>
        <template #lastUsed-cell="{ row }">{{ row.lastUsed ? formatDate(row.lastUsed) : 'Never' }}</template>
        <template #actions-cell="{ row }">
          <Button variant="ghost" size="sm" type="button" @click="revoke(row)" class="text-destructive"><Spinner v-if="busy === row.id" /><Icon v-else name="trash" />Revoke</Button>
        </template>
      </DataTable>
    </Card>
  </div>
</template>
