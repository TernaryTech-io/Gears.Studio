<script setup lang="ts">
// Project › Settings › Connectors: the connectors of the environment selected in the top bar (Connectors C5): the ones shipped with
// Gears, the ones installed for the install that this environment uses, and the project's own (its
// nodes/ projects and the packages it keeps), with what each provides. The server runs the shipped
// and installed ones itself (credential tests, pickers, storages in the File Explorer, database
// kinds); a project's own run in its Worker. Builders add an installed connector in Development:
// its package is kept in .gears/nodes as a commit, so the version is pinned and promoted with it.
import { computed, ref, watch } from 'vue'
import { Alert, AlertAction, AlertTitle, Badge, Button, Card, CardAction, CardDescription, CardHeader, CardTitle, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, FormField, Icon, SelectMenu, Spinner, useToast } from '@ternarytech-io/gears-ui'
import { api, errorText, type ConnectorInfo, type InstalledConnectorView } from '../api'
import { environmentName, session } from '../session'
import { badgeVariant } from '../badge'

const props = defineProps<{ projectId: string; canEdit: boolean }>()
const toast = useToast()

const connectors = ref<ConnectorInfo[]>([])
const loading = ref(false)
const error = ref('')
const inDevelopment = computed(() => session.environment === 'development')

async function load() {
  loading.value = true
  error.value = ''
  try {
    connectors.value = (await api.connectors(props.projectId, session.environment)).connectors
  } catch (e) {
    error.value = errorText(e, 'The connectors couldn\'t be read.')
  } finally {
    loading.value = false
  }
}
watch(() => session.environment, load, { immediate: true })

/** Where a connector comes from, and where it runs. */
function source(connector: ConnectorInfo) {
  if (connector.shipped) return { label: 'Shipped', color: 'neutral' as const, title: 'Ships with Gears: the server runs it.' }
  if (connector.installed) return { label: 'Installed', color: 'info' as const, title: 'Installed for this Gears by an administrator: the server runs it.' }
  return { label: 'Project', color: 'primary' as const, title: 'The project\'s own: it runs in the environment\'s Worker.' }
}

/** What a connector provides, as short labels. */
function provides(connector: ConnectorInfo) {
  const parts: string[] = []
  if (connector.credentials.length) parts.push(connector.credentials.length === 1 ? 'Credentials' : `${connector.credentials.length} credential shapes`)
  for (const storage of connector.storages) parts.push(`Storage: ${storage.name}`)
  for (const database of connector.databases ?? []) parts.push(database.api ? `API data source: ${database.name}` : `Database: ${database.name} (${database.provider})`)
  if (connector.nodeTypes.length) parts.push(`${connector.nodeTypes.length} ${connector.nodeTypes.length === 1 ? 'node' : 'nodes'}`)
  if (connector.options.length) parts.push(`${connector.options.length} ${connector.options.length === 1 ? 'picker' : 'pickers'}`)
  return parts
}

// ---- Add an installed connector (Development) ----
const addOpen = ref(false)
const installed = ref<InstalledConnectorView[]>([])
const choice = ref('')
const adding = ref(false)
const addError = ref('')

async function openAdd() {
  addOpen.value = true
  addError.value = ''
  choice.value = ''
  try {
    installed.value = (await api.installedConnectors()).filter(i => i.connector)
  } catch (e) {
    addError.value = errorText(e, 'The installed connectors couldn\'t be read.')
  }
}
const choices = computed(() => installed.value.map(i => ({
  label: `${i.connector?.name ?? i.package.name} ${i.package.version}`,
  value: `${i.package.id}@${i.package.version}`,
  description: `${i.package.id}${i.package.authors ? `, by ${i.package.authors}` : ''}`
})))
const chosen = computed(() => installed.value.find(i => `${i.package.id}@${i.package.version}` === choice.value) ?? null)

async function add() {
  if (!chosen.value) return
  adding.value = true
  addError.value = ''
  try {
    const added = await api.addInstalledConnector(props.projectId, chosen.value.package.id, chosen.value.package.version)
    toast.add({
      title: `Added ${added.id} ${added.version}.`,
      description: 'The server runs it now; the Worker and the app build with it next time.', color: 'success', icon: 'check'
    })
    addOpen.value = false
    await load()
  } catch (e) {
    addError.value = errorText(e, 'It couldn\'t be added.')
  } finally {
    adding.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle><AlertAction><Button variant="ghost" size="icon-xs" aria-label="Dismiss" @click="error = ''"><Icon name="x" /></Button></AlertAction></Alert>

    <Card class="gap-0 pb-0" data-testid="connectors">
      <CardHeader class="border-b">
        <CardTitle>Connectors</CardTitle>
        <CardDescription>
          {{ connectors.length }} {{ connectors.length === 1 ? 'connector' : 'connectors' }} in {{ environmentName(session.environment) }}.
          {{ canEdit && !inDevelopment ? 'They\'re added in Development, and promoted here.' : '' }}
        </CardDescription>
        <CardAction v-if="canEdit && inDevelopment"><Button variant="outline" @click="openAdd"><Icon name="plus" />Add an installed connector</Button></CardAction>
      </CardHeader>
      <div v-if="loading && !connectors.length" class="px-6 py-4 text-sm text-muted-foreground">Reading the connectors…</div>
      <div v-for="connector in connectors" :key="connector.key" class="flex items-start gap-4 border-b px-6 py-4 text-sm">
        <Icon :name="connector.icon || 'plug'" class="mt-1 text-muted-foreground size-4" />
        <div class="grow min-w-0">
          <div class="break-words">
            <span class="font-medium">{{ connector.name }}</span>
            <span v-if="connector.version" class="text-sm text-muted-foreground ms-1">{{ connector.version }}</span>
            <Badge :variant="badgeVariant(source(connector).color)" class="ms-1" :title="source(connector).title">{{ source(connector).label }}</Badge>
          </div>
          <div v-if="connector.description" class="text-sm text-muted-foreground">{{ connector.description }}</div>
          <div class="text-sm text-muted-foreground"><code>{{ connector.assembly }}</code></div>
          <div class="flex flex-wrap gap-1 mt-1">
            <Badge variant="outline" v-for="part in provides(connector)" :key="part">{{ part }}</Badge>
          </div>
        </div>
        <Button v-if="connector.docsUrl" as-child variant="ghost" size="sm"><a :href="connector.docsUrl" target="_blank" rel="noopener">Docs</a></Button>
      </div>
      <div class="px-6 py-4 text-sm text-muted-foreground">
        A project's own connector is made with <code>gears connectors new</code> in its <code>nodes/</code> folder, and runs in its Worker.
        Connectors installed for this Gears are added here; an administrator installs them in Administration › Settings › Connectors.
      </div>
    </Card>

    <Dialog v-model:open="addOpen"><DialogContent class="sm:max-w-sm"><DialogHeader><DialogTitle>Add an installed connector</DialogTitle><DialogDescription>Its package is kept in .gears/nodes as a commit: the version is pinned, and promoted with the project.</DialogDescription></DialogHeader>
      <Alert variant="destructive" v-if="addError" class="mb-4"><Icon name="alert-circle" /><AlertTitle>{{ addError }}</AlertTitle></Alert>
      <p v-if="!installed.length && !addError" class="text-muted-foreground text-sm">
        No connectors are installed for this Gears yet: an administrator installs them in Administration › Settings › Connectors.
      </p>
      <template v-else>
        <FormField label="Connector" required>
          <SelectMenu v-model="choice" :items="choices" placeholder="Choose one" aria-label="Connector" />
        </FormField>
        <div v-if="chosen?.connector" class="text-sm text-muted-foreground">
          <div v-if="chosen.connector.description">{{ chosen.connector.description }}</div>
          <div class="flex flex-wrap gap-1 mt-1">
            <Badge variant="outline" v-for="part in provides(chosen.connector)" :key="part">{{ part }}</Badge>
          </div>
        </div>
      </template>
    <DialogFooter>
        <Button variant="outline" @click="addOpen = false">Cancel</Button>
        <Button :disabled="!chosen" @click="add"><Spinner v-if="adding" /><Icon v-else name="plug" />Add</Button>
      </DialogFooter></DialogContent></Dialog>
  </div>
</template>

<style scoped>
.min-w-0 { min-width: 0; }
</style>
