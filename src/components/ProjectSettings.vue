<script setup lang="ts">
// Project › Settings, a tab for each part (`?tab=`), as Administration › Authentication has: the
// project's details, its options, its shared files (SharingCard) and its connectors
// (ConnectorsPanel, once a page of its own). Owners change the details and the options, and save
// them from the footer bar: each option changed is a commit to Development, so they're saved
// together, not as they're switched. What's saved before one fails stays saved. The files' public
// links and the connectors are saved by their own cards, as they're for Builders too.
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Alert, AlertAction, AlertTitle, Badge, Button, Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle, FormField, Icon, Input, InputTags, Separator, Switch, useToast } from '@ternarytech-io/gears-ui'
import { api, errorText, type Project } from '../api'
import { draftKey, useEditorDraft } from '../editorDraft'
import { keepDraft } from '../modelDraft'
import { projectSaved } from '../projectBuild'
import { setHasApplication } from '../session'
import type { TabItem } from '../tabs'
import AiNotesCard from './ai/AiNotesCard.vue'
import { useAiStatus } from './ai/aiStatus'
import ConnectorsPanel from './ConnectorsPanel.vue'
import DraftNotice from './DraftNotice.vue'
import NumberInput from './NumberInput.vue'
import SaveBuildGroup from './SaveBuildGroup.vue'
import SectionActions from './SectionActions.vue'
import SharingCard from './SharingCard.vue'
import SkeletonLines from './SkeletonLines.vue'
import TabBar from './TabBar.vue'

const props = defineProps<{ project: Project; isOwner: boolean; isBuilder: boolean }>()
/** The project was saved: what shows its name reads it again. */
const emit = defineEmits<{ changed: [] }>()
const toast = useToast()
const route = useRoute()
const router = useRouter()

const tabs: TabItem[] = [
  { label: 'Details', value: 'details', icon: 'box' },
  { label: 'Options', value: 'options', icon: 'adjustments-horizontal' },
  { label: 'File Sharing', value: 'sharing', icon: 'share' },
  { label: 'Connectors', value: 'connectors', icon: 'plug' }
]
// The address keeps the tab, so a reload or a shared link opens it.
const tab = computed({
  get: () => tabs.find(t => t.value === route.query.tab)?.value ?? 'details',
  set: value => { router.replace({ query: { ...route.query, tab: value === 'details' ? undefined : value } }) }
})

// What the AI remembers about the project (AI-Studio-Plan step 7), for its Builders while AI is on.
const aiStatus = useAiStatus()

// ---- The details and options, edited together ----
interface Settings {
  name: string; description: string
  hasApplication: boolean
  /** Whether pages' scripts run, and how long one may, in seconds. */
  scripts: boolean; scriptSeconds: number
  /** Whether Gears makes a form and a details module for each model. */
  makeForms: boolean
  /** Whether a page's iframes show only these sites; pages are checked on save. */
  limitFrames: boolean; frameDomains: string[]
}
const saved = ref<Settings | null>(null)
const form = ref<Settings | null>(null)
const error = ref('')
const saving = ref(false)
const copy = (settings: Settings): Settings => JSON.parse(JSON.stringify(settings))

/** The options were read; without them, the details can still be changed. */
const optionsRead = ref(false)
async function load() {
  error.value = ''
  const app = await api.appBuilder(props.project.id).catch(e => { error.value = errorText(e, 'The options couldn\'t be read.') })
  optionsRead.value = !!app
  saved.value = {
    name: props.project.name, description: props.project.description ?? '', hasApplication: app?.hasApplication ?? true, scripts: app?.scripts ?? true,
    scriptSeconds: app?.scriptSeconds ?? 5, makeForms: app?.makeForms ?? false, limitFrames: !!app?.frameDomains, frameDomains: app?.frameDomains ?? []
  }
  form.value = copy(saved.value)
  // A draft may hold options, which can't be compared with ones that weren't read.
  if (app) draft.check()
}
const dirty = computed(() => JSON.stringify(form.value) !== JSON.stringify(saved.value))
const draft = useEditorDraft<Settings | null>(() => props.isOwner && saved.value ? draftKey(props.project.id, 'settings') : null,
  () => form.value, () => saved.value && JSON.stringify(saved.value), () => dirty.value, value => { form.value = value })
onMounted(load)

/** The settings saved together, each with its keys. */
type Part = { keys: (keyof Settings)[]; what: string; save: (to: Settings) => Promise<unknown> }
const id = props.project.id
const parts: Part[] = [
  { keys: ['name', 'description'], what: 'The details', save: to => api.updateProject(id, { name: to.name.trim(), description: to.description.trim() }) },
  { keys: ['hasApplication'], what: 'Has Application', save: to => setHasApplication(to.hasApplication) },
  { keys: ['scripts', 'scriptSeconds'], what: 'Scripts', save: to => api.setScripts(id, to.scripts, to.scriptSeconds) },
  { keys: ['makeForms'], what: 'Make forms for models', save: to => api.setMakeForms(id, to.makeForms) },
  { keys: ['limitFrames', 'frameDomains'], what: 'Allowed sites for iframes', save: to => api.setFrameDomains(id, to.limitFrames ? to.frameDomains : null) }
]
const pick = (settings: Settings, keys: (keyof Settings)[]) => Object.fromEntries(keys.map(k => [k, settings[k]])) as Partial<Settings>

async function save() {
  if (!form.value || !saved.value) return
  saving.value = true
  error.value = ''
  let what = ''
  let any = false
  try {
    for (const part of parts) {
      const to = copy(form.value)
      if (JSON.stringify(pick(to, part.keys)) === JSON.stringify(pick(saved.value, part.keys))) continue
      what = part.what
      // Most are commits, which would leave the model draft out of date.
      await keepDraft(id, () => {}, () => part.save(to))
      Object.assign(saved.value, pick(to, part.keys))
      any = true
    }
    toast.add({ title: 'Saved the settings.', color: 'success', icon: 'check' })
    draft.clear()
  } catch (e) {
    error.value = `${what}: ${errorText(e, 'it couldn\'t be saved.')}`
    // What's left is kept as made on what's saved now.
    draft.flush()
  } finally {
    saving.value = false
    if (any) {
      emit('changed')
      void projectSaved(id)
    }
  }
}
function discard() {
  draft.clear()
  if (saved.value) form.value = copy(saved.value)
  error.value = ''
}
const blocked = computed(() => form.value && !form.value.name.trim() ? 'The project needs a name' : '')

async function destroy() {
  if (!confirm(`Delete ${props.project.name}? Its repository is archived on the server; this can't be undone here.`)) return
  error.value = ''
  try {
    await api.deleteProject(id)
    draft.clear()
    router.push({ name: 'projects' })
  } catch (e) {
    error.value = errorText(e, 'The project couldn\'t be deleted.')
  }
}
</script>

<template>
  <SectionActions v-if="isOwner" :status="form ? (dirty ? blocked || 'Unsaved changes' : 'Saved') : undefined">
    <SaveBuildGroup :project-id="project.id" :dirty="dirty" :busy="saving" :save-disabled="!!blocked" @save="save" @discard="discard" />
  </SectionActions>

  <TabBar v-model="tab" :items="tabs" />
  <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle><AlertAction><Button variant="ghost" size="icon-xs" aria-label="Dismiss" @click="error = ''"><Icon name="x" /></Button></AlertAction></Alert>
  <DraftNotice :draft="draft" what="the settings" @discard="discard" />

  <template v-if="tab === 'details'">
    <Card data-testid="about"><CardHeader><CardTitle>About</CardTitle></CardHeader><CardContent>
      <dl class="grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-4 text-sm">
        <div class="grid min-w-0 content-start gap-1"><dt class="text-muted-foreground">Root namespace</dt><dd class="font-mono break-words">{{ project.rootNamespace }}</dd></div>
        <div class="grid min-w-0 content-start gap-1"><dt class="text-muted-foreground">Database</dt><dd>{{ project.provider }}</dd></div>
        <div class="grid min-w-0 content-start gap-1"><dt class="text-muted-foreground">Your role</dt><dd><Badge variant="secondary">{{ project.role }}</Badge></dd></div>
        <!-- Owners have it in the Project card. -->
        <div v-if="!isOwner" class="col-span-full grid min-w-0 content-start gap-1"><dt class="text-muted-foreground">Description</dt><dd>{{ project.description || 'No description.' }}</dd></div>
      </dl>
    </CardContent></Card>

    <Card v-if="isOwner" data-testid="project"><CardHeader><CardTitle>Project</CardTitle><CardDescription>What it's called and what it's for.</CardDescription></CardHeader>
      <CardContent>
        <fieldset v-if="form" class="flex min-w-0 flex-col gap-4" :disabled="saving">
          <FormField label="Name" required :error="blocked ? 'Name the project.' : undefined" v-slot="{ attrs }"><Input v-bind="attrs" v-model="form.name" /></FormField>
          <FormField label="Description" v-slot="{ attrs }"><Input v-bind="attrs" v-model="form.description" /></FormField>
        </fieldset>
        <SkeletonLines v-else :lines="3" />
      </CardContent>
      <CardFooter class="justify-end border-t"><Button variant="outline" class="text-destructive" @click="destroy"><Icon name="trash" />Delete project</Button></CardFooter>
    </Card>

    <AiNotesCard v-if="aiStatus?.available && isBuilder" :project-id="project.id" />
  </template>

  <Card v-else-if="tab === 'options'" data-testid="options"><CardHeader><CardTitle>Options</CardTitle><CardDescription>Saved with the project's files, so they're promoted like them.{{ isOwner ? '' : ' Owners change them.' }}</CardDescription></CardHeader><CardContent>
    <fieldset v-if="form && optionsRead" class="min-w-0 text-sm" :disabled="saving || !isOwner">
      <label class="flex items-start gap-2"><Switch class="mt-0.5" v-model="form.hasApplication" :disabled="!isOwner" /><span>Has Application<span class="block text-muted-foreground">The project has a front-end Application. When it's off, the App Builder is hidden.</span></span></label>
      <Separator class="my-4" />
      <label class="flex items-start gap-2"><Switch class="mt-0.5" v-model="form.scripts" :disabled="!isOwner" /><span>Scripts<span class="block text-muted-foreground">Run script handlers: JavaScript in a sandbox with no access to the app, its session or the network, stopped at a time limit. When it's off, they don't run, and pages with them can't be saved.</span></span></label>
      <div v-if="form.scripts" class="mt-2 flex items-center gap-2 text-muted-foreground">
        <span>Time limit</span>
        <NumberInput :model-value="form.scriptSeconds" :min="1" :max="30" :disabled="!isOwner" style="width: 8rem" aria-label="Time limit in seconds"
          @update:model-value="v => { if (v != null) form!.scriptSeconds = Math.max(1, Math.min(30, Math.round(v))) }" />
        <span>seconds (1 to 30)</span>
      </div>
      <Separator class="my-4" />
      <label class="flex items-start gap-2"><Switch class="mt-0.5" v-model="form.makeForms" :disabled="!isOwner" /><span>Make forms for models<span class="block text-muted-foreground">Gears makes a form (create and edit) and a details module for each model, in the Module Builder's Made from models. They follow the model until they're edited. Turning it on makes them for the models there are.</span></span></label>
      <Separator class="my-4" />
      <label class="flex items-start gap-2"><Switch class="mt-0.5" v-model="form.limitFrames" :disabled="!isOwner" /><span>Allowed sites for iframes<span class="block text-muted-foreground">When it's on, a page's iframes can only show these sites (and the sites under them) or paths on the app; pages are checked when they're saved.</span></span></label>
      <InputTags v-if="form.limitFrames" v-model="form.frameDomains" placeholder="example.com" :disabled="!isOwner" class="mt-2" aria-label="Allowed sites" />
    </fieldset>
    <SkeletonLines v-else-if="!form" :lines="6" />
    <p v-else class="text-sm text-muted-foreground">They couldn't be read. Reload the page to try again.</p>
  </CardContent></Card>

  <SharingCard v-else-if="tab === 'sharing'" :project-id="project.id" :is-builder="isBuilder" />

  <ConnectorsPanel v-else :project-id="project.id" :can-edit="isBuilder" />
</template>
