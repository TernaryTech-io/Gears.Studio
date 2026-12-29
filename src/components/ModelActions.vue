<script setup lang="ts">
// The footer bar on the project's pages without an editor of their own (External Data Sources, Code,
// Queries, the dashboard, …): [ Save | Build | Discard ] for the model draft, which they add to or
// show the result of. It says "model" so it isn't taken for the page's own changes (a query's, say).
import { computed, ref, watch } from 'vue'
import { errorText, type BuildRun } from '../api'
import { clearDraft, currentDocument, draftVersion, readDraft } from '../modelDraft'
import { useModelSave } from '../modelSave'
import { useProjectBuild } from '../projectBuild'
import SaveBuildGroup from './SaveBuildGroup.vue'
import { Button, Icon, Spinner, useToast } from '@ternarytech-io/gears-ui'

const props = defineProps<{ projectId: string }>()
const emit = defineEmits<{ built: [run: BuildRun] }>()
const toast = useToast()

const { state, review } = useModelSave(props.projectId)
const build = useProjectBuild(props.projectId)

const dirty = ref(false)
/** A draft made before the model was last saved: Models offers to restore it. */
const stale = ref(false)
let reading = 0
async function read() {
  const turn = ++reading
  let [changed, old] = [false, false]
  // The model is read only when there's a draft to compare with it.
  if (readDraft(props.projectId)) {
    try {
      const { saved, current, drafted } = await currentDocument(props.projectId)
      changed = drafted && JSON.stringify(current) !== JSON.stringify(saved)
      old = !drafted
    } catch { /* it can't be read, nor saved */ }
  }
  if (turn === reading) { dirty.value = changed; stale.value = old }
}
watch([() => draftVersion(props.projectId), () => state.saved], read, { immediate: true })

const status = computed(() => {
  if (dirty.value) return 'Model draft · not saved'
  const saves = build.preview?.saves ?? 0
  if (saves) return `Model saved · ${saves} ${saves === 1 ? 'save' : 'saves'} not built`
  return build.preview?.builtCommit ? `Model built · ${build.preview.builtCommit.slice(0, 7)}` : 'No model changes'
})

async function save() {
  try {
    await review((await currentDocument(props.projectId)).current)
  } catch (e) {
    toast.add({ title: errorText(e, 'The change could not be checked.'), color: 'error', icon: 'alert-circle' })
  }
}
// The changes may have been made on another page, so it says what goes.
function discard() {
  if (confirm('Discard every unsaved change to the project\'s models, datasets and data sources?')) clearDraft(props.projectId)
}
</script>

<template>
  <Button v-if="stale" as-child variant="outline" size="sm"><RouterLink :to="`/projects/${projectId}/model`" title="Unsaved model changes made before the model was last saved: restore or discard them in Models"><Icon name="history" />Older draft</RouterLink></Button>
  <span class="min-w-0 truncate text-sm text-muted-foreground" :title="status" aria-live="polite">{{ status }}</span>
  <div class="flex shrink-0 items-center gap-2">
    <Button v-if="state.running" variant="outline" size="sm" @click="state.logOpen = true"><Spinner /><span class="max-sm:sr-only">Saving…</span></Button>
    <SaveBuildGroup :project-id="projectId" :dirty="dirty" :busy="state.busy" :can-edit="!state.running" @save="save" @discard="discard" @built="run => emit('built', run)" />
  </div>
</template>
