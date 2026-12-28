<script setup lang="ts">
// Promoting to an environment after Development: the commits that move, a preview that builds
// them and shows the migration SQL for the target database, then the promotion itself.
import { computed, ref, watch } from 'vue'

import { api, errorText, formatDate, type BuildRun, type EnvironmentSlug, type PromotionPlan } from '../api'
import BuildLog from './BuildLog.vue'
import { environmentName } from '../session'
import type { TabItem } from '../tabs'
import { Alert, AlertDescription, AlertTitle, Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Icon, Spinner } from '@ternarytech-io/gears-ui'
import Segmented from './Segmented.vue'
import SkeletonLines from './SkeletonLines.vue'
import { CodeEditor } from '@ternarytech-io/gears-ui/code-editor'

const props = defineProps<{ projectId: string; target: EnvironmentSlug }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ promoted: [] }>()

const plan = ref<PromotionPlan | null>(null)
const targetName = computed(() => environmentName(props.target))
const sourceName = computed(() => plan.value ? environmentName(plan.value.source) : '')
const error = ref('')
const runId = ref<string | null>(null)
const running = ref<'preview' | 'promote' | null>(null)
const confirmed = ref(false)
const category = ref('0')

const steps = computed(() => plan.value?.migrations ?? [])
const changed = computed(() => steps.value.filter(s => s.changed))
const script = computed(() => changed.value[Number(category.value)]?.script ?? '')
const categoryTabs = computed<TabItem[]>(() => changed.value.map((s, i) => ({ label: s.category, value: String(i) })))

async function load() {
  error.value = ''
  try {
    plan.value = await api.promotion(props.projectId, props.target)
  } catch (e) {
    error.value = errorText(e, 'The promotion could not be loaded.')
  }
}

watch(open, value => {
  if (!value) return
  plan.value = null
  runId.value = null
  running.value = null
  confirmed.value = false
  category.value = '0'
  load()
}, { immediate: true })

async function preview() {
  error.value = ''
  try {
    runId.value = (await api.previewPromotion(props.projectId, props.target)).run.id
    running.value = 'preview'
  } catch (e) {
    error.value = errorText(e, 'The preview could not start.')
  }
}

async function promote() {
  if (!plan.value?.commit) return
  error.value = ''
  try {
    runId.value = (await api.promote(props.projectId, props.target, plan.value.commit, confirmed.value)).run.id
    running.value = 'promote'
  } catch (e) {
    error.value = errorText(e, 'The promotion could not start.')
  }
}

async function finished(run: BuildRun) {
  const was = running.value
  running.value = null
  if (run.status !== 'Succeeded') return
  if (was === 'promote') {
    emit('promoted')
    open.value = false
  } else {
    runId.value = null
    await load()
  }
}
</script>

<template>
  <Dialog v-model:open="open"
    :dismissible="!running"><DialogContent class="sm:max-w-2xl"><DialogHeader><DialogTitle>{{ `Promote to ${targetName}` }}</DialogTitle><DialogDescription>{{ plan ? `From ${sourceName}` : undefined }}</DialogDescription></DialogHeader>
    <div class="flex flex-col gap-6">
      <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
      <SkeletonLines v-if="!plan && !error" :lines="4" />

      <template v-else-if="plan">
        <Alert variant="info" v-if="!plan.commit"><Icon name="info-circle" /><AlertTitle>{{ `${sourceName} has nothing to promote yet.` }}</AlertTitle></Alert>
        <Alert variant="success" v-else-if="plan.upToDate"><Icon name="circle-check" /><AlertTitle>{{ `${targetName} is up to date with ${sourceName}.` }}</AlertTitle></Alert>
        <Alert variant="warning" v-else-if="!plan.configured"><Icon name="alert-triangle" /><AlertTitle>{{ `The ${targetName} database isn't configured.` }}</AlertTitle><AlertDescription>An owner can set its connection on this tab.</AlertDescription></Alert>

        <div v-if="plan.commits.length && !plan.upToDate">
          <div class="font-medium mb-2">{{ plan.commits.length }} commit{{ plan.commits.length === 1 ? '' : 's' }} to promote</div>
          <div class="flex flex-col overflow-auto" style="max-height: 10rem">
            <div v-for="c in plan.commits" :key="c.commit" class="py-3 first:pt-0 last:pb-0 flex flex-wrap items-baseline gap-2 py-2">
              <code class="text-sm">{{ c.commit.slice(0, 7) }}</code>
              <span>{{ c.subject }}</span>
              <span class="text-sm text-muted-foreground">{{ c.author }} · {{ formatDate(c.date) }}</span>
            </div>
          </div>
        </div>

        <BuildLog v-if="runId" :key="runId" :project-id="projectId" :run-id="runId" @finished="finished" />

        <div v-else-if="plan.migrations">
          <div class="font-medium mb-2">Database changes</div>
          <p v-if="!changed.length" class="text-muted-foreground">None: the {{ targetName }} database already matches.</p>
          <template v-else>
            <Segmented v-if="changed.length > 1" v-model="category" :items="categoryTabs" class="mb-2" />
            <p class="text-sm text-muted-foreground mb-2">Migrations: {{ changed[Number(category)]?.pending?.join(', ') }}</p>
            <CodeEditor :model-value="script" language="sql" read-only label="Migration script" style="height: 16rem" />
          </template>
        </div>
      </template>
    </div>

  <DialogFooter>
      <div class="flex flex-wrap items-center justify-between gap-4 w-full">
        <label v-if="plan?.changesDatabase && !runId" class="flex items-center gap-2"><Checkbox v-model="confirmed" /><span>{{ `I've reviewed the changes to the ${targetName} database.` }}</span></label>
        <span v-else />
        <div class="flex gap-2">
          <Button variant="outline" :disabled="!!running" @click="open = false">Close</Button>
          <Button v-if="plan && !plan.migrations"
            :disabled="!plan.commit || plan.upToDate || !plan.configured || !!running" @click="preview"><Spinner v-if="running === 'preview'" /><Icon v-else name="scan" />Preview</Button>
          <Button v-else-if="plan"
            :disabled="plan.upToDate || !!running || (plan.changesDatabase && !confirmed)" @click="promote"><Spinner v-if="running === 'promote'" /><Icon v-else name="rocket" />{{ `Promote to ${targetName}` }}</Button>
        </div>
      </div>
    </DialogFooter></DialogContent></Dialog>
</template>
