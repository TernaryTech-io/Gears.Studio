<script setup lang="ts">
// The Page Builder at work: the toolbar (the page, new page, undo and redo, the device and density
// the canvas shows, zoom), the Components,
// Modules and Outline tabs on the left, the canvas in the middle and the inspector on the right.
// As the Module Builder (`kind` module) it works on a module the same way, as a page (modules.ts):
// its components, data items, variables and inputs, saved to .gears/modules/.
// While the theme has a footer, the Page Builder lists it first (`FooterKey`): the Application's
// footer, built like a page but holding components only, saved to .gears/footer.json.
// Save and Discard sit in the footer bar; each save is a commit to Development. Keyboard: Ctrl+Z and
// Ctrl+Y (or Ctrl+Shift+Z) undo and redo, Ctrl+S saves, Ctrl+D duplicates, Delete deletes, Escape
// selects the container of the selection.
import { computed, onBeforeUnmount, onMounted, provide, ref, toRef, watch } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { Alert, AlertAction, AlertDescription, AlertTitle, Badge, Button, Icon, SelectMenu, Tooltip, TooltipContent, TooltipTrigger, useToast } from '@ternarytech-io/gears-ui'
import Segmented from '../Segmented.vue'
import { api, errorText, type ComponentCatalog, type PageDocument, type PageIssue, type Project } from '../../api'
import { defaultTheme, withDefaults, type FullTheme } from '../../appTheme'
import { builderKey, createBuilder } from './builder'
import { draggingKey, useDragging } from './dragging'
import { createPageData, dataScopeKey, pageDataKey } from './pageData'
import BuilderCanvas from './BuilderCanvas.vue'
import BuilderInspector from './BuilderInspector.vue'
import ComponentsTab from './ComponentsTab.vue'
import ModulesTab from './ModulesTab.vue'
import { asModule, asPage } from './modules'
import { createSandbox } from '../runtime/page/sandbox'
import { asResult, rowObjectsOf, transformApi, transformError, type TransformOwner } from './transforms'
import { evaluateText } from './expressions'
import { ApiError, type PageDataResult } from '../../api'
import OutlineTab from './OutlineTab.vue'
import SaveBuildGroup from '../SaveBuildGroup.vue'
import SectionActions from '../SectionActions.vue'
import DraftNotice from '../DraftNotice.vue'
import { draftKey, useEditorDraft, type StoredDraft } from '../../editorDraft'
import { projectSaved } from '../../projectBuild'
import AiChatPanel from '../ai/AiChatPanel.vue'
import { useAiStatus } from '../ai/aiStatus'
import EmptyState from '../EmptyState.vue'
import TabBar from '../TabBar.vue'

const props = defineProps<{ project: Project; catalog: ComponentCatalog; kind?: 'page' | 'module' }>()
const moduleMode = computed(() => props.kind === 'module')
/** "page" or "module", in what it says. */
const noun = computed(() => (moduleMode.value ? 'module' : 'page'))
const route = useRoute()
const router = useRouter()
const toast = useToast()

const canEdit = computed(() => ['Builder', 'Developer', 'Owner'].includes(props.project.role))
const builder = createBuilder(props.catalog, canEdit)
builder.kind.value = props.kind ?? 'page'
const dragging = useDragging(builder)
provide(builderKey, builder)
provide(draggingKey, dragging)
// What tables can be bound to: the data sources, their models and the shared saved queries.
provide(pageDataKey, createPageData(props.project.id))
// ---- The canvas's scripts: data items' transformers run in a sandbox of the builder's, their
// console output (and failures) in the Console panel. ----
interface ConsoleLine { at: string; level: string; source: string; text: string }
const consoleLines = ref<ConsoleLine[]>([])
const consoleOpen = ref(false)
const scripts = ref({ on: true, seconds: 5 })
function say(level: string, source: string, text: string) {
  consoleLines.value = [...consoleLines.value.slice(-199), { at: new Date().toLocaleTimeString(), level, source, text }]
  if (level === 'error') consoleOpen.value = true
}
const sandbox = createSandbox()
async function transform(owner: TransformOwner, result: PageDataResult): Promise<PageDataResult> {
  const where = `${owner.name}'s transformer`
  if (!scripts.value.on) throw new ApiError(0, 'transform', `Scripts are off for this project (Settings), so ${where} didn't run.`)
  try {
    const get = (path: string) => {
      if (typeof path !== 'string' || /[{}]/.test(path)) throw new Error('get takes a path, such as ordersTable.selectedRow.')
      return evaluateText(`{{ ${path} }}`, n => builder.previewName(n, null))
    }
    const rows = await sandbox.run(owner.script, { item: null, index: null, rows: rowObjectsOf(result) },
      transformApi(get, (level, args) => say(level, where, args.join(' '))), scripts.value.seconds)
    const shaped = asResult(result, rows, owner.name)
    say('info', where, `${result.rows.length} rows in, ${shaped.rows.length} out.`)
    return shaped
  } catch (e) {
    const failed = e instanceof ApiError ? e : transformError(owner.name, e)
    say('error', where, failed.message)
    throw failed
  }
}
onBeforeUnmount(() => sandbox.dispose())

// The page's data items, unsaved: the canvas sends each item itself rather than the page's name.
provide(dataScopeKey, {
  items: computed(() => builder.page.value.data ?? []), page: computed(() => null),
  transform
})

// The footer: listed while the theme turns it on; `footer` is the saved one (null until it's built).
const FooterKey = '@footer'
const footer = ref<PageDocument | null>(null)
const footerIssues = ref<PageIssue[]>([])
const footerMode = computed(() => !moduleMode.value && original.value === FooterKey)
const blankFooter = (): PageDocument => ({ name: 'Footer', props: {}, components: [], frames: [], events: [] })

const pages = ref<PageDocument[]>([])
// The Module Builder's modules (as pages) are `pages` there; the pages, which Go to picks from, are `others` then.
const others = ref<PageDocument[]>([])
// Go to's handlers pick from them (and the address values each takes).
watch([pages, others], () => { builder.otherPages.value = moduleMode.value ? others.value : pages.value }, { immediate: true })
const issues = ref<PageIssue[]>([])
const loaded = ref(false)
const error = ref('')
const busy = ref(false)

// The page open: `original` is its saved name (null for a new one), `saved` its saved text.
const open = ref(false)
const original = ref<string | null>(null)
const saved = ref('')
const dirty = computed(() => open.value && JSON.stringify(builder.page.value) !== saved.value)
const pageIssues = computed(() => footerMode.value ? footerIssues.value : issues.value.filter(i => i.page === original.value))

// Ask AI (AI-Studio-Plan step 4): a chat that works on the pages, modules, menu and footer, offered
// while AI is the builder's to use. It works on what's saved, so the builder's own changes come first;
// once it saves, the pages are read again and the open one stays open.
const aiStatus = useAiStatus()
const aiOpen = ref(false)
const aiContext = computed(() => {
  const where = moduleMode.value ? 'the App Builder\'s Module Builder' : 'the App Builder\'s Page Builder'
  if (!open.value) return `${where}, with nothing open.`
  if (footerMode.value) return `${where}, with the footer open.`
  return original.value ? `${where}, with the ${moduleMode.value ? 'module' : 'page'} ${original.value} open.` : `${where}, with a new, unsaved ${noun.value} open.`
})
const aiBlocked = computed(() => dirty.value ? 'Save or discard your changes first: the AI works on what\'s saved.' : null)
async function aiSaved() {
  const name = open.value ? original.value : null
  await load()
  openPage(name)
}

// Unsaved changes kept in this browser while you move around (editorDraft.ts): per page or module,
// and one for a new one that hasn't been saved.
const NewDraft = '(new)'
const keyOf = (name: string | null) => draftKey(props.project.id, moduleMode.value ? 'module' : 'page', name ?? NewDraft)
const draft = useEditorDraft<PageDocument>(() => canEdit.value && open.value ? keyOf(original.value) : null,
  () => builder.page.value, () => open.value ? saved.value : null, () => dirty.value, value => builder.load(value))
function newDraft(): StoredDraft<PageDocument> | null {
  try {
    const text = localStorage.getItem(keyOf(null))
    return text ? JSON.parse(text) : null
  } catch {
    return null
  }
}

const tab = ref('components')
// The footer places no modules.
const tabs = computed(() => [
  { label: 'Components', value: 'components' },
  ...(footerMode.value ? [] : [{ label: 'Modules', value: 'modules' }]),
  { label: 'Outline', value: 'outline' }
])

// The Application's theme (accent, font, corner radius, density), which the canvas is drawn in.
const theme = ref<FullTheme>(defaultTheme)

async function load() {
  try {
    const [set, settings, moduleSet, footerState] = await Promise.all([api.pages(props.project.id), api.appBuilder(props.project.id).catch(() => null),
      api.modules(props.project.id).catch(() => null), moduleMode.value ? null : api.footer(props.project.id).catch(() => null)])
    footer.value = footerState?.footer ?? null
    footerIssues.value = footerState?.issues ?? []
    if (settings) {
      theme.value = withDefaults(settings.theme)
      scripts.value = { on: settings.scripts !== false, seconds: settings.scriptSeconds ?? 5 }
    }
    builder.modules.value = moduleSet?.modules ?? []
    if (moduleMode.value) {
      others.value = set.pages
      pages.value = (moduleSet?.modules ?? []).map(asPage)
      issues.value = moduleSet?.issues ?? []
    } else {
      pages.value = set.pages
      issues.value = set.issues
    }
    error.value = ''
  } catch (e) {
    error.value = errorText(e, 'The pages could not be loaded.')
  } finally {
    loaded.value = true
  }
}

/** Opens a saved page by name (any case), or the first one. The open one's changes stay in this browser. */
function openPage(name: string | null) {
  draft.flush()
  if (name === FooterKey && footerListed.value) return openFooter()
  builder.kind.value = moduleMode.value ? 'module' : 'page'
  const page = (name && pages.value.find(p => p.name.toLowerCase() === name.toLowerCase())) || (name === null ? pages.value[0] : undefined)
  if (!page) {
    open.value = false
    original.value = null
    if (route.query.page) router.replace({ query: { ...route.query, page: undefined } })
    return true
  }
  builder.load(JSON.parse(JSON.stringify(page)))
  saved.value = JSON.stringify(builder.page.value)
  original.value = page.name
  open.value = true
  draft.check()
  if (route.query.page !== page.name) router.replace({ query: { ...route.query, page: page.name, new: undefined } })
  return true
}

/** Opens the footer: the saved one, or a new one (saved once something is on it). */
function openFooter() {
  builder.kind.value = 'footer'
  builder.load(JSON.parse(JSON.stringify(footer.value ?? blankFooter())))
  saved.value = JSON.stringify(builder.page.value)
  original.value = FooterKey
  open.value = true
  if (tab.value === 'modules') tab.value = 'components'
  draft.check()
  if (route.query.page !== FooterKey) router.replace({ query: { ...route.query, page: FooterKey, new: undefined } })
  return true
}

function nameTaken(name: string, except: string | null) {
  const lower = name.toLowerCase()
  return pages.value.some(p => p.name.toLowerCase() === lower && p.name !== except)
}
function pageNameProblem(name: string): string | null {
  if (!/^[\p{L}\p{Nd}][\p{L}\p{Nd} _-]{0,79}$/u.test(name)) return 'Start with a letter or digit; then letters, digits, spaces, - or _ (at most 80).'
  if (nameTaken(name, original.value)) return `There's already a ${noun.value} named ${name}.`
  return null
}

function newPage() {
  // An open page's changes stay in this browser; only a new one's would be replaced.
  if (!canEdit.value || (original.value === null && dirty.value && !confirm(`Discard the new ${noun.value}?`))) return
  draft.flush()
  builder.kind.value = moduleMode.value ? 'module' : 'page'
  const base = moduleMode.value ? 'New module' : 'New page'
  let name = base
  for (let n = 2; nameTaken(name, null); n++) name = `${base} ${n}`
  builder.load(moduleMode.value
    ? asPage({ name, width: 12, height: 30, components: [], data: [], variables: [] })
    : { name, props: { title: name }, components: [], frames: [], events: [] })
  saved.value = ''
  original.value = null
  open.value = true
  tab.value = 'components'
  router.replace({ query: { ...route.query, page: undefined, new: undefined } })
}

async function save() {
  if (!dirty.value || busy.value || !canEdit.value) return
  busy.value = true
  error.value = ''
  try {
    const page = builder.page.value
    if (footerMode.value) {
      const state = await api.saveFooter(props.project.id, page)
      footer.value = state.footer
      footerIssues.value = state.issues
      draft.clear()
      saved.value = JSON.stringify(page)
      toast.add({ title: 'Saved the footer to Development.', color: 'success', icon: 'check' })
      void projectSaved(props.project.id)
      return
    }
    if (moduleMode.value) {
      const set = await api.saveModule(props.project.id, asModule(page), original.value ?? undefined)
      builder.modules.value = set.modules
      pages.value = set.modules.map(asPage)
      issues.value = set.issues
    } else {
      const set = await api.savePage(props.project.id, page, original.value ?? undefined)
      pages.value = set.pages
      issues.value = set.issues
    }
    // Saved: its draft goes (a new one's too), before it takes its name.
    draft.clear()
    original.value = page.name
    saved.value = JSON.stringify(page)
    toast.add({ title: `Saved ${page.name} to Development.`, color: 'success', icon: 'check' })
    void projectSaved(props.project.id)
    router.replace({ query: { ...route.query, page: page.name } })
  } catch (e) {
    error.value = errorText(e, `The ${noun.value} could not be saved.`)
  } finally {
    busy.value = false
  }
}

function discard() {
  // Nothing different from what's saved: only the notice about it goes.
  if (!dirty.value) return draft.clear()
  if (!confirm(`Discard the unsaved changes to this ${noun.value}?`)) return
  draft.clear()
  if (original.value) openPage(original.value)
  else openPage(null)
}

async function deletePage() {
  if (!original.value) {
    if (confirm(`Discard this new ${noun.value}?`)) {
      draft.clear()
      openPage(null)
    }
    return
  }
  if (footerMode.value) {
    if (!footer.value) {
      draft.clear()
      openPage(null)
      return
    }
    if (!confirm('Delete the footer? The theme still has one turned on, so it shows nothing until it\'s built again. This can\'t be undone here.')) return
    busy.value = true
    try {
      const state = await api.deleteFooter(props.project.id)
      footer.value = state.footer
      footerIssues.value = state.issues
      draft.clear()
      toast.add({ title: 'Deleted the footer.', color: 'success', icon: 'check' })
      openPage(null)
    } catch (e) {
      error.value = errorText(e, 'The footer could not be deleted.')
    } finally {
      busy.value = false
    }
    return
  }
  if (!confirm(moduleMode.value ? `Delete the module ${original.value}? This can't be undone here.`
    : `Delete the page ${original.value}? It leaves the Application's menu too. This can't be undone here.`)) return
  busy.value = true
  try {
    if (moduleMode.value) {
      const set = await api.deleteModule(props.project.id, original.value)
      builder.modules.value = set.modules
      pages.value = set.modules.map(asPage)
      issues.value = set.issues
    } else {
      const set = await api.deletePage(props.project.id, original.value)
      pages.value = set.pages
      issues.value = set.issues
    }
    toast.add({ title: `Deleted ${original.value}.`, color: 'success', icon: 'check' })
    openPage(null)
  } catch (e) {
    error.value = errorText(e, `The ${noun.value} could not be deleted.`)
  } finally {
    busy.value = false
  }
}

function renamePage(name: string) {
  builder.change(p => { p.name = name })
}

// The footer is listed first while the theme has one (Theme Designer › Layout); it's no page of the menu.
const footerListed = computed(() => !moduleMode.value && theme.value.footer)
const pageItems = computed(() => {
  const items = [
    ...(footerListed.value ? [{ label: 'Footer (under every page)', value: FooterKey }] : []),
    ...pages.value.map(p => ({ label: p.name, value: p.name }))
  ]
  return open.value && !original.value ? [{ label: `${builder.page.value.name} (new)`, value: '' }, ...items] : items
})
// The saved page in the Development app, in a new tab (the footer: the app's first page, under which it shows).
const appHref = computed(() => original.value && !moduleMode.value
  ? router.resolve({ name: 'app', params: { id: props.project.id, environment: 'development', page: footerMode.value ? undefined : original.value } }).href
  : undefined)
const zoomItems = [0.5, 0.75, 1, 1.25].map(z => ({ label: `${z * 100}%`, value: z }))

// ---- Keyboard ----
function key(event: KeyboardEvent) {
  if (!open.value) return
  const typing = (event.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable="true"]')
  const mod = event.ctrlKey || event.metaKey
  const lower = event.key.toLowerCase()
  if (mod && lower === 's') {
    event.preventDefault()
    save()
  } else if (typing) {
    return
  } else if (mod && lower === 'z') {
    event.preventDefault()
    if (event.shiftKey) builder.redo()
    else builder.undo()
  } else if (mod && lower === 'y') {
    event.preventDefault()
    builder.redo()
  } else if (mod && lower === 'd' && builder.selected.value) {
    event.preventDefault()
    builder.duplicate(builder.selected.value)
  } else if ((event.key === 'Delete' || event.key === 'Backspace') && builder.selected.value) {
    event.preventDefault()
    builder.remove(builder.selected.value)
  } else if (event.key === 'Escape' && builder.selected.value) {
    builder.select(builder.locate(builder.selected.value)?.owner?.id ?? null)
  }
}
// Leaving the Studio (a reload, a closed tab): the last changes are kept with the rest.
const unload = () => draft.flush()

onMounted(async () => {
  window.addEventListener('keydown', key)
  window.addEventListener('beforeunload', unload)
  await load()
  // ?new=page starts a new page (the Navigation Builder's New page); ?page= opens one.
  if (route.query.new === 'page' && canEdit.value) newPage()
  else if (!route.query.page && canEdit.value && newDraft()) openNew(newDraft()!)
  else openPage(typeof route.query.page === 'string' ? route.query.page : null)
})

// The new page (or module) kept in this browser, open again.
function openNew(kept: StoredDraft<PageDocument>) {
  builder.load(kept.value)
  saved.value = ''
  original.value = null
  open.value = true
  tab.value = 'components'
  draft.restored.value = kept.at
}
onBeforeUnmount(() => {
  window.removeEventListener('keydown', key)
  window.removeEventListener('beforeunload', unload)
  dragging.cancel()
})
// Leaving for another part of the Studio keeps the changes (editorDraft.ts), so nothing asks.
onBeforeRouteLeave(() => draft.flush())

const zoom = toRef(builder.zoom)
const devices = [
  { value: 'desktop', label: 'Desktop', icon: 'device-desktop' },
  { value: 'tablet', label: 'Tablet', icon: 'device-tablet' },
  { value: 'phone', label: 'Phone', icon: 'device-mobile' }
] as const
const densityItems = [
  { label: "Theme's density", value: 'theme' }, { label: 'Compact', value: 'compact' }, { label: 'Comfortable', value: 'comfortable' }, { label: 'Spacious', value: 'spacious' }
]
const previewDensity = computed({
  get: () => builder.previewDensity.value ?? 'theme',
  set: (v: string | number | null | undefined) => { builder.previewDensity.value = v === 'compact' || v === 'comfortable' || v === 'spacious' ? v : null }
})
</script>

<template>
  <SectionActions v-if="canEdit" :status="open ? (dirty ? 'Unsaved changes' : 'Saved') : undefined">
    <Button v-if="aiStatus?.available" variant="outline" size="sm" @click="aiOpen = true"><Icon name="sparkles" /><span class="max-sm:sr-only">Ask AI</span></Button>
    <SaveBuildGroup :project-id="project.id" :dirty="!!open && dirty" :busy="busy" @save="save" @discard="discard" />
  </SectionActions>
  <AiChatPanel v-if="aiStatus?.available && canEdit" v-model:open="aiOpen" :project-id="project.id" place="app-builder" :context="aiContext" :blocked="aiBlocked"
    @saved="aiSaved" />

  <div class="page-builder">
    <div class="builder-toolbar">
      <Icon :name="moduleMode ? 'components' : footerMode ? 'layout-bottombar' : 'layout-dashboard'" class="text-muted-foreground size-4" />
      <SelectMenu :model-value="original ?? ''" :items="pageItems" :placeholder="moduleMode ? 'No modules yet' : 'No pages yet'" class="page-picker"
        :aria-label="moduleMode ? 'Module' : 'Page'" :disabled="!pageItems.length" @update:model-value="v => v && v !== original && openPage(String(v))" size="sm" />
      <Button v-if="canEdit" variant="outline" size="sm" @click="newPage"><Icon name="plus" />{{ moduleMode ? 'New module' : 'New page' }}</Button>
      <Button v-if="original && !moduleMode" variant="ghost" size="sm" as="a" :href="appHref" target="_blank"
        :title="dirty ? `Opens the saved ${footerMode ? 'footer' : 'page'} in the Development app; save to see your changes there.` : `Opens the ${footerMode ? 'footer' : 'page'} in the Development app.`"><Icon name="external-link" />Open in app</Button>
      <Badge variant="info" v-if="footerMode">Footer · every page</Badge>
      <Badge variant="secondary" v-if="!canEdit">Read only</Badge>
      <div class="ms-auto flex items-center gap-1">
        <template v-if="open && canEdit">
          <Tooltip><TooltipTrigger as-child>
            <Button variant="ghost" size="icon-sm" aria-label="Undo" :disabled="!builder.undoStack.value.length" @click="builder.undo()"><Icon name="arrow-back-up" /></Button>
          </TooltipTrigger><TooltipContent>Undo (Ctrl+Z)</TooltipContent></Tooltip>
          <Tooltip><TooltipTrigger as-child>
            <Button variant="ghost" size="icon-sm" aria-label="Redo" :disabled="!builder.redoStack.value.length" @click="builder.redo()"><Icon name="arrow-forward-up" /></Button>
          </TooltipTrigger><TooltipContent>Redo (Ctrl+Y)</TooltipContent></Tooltip>
        </template>
        <template v-if="open">
          <!-- The page on a desktop, a tablet or a phone (its Columns' widths), and in a density, without changing the theme. -->
          <Segmented v-model="builder.device.value" :items="devices" icon-only aria-label="Device" />
          <SelectMenu v-model="previewDensity" :items="densityItems" style="width: 9.5rem" aria-label="Density to preview" size="sm" />
        </template>
        <SelectMenu v-if="open" v-model="zoom" :items="zoomItems" style="width: 6rem" aria-label="Zoom" size="sm" />
      </div>
    </div>

    <Alert v-if="error" variant="destructive" class="rounded-none">
      <Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle>
      <AlertAction><Button variant="ghost" size="icon-sm" aria-label="Dismiss" @click="error = ''"><Icon name="x" /></Button></AlertAction>
    </Alert>
    <DraftNotice :draft="draft" :what="original ?? undefined" class="rounded-none" @discard="discard" />
    <Alert variant="warning" v-if="pageIssues.length" class="rounded-none"><Icon name="alert-circle" /><AlertTitle>{{ `${footerMode ? 'The footer' : original} has ${pageIssues.length === 1 ? 'a problem' : `${pageIssues.length} problems`}` }}</AlertTitle><AlertDescription>{{ pageIssues.map(i => (i.path ? `${i.path}: ` : '') + i.message).join(' ') }}</AlertDescription></Alert>

    <div class="builder-panels">
      <aside class="builder-left">
        <TabBar variant="line" v-model="tab" :items="tabs" class="builder-tabs" />
        <div class="builder-left-body">
          <ComponentsTab v-if="tab === 'components'" />
          <ModulesTab v-else-if="tab === 'modules'" :project-id="project.id" />
          <OutlineTab v-else-if="open" />
        </div>
      </aside>

      <main class="builder-center">
        <BuilderCanvas v-if="open" :theme="theme" class="builder-canvas-fill" />
        <div v-if="open" :class="['builder-console', { open: consoleOpen }]">
          <div class="builder-console-bar">
            <button type="button" class="builder-console-toggle" :aria-expanded="consoleOpen" @click="consoleOpen = !consoleOpen">
              <Icon :name="consoleOpen ? 'chevron-down' : 'chevron-up'" class="size-4" /> Console
              <Badge v-if="consoleLines.length" :variant="consoleLines.some(l => l.level === 'error') ? 'destructive' : 'secondary'">{{ consoleLines.length }}</Badge>
            </button>
            <span class="text-sm text-muted-foreground truncate">Components' transformers, as the canvas runs them.</span>
            <Button v-if="consoleOpen && consoleLines.length" variant="ghost" size="sm" class="ms-auto"
              @click="consoleLines = []"><Icon name="clear-all" />Clear</Button>
          </div>
          <div v-if="consoleOpen" class="builder-console-lines" role="log">
            <div v-if="!consoleLines.length" class="text-sm text-muted-foreground p-2">Nothing yet. A transformer's console.log shows here.</div>
            <div v-for="(l, i) in consoleLines" :key="i" :class="['builder-console-line', `level-${l.level}`]">
              <span class="text-muted-foreground">{{ l.at }}</span> <span class="font-medium">{{ l.source }}</span> {{ l.text }}
            </div>
          </div>
        </div>
        <div v-else-if="loaded" class="builder-empty">
          <EmptyState v-if="moduleMode" icon="components" title="No modules yet"
            description="A module is components on their own grid, with their data and variables, made once and placed on pages. Its inputs are set on each page; changing it changes it everywhere. Make one here, or with Save as module on a container in the Page Builder.">
            <Button v-if="canEdit" @click="newPage"><Icon name="plus" />New module</Button>
          </EmptyState>
          <EmptyState v-else icon="layout-dashboard" title="No pages yet"
            description="Pages are laid out from components on a 12-column grid, with side, modal and split panels. Each one joins the Application's menu.">
            <Button v-if="canEdit" @click="newPage"><Icon name="plus" />New page</Button>
          </EmptyState>
        </div>
      </main>

      <aside class="builder-right">
        <BuilderInspector v-if="open" :page-name-problem="pageNameProblem" @rename-page="renamePage" @delete-page="deletePage" @error="e => (error = e)" />
      </aside>
    </div>

    <!-- What's being dragged, beside the pointer. -->
    <div v-if="builder.drag.active && builder.drag.mode !== 'resize'" class="drag-chip"
      :style="{ left: `${builder.drag.pointerX + 14}px`, top: `${builder.drag.pointerY + 10}px` }">
      <Icon :name="builder.types.get(builder.drag.type)?.icon ?? 'box'" class="size-4" />
      {{ builder.drag.mode === 'new'
        ? builder.catalog.presets?.find(p => p.id === builder.drag.preset)?.label ?? builder.types.get(builder.drag.type)?.label
        : builder.locate(builder.drag.id)?.component.name }}
      <span v-if="!builder.drag.target && builder.types.get(builder.drag.type)?.placement !== 'Frame'" class="text-muted-foreground">· drop on a grid or panel</span>
    </div>
  </div>
</template>

<style scoped>
/* Its panels reach the footer bar, so a line parts them. */
.page-builder { display: flex; flex-direction: column; height: 100%; min-height: 0; border-bottom: 1px solid var(--border); }
.builder-toolbar { display: flex; align-items: center; gap: 0.5rem; padding: 0.5rem 0.75rem; border-bottom: 1px solid var(--border); background: var(--card); }
.page-picker { width: 16rem; }
.builder-panels { flex: 1; min-height: 0; display: grid; grid-template-columns: 17rem minmax(0, 1fr) 20rem; }
.builder-left, .builder-right { min-height: 0; display: flex; flex-direction: column; background: var(--card); }
.builder-left { border-right: 1px solid var(--border); }
.builder-right { border-left: 1px solid var(--border); }
.builder-tabs { padding: 0.5rem 0.75rem 0; border-bottom: 1px solid var(--border); }
.builder-tabs :deep([data-slot=tabs-list]) { border-bottom: 0; flex-wrap: nowrap; }
.builder-tabs :deep([data-slot=tabs-trigger]) { padding-inline: 0.5rem; white-space: nowrap; }
.builder-left-body { flex: 1; min-height: 0; overflow-y: auto; }
.builder-center { min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.builder-center > .builder-canvas-fill { flex: 1; min-height: 0; }
.builder-console { flex: none; border-top: 1px solid var(--border); background: var(--card); }
.builder-console-bar { display: flex; align-items: center; gap: 0.5rem; padding: 0.25rem 0.75rem; }
.builder-console-toggle { display: inline-flex; align-items: center; gap: 0.35rem; border: 0; background: none; color: inherit; font-size: 0.8125rem; font-weight: 600; padding: 0.15rem 0; }
.builder-console-lines { height: 11rem; overflow-y: auto; font-family: var(--font-mono); font-size: 0.75rem; border-top: 1px solid var(--border); }
.builder-console-line { padding: 0.15rem 0.75rem; white-space: pre-wrap; word-break: break-word; border-bottom: 1px solid var(--border); }
.builder-console-line.level-error { color: var(--destructive); }
.builder-console-line.level-warn { color: var(--warning); }
.builder-empty { height: 100%; display: grid; place-items: center; padding: 2rem; background: var(--muted); }
.drag-chip {
  position: fixed; z-index: 2000; pointer-events: none; display: inline-flex; align-items: center; gap: 0.35rem;
  padding: 0.2rem 0.5rem; border-radius: var(--radius); font-size: 0.8125rem; white-space: nowrap;
  background: var(--card); border: 1px solid var(--primary); box-shadow: 0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1);
}
@media (max-width: 1100px) {
  .builder-panels { grid-template-columns: 14rem minmax(0, 1fr) 17rem; }
}
:global(body.t-page-dragging), :global(body.t-page-dragging *) { cursor: grabbing !important; user-select: none !important; }
</style>
