<script setup lang="ts">
// Administration › Settings › AI › Turns (AI-Build-Quality-Plan step 4): each AI turn of the last 30 days, a
// chat's, a plan's or a new project's, with how it ended; one opens whole, with what was asked,
// each tool call (what it was sent and what it gave back), the reply, and the error in full. For
// finding out why a provider fails.
import { onMounted, ref, watch } from 'vue'
import { api, errorText, formatDate, type AiTurnSummary, type AiTurnView } from '../../api'
import { Alert, AlertTitle, Badge, Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Icon, SelectMenu, Spinner, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@ternarytech-io/gears-ui'
import { badgeVariant } from '../../badge'

const turns = ref<AiTurnSummary[]>([])
const outcome = ref<string>('all')
const error = ref('')
const loading = ref(true)
const open = ref<AiTurnView | null>(null)
const opening = ref<string | null>(null)

async function load() {
  loading.value = true
  try {
    turns.value = await api.aiTurns(outcome.value === 'all' ? null : outcome.value)
    error.value = ''
  } catch (e) {
    error.value = errorText(e, 'The turns couldn\'t be read.')
  } finally {
    loading.value = false
  }
}
onMounted(load)
watch(outcome, load)

async function show(turn: AiTurnSummary) {
  opening.value = turn.id
  try {
    open.value = await api.aiTurn(turn.id)
  } catch (e) {
    error.value = errorText(e, 'The turn couldn\'t be read.')
  } finally {
    opening.value = null
  }
}

const outcomes = [
  { label: 'Every turn', value: 'all' }, { label: 'Failed', value: 'Failed' }, { label: 'Unsaved', value: 'Unsaved' },
  { label: 'Stopped', value: 'Stopped' }, { label: 'Done', value: 'Done' }, { label: 'Running', value: 'Running' }
]
const colors: Record<AiTurnSummary['outcome'], 'success' | 'error' | 'warning' | 'neutral' | 'info'> = {
  Done: 'success', Failed: 'error', Unsaved: 'warning', Stopped: 'neutral', Running: 'info'
}
const places: Record<string, string> = { plan: 'Planning', scaffold: 'New project', 'model-builder': 'Model Builder', 'app-builder': 'App Builder', automations: 'Automations' }
const tokens = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n))
const took = (t: AiTurnSummary) => (t.ended ? `${Math.max(1, Math.round((Date.parse(t.ended) - Date.parse(t.at)) / 1000))}s` : '…')
const stepLabel = { text: 'Said', tool: 'Called', result: 'Got back', error: 'Error', note: 'Note' } as const
</script>

<template>
  <Card data-testid="ai-turns"><CardHeader><CardTitle>Turns</CardTitle><CardDescription>Each AI turn of the last 30 days, with what it did: open one to see why it failed.</CardDescription><CardAction class="flex items-center gap-2">
      <SelectMenu v-model="outcome" :items="outcomes" aria-label="Show" size="sm" />
    </CardAction></CardHeader><CardContent>
    <Alert variant="destructive" v-if="error" class="mb-4"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
    <p v-if="!loading && !turns.length" class="text-muted-foreground text-sm">No turns{{ outcome === 'all' ? '' : ' like that' }} in the last 30 days.</p>
    <div v-else class="overflow-x-auto">
      <Table class="[&_td]:px-2 [&_td]:py-1.5 [&_th]:h-8 [&_th]:px-2 [&_th]:text-muted-foreground ">
        <TableHeader><TableRow><TableHead>When</TableHead><TableHead>Who</TableHead><TableHead>Where</TableHead><TableHead>Asked</TableHead><TableHead>Model</TableHead><TableHead>Outcome</TableHead><TableHead class="text-right">Tools</TableHead><TableHead class="text-right">Tokens</TableHead></TableRow></TableHeader>
        <TableBody>
          <TableRow v-for="t in turns" :key="t.id" class="ai-turn-row" @click="show(t)">
            <TableCell class="whitespace-nowrap text-sm">{{ formatDate(t.at) }}<div class="text-muted-foreground">{{ took(t) }}</div></TableCell>
            <TableCell class="text-sm">{{ t.userName }}</TableCell>
            <TableCell class="text-sm">{{ places[t.where] ?? t.where }}<div v-if="t.projectName" class="text-muted-foreground">{{ t.projectName }}</div></TableCell>
            <TableCell class="text-sm ai-turn-prompt">
              <button type="button" class="text-left hover:underline" :aria-label="`Open the turn: ${t.prompt}`">{{ t.prompt }}</button>
              <div v-if="t.error" class="text-destructive truncate">{{ t.error.split('\n')[0] }}</div>
            </TableCell>
            <TableCell class="text-sm whitespace-nowrap">{{ t.model ?? '—' }}</TableCell>
            <TableCell><Badge :variant="badgeVariant(colors[t.outcome])">{{ t.outcome }}</Badge><Spinner v-if="opening === t.id" class="ms-1" /></TableCell>
            <TableCell class="text-right text-sm">{{ t.toolCalls }}</TableCell>
            <TableCell class="text-right text-sm whitespace-nowrap">{{ tokens(t.inputTokens + t.outputTokens) }}</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </div>

    <Dialog :open="!!open" @update:open="v => { if (!v) open = null }">
      <DialogContent class="flex max-h-[calc(100vh-4rem)] flex-col sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{{ open ? `${places[open.turn.where] ?? open.turn.where}: ${open.turn.outcome}` : '' }}</DialogTitle>
          <DialogDescription>{{ open ? `${open.turn.userName}, ${formatDate(open.turn.at)}${open.turn.projectName ? ` · ${open.turn.projectName}` : ''} · ${open.turn.model ?? ''}` : '' }}</DialogDescription>
        </DialogHeader>
        <div class="-mx-6 min-h-0 flex-1 overflow-y-auto px-6"> { if (!v) open = null }">
      <template v-if="open">
        <div class="font-medium mb-1">Asked</div>
        <pre class="ai-turn-text mb-4">{{ open.turn.prompt }}</pre>
        <template v-if="open.turn.error">
          <div class="font-medium mb-1 text-destructive">The error</div>
          <pre class="ai-turn-text ai-turn-error mb-4">{{ open.turn.error }}</pre>
        </template>
        <div class="font-medium mb-1">Steps ({{ open.steps.length }})</div>
        <ol class="ai-turn-steps mb-4 list-decimal">
          <li v-for="(s, i) in open.steps" :key="i" :class="`ai-turn-step-${s.kind}`">
            <div class="text-sm"><span class="font-medium">{{ stepLabel[s.kind] }}</span><code v-if="s.name" class="ms-1">{{ s.name }}</code></div>
            <pre v-if="s.text" class="ai-turn-text">{{ s.text }}</pre>
          </li>
        </ol>
        <template v-if="open.commit">
          <div class="text-sm text-muted-foreground">Saved as change <code>{{ open.commit.slice(0, 7) }}</code>.</div>
        </template>
      </template>
    </div>
      </DialogContent>
    </Dialog>
  </CardContent></Card>
</template>

<style scoped>
.ai-turn-row { cursor: pointer; }
.ai-turn-prompt { max-width: 28rem; }
.ai-turn-prompt button { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.ai-turn-text { white-space: pre-wrap; word-break: break-word; max-height: 18rem; overflow: auto; font-size: 0.75rem; margin: 0.25rem 0 0;
  padding: 0.5rem; color: var(--foreground); background: var(--muted); border-radius: var(--radius); }
.ai-turn-error { color: var(--destructive); }
.ai-turn-steps { padding-left: 1.25rem; display: flex; flex-direction: column; gap: 0.5rem; }
.ai-turn-step-error .font-medium { color: var(--destructive); }
</style>
