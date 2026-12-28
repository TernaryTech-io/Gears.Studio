<script setup lang="ts">
// Administration › Projects & Plan › Projects: every project, its database, when it was made, and
// each environment's version (the newest release's number and commit), with Delete. Admins own
// every project. Deleting archives its repository on the server (the repositories folder's
// .deleted/) and removes its environments, members and files; their databases are left as they are.
import { computed, onMounted, ref } from 'vue'
import {
  Alert, AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader,
  AlertDialogTitle, AlertTitle, Badge, Button, Card, CardHeader, DataTable, Icon, Spinner, useToast, type TableColumn
} from '@ternarytech-io/gears-ui'
import { api, errorText, formatDate, type EnvironmentVersion, type Provider } from '../api'
import { providerLabels } from '../dataSources'
import { loadLicense, session } from '../session'

interface Row { id: string; name: string; rootNamespace: string; provider: Provider; created: string; environments: EnvironmentVersion[] }

const toast = useToast()
const rows = ref<Row[] | null>(null)
const error = ref('')
// The project to delete, kept while the dialog closes (it closes before Delete's click runs).
const deleting = ref<Row | null>(null)
const asking = ref(false)
function ask(row: Row) {
  deleting.value = row
  asking.value = true
}
const busy = ref(false)

const columns: TableColumn<Row>[] = [
  { key: 'name', label: 'Project' },
  { key: 'provider', label: 'Database' },
  { key: 'environments', label: 'Versions', sortable: false },
  { key: 'created', label: 'Created' },
  { key: 'actions', label: '', align: 'end', sortable: false }
]
const allowed = computed(() => {
  const max = session.license?.limits?.maxProjects
  return max === undefined || max === -1 ? 'no limit on projects' : `${max} allowed by the license`
})

async function load() {
  try {
    rows.value = (await api.projectVersions()).map(({ project: p, environments }) =>
      ({ id: p.id, name: p.name, rootNamespace: p.rootNamespace, provider: p.provider, created: p.created, environments }))
  } catch (e) {
    error.value = errorText(e, 'The projects couldn\'t be read.')
  }
}
onMounted(load)

async function remove() {
  const row = deleting.value
  if (!row) return
  busy.value = true
  error.value = ''
  try {
    await api.deleteProject(row.id)
    toast.add({ title: `${row.name} is deleted.`, color: 'success', icon: 'check' })
    await Promise.all([load(), loadLicense()])
  } catch (e) {
    error.value = errorText(e, `${row.name} couldn't be deleted.`)
  } finally {
    busy.value = false
    asking.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>

    <Card class="gap-0 pb-0"><CardHeader class="border-b">
        <div class="flex w-full flex-wrap items-center gap-2">
          <h3 class="font-heading text-base font-medium">All projects</h3>
          <Badge variant="secondary">{{ rows?.length ?? 0 }}</Badge>
          <span class="text-sm text-muted-foreground">· {{ allowed }}</span>
          <p class="w-full text-sm text-muted-foreground">A version is an environment's newest release: each time its database is brought to a commit.</p>
        </div>
      </CardHeader>
      <DataTable :rows="rows ?? []" :columns="columns" :loading="rows === null" empty="No projects yet." flush>
        <template #name-cell="{ row }">
          <RouterLink :to="{ name: 'project', params: { id: row.id } }" class="font-medium hover:underline">{{ row.name }}</RouterLink>
          <div class="font-mono text-sm text-muted-foreground">{{ row.rootNamespace }}</div>
        </template>
        <template #provider-cell="{ row }">{{ providerLabels[row.provider] ?? row.provider }}</template>
        <template #environments-cell="{ row }">
          <div v-for="e in row.environments" :key="e.slug" class="flex items-baseline gap-2 whitespace-nowrap"
            :title="e.at ? `Released ${formatDate(e.at)}` : 'Nothing released yet'">
            <span class="text-muted-foreground">{{ e.name }}</span>
            <span>{{ e.release ? `v${e.release}` : '—' }}</span>
            <span v-if="e.commit" class="font-mono text-sm text-muted-foreground">{{ e.commit.slice(0, 7) }}</span>
          </div>
        </template>
        <template #created-cell="{ row }"><span class="whitespace-nowrap">{{ formatDate(row.created) }}</span></template>
        <template #actions-cell="{ row }">
          <Button variant="ghost" size="sm" class="text-destructive" :aria-label="`Delete ${row.name}`" @click="ask(row)"><Icon name="trash" />Delete</Button>
        </template>
      </DataTable>
    </Card>

    <AlertDialog :open="asking || busy" @update:open="(open: boolean) => { asking = open }">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{{ `Delete ${deleting?.name ?? ''}?` }}</AlertDialogTitle>
          <AlertDialogDescription>
            Its environments, members, files and saved queries go, and its repository is archived on the server. Its databases are left as
            they are. This can't be undone here.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel :disabled="busy">Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" :disabled="busy" @click="remove"><Spinner v-if="busy" /><Icon v-else name="trash" />Delete</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
