<script setup lang="ts">
// The new-environment wizard: a name and description for now. The vault and repository steps come
// with those features. The new environment goes last in the promote order, and is selected.
import { computed, ref, watch } from 'vue'
import { Alert, AlertTitle, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, FormField, Icon, Input, Spinner, Textarea, useToast } from '@ternarytech-io/gears-ui'
import { api, errorText } from '../api'
import { loadEnvironments, selectEnvironment, session } from '../session'
import type { StepItem } from '../steps'
import Steps from './Steps.vue'

const props = defineProps<{ existing: string[] }>()
const open = defineModel<boolean>('open', { default: false })
const toast = useToast()

const steps: StepItem[] = [
  { title: 'Details', description: 'Name and description' },
  { title: 'Vault', description: 'Coming later' },
  { title: 'Repository', description: 'Coming later' }
]

const name = ref('')
const description = ref('')
const busy = ref(false)
const error = ref('')
watch(open, value => { if (value) { name.value = ''; description.value = ''; error.value = '' } })

const nameError = computed(() => {
  const value = name.value.trim()
  if (!value) return ''
  if (value.length > 40) return 'At most 40 characters.'
  if (props.existing.some(e => e.toLowerCase() === value.toLowerCase())) return 'The project already has an environment with that name.'
  return ''
})
const valid = computed(() => !!name.value.trim() && !nameError.value)

async function create() {
  if (!valid.value || !session.project) return
  busy.value = true
  error.value = ''
  try {
    const created = await api.createEnvironment(session.project.id, name.value.trim(), description.value.trim() || null)
    await loadEnvironments(session.project.id)
    selectEnvironment(created.slug)
    toast.add({ title: `${created.name} created.`, description: 'Set its database connection on its Overview.', color: 'success', icon: 'check' })
    open.value = false
  } catch (e) {
    error.value = errorText(e, 'The environment could not be created.')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Dialog v-model:open="open"><DialogContent class="sm:max-w-lg"><DialogHeader><DialogTitle>New environment</DialogTitle><DialogDescription>Each environment has its own database, API and members. Promote moves changes through them in order.</DialogDescription></DialogHeader>
    <form id="new-environment" class="flex flex-col gap-4" @submit.prevent="create">
      <Steps :items="steps" :model-value="0" />
      <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
      <FormField label="Name" required :error="nameError" description="Shown in the environment switcher, such as Staging or UAT." v-slot="{ attrs }">
        <Input v-bind="attrs" v-model="name" required autofocus maxlength="40" />
      </FormField>
      <FormField label="Description" v-slot="{ attrs }">
        <Textarea v-bind="attrs" v-model="description" :rows="2" placeholder="What the environment is for" />
      </FormField>
      <p class="text-sm text-muted-foreground">New environments come after the last one in the promote order.</p>
    </form>
  <DialogFooter>
      <Button variant="ghost" type="button" @click="open = false">Cancel</Button>
      <Button type="submit" form="new-environment" :disabled="!valid"><Spinner v-if="busy" /><Icon v-else name="plus" />Create environment</Button>
    </DialogFooter></DialogContent></Dialog>
</template>
