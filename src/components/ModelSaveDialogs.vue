<script setup lang="ts">
// A save of the model, wherever it was started (modelSave.ts): the review of what changes, with a
// commit message, or what must be fixed first; then the save's log. On the project's page, so a save
// carries on while its sections change.
import { computed, ref, watch } from 'vue'
import { useModelSave } from '../modelSave'
import BuildLog from './BuildLog.vue'
import { Alert, AlertDescription, AlertTitle, Badge, Button, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, FormField, Icon, Input, Spinner } from '@ternarytech-io/gears-ui'

const props = defineProps<{ projectId: string }>()

const { state, save, finished, closeLog } = useModelSave(props.projectId)
const message = ref('')
watch(() => state.reviewOpen, open => { if (open) message.value = '' })
const logOpen = computed({ get: () => state.logOpen, set: open => { if (open) state.logOpen = true; else closeLog() } })
// Where the first problem is fixed.
const fixIn = computed(() => state.issues[0]?.path.startsWith('datasets') ? { label: 'Open Datasets', section: 'datasets' } : { label: 'Open Models', section: 'model' })
const riskVariant = { Safe: 'success', Risky: 'warning', Destructive: 'destructive' } as const
</script>

<template>
  <Dialog v-model:open="state.reviewOpen"><DialogContent class="sm:max-w-2xl"><DialogHeader><DialogTitle>{{ state.issues.length ? 'Fix these before saving' : 'Review changes' }}</DialogTitle></DialogHeader>
    <Alert v-if="state.error" variant="destructive"><Icon name="alert-circle" /><AlertTitle>{{ state.error }}</AlertTitle></Alert>
    <template v-if="state.issues.length">
      <ul class="max-h-80 list-disc overflow-auto ps-4 text-destructive"><li v-for="i in state.issues" :key="i.path + i.message">{{ i.message }}</li></ul>
      <DialogFooter>
        <Button variant="ghost" type="button" @click="state.reviewOpen = false">Close</Button>
        <Button as-child><RouterLink :to="`/projects/${projectId}/${fixIn.section}`" @click="state.reviewOpen = false">{{ fixIn.label }}</RouterLink></Button>
      </DialogFooter>
    </template>
    <template v-else>
      <form id="review-form" class="flex flex-col gap-4" @submit.prevent="save(message)">
        <p v-if="!state.changes.length" class="text-sm text-muted-foreground">No changes to existing models. Saving regenerates the code.</p>
        <ul v-else class="list-none flex max-h-80 flex-col gap-2 overflow-auto">
          <li v-for="(c, i) in state.changes" :key="i" class="flex items-baseline gap-2">
            <Badge :variant="riskVariant[c.risk]" class="shrink-0">{{ c.risk }}</Badge>
            <span><strong>{{ c.target }}</strong>: {{ c.description }}</span>
          </li>
        </ul>
        <Alert variant="warning" v-if="state.needsConfirmation"><Icon name="alert-circle" /><AlertTitle>Some changes affect existing data.</AlertTitle><AlertDescription>Saving keeps them; Build asks you to confirm them before it changes the database.</AlertDescription></Alert>
        <FormField label="Commit message" hint="Optional" v-slot="{ attrs }">
          <Input v-bind="attrs" v-model="message" placeholder="Describes the change in the project's history" />
        </FormField>
      </form>
      <DialogFooter>
        <Button variant="ghost" type="button" @click="state.reviewOpen = false">Cancel</Button>
        <Button type="submit" form="review-form" :disabled="state.busy"><Spinner v-if="state.busy" />Save</Button>
      </DialogFooter>
    </template>
  </DialogContent></Dialog>

  <Dialog v-model:open="logOpen"><DialogContent class="sm:max-w-2xl"><DialogHeader><DialogTitle>Save</DialogTitle></DialogHeader>
    <BuildLog v-if="state.runId && logOpen" :project-id="projectId" :run-id="state.runId" @finished="finished" />
    <DialogFooter><Button variant="outline" type="button" @click="closeLog">{{ state.running ? 'Hide (keeps running)' : 'Close' }}</Button></DialogFooter>
  </DialogContent></Dialog>
  <!-- Hidden, the run is still followed to its end. -->
  <div v-if="state.runId && !logOpen" hidden><BuildLog :project-id="projectId" :run-id="state.runId" @finished="finished" /></div>
</template>
