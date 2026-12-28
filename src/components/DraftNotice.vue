<script setup lang="ts">
// What an editor says about a draft kept in this browser (editorDraft.ts): unsaved changes put
// back (Discard drops them), or ones made before the item was saved again, offered.
import { formatDate } from '../api'
import { Alert, AlertAction, AlertDescription, AlertTitle, Button, Icon } from '@ternarytech-io/gears-ui'
import type { EditorDraft } from '../editorDraft'

const props = defineProps<{ draft: EditorDraft<unknown>; what?: string }>()
const emit = defineEmits<{ discard: [] }>()

function drop() {
  props.draft.clear()
}
</script>

<template>
  <Alert v-if="draft.restored.value" variant="info">
    <Icon name="history" />
    <AlertTitle>Your unsaved changes{{ what ? ` to ${what}` : '' }} from {{ formatDate(draft.restored.value) }} are back.</AlertTitle>
    <AlertDescription>They're kept in this browser until you save or discard them.</AlertDescription>
    <AlertAction class="flex items-center gap-1">
      <Button size="sm" variant="outline" @click="emit('discard')">Discard them</Button>
      <Button variant="ghost" size="icon-sm" aria-label="Dismiss" @click="draft.restored.value = null"><Icon name="x" /></Button>
    </AlertAction>
  </Alert>
  <Alert v-else-if="draft.stale.value" variant="warning">
    <Icon name="history" />
    <AlertTitle>You have unsaved changes{{ what ? ` to ${what}` : '' }} from {{ formatDate(draft.stale.value.at) }}, made before it was saved again.</AlertTitle>
    <AlertDescription>Putting them back replaces what's saved now with them, once you save.</AlertDescription>
    <AlertAction class="flex items-center gap-1">
      <Button size="sm" variant="outline" @click="draft.useStale()">Put them back</Button>
      <Button size="sm" variant="ghost" @click="drop">Drop them</Button>
    </AlertAction>
  </Alert>
</template>
