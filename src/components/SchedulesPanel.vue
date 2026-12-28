<script setup lang="ts">
// Schedules: the Schedule triggers of the environment selected in the top bar's pipelines and
// workflows (A5 step 5), fired by the Gears server (decision 36). They fire in every environment
// they're in unless its switch is off (decision 41): kept by Gears per environment, not in git.
// Each shows what it says, its next times, and how its last time went (a run, or why it missed);
// Builders can run one now, as its schedule would.
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Alert, AlertAction, AlertDescription, AlertTitle, Button, Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle, Icon, Spinner, Switch, useToast } from '@ternarytech-io/gears-ui'
import { api, errorText, formatDate, type ScheduleInfo, type ScheduleSet } from '../api'
import { environmentName, session } from '../session'

const props = defineProps<{ projectId: string; canEdit: boolean }>()
const toast = useToast()

const set = ref<ScheduleSet | null>(null)
const error = ref('')
const switching = ref(false)
const running = ref<string | null>(null)
const environment = computed(() => environmentName(session.environment))

async function load() {
  try {
    set.value = await api.schedules(props.projectId, session.environment)
    error.value = ''
  } catch (e) {
    error.value = errorText(e, "The schedules couldn't be read.")
  }
}
watch(() => [props.projectId, session.environment], load, { immediate: true })
// Their last results change as they fire.
const timer = setInterval(load, 30_000)
onBeforeUnmount(() => clearInterval(timer))

async function toggle(on: boolean) {
  switching.value = true
  try {
    set.value = await api.setSchedules(props.projectId, session.environment, on)
    toast.add({ title: on ? `Schedules fire in ${environment.value}.` : `Schedules are stopped in ${environment.value}.`, color: 'success' })
  } catch (e) {
    toast.add({ title: "The switch couldn't be changed.", description: errorText(e, ''), color: 'error' })
  } finally {
    switching.value = false
  }
}

const keyOf = (s: ScheduleInfo) => `${s.kind}/${s.automation}/${s.nodeId}`
async function runNow(s: ScheduleInfo) {
  running.value = keyOf(s)
  try {
    const { result } = await api.runSchedule(props.projectId, session.environment, s.kind, s.automation, s.nodeId)
    toast.add({ title: `${s.automation}: ${result}`, color: 'success' })
    await load()
  } catch (e) {
    toast.add({ title: `${s.automation} couldn't run.`, description: errorText(e, ''), color: 'error' })
  } finally {
    running.value = null
  }
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle><AlertAction><Button variant="ghost" size="icon-xs" aria-label="Dismiss" @click="error = ''"><Icon name="x" /></Button></AlertAction></Alert>

    <Card><CardHeader><CardTitle>Schedules</CardTitle><CardDescription>{{ `The Schedule triggers of ${environment}'s pipelines and workflows. The Gears server fires them; a pipeline's starts in ${environment}'s running Worker.` }}</CardDescription><CardAction class="flex items-center gap-2">
        <label v-if="set" class="flex items-center gap-2"><Switch :model-value="set.on" :disabled="!canEdit || switching"
          aria-label="Schedules fire in this environment" @update:model-value="v => toggle(!!v)" /><span>{{ set.on ? `On in ${environment}` : `Off in ${environment}` }}</span></label>
      </CardAction></CardHeader><CardContent>
      <p v-if="!set" class="text-sm text-muted-foreground">Loading…</p>
      <Alert variant="warning" v-else-if="!set.on" class="mb-4"><Icon name="player-pause" /><AlertTitle>{{ `Schedules are stopped in ${environment}.` }}</AlertTitle><AlertDescription>Their times pass without a run. Turn them on to fire them again; each counts from then.</AlertDescription></Alert>
      <p v-if="set && !set.schedules.length" class="text-sm text-muted-foreground">
        None yet. Add a Schedule trigger to a pipeline or workflow, and save it{{ session.environment === 'development' ? '' : ', then promote it here' }}.
      </p>
      <div v-else-if="set" class="flex flex-col divide-y">
        <div v-for="s in set.schedules" :key="keyOf(s)" class="flex items-start gap-4 py-3 first:pt-0 last:pb-0">
          <Icon :name="s.kind === 'pipeline' ? 'route-2' : 'git-merge'" class="text-muted-foreground mt-1 size-4" />
          <div class="flex-1" style="min-width: 0">
            <div class="flex flex-wrap items-center gap-2">
              <strong>{{ s.automation }}</strong>
              <span class="text-sm text-muted-foreground">{{ s.kind }} · {{ s.nodeName || s.nodeId }}</span>
            </div>
            <div class="text-sm">{{ s.description }}</div>
            <div v-if="s.problem" class="text-sm text-destructive">{{ s.problem }}</div>
            <div v-else-if="s.next.length && set.on" class="text-sm text-muted-foreground">Next: {{ s.next.map(n => formatDate(n)).join(' · ') }}</div>
            <div v-if="s.lastResult" :class="['text-sm', s.missed ? 'text-warning' : 'text-muted-foreground']">
              <Icon v-if="s.missed" name="alert-triangle" class="size-4" /> Last: {{ s.lastResult }}<template v-if="s.lastFired && !s.missed"> ({{ formatDate(s.lastFired) }})</template>
            </div>
          </div>
          <Button v-if="canEdit" variant="outline" size="sm" :disabled="!!s.problem" @click="runNow(s)"><Spinner v-if="running === keyOf(s)" /><Icon v-else name="player-play" />Run now</Button>
        </div>
      </div>
    </CardContent></Card>
  </div>
</template>
