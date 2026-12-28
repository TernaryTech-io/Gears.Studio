<script setup lang="ts">
// One of the AI's replies (AI-Studio-Plan steps 3 and 6): its steps as they happened (what Gears
// refused, and why), its text, and what it saved.
import { stepText, type AiEntry } from './aiEntries'
import { Alert, AlertDescription, AlertTitle, Icon, Spinner } from '@ternarytech-io/gears-ui'

withDefaults(defineProps<{ entry: AiEntry; savedNote?: string }>(), { savedNote: 'Saved as one change. Discard or the history undoes it; build when you\'re ready.' })
</script>

<template>
  <div class="flex flex-col gap-2">
    <ul v-if="entry.steps.length" class="ai-steps list-none text-sm">
      <li v-for="(step, s) in entry.steps" :key="s" :class="{ 'text-destructive': step.saved === false }">
        <Icon :name="step.result === null ? 'loader-2' : step.saved === false ? 'alert-triangle' : 'check'"
          :class="['me-1 inline size-4 align-[-0.1875rem]', { 'ai-spin': step.result === null }]" />
        {{ stepText(step) }}
        <span v-if="step.saved === false" class="block ms-6 text-muted-foreground">{{ step.result }}</span>
      </li>
    </ul>
    <div v-if="entry.text" class="ai-text">{{ entry.text }}</div>
    <div v-else-if="entry.working && !entry.steps.length" class="text-muted-foreground text-sm"><Spinner /> Thinking…</div>
    <Alert variant="success" v-if="entry.saved"><Icon name="device-floppy" /><AlertTitle>{{ entry.saved.message }}</AlertTitle><AlertDescription>{{ savedNote }}</AlertDescription></Alert>
    <Alert variant="warning" v-if="entry.unsaved"><Icon name="alert-triangle" /><AlertTitle>These changes weren't saved: Gears found problems with them.</AlertTitle><AlertDescription>
      <ul class="list-disc ps-4 text-sm"><li v-for="issue in entry.unsaved.issues" :key="issue">{{ issue }}</li></ul>
    </AlertDescription></Alert>
    <Alert variant="destructive" v-if="entry.error"><Icon name="alert-circle" /><AlertTitle>{{ entry.error }}</AlertTitle></Alert>
  </div>
</template>

<style scoped>
.ai-text { white-space: pre-wrap; }
.ai-steps li { display: block; }
.ai-spin { animation: ai-spin 1s linear infinite; }
@keyframes ai-spin { to { transform: rotate(360deg); } }
</style>
