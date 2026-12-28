<script setup lang="ts">
// New pipeline and New workflow (File-Storage-Plan S8 step 6): a blank one, or one started from
// a template, Gears' own. A template asks for its values (storages, file types, days, an email,
// a Vault credential),
// and the server builds an ordinary definition from them, which goes to the editor unsaved:
// nothing ties it to the template afterwards.
import { computed, ref, watch } from 'vue'
import { api, errorText, shapeKeys, type AutomationTemplateView, type PipelineDefinition, type PipelineIssue } from '../../api'
import { session } from '../../session'
import { Alert, AlertTitle, Button, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, FormField, Icon, Input, SelectMenu, Spinner, Switch } from '@ternarytech-io/gears-ui'

const props = defineProps<{ projectId: string; kind: 'pipeline' | 'workflow'; name: string }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ blank: []; created: [pipeline: PipelineDefinition, issues: PipelineIssue[]] }>()

const templates = ref<AutomationTemplateView[]>([])
const chosen = ref<AutomationTemplateView | null>(null)
const values = ref<Record<string, string>>({})
const name = ref('')
const error = ref('')
const busy = ref(false)
const storages = ref<string[]>([])
/** The connected storages (not managed): what an Index pipeline scans. */
const connected = ref<string[]>([])
const models = ref<{ name: string; fileType: boolean }[]>([])
/** The environment's Vault credentials, with their shapes' keys (null when it couldn't be read: the form takes a name then). */
const credentials = ref<{ name: string; shape: string }[] | null>(null)

watch(open, async now => {
  if (!now) return
  chosen.value = null
  error.value = ''
  try {
    const [list, defined, model, vault] = await Promise.all([
      api.automationTemplates(props.projectId, props.kind),
      api.storages(props.projectId, session.environment).catch(() => null),
      api.model(props.projectId).catch(() => null),
      api.vault(props.projectId, session.environment).catch(() => null)
    ])
    templates.value = list
    storages.value = ['App files', ...(defined?.storages ?? []).map(s => s.storage.name)]
    connected.value = (defined?.storages ?? []).filter(s => !s.storage.managed).map(s => s.storage.name)
    models.value = (model?.document.models ?? []).filter(m => m.name && !m.shape && !m.embedded).map(m => ({ name: m.name, fileType: !!m.fileType }))
    credentials.value = vault ? vault.secrets.filter(s => s.shape).map(s => ({ name: s.name, shape: s.shape! })).sort((a, b) => a.name.localeCompare(b.name)) : null
  } catch (e) {
    error.value = errorText(e, 'The templates couldn\'t be read.')
  }
})

function pick(template: AutomationTemplateView) {
  chosen.value = template
  values.value = Object.fromEntries(template.parameters.map(p => [p.name, p.default ?? '']))
  name.value = template.id + (props.name.match(/-\d+$/)?.[0] ?? '')
  error.value = ''
}
function blank() {
  open.value = false
  emit('blank')
}
const missing = computed(() => chosen.value?.parameters.find(p => p.required && !String(values.value[p.name] ?? '').trim()) ?? null)
const itemsFor = (type: string) => type === 'Storage'
  // Only a connected storage is scanned: the Index template offers those.
  ? (chosen.value?.id === 'index' ? connected.value : storages.value).map(s => ({ label: s, value: s }))
  : (type === 'FileType' ? models.value.filter(m => m.fileType) : models.value).map(m => ({ label: m.name, value: m.name }))

/** The parameter's shapes: the chosen engine's (`of`), or its own. */
function shapesOf(p: AutomationTemplateView['parameters'][number]) {
  const owner = p.of ? chosen.value?.parameters.find(o => o.name === p.of) : null
  const choice = owner?.choices?.find(c => c.value === values.value[owner.name])
  return shapeKeys(choice?.kinds ?? p.kinds).map(k => k.toLowerCase())
}
/** The environment's credentials of the parameter's shapes. */
function credentialItems(p: AutomationTemplateView['parameters'][number]) {
  const shapes = shapesOf(p)
  return (credentials.value ?? []).filter(c => !shapes.length || shapes.includes(c.shape.toLowerCase()))
    .map(c => ({ label: c.name, value: c.name, icon: 'id-badge-2' }))
}

// A credential of another engine's is let go when the engine changes.
watch(() => chosen.value?.parameters.filter(p => p.type === 'Credential' && p.of).map(p => values.value[p.of!]).join('|'), () => {
  for (const p of chosen.value?.parameters ?? [])
    if (p.type === 'Credential' && p.of && values.value[p.name] && !credentialItems(p).some(i => i.value === values.value[p.name]))
      values.value[p.name] = ''
})

// The Index template's time of day is for a daily scan only.
const shown = (p: AutomationTemplateView['parameters'][number]) => !(chosen.value?.id === 'index' && p.name === 'at' && values.value.schedule !== 'daily')

async function create() {
  if (!chosen.value || missing.value || !name.value.trim()) return
  busy.value = true
  error.value = ''
  try {
    // Every value goes as text (a number field gives a number); the server reads them by the template's parameters.
    const given = Object.fromEntries(Object.entries(values.value).map(([k, v]) => [k, v == null ? '' : String(v)]))
    const built = await api.buildAutomationTemplate(props.projectId, chosen.value.id, name.value.trim(), given)
    open.value = false
    emit('created', built.pipeline, built.issues)
  } catch (e) {
    error.value = errorText(e, 'It couldn\'t be made.')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Dialog v-model:open="open"><DialogContent class="sm:max-w-2xl"><DialogHeader><DialogTitle>{{ chosen ? chosen.title : `New ${kind}` }}</DialogTitle></DialogHeader>
    <Alert variant="destructive" v-if="error" class="mb-4"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
    <div v-if="!chosen" class="flex flex-col gap-2">
      <button type="button" class="new-choice" @click="blank">
        <Icon name="file-plus" class="text-muted-foreground size-4" />
        <span><span class="font-medium block">Blank</span><span class="text-sm text-muted-foreground">{{ kind === 'workflow' ? 'A Manual trigger, then your own steps.' : 'An empty canvas.' }}</span></span>
      </button>
      <div v-if="templates.length" class="text-sm text-muted-foreground mt-2">Start from a template</div>
      <button v-for="t in templates" :key="t.id" type="button" class="new-choice" @click="pick(t)">
        <Icon name="template" class="text-primary size-4" />
        <span><span class="font-medium block">{{ t.title }}</span><span class="text-sm text-muted-foreground">{{ t.description }}</span></span>
      </button>
    </div>
    <div v-else class="flex flex-col gap-4">
      <p class="text-sm text-muted-foreground">{{ chosen.description }}</p>
      <FormField label="Name" required v-slot="{ attrs }">
        <Input v-bind="attrs" v-model="name" aria-label="Name" />
      </FormField>
      <FormField v-for="p in chosen.parameters.filter(shown)" :key="p.name" :label="p.label" :description="p.description ?? undefined" :required="p.required" v-slot="{ attrs }">
        <SelectMenu v-if="p.type === 'Storage' || p.type === 'FileType' || p.type === 'Model'" v-model="values[p.name]" :items="itemsFor(p.type)" :aria-label="p.label"
          :placeholder="p.required ? 'Choose…' : 'Any'" />
        <template v-else-if="p.type === 'Credential' && credentials">
          <SelectMenu v-if="credentialItems(p).length" v-model="values[p.name]" :items="credentialItems(p)" :aria-label="p.label" placeholder="Choose…" />
          <p v-else class="text-sm text-muted-foreground">There's no credential of this kind in this environment's Vault yet: add one there (Add credential), then come back.</p>
        </template>
        <SelectMenu v-else-if="p.type === 'Choice'" v-model="values[p.name]" :items="(p.choices ?? []).map(c => ({ label: c.label, value: c.value }))" :aria-label="p.label" />
        <Switch v-else-if="p.type === 'Boolean'" :model-value="values[p.name] === 'true'" :aria-label="p.label"
          @update:model-value="v => values[p.name] = v ? 'true' : 'false'" />
        <Input v-bind="attrs" v-else v-model="values[p.name]" :type="p.type === 'Number' ? 'number' : p.type === 'Email' ? 'email' : 'text'"
          :placeholder="p.type === 'Time' ? '08:00' : undefined" :aria-label="p.label" />
      </FormField>
    </div>
    
  <DialogFooter>
      <Button v-if="chosen" variant="ghost" class="me-auto" @click="chosen = null"><Icon name="arrow-left" />Templates</Button>
      <Button variant="ghost" @click="open = false">Cancel</Button>
      <Button v-if="chosen" :disabled="!!missing || !name.trim()" @click="create"><Spinner v-if="busy" /><Icon v-else name="check" />Create</Button>
    </DialogFooter></DialogContent></Dialog>
</template>

<style scoped>
.new-choice {
  display: flex; align-items: flex-start; gap: .75rem; width: 100%; text-align: start; padding: .75rem;
  background: var(--card); border: 1px solid var(--border); border-radius: var(--radius);
}
.new-choice:hover { border-color: var(--ring); }
</style>
