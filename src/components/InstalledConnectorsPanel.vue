<script setup lang="ts">
// Administration › Settings › Connectors (Connectors C5): connector packages installed for the whole install,
// from the package feeds. An installed connector runs inside the Gears server (its storages in the
// File Explorer, its database kinds, credential tests and pickers) for the projects that add it, so
// only an administrator installs one: the page shows each package's id, version, authors and feed.
// Several versions of one package can be installed side by side; a project pins the one it adds.
// A version a project uses can't be removed.
import { computed, onMounted, ref } from 'vue'
import { Alert, AlertAction, AlertTitle, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, FormField, Icon, Input, SelectMenu, Spinner, useToast } from '@ternarytech-io/gears-ui'
import { api, errorText, formatDate, type ConnectorInfo, type InstalledConnectorView, type PackageFeed } from '../api'

const toast = useToast()
const installed = ref<InstalledConnectorView[]>([])
const feeds = ref<PackageFeed[]>([])
const error = ref('')
const loading = ref(false)

async function load() {
  loading.value = true
  try {
    installed.value = await api.installedConnectors()
  } catch (e) {
    error.value = errorText(e, 'The installed connectors couldn\'t be read.')
  } finally {
    loading.value = false
  }
}
onMounted(async () => {
  await load()
  feeds.value = await api.packageFeeds().catch(() => [])
})

// ---- Install ----
const form = ref({ id: '', version: '', feed: '' })
const installing = ref(false)
const installError = ref('')
const feedItems = computed(() => [{ label: 'The first that has it', value: '' }, ...feeds.value.map(f => ({ label: f.name, value: f.name, description: f.source }))])

async function install() {
  installing.value = true
  installError.value = ''
  try {
    const view = await api.installConnector(form.value.id.trim(), form.value.version.trim() || null, form.value.feed || null)
    toast.add({ title: `Installed ${view.package.id} ${view.package.version}.`, description: 'Builders can add it to their projects now.', color: 'success', icon: 'check' })
    form.value = { id: '', version: '', feed: '' }
    await load()
  } catch (e) {
    installError.value = errorText(e, 'It couldn\'t be installed.')
  } finally {
    installing.value = false
  }
}

// ---- Remove ----
const removing = ref<string | null>(null)
async function remove(view: InstalledConnectorView) {
  if (!confirm(`Remove ${view.package.id} ${view.package.version}? Projects can't add it any more, and the server stops running it. Its files go once the server no longer holds them.`)) return
  removing.value = `${view.package.id}@${view.package.version}`
  try {
    await api.removeInstalledConnector(view.package.id, view.package.version)
    toast.add({ title: `Removed ${view.package.id} ${view.package.version}.`, color: 'success', icon: 'check' })
    await load()
  } catch (e) {
    error.value = errorText(e, 'It couldn\'t be removed.')
  } finally {
    removing.value = null
  }
}

/** What a connector provides, as short labels. */
function provides(connector: ConnectorInfo) {
  const parts: string[] = []
  if (connector.credentials.length) parts.push(connector.credentials.length === 1 ? 'Credentials' : `${connector.credentials.length} credential shapes`)
  for (const storage of connector.storages) parts.push(`Storage: ${storage.name}`)
  for (const database of connector.databases ?? []) parts.push(`Database: ${database.name} (${database.provider})`)
  if (connector.nodeTypes.length) parts.push(`${connector.nodeTypes.length} ${connector.nodeTypes.length === 1 ? 'node' : 'nodes'}`)
  if (connector.options.length) parts.push(`${connector.options.length} ${connector.options.length === 1 ? 'picker' : 'pickers'}`)
  return parts
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle><AlertAction><Button variant="ghost" size="icon-xs" aria-label="Dismiss" @click="error = ''"><Icon name="x" /></Button></AlertAction></Alert>

    <Card><CardHeader><CardTitle>Install from a feed</CardTitle><CardDescription>Connectors run inside the Gears server for the projects that add them, so install only packages you trust.</CardDescription></CardHeader><CardContent>
      <Alert variant="destructive" v-if="installError" class="mb-4"><Icon name="alert-circle" /><AlertTitle>{{ installError }}</AlertTitle></Alert>
      <div class="flex flex-wrap gap-2 items-end">
        <FormField label="Package id" class="flex-1" v-slot="{ attrs }">
          <Input v-bind="attrs" v-model="form.id" placeholder="Gears.Connectors.GoogleDrive" aria-label="Package id" @keydown.enter="form.id.trim() && install()" />
        </FormField>
        <FormField label="Version" class="version" v-slot="{ attrs }">
          <Input v-bind="attrs" v-model="form.version" placeholder="Newest stable" aria-label="Version" />
        </FormField>
        <FormField label="Feed" class="feed">
          <SelectMenu v-model="form.feed" :items="feedItems" aria-label="Feed" />
        </FormField>
        <Button :disabled="!form.id.trim()" @click="install"><Spinner v-if="installing" /><Icon v-else name="download" />Install</Button>
      </div>
      <div class="text-sm text-muted-foreground mt-2">
        It's restored with its dependencies and checked: it must be a connector built for this Gears or an older one. Feeds are set on the <RouterLink to="/settings" class="underline underline-offset-4 hover:text-foreground">Package feeds</RouterLink> tab.
      </div>
    </CardContent></Card>

    <Card class="gap-0 pb-0"><CardHeader class="border-b">
        <CardTitle>Installed</CardTitle>
        <CardDescription>Connector packages installed for this Gears. Several versions of one can sit side by side; a project pins the one it adds.</CardDescription>
      </CardHeader>
      <div v-if="loading && !installed.length" class="p-4 text-sm text-muted-foreground">Reading the installed connectors…</div>
      <div v-else-if="!installed.length" class="p-4 text-sm text-muted-foreground">No connectors are installed yet.</div>
      <div v-for="view in installed" :key="`${view.package.id}@${view.package.version}`" class="flex items-start gap-4 p-4 border-b installed-row">
        <Icon :name="view.connector?.icon || 'plug'" class="mt-1 text-muted-foreground size-4" />
        <div class="grow min-w-0">
          <div class="break-words">
            <span class="font-medium">{{ view.connector?.name ?? view.package.name }}</span>
            <span class="text-sm text-muted-foreground ms-1">{{ view.package.id }} {{ view.package.version }}</span>
          </div>
          <div v-if="view.package.description" class="text-sm text-muted-foreground">{{ view.package.description }}</div>
          <div class="text-sm text-muted-foreground">
            <template v-if="view.package.authors">By {{ view.package.authors }}. </template>From {{ view.package.feed }}; installed by {{ view.package.installedBy }}, {{ formatDate(view.package.installed) }}.
          </div>
          <Alert variant="warning" v-if="view.problem" class="mt-2"><Icon name="alert-triangle" /><AlertTitle>{{ view.problem }}</AlertTitle></Alert>
          <div v-if="view.connector" class="flex flex-wrap gap-1 mt-1">
            <Badge variant="outline" v-for="part in provides(view.connector)" :key="part">{{ part }}</Badge>
          </div>
          <div class="text-sm text-muted-foreground mt-1">
            {{ view.projects.length ? `Used by ${view.projects.join(', ')}.` : 'No project uses it.' }}
          </div>
        </div>
        <Button variant="ghost" size="icon-sm" :aria-label="`Remove ${view.package.id} ${view.package.version}`"
          :disabled="view.projects.length > 0" :title="view.projects.length ? 'Projects use it: remove it from them first.' : 'Remove'" @click="remove(view)" class="text-destructive"><Spinner v-if="removing === `${view.package.id}@${view.package.version}`" /><Icon v-else name="trash" /></Button>
      </div>
    </Card>
  </div>
</template>

<style scoped>
.installed-row:last-child { border-bottom: 0 !important; }
.min-w-0 { min-width: 0; }
.version { width: 9rem; }
.feed { width: 12rem; }
</style>
