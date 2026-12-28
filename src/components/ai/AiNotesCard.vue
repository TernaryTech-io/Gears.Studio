<script setup lang="ts">
// What the AI remembers (AI-Studio-Plan step 7): its notes about you (in every project) on your
// Account, or a project's (its conventions and decisions, for everyone building it) in its
// Settings. The AI writes them as it learns, and each one is yours to change or delete; you can
// add your own too. Shown while AI is available.
import { onMounted, ref } from 'vue'
import { api, errorText, type AiNote } from '../../api'
import { Alert, AlertTitle, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Icon, Input, Textarea } from '@ternarytech-io/gears-ui'

const props = defineProps<{ projectId?: string }>()
const notes = ref<AiNote[]>([])
const adding = ref('')
const editing = ref<string | null>(null)
const text = ref('')
const error = ref('')

async function load() {
  try {
    notes.value = props.projectId ? await api.projectAiNotes(props.projectId) : await api.aiNotes()
  } catch (e) {
    error.value = errorText(e, 'The notes couldn\'t be read.')
  }
}
onMounted(load)

async function run(act: () => Promise<unknown>, fallback: string) {
  error.value = ''
  try {
    await act()
    await load()
  } catch (e) {
    error.value = errorText(e, fallback)
  }
}
const add = () => run(async () => {
  await (props.projectId ? api.addProjectAiNote(props.projectId, adding.value) : api.addAiNote(adding.value))
  adding.value = ''
}, 'The note couldn\'t be added.')
const save = (note: AiNote) => run(async () => {
  await (props.projectId ? api.updateProjectAiNote(props.projectId, note.id, text.value) : api.updateAiNote(note.id, text.value))
  editing.value = null
}, 'The note couldn\'t be saved.')
const remove = (note: AiNote) => run(() => props.projectId ? api.deleteProjectAiNote(props.projectId, note.id) : api.deleteAiNote(note.id), 'The note couldn\'t be deleted.')
function edit(note: AiNote) {
  editing.value = note.id
  text.value = note.text
}
</script>

<template>
  <Card
    data-testid="ai-notes"><CardHeader><CardTitle>{{ projectId ? 'What the AI remembers about this project' : 'What the AI remembers about you' }}</CardTitle><CardDescription>{{ projectId ? 'Its conventions and decisions, for everyone building it. The AI follows them in every chat here.' : 'Your preferences, in every project. The AI follows them in your chats.' }}</CardDescription></CardHeader><CardContent class="flex flex-col gap-4">
    <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
    <p v-if="!notes.length" class="text-muted-foreground text-sm">No notes yet. The AI keeps them as it learns, or add your own.</p>
    <ul v-else class="list-none flex flex-col gap-2">
      <li v-for="note in notes" :key="note.id" class="flex gap-2 items-start">
        <template v-if="editing === note.id">
          <Textarea v-model="text" class="flex-1" :rows="1" autoresize aria-label="Note" />
          <Button size="sm" type="button" :disabled="!text.trim()" @click="save(note)"><Icon name="check" />Save</Button>
          <Button variant="ghost" size="sm" type="button" @click="editing = null">Cancel</Button>
        </template>
        <template v-else>
          <Icon :name="note.byAi ? 'sparkles' : 'user'" class="text-muted-foreground mt-1 size-4" :title="note.byAi ? `The AI, in ${note.writtenBy}'s chat` : note.writtenBy" />
          <span class="flex-1">{{ note.text }}</span>
          <Button variant="ghost" size="icon-sm" type="button" :aria-label="`Change “${note.text}”`" @click="edit(note)"><Icon name="pencil" /></Button>
          <Button variant="ghost" size="icon-sm" type="button" :aria-label="`Delete “${note.text}”`" @click="remove(note)" class="text-destructive"><Icon name="trash" /></Button>
        </template>
      </li>
    </ul>
    <form class="flex gap-2" @submit.prevent="add">
      <Input v-model="adding" class="flex-1" :placeholder="projectId ? 'We call it Status, not State.' : 'I like short page titles.'" aria-label="A note to add" maxlength="500" />
      <Button variant="outline" type="submit" :disabled="!adding.trim()"><Icon name="plus" />Add</Button>
    </form>
  </CardContent></Card>
</template>
