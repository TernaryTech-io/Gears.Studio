<script setup lang="ts">
// Check again (Database Data Sources): a database's models compared with its live schema, read
// with the environment's connection string. The changes show as a save shows them (added,
// changed, removed); accepting puts the updated models in the draft. The schema's parts follow
// the database; names, labels, descriptions, form settings and Converters stay the Builder's.
import { ref, watch } from 'vue'
import { api, errorText, type DataSourceModel, type ModelChange, type RecordModel } from '../api'
import { environmentName, session } from '../session'
import { Alert, AlertDescription, AlertTitle, Badge, Button, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, Icon, Spinner } from '@ternarytech-io/gears-ui'

const props = defineProps<{ projectId: string; source: DataSourceModel | null; models: RecordModel[] }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ accept: [models: RecordModel[]] }>()

const riskVariant = { Safe: 'success', Risky: 'warning', Destructive: 'destructive' } as const
const loading = ref(false)
const error = ref('')
const changes = ref<ModelChange[]>([])
const warnings = ref<string[]>([])
const updated = ref<RecordModel[]>([])

watch(open, async isOpen => {
  if (!isOpen || !props.source?.database) return
  loading.value = true
  error.value = ''
  changes.value = []
  warnings.value = []
  try {
    const result = await api.schemaCheck(props.projectId, session.environment, props.source.database,
      JSON.parse(JSON.stringify(props.models)))
    changes.value = result.changes
    warnings.value = result.warnings
    updated.value = result.models
  } catch (e) {
    error.value = errorText(e, 'The database couldn\'t be read.')
  } finally {
    loading.value = false
  }
})

function accept() {
  emit('accept', updated.value)
  open.value = false
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="flex max-h-[90svh] flex-col sm:max-w-2xl">
      <DialogHeader><DialogTitle>Check {{ source?.name ?? 'the database' }} again</DialogTitle></DialogHeader>
      <div class="-mx-6 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6">
        <p class="text-sm text-muted-foreground">
          {{ environmentName(session.environment) }}'s database, read live, against the {{ models.length }} models in the draft.
          The database's tables are the truth: accepting updates the models' columns, keys and indexes, and keeps your names, labels and form settings.
        </p>
        <div v-if="loading" class="flex items-center gap-2 text-sm text-muted-foreground"><Spinner /> Reading the database…</div>
        <Alert v-else-if="error" variant="destructive"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
        <Alert v-else-if="!changes.length" variant="success"><Icon name="circle-check" /><AlertTitle>The models match the database.</AlertTitle></Alert>
        <ul v-else class="flex flex-col gap-2">
          <li v-for="(c, i) in changes" :key="i" class="flex items-start gap-2">
            <Badge :variant="riskVariant[c.risk]" class="shrink-0">{{ c.risk }}</Badge>
            <div class="text-sm"><span class="font-mono font-medium">{{ c.target }}</span> — {{ c.description }}</div>
          </li>
        </ul>
        <Alert v-if="warnings.length && !loading" variant="warning"><Icon name="alert-triangle" /><AlertTitle>Left out on the way</AlertTitle><AlertDescription>
          <ul class="list-disc ps-4">
            <li v-for="w in warnings" :key="w">{{ w }}</li>
          </ul>
        </AlertDescription></Alert>
      </div>
      <DialogFooter>
        <Button variant="outline" @click="open = false">{{ changes.length ? 'Cancel' : 'Close' }}</Button>
        <Button v-if="changes.length" @click="accept"><Icon name="check" />Accept into the draft</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
