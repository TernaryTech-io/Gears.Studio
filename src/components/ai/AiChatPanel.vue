<script setup lang="ts">
// A builder's chat with the AI (AI-Studio-Plan step 3), in a panel beside it. The builder says
// what they want; the AI works with Gears' own tools (each step shows as it happens, and what
// Gears refused and the AI then fixed), and what it changed is saved as one change, marked as
// the AI's, which Discard or rollback undoes. Nothing is built until the builder builds. The chat
// stays while the page is open, one per project and place.
import { computed, nextTick, ref, watch } from 'vue'
import { api, errorText, type AiChatMessage, type AiPlace } from '../../api'
import { applyEvent, replyEntry, userEntry, type AiEntry } from './aiEntries'
import AiReply from './AiReply.vue'
import { Alert, AlertTitle, Button, Icon, Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, Textarea } from '@ternarytech-io/gears-ui'

const props = defineProps<{
  projectId: string
  place: AiPlace
  /** What the builder has open, so "this" means something. */
  context?: string | null
  /** Why it can't change things now (unsaved changes), if it can't. */
  blocked?: string | null
}>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ saved: [commit: string] }>()

// One chat per project and place, kept while the Studio is open.
const chats = (globalThis as { __gearsAiChats?: Map<string, AiEntry[]> }).__gearsAiChats ??= new Map<string, AiEntry[]>()
const key = computed(() => `${props.projectId}:${props.place}`)
const entries = ref<AiEntry[]>(chats.get(key.value) ?? [])
watch(key, k => { entries.value = chats.get(k) ?? [] })
watch(entries, list => chats.set(key.value, list), { deep: true })

const draft = ref('')
const running = ref(false)
let stop: AbortController | null = null
const list = ref<HTMLElement>()

const placeLabel = computed(() => ({ 'model-builder': 'models and datasets', 'app-builder': 'pages, modules and the menu', automations: 'workflows', scaffold: 'the project' })[props.place])
const examples = computed(() => ({
  'model-builder': ['Add a Customer with a name, an email and a phone', 'Give Job a status: open, scheduled or done'],
  'app-builder': ['A page listing the jobs, newest first', 'Add the Customers page to the menu'],
  automations: ['Email the customer when a job is done'],
  scaffold: []
})[props.place])

async function scrollDown() {
  await nextTick()
  list.value?.scrollTo({ top: list.value.scrollHeight })
}

async function send(text = draft.value) {
  const message = text.trim()
  if (!message || running.value || props.blocked) return
  const history: AiChatMessage[] = entries.value.filter(e => e.text.trim()).map(e => ({ role: e.role, text: e.text }))
  entries.value.push(userEntry(message))
  entries.value.push(replyEntry())
  // The reactive one, so what the events change shows.
  const entry = entries.value[entries.value.length - 1]!
  draft.value = ''
  running.value = true
  stop = new AbortController()
  await scrollDown()
  try {
    await api.aiChat(props.projectId, { place: props.place, history, message, context: props.context ?? null }, event => { applyEvent(entry, event); if (event.type === 'saved' && event.commit) emit('saved', event.commit); void scrollDown() }, stop.signal)
  } catch (e) {
    entry.error = e instanceof DOMException && e.name === 'AbortError' ? 'Stopped. Nothing was saved.' : errorText(e, 'The AI couldn\'t be reached.')
  } finally {
    entry.working = false
    running.value = false
    stop = null
  }
}

function keydown(event: KeyboardEvent) {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    void send()
  }
}
function clear() {
  entries.value = []
}
</script>

<template>
  <Sheet v-model:open="open">
    <SheetContent side="right" class="w-full gap-0 sm:max-w-md">
    <SheetHeader class="border-b pe-12">
      <SheetTitle>Ask AI</SheetTitle>
      <SheetDescription>{{ `It works on ${placeLabel} with Gears' own tools. What it changes is saved as one change you can undo; nothing is built until you build.` }}</SheetDescription>
    </SheetHeader>
    <div class="flex min-h-0 flex-1 flex-col gap-4 p-4">
      <div ref="list" class="ai-chat flex-1 overflow-auto flex flex-col gap-4" aria-live="polite">
        <div v-if="!entries.length" class="text-muted-foreground text-sm">
          <p class="mb-2">Say what you'd like, in your own words. For example:</p>
          <div class="flex flex-col gap-2">
            <Button v-for="example in examples" :key="example" variant="outline" size="sm" class="text-left"
              :disabled="!!blocked" @click="send(example)">{{ example }}</Button>
          </div>
        </div>
        <div v-for="(entry, at) in entries" :key="at" :class="['ai-entry', entry.role]">
          <div v-if="entry.role === 'user'" class="ai-bubble ms-auto">{{ entry.text }}</div>
          <AiReply v-else :entry="entry" />
        </div>
      </div>
      <Alert variant="info" v-if="blocked"><Icon name="info-circle" /><AlertTitle>{{ blocked }}</AlertTitle></Alert>
      <div class="flex gap-2 items-end">
        <Textarea v-model="draft" class="flex-1" :rows="2" autoresize placeholder="What would you like?" aria-label="Message" :disabled="running || !!blocked"
          @keydown="keydown" />
        <Button v-if="running" variant="outline" @click="stop?.abort()"><Icon name="player-stop" />Stop</Button>
        <Button v-else :disabled="!draft.trim() || !!blocked" @click="send()"><Icon name="send" />Send</Button>
      </div>
      <div v-if="entries.length && !running" class="text-right">
        <Button variant="ghost" size="sm" @click="clear"><Icon name="eraser" />New chat</Button>
      </div>
    </div>
    </SheetContent>
  </Sheet>
</template>

<style scoped>
.ai-bubble { max-width: 85%; padding: .5rem .75rem; border-radius: calc(var(--radius) * 1.4); background: color-mix(in oklab, var(--primary) 12%, transparent); white-space: pre-wrap; }
</style>
