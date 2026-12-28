<script setup lang="ts">
// Add a node package (Project-Export-Plan step 6): by its id, from the install's package feeds
// (Administration › Settings › Package feeds): a version, or the newest stable; a feed, or the first that has
// it. It's checked as a pushed one is and kept in .gears/nodes with its feed, as one commit; the
// Worker's next build lists its node types.
import { computed, ref, watch } from 'vue'
import { Alert, AlertTitle, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, FormField, Icon, Input, SelectMenu, Spinner, useToast } from '@ternarytech-io/gears-ui'
import { api, errorText, type PackageFeed } from '../../api'

const props = defineProps<{ projectId: string }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ added: [] }>()
const toast = useToast()

const form = ref({ id: '', version: '', feed: '' })
const feeds = ref<PackageFeed[]>([])
const error = ref('')
const busy = ref(false)

watch(open, async value => {
  if (!value) return
  form.value = { id: '', version: '', feed: '' }
  error.value = ''
  try {
    feeds.value = await api.packageFeeds()
  } catch (e) {
    error.value = errorText(e, 'The package feeds couldn\'t be read.')
  }
})
const feedItems = computed(() => [{ label: 'The first that has it', value: '' }, ...feeds.value.map(f => ({ label: f.name, value: f.name, description: f.source }))])

async function add() {
  busy.value = true
  error.value = ''
  try {
    const added = await api.addNodePackage(props.projectId, form.value.id.trim(), form.value.version.trim() || null, form.value.feed || null)
    toast.add({ title: `Added ${added.id} ${added.version} from ${added.feed}.`, description: 'Read the node types (or build the Worker) to use its nodes.', color: 'success', icon: 'check' })
    open.value = false
    emit('added')
  } catch (e) {
    error.value = errorText(e, 'It couldn\'t be added.')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Dialog v-model:open="open"><DialogContent class="sm:max-w-sm"><DialogHeader><DialogTitle>Add a node package</DialogTitle><DialogDescription>From the package feeds, by its id: kept in .gears/nodes with the feed it came from.</DialogDescription></DialogHeader>
    <Alert variant="destructive" v-if="error" class="mb-4"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
    <FormField label="Package id" required v-slot="{ attrs }">
      <Input v-bind="attrs" v-model="form.id" placeholder="Acme.Gears.Nodes" aria-label="Package id" @keydown.enter="form.id.trim() && add()" />
    </FormField>
    <FormField label="Version" description="Empty for the newest stable one." v-slot="{ attrs }">
      <Input v-bind="attrs" v-model="form.version" placeholder="1.2.0" aria-label="Version" />
    </FormField>
    <FormField label="Feed" description="Feeds are set in Administration › Settings › Package feeds.">
      <SelectMenu v-model="form.feed" :items="feedItems" aria-label="Feed" />
    </FormField>
    
  <DialogFooter>
      <Button variant="outline" @click="open = false">Cancel</Button>
      <Button :disabled="!form.id.trim()" @click="add"><Spinner v-if="busy" /><Icon v-else name="package" />Add</Button>
    </DialogFooter></DialogContent></Dialog>
</template>
