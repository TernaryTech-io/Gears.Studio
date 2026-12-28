<script setup lang="ts">
// Export a piece of a project (Project-Export-Plan step 5): the items chosen where they're built
// (a model, a page, a workflow), and what they use, found all the way down and each ticked, to
// untick. Download saves the piece as one file (its needs named in it), to import elsewhere.
import { computed, ref, watch } from 'vue'
import { api, errorText, type ExportDependency, type ItemRef } from '../../api'
import { kindName } from './sharing'
import { Alert, AlertTitle, Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, FormField, Icon, Input, Spinner } from '@ternarytech-io/gears-ui'
import SkeletonLines from '../SkeletonLines.vue'

const props = defineProps<{ projectId: string; items: ItemRef[]; name?: string | null }>()
const open = defineModel<boolean>('open', { default: false })

const dependencies = ref<ExportDependency[]>([])
const ticked = ref(new Set<string>())
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const fileName = ref('')
const key = (i: { kind: string; name: string }) => `${i.kind}:${i.name}`

watch(open, async value => {
  if (!value) return
  error.value = ''
  dependencies.value = []
  fileName.value = props.name ?? props.items[0]?.name ?? ''
  loading.value = true
  try {
    dependencies.value = await api.exportDependencies(props.projectId, props.items)
    ticked.value = new Set(dependencies.value.map(key))
  } catch (e) {
    error.value = errorText(e, 'What it uses couldn\'t be worked out.')
  } finally {
    loading.value = false
  }
}, { immediate: true })

function toggle(d: ExportDependency, on: boolean) {
  const next = new Set(ticked.value)
  if (on) next.add(key(d))
  else next.delete(key(d))
  ticked.value = next
}
const allTicked = computed(() => dependencies.value.every(d => ticked.value.has(key(d))))
function tickAll(on: boolean) {
  ticked.value = on ? new Set(dependencies.value.map(key)) : new Set()
}

async function download() {
  busy.value = true
  error.value = ''
  try {
    const chosen = [...props.items, ...dependencies.value.filter(d => ticked.value.has(key(d))).map(d => ({ kind: d.kind, name: d.name }))]
    const piece = await api.exportPiece(props.projectId, chosen, fileName.value.trim() || null)
    const blob = new Blob([JSON.stringify(piece, null, 2)], { type: 'application/json' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `${(fileName.value.trim() || 'export').replace(/[^\w\- ]+/g, '-')}.gears.json`
    link.click()
    URL.revokeObjectURL(link.href)
    open.value = false
  } catch (e) {
    error.value = errorText(e, 'It couldn\'t be exported.')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>Export {{ items.map(i => i.name).join(', ') }}</DialogTitle>
        <DialogDescription>As one file, to import into another project. Secrets and locations don't go: the file names what it needs.</DialogDescription>
      </DialogHeader>
      <div class="flex flex-col gap-4">
        <Alert v-if="error" variant="destructive"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
        <FormField v-slot="{ attrs }" label="Name" description="The file's name, and the piece's.">
          <Input v-bind="attrs" v-model="fileName" :maxlength="100" aria-label="The export's name" />
        </FormField>
        <div>
          <div class="mb-2 flex items-center">
            <span class="flex-1 text-sm font-medium">What it uses</span>
            <label v-if="dependencies.length > 1" class="flex items-center gap-2 text-sm"><Checkbox :model-value="allTicked" @update:model-value="v => tickAll(!!v)" />All</label>
          </div>
          <SkeletonLines v-if="loading" :lines="3" />
          <p v-else-if="!dependencies.length" class="text-sm text-muted-foreground">Nothing else: it stands on its own.</p>
          <div v-else class="flex max-h-88 flex-col gap-2 overflow-auto">
            <label v-for="d in dependencies" :key="key(d)" class="flex items-start gap-2 text-sm">
              <Checkbox class="mt-0.5" :model-value="ticked.has(key(d))" @update:model-value="v => toggle(d, !!v)" />
              <span>{{ kindName(d.kind, 1) }} {{ d.name }}<span class="block text-muted-foreground">Used by {{ d.usedBy }}</span></span>
            </label>
          </div>
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" @click="open = false">Cancel</Button>
        <Button :disabled="loading || busy" @click="download"><Spinner v-if="busy" /><Icon v-else name="download" />Download</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>

