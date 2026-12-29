<script setup lang="ts">
// Creating a project, as a wizard: details, database, review.
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'

import { api, errorText, type Provider, type ProviderInfo } from '../api'
import DatabaseConnectionForm from '../components/DatabaseConnectionForm.vue'
import StudioPage from '../components/StudioPage.vue'
import { maskConnection } from '../connectionStrings'
import { loadLicense } from '../session'
import type { StepItem } from '../steps'
import { Alert, AlertTitle, Button, Card, CardContent, ChoiceGroup, FormField, Icon, Input, Spinner, Textarea } from '@ternarytech-io/gears-ui'
import Steps from '../components/Steps.vue'

const router = useRouter()

const steps: StepItem[] = [
  { title: 'Project details' },
  { title: 'Database' },
  { title: 'Review' }
]
const step = ref(0)
const providers = ref<ProviderInfo[]>([])
const form = ref({ name: '', description: '', provider: 'PgSql' as Provider, connectionString: '' })
const error = ref('')
const busy = ref(false)

const selected = computed(() => providers.value.find(p => p.provider === form.value.provider))
// SQLite and LiteDB can leave the file to Gears (no connection string); server databases need one,
// so the first save can create the database.
const databaseReady = ref(false)

const providerNames: Record<Provider, string> = {
  PgSql: 'PostgreSQL', MsSql: 'SQL Server', MySql: 'MySQL', Sqlite: 'SQLite', MongoDb: 'MongoDB', LiteDb: 'LiteDB'
}
function capabilities(p: ProviderInfo) {
  if (p.navigations) return 'Relations between records, and schema migrations.'
  if (p.references) return 'References between records (no joins or cascade delete); owned values.'
  return 'Owned values only: no relations between records.'
}
const providerItems = computed(() => providers.value.map(p => ({
  value: p.provider, label: providerNames[p.provider] + (p.isDefault ? ' (recommended)' : ''), description: capabilities(p)
})))

onMounted(async () => {
  try {
    providers.value = await api.providers()
    form.value.provider = providers.value.find(p => p.isDefault)?.provider ?? form.value.provider
  } catch (e) {
    error.value = errorText(e, 'The database providers could not be loaded.')
  }
})

async function create() {
  error.value = ''
  busy.value = true
  try {
    const project = await api.createProject({ name: form.value.name, description: form.value.description || null, provider: form.value.provider,
      connectionString: form.value.connectionString.trim() || null })
    await loadLicense()
    router.push({ name: 'project', params: { id: project.id } })
  } catch (e) {
    error.value = errorText(e, 'The project could not be created.')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <StudioPage centered icon="packages" title="New project" description="Create a project in a few steps.">
    <Card><CardContent>
      <Steps v-model="step" :items="steps" />
    </CardContent></Card>

    <Card><CardContent>
      <Alert variant="destructive" v-if="error" class="mb-6"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>

      <form v-if="step === 0" class="flex flex-col gap-4" @submit.prevent="step = 1">
        <div>
          <h3 class="mb-1">Project details</h3>
          <p class="text-muted-foreground">Tell us about your project.</p>
        </div>
        <FormField label="Project name" description="Also becomes the root namespace of the generated code." required v-slot="{ attrs }">
          <Input v-bind="attrs" v-model="form.name" placeholder="Online Shop" required autofocus />
        </FormField>
        <FormField label="Description" v-slot="{ attrs }">
          <Textarea v-bind="attrs" v-model="form.description" placeholder="Describe what this project is about…" :rows="4" />
        </FormField>
        <div class="flex justify-end">
          <Button type="submit" :disabled="!form.name.trim()">Next<Icon name="arrow-right" /></Button>
        </div>
      </form>

      <div v-else-if="step === 1" class="flex flex-col gap-4">
        <div>
          <h3 class="mb-1">Database</h3>
          <p class="text-muted-foreground">Every environment of the project uses this database type.</p>
        </div>
        <ChoiceGroup v-model="form.provider" :items="providerItems" variant="cards" legend="Database type" />
        <DatabaseConnectionForm v-model="form.connectionString" v-model:valid="databaseReady" :provider="form.provider" :database="form.name"
          label="Development connection"
          description="Gears creates the database when the model is first saved, if it doesn't exist yet. Stored encrypted." />
        <div class="flex justify-between">
          <Button variant="outline" type="button" @click="step = 0"><Icon name="arrow-left" />Back</Button>
          <Button type="button" :disabled="!databaseReady" @click="step = 2">Next<Icon name="arrow-right" /></Button>
        </div>
      </div>

      <div v-else class="flex flex-col gap-4">
        <div>
          <h3 class="mb-1">Review</h3>
          <p class="text-muted-foreground">The repository is created with the first model save.</p>
        </div>
        <div class="grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-4">
          <div class="grid min-w-0 content-start gap-1"><div class="text-sm text-muted-foreground">Name</div><div class="flex min-w-0 items-center gap-1.5 text-sm">{{ form.name }}</div></div>
          <div class="grid min-w-0 content-start gap-1"><div class="text-sm text-muted-foreground">Description</div><div class="flex min-w-0 items-center gap-1.5 text-sm">{{ form.description || '—' }}</div></div>
          <div class="grid min-w-0 content-start gap-1"><div class="text-sm text-muted-foreground">Database</div><div class="flex min-w-0 items-center gap-1.5 text-sm">{{ providerNames[form.provider] }}</div></div>
          <div class="grid min-w-0 content-start gap-1"><div class="text-sm text-muted-foreground">Development connection</div>
            <div class="flex min-w-0 items-center gap-1.5 text-sm font-mono break-words">{{ maskConnection(form.connectionString.trim()) || 'A file Gears keeps in the project\'s data folder' }}</div></div>
          <div v-if="selected" class="grid min-w-0 content-start gap-1"><div class="text-sm text-muted-foreground">Supports</div><div class="flex min-w-0 items-center gap-1.5 text-sm">{{ capabilities(selected) }}</div></div>
        </div>
        <div class="flex justify-between">
          <Button variant="outline" type="button" @click="step = 1"><Icon name="arrow-left" />Back</Button>
          <Button type="button" :disabled="!databaseReady" @click="create"><Spinner v-if="busy" /><Icon v-else name="check" />Create project</Button>
        </div>
      </div>
    </CardContent></Card>
  </StudioPage>
</template>
