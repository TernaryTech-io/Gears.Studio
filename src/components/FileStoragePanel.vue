<script setup lang="ts">
// Database Storage: how much the Project Database file store of the environment selected in the top
// bar holds. The files shown and their size, the external data sources' share, the orphaned and
// deleted files (both still take space until they're purged), the size by file type and by the
// month files were uploaded, and the largest files. Read by the Gears server straight from the
// file store; before the environment's database exists it says so.
import { computed, ref, watch } from 'vue'
import type { TableColumn } from '@ternarytech-io/gears-ui'
import { api, errorText, formatDate, type FileStorageTotals, type StoredFile } from '../api'
import { fileSize, fileType, monthLabel } from '../files'
import { environmentName, session } from '../session'
import { Alert, AlertTitle, Badge, Button, Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle, Chart, DataTable, Icon, StatCard } from '@ternarytech-io/gears-ui'
import EmptyState from './EmptyState.vue'
import SkeletonLines from './SkeletonLines.vue'

const props = defineProps<{ projectId: string }>()

const totals = ref<FileStorageTotals | null>(null)
const error = ref('')
const loading = ref(false)

async function load() {
  loading.value = true
  error.value = ''
  try {
    totals.value = await api.fileTotals(props.projectId, session.environment)
  } catch (e) {
    totals.value = null
    error.value = errorText(e, 'The file store couldn\'t be read.')
  } finally {
    loading.value = false
  }
}
watch(() => session.environment, load, { immediate: true })

const filesHref = computed(() => `/projects/${props.projectId}/files`)

// Size by file type: one series, so no legend; the most space first.
const byType = computed(() => (totals.value?.byType ?? []).slice(0, 12))
const typeSeries = computed(() => [{ name: 'Size', data: byType.value.map(t => t.bytes) }])
const typeCategories = computed(() => byType.value.map(t => fileType(t.label)))
const typeHeight = computed(() => Math.max(160, byType.value.length * 36 + 60))

// Uploads by month: the size uploaded each month (files that are still kept).
const monthSeries = computed(() => [{ name: 'Uploaded', data: (totals.value?.byMonth ?? []).map(m => m.bytes) }])
const monthCategories = computed(() => (totals.value?.byMonth ?? []).map(m => monthLabel(m.label)))

const largestColumns: TableColumn<StoredFile>[] = [
  { key: 'fileName', label: 'File' },
  { key: 'type', label: 'Type' },
  { key: 'size', label: 'Size', align: 'end' },
  { key: 'uploaded', label: 'Uploaded' }
]
</script>

<template>
  <div class="flex flex-col gap-4">
    <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>

    <Card v-if="totals && !totals.available"><CardContent>
      <EmptyState icon="database-off" :title="`${environmentName(session.environment)} has no file store yet`" :description="totals.message ?? ''" />
    </CardContent></Card>

    <template v-else-if="totals">
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <div>
          <StatCard label="Files" :value="totals.files.toLocaleString()" :detail="fileSize(totals.bytes)" icon="files" />
        </div>
        <div>
          <StatCard label="Total size" :value="fileSize(totals.bytes + totals.deletedBytes)" detail="Including deleted files" icon="database" />
        </div>
        <div>
          <StatCard label="Data source files" :value="totals.dataSourceFiles.toLocaleString()" :detail="fileSize(totals.dataSourceBytes)" icon="plug-connected" />
        </div>
        <div>
          <StatCard label="Orphaned" :value="totals.orphanedFiles.toLocaleString()" :detail="`${fileSize(totals.orphanedBytes)}, no longer attached`" icon="link-off" />
        </div>
        <div>
          <StatCard label="Deleted" :value="totals.deletedFiles.toLocaleString()" :detail="`${fileSize(totals.deletedBytes)}, kept until purged`" icon="trash" />
        </div>
      </div>

      <EmptyState v-if="!totals.files && !totals.deletedFiles" icon="files" title="No files yet"
        :description="`${environmentName(session.environment)}'s file store is empty. Upload files on the Files page.`">
        <Button as-child><RouterLink :to="filesHref"><Icon name="upload" />Go to Files</RouterLink></Button>
      </EmptyState>

      <div v-else class="grid grid-cols-12 gap-4">
        <div class="col-span-12 lg:col-span-6">
          <Card class="h-full"><CardHeader><CardTitle>Size by file type</CardTitle><CardDescription>Files shown, not deleted ones</CardDescription></CardHeader><CardContent>
            <Chart v-if="byType.length" type="bar" :series="typeSeries" :categories="typeCategories" :height="typeHeight"
              :format="fileSize" :legend="false" label="Size by file type" />
            <p v-else class="text-muted-foreground text-sm">No files shown.</p>
          </CardContent></Card>
        </div>
        <div class="col-span-12 lg:col-span-6">
          <Card class="h-full"><CardHeader><CardTitle>Uploaded by month</CardTitle><CardDescription>The size of the files uploaded each month, of those still kept</CardDescription></CardHeader><CardContent>
            <Chart v-if="monthCategories.length" type="column" :series="monthSeries" :categories="monthCategories" :height="typeHeight"
              :format="fileSize" :legend="false" label="Uploaded by month" />
            <p v-else class="text-muted-foreground text-sm">No upload dates yet.</p>
          </CardContent></Card>
        </div>
        <div class="col-span-12">
          <Card><CardHeader><CardTitle>Largest files</CardTitle><CardAction class="flex items-center gap-2">
              <Button as-child variant="ghost" size="sm"><RouterLink :to="filesHref"><Icon name="folders" />All files</RouterLink></Button>
            </CardAction></CardHeader><CardContent>
            <div class="overflow-x-auto">
              <DataTable :rows="totals.largest" :columns="largestColumns" row-key="id">
                <template #fileName-cell="{ row }">
                  <span class="font-medium">{{ row.fileName }}</span>
                  <Badge variant="secondary" v-if="row.dataSource" class="ms-2">{{ row.dataSource }}</Badge>
                </template>
                <template #type-cell="{ row }"><span class="text-muted-foreground">{{ fileType(row.mimeType) }}</span></template>
                <template #size-cell="{ row }">{{ fileSize(row.size) }}</template>
                <template #uploaded-cell="{ row }">
                  <span class="text-sm text-muted-foreground">{{ row.uploadedAt ? formatDate(row.uploadedAt) : '—' }}{{ row.uploadedBy ? ` · ${row.uploadedBy}` : '' }}</span>
                </template>
              </DataTable>
            </div>
          </CardContent></Card>
        </div>
      </div>
    </template>

    <Card v-else-if="loading"><CardContent><SkeletonLines :lines="4" /></CardContent></Card>
  </div>
</template>
