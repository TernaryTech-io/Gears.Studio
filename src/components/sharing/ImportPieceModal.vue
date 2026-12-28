<script setup lang="ts">
// Import into a project (Project-Export-Plan step 5): an export file (a piece, or a whole project),
// what it would do item by item (new, the same as here, or clashing by name), an answer for each
// clash (Skip, the default, Replace, or Keep both with the import's renamed, which what refers to it
// in the import follows), then the import as one commit to Development, saved for
// Build. A change that affects existing data (a replaced model's columns) is confirmed first.
// What it needs (credentials, secrets, locations) is set in the project's Vault and Storages.
import { computed, ref, watch } from 'vue'
import { Alert, AlertDescription, AlertTitle, Badge, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Icon, Input, SelectMenu, Spinner, useToast } from '@ternarytech-io/gears-ui'
import { ApiError, api, errorText, type GearsExportDocument, type ImportChoice, type ImportPlan, type ImportPlanItem } from '../../api'
import { kindName } from './sharing'


const props = defineProps<{ projectId: string }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ imported: [] }>()
const toast = useToast()

const input = ref<HTMLInputElement | null>(null)
const document = ref<GearsExportDocument | null>(null)
const fileName = ref('')
const plan = ref<ImportPlan | null>(null)
const choices = ref<Record<string, ImportChoice>>({})
/** Keep both's new names, by item. */
const newNames = ref<Record<string, string>>({})
const confirming = ref<{ target: string; description: string }[] | null>(null)
const error = ref('')
const busy = ref(false)
const log = ref('')

watch(open, value => {
  if (!value) return
  document.value = null
  plan.value = null
  choices.value = {}
  newNames.value = {}
  confirming.value = null
  error.value = ''
  log.value = ''
})

const key = (i: ImportPlanItem) => `${i.kind}:${i.name}`

async function choose(event: Event) {
  const chosen = (event.target as HTMLInputElement).files?.[0]
  if (input.value) input.value.value = ''
  if (!chosen) return
  error.value = ''
  plan.value = null
  try {
    const parsed = JSON.parse(await chosen.text()) as GearsExportDocument
    if (typeof parsed?.format !== 'string' || !parsed.format.startsWith('gears-export/'))
      throw new Error('It isn\'t a Gears export.')
    document.value = parsed
    fileName.value = chosen.name
    busy.value = true
    plan.value = await api.planImport(props.projectId, parsed)
    choices.value = Object.fromEntries(plan.value.items.filter(i => i.status === 'Clash').map(i => [key(i), 'Skip' as ImportChoice]))
    newNames.value = Object.fromEntries(plan.value.items.filter(i => i.status === 'Clash').map(i => [key(i), `${i.name} 2`]))
  } catch (e) {
    error.value = e instanceof SyntaxError ? `${chosen.name} isn't JSON.` : errorText(e, 'The export couldn\'t be read.')
    document.value = null
  } finally {
    busy.value = false
  }
}

const groups = computed(() => {
  const by = new Map<string, ImportPlanItem[]>()
  for (const item of plan.value?.items ?? []) by.set(item.kind, [...(by.get(item.kind) ?? []), item])
  return [...by.entries()].map(([kind, items]) => ({ kind, label: kindName(kind, items.length), items }))
})
const counts = computed(() => {
  const items = plan.value?.items ?? []
  return { added: items.filter(i => i.status === 'New').length, same: items.filter(i => i.status === 'Same').length, clashes: items.filter(i => i.status === 'Clash').length }
})
const replacing = computed(() => Object.values(choices.value).filter(c => c !== 'Skip').length)
const unnamed = computed(() => Object.entries(choices.value).some(([k, c]) => c === 'KeepBoth' && !newNames.value[k]?.trim()))
const writes = computed(() => counts.value.added + replacing.value)
// The one-of-a-kind items (the theme, the menu, the logo…) can't be kept twice.
const single = new Set(['theme', 'navigation', 'footer', 'api', 'application', 'modelAccess', 'automationGroups', 'logo', 'file'])
const choiceItems = (i: ImportPlanItem) => [
  { label: "Keep this project's", value: 'Skip' },
  { label: "Replace it with the import's", value: 'Replace' },
  { label: "Keep both, the import's renamed", value: 'KeepBoth', disabled: single.has(i.kind) }
]
const needs = computed(() => plan.value?.needs ?? null)
const needLines = computed(() => {
  const n = needs.value
  if (!n) return []
  return [
    ...n.credentials.map(c => `Credential ${c.name} (${c.usedBy.join(', ')})`),
    ...n.secrets.map(s => `Secret ${s.name} (${s.usedBy.join(', ')})`),
    ...n.storages.map(s => `${s.name}'s location (${s.kind})`),
    ...(n.mail ? ['A mail server'] : []),
    ...n.groups.map(g => `User Group ${g}`),
    ...n.nodePackages.map(p => `Node package ${p.id} ${p.version}, fetched from ${p.feed ?? 'the package feeds'} as it imports`)
  ]
})

async function run(confirmed: boolean) {
  if (!document.value) return
  busy.value = true
  error.value = ''
  log.value = ''
  try {
    const answers = Object.entries(choices.value).map(([k, choice]) => {
      const at = k.indexOf(':')
      return { kind: k.slice(0, at), name: k.slice(at + 1), choice, newName: choice === 'KeepBoth' ? newNames.value[k]?.trim() ?? null : null }
    })
    const started = await api.importInto(props.projectId, document.value, answers, false, confirmed)
    if (started.run) {
      let current = started.run
      while (current.status === 'Running' || current.status === 'Queued') {
        await new Promise(resolve => setTimeout(resolve, 1000))
        current = await api.build(props.projectId, current.id)
      }
      if (current.status !== 'Succeeded') {
        log.value = current.log ?? ''
        throw new Error('The import failed, and nothing was changed. Its log is below.')
      }
    }
    toast.add({ title: `Imported ${document.value.name}.`, description: 'Saved to Development: build it from Models.', color: 'success', icon: 'check' })
    open.value = false
    emit('imported')
  } catch (e) {
    if (e instanceof ApiError && e.code === 'confirmation_required')
      confirming.value = (e.body?.changes ?? []) as { target: string; description: string }[]
    else
      error.value = errorText(e, 'It couldn\'t be imported.')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="flex max-h-[90svh] flex-col sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Import</DialogTitle>
        <DialogDescription>From a Gears export: a piece of a project, or a whole one. It's saved to Development as one commit, for Build.</DialogDescription>
      </DialogHeader>
      <div class="-mx-6 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6">
        <Alert v-if="error" variant="destructive"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
        <pre v-if="log" class="max-h-48 overflow-auto rounded-md bg-muted p-2 text-xs whitespace-pre-wrap">{{ log }}</pre>
        <input ref="input" type="file" accept=".json,application/json" class="hidden" @change="choose" />
        <div class="flex items-center gap-2">
          <Button variant="outline" :disabled="busy && !plan" @click="input?.click()">
            <Spinner v-if="busy && !plan" /><Icon v-else name="file-upload" />{{ document ? 'Choose another' : 'Choose a file' }}
          </Button>
          <span v-if="document" class="text-sm"><strong>{{ document.name }}</strong> · {{ fileName }}</span>
        </div>

        <template v-if="plan">
          <Alert v-for="w in plan.warnings" :key="w" variant="warning"><Icon name="alert-triangle" /><AlertTitle>{{ w }}</AlertTitle></Alert>
          <p class="text-sm text-muted-foreground">
            {{ counts.added }} new, {{ counts.same }} the same as here<template v-if="counts.clashes">, {{ counts.clashes }} with a name this project has already: choose for each</template>.
          </p>
          <div class="flex flex-col gap-3">
            <section v-for="g in groups" :key="g.kind">
              <div class="mb-1 text-sm font-medium text-muted-foreground">{{ g.label }}</div>
              <div v-for="i in g.items" :key="key(i)" class="flex items-center gap-2 border-b py-1.5">
                <span :class="['min-w-0 flex-1 truncate text-sm', { 'text-muted-foreground': i.status === 'Same' }]">{{ i.name }}</span>
                <Badge v-if="i.status === 'New'" variant="success">New</Badge>
                <Badge v-else-if="i.status === 'Same'" variant="secondary">The same</Badge>
                <template v-else>
                  <Input v-if="choices[key(i)] === 'KeepBoth'" v-model="newNames[key(i)]" class="h-8 w-44" :aria-label="`${kindName(i.kind, 1)} ${i.name}, imported as`" />
                  <SelectMenu v-model="choices[key(i)]" :items="choiceItems(i)" size="sm" class="w-60" :aria-label="`${kindName(i.kind, 1)} ${i.name}`" />
                </template>
              </div>
            </section>
          </div>
          <div v-if="needLines.length">
            <div class="mb-1 text-sm font-medium">What it needs</div>
            <ul class="list-disc ps-5 text-sm text-muted-foreground">
              <li v-for="line in needLines" :key="line">{{ line }}</li>
            </ul>
            <p class="mt-1 text-sm text-muted-foreground">Set them in each environment's Vault, Storages, Mail and Members.</p>
          </div>
          <Alert v-if="confirming" variant="warning">
            <Icon name="alert-triangle" />
            <AlertTitle>Some changes affect existing data. Import anyway?</AlertTitle>
            <AlertDescription>
              <ul class="list-disc ps-5">
                <li v-for="c in confirming" :key="c.target + c.description">{{ c.target }}: {{ c.description }}</li>
              </ul>
            </AlertDescription>
          </Alert>
        </template>
      </div>
      <DialogFooter>
        <Button variant="outline" @click="open = false">Cancel</Button>
        <Button v-if="confirming" :disabled="busy" @click="run(true)"><Spinner v-if="busy" /><Icon v-else name="alert-triangle" />Confirm and import</Button>
        <Button v-else :disabled="!plan || !writes || unnamed || busy" @click="run(false)">
          <Spinner v-if="busy && !!plan" /><Icon v-else name="package-import" />{{ writes ? `Import ${writes} item${writes === 1 ? '' : 's'}` : 'Nothing to import' }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>

