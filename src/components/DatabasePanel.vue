<script setup lang="ts">
// An environment's database, on the Environments page's Database tab and the Environment section's
// Database page, for the environment selected in the project menu: its
// connection (Owners edit it), its result limit (the most rows a page's table reads at once, without
// pages or for a download; Owners set it), and recreating it: dropping it, when it exists, and
// creating it again, empty, with the schema of the environment's commit. More database controls will
// join these.
import { computed, onMounted, ref, watch } from 'vue'
import { Alert, AlertDescription, AlertTitle, Button, Card, CardAction, CardContent, CardHeader, CardTitle, CopyButton, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, FormField, Icon, Input, Spinner, useToast } from '@ternarytech-io/gears-ui'
import { api, errorText, formatDate, type BuildRun, type EnvironmentInfo, type Project } from '../api'
import BuildLog from './BuildLog.vue'
import DatabaseConnectionForm from './DatabaseConnectionForm.vue'
import { providerLabels } from '../dataSources'
import { session } from '../session'
import NumberInput from './NumberInput.vue'

const props = defineProps<{ project: Project }>()
const emit = defineEmits<{ changed: [] }>()
const toast = useToast()

const env = ref<EnvironmentInfo | null>(null)
const error = ref('')
const editing = ref(false)
const connection = ref('')
const connectionValid = ref(false)
const savingConnection = ref(false)
const confirmOpen = ref(false)
const typed = ref('')
const runId = ref<string | null>(null)
const running = ref(false)
const limit = ref<number | null>(null)
const savingLimit = ref(false)
const limitChanged = computed(() => !!env.value && limit.value !== env.value.resultLimit)
const limitValid = computed(() => limit.value != null && limit.value >= 100 && limit.value <= 10000)
watch(env, value => { limit.value = value?.resultLimit ?? 2000 })

async function saveLimit() {
  if (!limitValid.value) return
  savingLimit.value = true
  error.value = ''
  try {
    env.value = await api.setResultLimit(props.project.id, session.environment, Math.round(limit.value!))
    toast.add({ title: `${name.value}'s result limit is ${env.value.resultLimit.toLocaleString()} rows.`, color: 'success', icon: 'check' })
  } catch (e) {
    error.value = errorText(e, 'The result limit could not be saved.')
  } finally {
    savingLimit.value = false
  }
}

const isOwner = computed(() => props.project.role === 'Owner')
const isDevelopment = computed(() => env.value ? env.value.order === 0 : session.environment === 'development')
const name = computed(() => env.value?.name ?? session.environment)
// Why recreating can't start, if it can't.
const blocked = computed(() => {
  if (!env.value?.configured) return 'Set the connection string first.'
  if (!isDevelopment.value && !env.value.appliedCommit) return `${name.value} has nothing deployed yet. Promoting to it creates its database.`
  return ''
})

async function load() {
  error.value = ''
  try {
    env.value = await api.environment(props.project.id, session.environment)
  } catch (e) {
    error.value = errorText(e, 'The database could not be loaded.')
  }
}
onMounted(load)
watch(() => session.environment, () => {
  editing.value = false
  runId.value = null
  load()
})

function edit() {
  // Gears' own file starts as Let Gears decide. Passwords come back masked: the form keeps the
  // rest and asks for the password again.
  connection.value = env.value?.isDefault ? '' : env.value?.connectionString ?? ''
  editing.value = true
}

async function saveConnection() {
  if (!connectionValid.value) return
  error.value = ''
  savingConnection.value = true
  try {
    env.value = await api.setConnection(props.project.id, session.environment, connection.value.trim() || null)
    editing.value = false
    emit('changed')
    toast.add({ title: `Saved the ${name.value} database connection.`, color: 'success', icon: 'check' })
  } catch (e) {
    error.value = errorText(e, 'The connection could not be saved.')
  } finally {
    savingConnection.value = false
  }
}

function askRecreate() {
  typed.value = ''
  confirmOpen.value = true
}

async function recreate() {
  error.value = ''
  try {
    runId.value = (await api.recreateDatabase(props.project.id, session.environment)).run.id
    running.value = true
    confirmOpen.value = false
  } catch (e) {
    confirmOpen.value = false
    error.value = errorText(e, 'Recreating the database could not start.')
  }
}

async function finished(run: BuildRun) {
  running.value = false
  if (run.status === 'Succeeded') toast.add({ title: `Recreated the ${name.value} database.`, color: 'success', icon: 'database' })
  await load()
  emit('changed')
}
</script>

<template>
  <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>

  <Card data-testid="database"><CardHeader><CardTitle>Connection</CardTitle><CardAction v-if="!editing" class="flex items-center gap-2">
      <CopyButton variant="ghost" icon-only size="icon-sm" v-if="env?.connectionString" :text="env.connectionString" />
      <Button v-if="isOwner" variant="outline" size="sm" type="button" @click="edit"><Icon name="pencil" />Edit</Button>
    </CardAction></CardHeader><CardContent>
    

    <form v-if="editing" class="flex flex-col gap-4" @submit.prevent="saveConnection">
      <DatabaseConnectionForm v-model="connection" v-model:valid="connectionValid" :provider="project.provider" :project-id="project.id"
        :database="`${project.slug} ${session.environment}`" :label="`${name}'s connection`"
        description="Stored encrypted. Gears creates the database when it's next built, if it doesn't exist yet." />
      <div class="flex gap-2">
        <Button size="sm" type="submit" :disabled="!connectionValid"><Spinner v-if="savingConnection" />Save</Button>
        <Button variant="ghost" size="sm" type="button" @click="editing = false">Cancel</Button>
      </div>
    </form>
    <div v-else class="details">
      <div class="text-muted-foreground">Environment</div>
      <div>{{ name }}</div>
      <div class="text-muted-foreground">Provider</div>
      <div>{{ providerLabels[project.provider] ?? project.provider }}</div>
      <div class="text-muted-foreground">Connection</div>
      <div class="min-w-0">
        <DatabaseConnectionForm readonly :model-value="env?.connectionString ?? ''" :managed="env?.isDefault" :provider="project.provider" />
      </div>
      <div class="text-muted-foreground">Schema</div>
      <div>
        <template v-if="env?.appliedCommit"><code>{{ env.appliedCommit.slice(0, 7) }}</code>
          <span v-if="env.appliedAt" class="ms-1 text-sm text-muted-foreground">applied {{ formatDate(env.appliedAt) }}</span></template>
        <span v-else class="text-muted-foreground">Not created yet</span>
      </div>
    </div>
  </CardContent></Card>

  <Card><CardHeader><CardTitle>Result limit</CardTitle></CardHeader><CardContent>
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div class="min-w-0 max-w-[40rem] flex-1 basis-72 text-muted-foreground">
        The most rows a page's table reads at once: a table without pages, or a CSV download. Paging still reaches every row,
        a page at a time. 2,000 by default; at most 10,000.
        <div v-if="!isOwner" class="text-sm mt-2">Only Owners can change it.</div>
      </div>
      <form class="flex items-center gap-2" @submit.prevent="saveLimit">
        <NumberInput v-model="limit" :min="100" :max="10000" :step="100" :disabled="!isOwner" style="width: 9rem" aria-label="Result limit"
          :invalid="!limitValid" />
        <span class="text-sm text-muted-foreground">rows</span>
        <Button v-if="isOwner" size="sm" type="submit" :disabled="!limitChanged || !limitValid"><Spinner v-if="savingLimit" />Save</Button>
      </form>
    </div>
  </CardContent></Card>

  <Card><CardHeader><CardTitle>Recreate database</CardTitle></CardHeader><CardContent>
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div class="min-w-0 max-w-[40rem] flex-1 basis-72 text-muted-foreground">
        Drops the {{ name }} database, if it exists, and creates it again, empty, with the schema of
        {{ isDevelopment ? 'the latest save' : 'the commit promoted to it' }}. Use it to create a database that doesn't exist yet, or to start
        over. Its app stops while this runs, and starts again after if it was running.
        <div v-if="blocked" class="text-sm mt-2">{{ blocked }}</div>
        <div v-else-if="!isOwner" class="text-sm mt-2">Only Owners can recreate a database.</div>
      </div>
      <Button variant="outline" type="button" :disabled="!isOwner || !!blocked || running" @click="askRecreate" class="text-destructive"><Spinner v-if="running" /><Icon v-else name="database-x" />Recreate database</Button>
    </div>
    <BuildLog v-if="runId" :key="runId" class="mt-4" :project-id="project.id" :run-id="runId" @finished="finished" />
  </CardContent></Card>

  <Dialog v-model:open="confirmOpen"><DialogContent class="sm:max-w-lg"><DialogHeader><DialogTitle>{{ `Recreate the ${name} database?` }}</DialogTitle></DialogHeader>
    <div class="flex flex-col gap-4">
      <Alert variant="destructive"><Icon name="alert-circle" /><AlertTitle>Every record in it is deleted.</AlertTitle><AlertDescription>This can't be undone.</AlertDescription></Alert>
      <FormField :label="`Type ${name} to confirm`" v-slot="{ attrs }">
        <Input v-bind="attrs" v-model="typed" autocomplete="off" :placeholder="name" autofocus @keydown.enter="typed === name && recreate()" />
      </FormField>
    </div>
    
  <DialogFooter>
      <Button variant="outline" type="button" @click="confirmOpen = false">Cancel</Button>
      <Button variant="destructive" type="button" :disabled="typed !== name" @click="recreate"><Icon name="database-x" />Recreate database</Button>
    </DialogFooter></DialogContent></Dialog>
</template>

<style scoped>
/* Labels and values, side by side. */
.details { display: grid; grid-template-columns: 8rem minmax(0, 1fr); gap: 0.75rem 1rem; }
@media (max-width: 40rem) { .details { grid-template-columns: 5.5rem minmax(0, 1fr); } }
</style>
