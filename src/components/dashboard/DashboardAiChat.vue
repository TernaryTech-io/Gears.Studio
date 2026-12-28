<script setup lang="ts">
// Ask AI about the models, from the dashboard (AiChatSheet: the round button and its sheet). It's the Model Builder's AI (place model-builder): the builder says
// what they want; the AI works with Gears' own tools, each step showing as it happens, and what it
// changed is saved as one change, marked as the AI's. Nothing is built until the builder builds.
// The conversation is the Model Builder's Ask AI one: it carries on there. Like the Model Builder,
// it waits while Models has unsaved changes (a draft in this browser).
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { api, errorText, type AiChatMessage } from '../../api'
import { readDraft } from '../../modelDraft'
import AiChatSheet from '../ai/AiChatSheet.vue'
import AiReply from '../ai/AiReply.vue'
import { applyEvent, replyEntry, userEntry, type AiEntry } from '../ai/aiEntries'
import { Alert, AlertTitle, Button, Icon } from '@ternarytech-io/gears-ui'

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

function clear() {
  entries.value = []
}
</script>

<template>
  <AiChatSheet v-model:open="open" v-model:draft="draft" :entries="entries" :running="running" :blocked="!!blocked"
    description="About Development's models: the AI changes them and saves it as one change you can undo."
    placeholder="Add a model, change a property, ask about the schema…" @send="send()" @stop="stop?.abort()" @clear="clear">
    <template #actions>
      <Button as-child variant="outline" size="sm"><RouterLink :to="modelsHref"><Icon name="arrow-right" />Models</RouterLink></Button>
    </template>
    <template #reply="{ entry }">
      <AiReply :entry="entry" saved-note="Saved as one change you can undo. Build it from Models to update the Development database." />
    </template>

    <div v-if="!entries.length" class="flex flex-col gap-2">
      <p class="text-muted-foreground text-sm">Say what you'd like, in your own words. Nothing is built until you build.</p>
      <div class="flex flex-wrap gap-2">
        <Button v-for="example in examples" :key="example" variant="outline" size="sm" class="h-auto whitespace-normal text-left"
          :disabled="!!blocked || running" @click="send(example)">{{ example }}</Button>
      </div>
    </div>
    <Alert variant="info" v-if="blocked"><Icon name="info-circle" /><AlertTitle>{{ blocked }}</AlertTitle></Alert>
  </AiChatSheet>
</template>
