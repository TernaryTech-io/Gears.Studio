<script setup lang="ts">
// A staged build's steps (AI-Build-Quality-Plan step 6), as a list: each step's state, what the AI
// said it made, and (for the step running, or one opened) what it's doing. A step that failed or
// was stopped offers Retry, Skip, and Change (its instructions, then run it); the build carries on.
import { ref } from 'vue'
import type { AiBuildStep, AiBuildView } from '../../api'
import AiReply from './AiReply.vue'
import type { AiEntry } from './aiEntries'
import { Button, Icon, Textarea } from '@ternarytech-io/gears-ui'

const props = defineProps<{ build: AiBuildView; entries: Record<string, AiEntry>; running: boolean }>()
const emit = defineEmits<{ act: [action: 'retry' | 'skip' | 'change' | 'continue', step?: string, instructions?: string] }>()

const opened = ref<string | null>(null)
const changing = ref<string | null>(null)
const instructions = ref('')

const icons: Record<AiBuildStep['state'], { icon: string; color: string; label: string }> = {
  Pending: { icon: 'circle-dashed', color: 'text-secondary', label: 'To do' },
  Running: { icon: 'loader-2', color: 'text-primary', label: 'Working' },
  Done: { icon: 'circle-check', color: 'text-success', label: 'Done' },
  Failed: { icon: 'circle-x', color: 'text-danger', label: 'Failed' },
  Stopped: { icon: 'player-pause', color: 'text-warning', label: 'Stopped' },
  Skipped: { icon: 'arrow-forward-up', color: 'text-secondary', label: 'Skipped' }
}
const stuck = (step: AiBuildStep) => step.state === 'Failed' || step.state === 'Stopped'
const firstLine = (text: string) => text.split('\n').map(l => l.trim()).find(Boolean) ?? ''
function change(step: AiBuildStep) {
  changing.value = step.id
  instructions.value = step.instructions
}
function run() {
  if (!changing.value || !instructions.value.trim()) return
  emit('act', 'change', changing.value, instructions.value.trim())
  changing.value = null
}
const done = () => props.build.steps.filter(s => s.state === 'Done' || s.state === 'Skipped').length
</script>

<template>
  <div class="ai-build" data-testid="ai-build-steps">
    <div class="text-sm text-muted-foreground mb-2">{{ done() }} of {{ build.steps.length }} steps through<template v-if="build.state === 'Paused'"> · paused</template></div>
    <ol class="list-none flex flex-col gap-1">
      <li v-for="(step, at) in build.steps" :key="step.id" :class="['ai-build-step', { stuck: stuck(step) }]" :data-state="step.state">
        <div class="flex items-start gap-2">
          <Icon :name="icons[step.state].icon" :class="[icons[step.state].color, 'mt-1', { 'ai-spin': step.state === 'Running' }]" :aria-label="icons[step.state].label" />
          <div class="flex-1 min-w-0">
            <button type="button" class="text-left font-medium hover:underline" :aria-expanded="opened === step.id"
              @click="opened = opened === step.id ? null : step.id">{{ at + 1 }}. {{ step.title }}</button>
            <div v-if="step.state === 'Done' && step.summary" class="text-sm text-muted-foreground truncate">{{ firstLine(step.summary) }}</div>
            <div v-if="stuck(step) && step.error" class="text-sm text-destructive">{{ step.error }}</div>
            <div v-if="stuck(step) && !running" class="flex gap-1 mt-1">
              <Button size="sm" @click="emit('act', 'retry', step.id)"><Icon name="refresh" />Retry</Button>
              <Button variant="outline" size="sm" @click="emit('act', 'skip', step.id)"><Icon name="arrow-forward-up" />Skip</Button>
              <Button variant="ghost" size="sm" @click="change(step)"><Icon name="pencil" />Change</Button>
            </div>
            <div v-if="changing === step.id" class="mt-2 flex flex-col gap-1">
              <Textarea v-model="instructions" :rows="3" autoresize :aria-label="`What ${step.title} should do`" />
              <div class="flex gap-1 justify-end">
                <Button variant="ghost" size="sm" @click="changing = null">Cancel</Button>
                <Button size="sm" :disabled="!instructions.trim()" @click="run"><Icon name="player-play" />Run with these</Button>
              </div>
            </div>
            <div v-if="(step.state === 'Running' || opened === step.id) && entries[step.id]" class="mt-1">
              <AiReply :entry="entries[step.id]!" saved-note="Saved as its own change." />
            </div>
            <div v-else-if="opened === step.id" class="text-sm text-muted-foreground mt-1">
              <div class="font-medium">What it was asked</div>
              <div class="ai-build-instructions">{{ step.instructions }}</div>
              <div v-if="step.summary" class="font-medium mt-1">What it said</div>
              <div v-if="step.summary" class="ai-build-instructions">{{ step.summary }}</div>
            </div>
          </div>
        </div>
      </li>
    </ol>
    <div v-if="build.state !== 'Done' && !running && !build.steps.some(stuck)" class="flex justify-end mt-2">
      <Button size="sm" @click="emit('act', 'continue')"><Icon name="player-play" />Carry on</Button>
    </div>
  </div>
</template>

<style scoped>
.ai-build-step { padding: 0.375rem 0.5rem; border-radius: var(--radius); }
.ai-build-step.stuck { background: color-mix(in oklab, var(--destructive) 12%, transparent); }
.ai-build-instructions { white-space: pre-wrap; }
.ai-spin { animation: ai-spin 1s linear infinite; }
@keyframes ai-spin { to { transform: rotate(360deg); } }
</style>
