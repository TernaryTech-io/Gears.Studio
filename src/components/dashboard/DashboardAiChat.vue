<script setup lang="ts">
// Ask AI about the models, from the dashboard: a round button at the foot of the screen, on the
// right, opens it in a sheet. It's the Model Builder's AI (place model-builder): the builder says
// what they want; the AI works with Gears' own tools, each step showing as it happens, and what it
// changed is saved as one change, marked as the AI's. Nothing is built until the builder builds.
// The conversation is the Model Builder's Ask AI one: it carries on there. Like the Model Builder,
// it waits while Models has unsaved changes (a draft in this browser).
//
// The thread is shadcn-vue's chat (Message Scroller, Message, Bubble): it starts at the foot, by the
// field, and moves up; the builder's message is the scroll anchor, so a new question settles near
// the top and the reply comes in under it.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { api, errorText, type AiChatMessage } from '../../api'
import { readDraft } from '../../modelDraft'
import AiReply from '../ai/AiReply.vue'
import { applyEvent, replyEntry, userEntry, type AiEntry } from '../ai/aiEntries'
import {
  Alert, AlertTitle, Bubble, BubbleContent, Button, Icon, InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea, Message, MessageContent,
  MessageScroller, MessageScrollerButton, MessageScrollerContent, MessageScrollerItem, MessageScrollerProvider, MessageScrollerViewport,
  Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle
} from '@ternarytech-io/gears-ui'

const props = defineProps<{ projectId: string }>()
const emit = defineEmits<{ saved: [commit: string] }>()
const router = useRouter()

// The same store as the Model Builder's panel (AiChatPanel), so the chat follows them there.
const chats = (globalThis as { __gearsAiChats?: Map<string, AiEntry[]> }).__gearsAiChats ??= new Map<string, AiEntry[]>()
const key = computed(() => `${props.projectId}:model-builder`)
const entries = ref<AiEntry[]>(chats.get(key.value) ?? [])
watch(key, k => { entries.value = chats.get(k) ?? [] })
watch(entries, list => chats.set(key.value, list), { deep: true })

const open = ref(false)
const draft = ref('')
const running = ref(false)
let stop: AbortController | null = null
const modelsHref = computed(() => router.resolve({ name: 'project', params: { id: props.projectId, section: 'model' } }).href)

// Unsaved changes in Models (another tab may make or clear them, so it's read again on focus).
const hasDraft = ref(false)
const checkDraft = () => { hasDraft.value = !!readDraft(props.projectId) }
onMounted(() => { checkDraft(); window.addEventListener('focus', checkDraft) })
onBeforeUnmount(() => window.removeEventListener('focus', checkDraft))
const blocked = computed(() => hasDraft.value ? 'Models has unsaved changes: save or discard them first, since the AI works on what\'s saved.' : null)

const examples = ['Add a Customer with a name, an email and a phone', 'Give Job a status: open, scheduled or done', 'What models does this project have?']

async function send(text = draft.value) {
  const message = text.trim()
  checkDraft()
  if (!message || running.value || blocked.value) return
  const history: AiChatMessage[] = entries.value.filter(e => e.text.trim()).map(e => ({ role: e.role, text: e.text }))
  entries.value.push(userEntry(message))
  entries.value.push(replyEntry())
  // The reactive one, so what the events change shows.
  const entry = entries.value[entries.value.length - 1]!
  draft.value = ''
  running.value = true
  stop = new AbortController()
  try {
    await api.aiChat(props.projectId, { place: 'model-builder', history, message, context: null }, event => {
      applyEvent(entry, event)
      if (event.type === 'saved' && event.commit) emit('saved', event.commit)
    }, stop.signal)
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
  <!-- 52px whatever the density (3.25rem, not the spacing scale), its icon 20px. -->
  <Button class="fixed right-6 bottom-6 z-40 size-[3.25rem] rounded-full shadow-lg" aria-label="Ask AI" data-testid="dashboard-ai-button" @click="open = true">
    <Icon name="sparkles" class="size-[1.25rem]" />
  </Button>

  <Sheet v-model:open="open">
    <SheetContent side="right" class="w-full gap-0 sm:max-w-md" data-testid="dashboard-ai">
      <SheetHeader class="border-b pe-14">
        <SheetTitle>Ask AI</SheetTitle>
        <SheetDescription>About Development's models: the AI changes them and saves it as one change you can undo.</SheetDescription>
        <div class="flex gap-2">
          <Button as-child variant="outline" size="sm"><RouterLink :to="modelsHref"><Icon name="arrow-right" />Models</RouterLink></Button>
          <Button v-if="entries.length && !running" variant="ghost" size="sm" @click="clear"><Icon name="eraser" />New chat</Button>
        </div>
      </SheetHeader>

      <MessageScrollerProvider auto-scroll>
        <MessageScroller class="flex-1">
          <MessageScrollerViewport>
            <MessageScrollerContent class="justify-end gap-6 p-6" :aria-busy="running">
              <MessageScrollerItem v-for="(entry, at) in entries" :key="at" :message-id="`turn-${at}`" :scroll-anchor="entry.role === 'user'">
                <Message :align="entry.role === 'user' ? 'end' : 'start'">
                  <MessageContent>
                    <Bubble v-if="entry.role === 'user'" align="end" variant="muted"><BubbleContent class="whitespace-pre-wrap">{{ entry.text }}</BubbleContent></Bubble>
                    <AiReply v-else :entry="entry" saved-note="Saved as one change you can undo. Build it from Models to update the Development database." />
                  </MessageContent>
                </Message>
              </MessageScrollerItem>
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton />
        </MessageScroller>
      </MessageScrollerProvider>

      <div class="flex flex-col gap-3 border-t p-4">
        <div v-if="!entries.length" class="flex flex-col gap-2">
          <p class="text-muted-foreground text-sm">Say what you'd like, in your own words. Nothing is built until you build.</p>
          <div class="flex flex-wrap gap-2">
            <Button v-for="example in examples" :key="example" variant="outline" size="sm" class="h-auto whitespace-normal text-left"
              :disabled="!!blocked || running" @click="send(example)">{{ example }}</Button>
          </div>
        </div>
        <Alert variant="info" v-if="blocked"><Icon name="info-circle" /><AlertTitle>{{ blocked }}</AlertTitle></Alert>
        <InputGroup>
          <InputGroupTextarea v-model="draft" class="max-h-40" placeholder="Add a model, change a property, ask about the schema…"
            aria-label="Message to the AI" :disabled="running || !!blocked" @keydown="keydown" />
          <InputGroupAddon align="block-end">
            <InputGroupButton v-if="running" class="ms-auto" variant="outline" size="sm" @click="stop?.abort()"><Icon name="player-stop" />Stop</InputGroupButton>
            <InputGroupButton v-else class="ms-auto" variant="default" size="icon-sm" aria-label="Send" :disabled="!draft.trim() || !!blocked" @click="send()"><Icon name="arrow-up" /></InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      </div>
    </SheetContent>
  </Sheet>
</template>
