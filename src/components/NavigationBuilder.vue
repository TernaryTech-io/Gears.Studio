<script setup lang="ts">
// The App Builder's Navigation Builder: the Application's pages as its menu, a tree of pages and
// sub-pages (one level) to reorder and nest by dragging or from each row's menu; the selected
// page's place in the menu, whether it's shown, and who can open it (everyone, or only some User
// Groups, matched by name in each environment; Builders always can). New pages are made in the
// Page Builder. Changes are a draft until saved: the menu is committed to Development with the
// project's files (.gears/navigation.json), and promoted. The app's built-in Files page
// (File-Storage-Plan S7 step 6) is turned on here, with its title and icon, and is in the menu as
// the page named $files.
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  Alert, AlertTitle, Badge, Button, Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle, ChoiceGroup, Dropdown, FormField, Icon, Input, SelectMenu, Separator, SortableHandle, SortableTree, Switch, Tooltip, TooltipContent, TooltipTrigger, useToast, type DropdownItem, type SelectOption
} from '@ternarytech-io/gears-ui'
import { api, errorText, filesPageName, type Project } from '../api'
import { arrange, byPageOrder, defaultPageIcon, menuPages, type AppNavigation, type MenuNode, type MenuPage } from '../appNavigation'
import SaveBuildGroup from './SaveBuildGroup.vue'
import DraftNotice from './DraftNotice.vue'
import ExportPieceModal from './sharing/ExportPieceModal.vue'
import ImportPieceModal from './sharing/ImportPieceModal.vue'
import { draftKey, useEditorDraft } from '../editorDraft'
import { projectSaved } from '../projectBuild'
import EmptyState from './EmptyState.vue'

const props = defineProps<{ project: Project }>()
const router = useRouter()
const toast = useToast()

const pages = ref<MenuPage[]>([])
/** The Page Builder's pages, and the Files page after them while it's on. */
const menuEntries = computed<MenuPage[]>(() => nav.value.files
  ? [...pages.value, { name: filesPageName, title: nav.value.files.title || 'Files', icon: nav.value.files.icon || 'folders', order: pages.value.length }]
  : pages.value)
/** A page's icon in the menu: the one its page sets, or the default. */
const iconOf = (name: string) => menuEntries.value.find(p => p.name === name)?.icon ?? defaultPageIcon
const loaded = ref(false)
const error = ref('')
const nav = ref<AppNavigation>({ menu: [], hidden: [], access: {}, files: null })
const saved = ref('')
const busy = ref(false)
const selected = ref<string | null>(null)
const canEdit = computed(() => ['Builder', 'Developer', 'Owner'].includes(props.project.role))
const dirty = computed(() => loaded.value && JSON.stringify(nav.value) !== saved.value)
// Unsaved changes kept in this browser while you move around (editorDraft.ts).
const draft = useEditorDraft<AppNavigation>(() => canEdit.value && loaded.value ? draftKey(props.project.id, 'navigation') : null,
  () => nav.value, () => loaded.value ? saved.value : null, () => dirty.value, value => { nav.value = value })

/** Takes the saved menu, arranged for the pages there are now (new pages go last). */
function apply(navigation: AppNavigation) {
  const files = navigation.files ? { title: navigation.files.title ?? null, icon: navigation.files.icon ?? null } : null
  const all = files ? [...pages.value, { name: filesPageName, title: null, icon: null, order: pages.value.length }] : pages.value
  const names = new Set(all.map(p => p.name))
  nav.value = {
    menu: arrange(all, navigation.menu),
    hidden: navigation.hidden.filter(n => names.has(n)),
    access: Object.fromEntries(Object.entries(navigation.access).filter(([n]) => names.has(n))),
    // Pages open to anyone signed in (AU11): left out when none, as a menu saved before it came has it.
    ...(navigation.signedIn?.length ? { signedIn: navigation.signedIn.filter(n => names.has(n)) } : {}),
    files,
    // Kept as saved: left out, the switch showed off and the next save turned breadcrumbs off.
    ...(navigation.breadcrumbs !== undefined ? { breadcrumbs: navigation.breadcrumbs } : {})
  }
  saved.value = JSON.stringify(nav.value)
}

// The groups a page can be limited to: every environment's, by name (the menu promotes as it is).
const groupNames = ref<string[]>([])
async function loadGroups() {
  try {
    const environments = await api.environments(props.project.id)
    const lists = await Promise.all(environments.map(e => api.groups(props.project.id, e.slug).catch(() => [])))
    const names = new Map<string, string>()
    for (const group of lists.flat()) if (!names.has(group.name.toLowerCase())) names.set(group.name.toLowerCase(), group.name)
    groupNames.value = [...names.values()].sort((a, b) => a.localeCompare(b))
  } catch {
    groupNames.value = []
  }
}

async function load() {
  error.value = ''
  try {
    const [built, settings] = await Promise.all([api.pages(props.project.id), api.appBuilder(props.project.id), loadGroups()])
    pages.value = menuPages(built.pages)
    apply(settings.navigation)
    selected.value ??= nav.value.menu[0]?.name ?? null
  } catch (e) {
    error.value = errorText(e, 'The pages could not be loaded.')
  } finally {
    loaded.value = true
  }
  draft.check()
}
onMounted(load)

async function save() {
  busy.value = true
  error.value = ''
  try {
    apply((await api.saveNavigation(props.project.id, nav.value)).navigation)
    draft.clear()
    toast.add({ title: 'Menu saved.', description: 'Committed to Development.', color: 'success', icon: 'check' })
    void projectSaved(props.project.id)
  } catch (e) {
    error.value = errorText(e, 'The menu could not be saved.')
  } finally {
    busy.value = false
  }
}
function discard() {
  draft.clear()
  nav.value = JSON.parse(saved.value)
}

const pageOf = (name: string) => menuEntries.value.find(p => p.name === name)
const isFiles = (name: string | null) => name === filesPageName
const titleOf = (name: string) => pageOf(name)?.title || name
const hidden = (name: string) => nav.value.hidden.includes(name)
const limited = (name: string) => name in nav.value.access
const openToSignedIn = (name: string) => nav.value.signedIn?.includes(name) ?? false

// Where a page is: its list (top level or its parent's sub-pages), its place in it, and its parent.
function locate(name: string): { list: MenuNode[]; index: number; parent: MenuNode | null } | null {
  for (const [index, node] of nav.value.menu.entries()) {
    if (node.name === name) return { list: nav.value.menu, index, parent: null }
    const child = node.children.findIndex(c => c.name === name)
    if (child >= 0) return { list: node.children, index: child, parent: node }
  }
  return null
}
const node = (name: string) => { const at = locate(name); return at ? at.list[at.index] : null }

function moveBy(name: string, step: -1 | 1) {
  const at = locate(name)
  if (!at) return
  const to = at.index + step
  if (to < 0 || to >= at.list.length) return
  at.list.splice(to, 0, ...at.list.splice(at.index, 1))
}
/** Makes a top-level page a sub-page of the page above it (it can't have sub-pages of its own). */
function indent(name: string) {
  const at = locate(name)
  if (!at || at.parent || at.index === 0 || at.list[at.index].children.length) return
  const [moved] = at.list.splice(at.index, 1)
  at.list[at.index - 1].children.push(moved)
}
/** Moves a sub-page up to the top level, just after its parent. */
function outdent(name: string) {
  const at = locate(name)
  if (!at?.parent) return
  const [moved] = at.list.splice(at.index, 1)
  nav.value.menu.splice(nav.value.menu.indexOf(at.parent) + 1, 0, moved)
}
function setParent(name: string, parent: string | null) {
  const at = locate(name)
  if (!at || (at.parent?.name ?? null) === parent) return
  const [moved] = at.list.splice(at.index, 1)
  if (parent) node(parent)?.children.push(moved)
  else nav.value.menu.push(moved)
}
function toggleHidden(name: string) {
  nav.value.hidden = hidden(name) ? nav.value.hidden.filter(n => n !== name) : [...nav.value.hidden, name]
}

function rowMenu(item: MenuNode, depth: number): DropdownItem[][] {
  const at = locate(item.name)!
  return [
    ...(isFiles(item.name) ? [] : [[{ label: 'Open in the Page Builder', icon: 'layout-dashboard', onSelect: () => editPage(item.name) }]]),
    [
      { label: 'Move up', icon: 'arrow-up', disabled: at.index === 0, onSelect: () => moveBy(item.name, -1) },
      { label: 'Move down', icon: 'arrow-down', disabled: at.index === at.list.length - 1, onSelect: () => moveBy(item.name, 1) },
      depth === 1
        ? { label: 'Make a sub-page of the page above', icon: 'indent-increase', disabled: at.index === 0 || item.children.length > 0, onSelect: () => indent(item.name) }
        : { label: 'Move to the top level', icon: 'indent-decrease', onSelect: () => outdent(item.name) }
    ],
    [{ label: hidden(item.name) ? 'Show in the menu' : 'Hide from the menu', icon: hidden(item.name) ? 'eye' : 'eye-off', onSelect: () => toggleHidden(item.name) }]
  ]
}

function editPage(name: string) {
  router.push({ path: `/projects/${props.project.id}/pages`, query: { page: name } })
}
function newPage() {
  router.push({ path: `/projects/${props.project.id}/pages`, query: { new: 'page' } })
}
function reset() {
  if (!confirm("Put the menu back in the pages' own order, with no sub-pages? Hidden pages are shown again. Nothing changes until you save.")) return
  nav.value = { menu: byPageOrder(menuEntries.value), hidden: [], access: {}, files: nav.value.files }
  if (saved.value.includes('"signedIn":')) nav.value.signedIn = []
}

// Breadcrumbs: off is left out, as a menu saved before it came has it (so turning it back off isn't a change).
function setBreadcrumbs(on: boolean) {
  if (on || saved.value.includes('"breadcrumbs":')) nav.value.breadcrumbs = on
  else delete nav.value.breadcrumbs
}

// The built-in Files page: on, it joins the menu last; off, it leaves it (its sub-pages move up).
function setFiles(on: boolean) {
  if (on === !!nav.value.files) return
  if (on) {
    nav.value.files = { title: null, icon: null }
    nav.value.menu.push({ name: filesPageName, children: [] })
    selected.value = filesPageName
    return
  }
  const without = (nodes: MenuNode[]): MenuNode[] => nodes.flatMap(n => n.name === filesPageName ? without(n.children) : [{ ...n, children: without(n.children) }])
  nav.value.menu = without(nav.value.menu)
  nav.value.hidden = nav.value.hidden.filter(n => n !== filesPageName)
  const { [filesPageName]: _, ...rest } = nav.value.access
  nav.value.access = rest
  nav.value.files = null
  if (isFiles(selected.value)) selected.value = nav.value.menu[0]?.name ?? null
}
function setFilesField(field: 'title' | 'icon', value: string) {
  if (nav.value.files) nav.value.files = { ...nav.value.files, [field]: value.trim() ? value : null }
}

// The selected page's settings.
const current = computed(() => selected.value ? locate(selected.value) : null)
const parentItems = computed<SelectOption<string>[]>(() => [
  { label: 'Top level', value: '' },
  ...nav.value.menu.filter(n => n.name !== selected.value).map(n => ({ label: titleOf(n.name), value: n.name }))
])
const accessItems = computed(() => [
  { label: 'Everyone who can use the Application', value: 'everyone' },
  { label: 'Only some groups', value: 'groups', description: "Their members, and Builders. Others don't see it in the menu, and can't open it." },
  // Not the Files page: it's the app's whole File Storage (AU11).
  ...(isFiles(selected.value) ? [] : [{
    label: 'Anyone signed in to Gears', value: 'signedIn',
    description: 'Also people on no project, to view: a dashboard, a landing page, or a contact form whose form lets viewers submit. Share its address with them.'
  }])
])
const accessOf = (name: string) => openToSignedIn(name) ? 'signedIn' : limited(name) ? 'groups' : 'everyone'
function setAccess(name: string, value: string) {
  const { [name]: _, ...rest } = nav.value.access
  nav.value.access = value === 'groups' ? { ...rest, [name]: nav.value.access[name] ?? [] } : rest
  const others = (nav.value.signedIn ?? []).filter(n => n !== name)
  if (value === 'signedIn') nav.value.signedIn = [...others, name]
  // None left: left out again, as saved without it (so it isn't a change).
  else if (others.length || saved.value.includes('"signedIn":')) nav.value.signedIn = others
  else delete nav.value.signedIn
}
// The selected page's groups: every environment's, and any it names that no environment has (yet).
const groupItems = computed<SelectOption<string>[]>(() => {
  const named = selected.value ? nav.value.access[selected.value] ?? [] : []
  const all = [...groupNames.value, ...named.filter(n => !groupNames.value.some(g => g.toLowerCase() === n.toLowerCase()))]
  return all.map(n => ({ label: n, value: n, description: groupNames.value.includes(n) ? undefined : 'No environment has this group.' }))
})
function setGroups(name: string, groups: string[]) {
  nav.value.access = { ...nav.value.access, [name]: groups }
}
const shownCount = computed(() => menuEntries.value.length - nav.value.hidden.filter(n => pageOf(n)).length)
// Export and Import (Project-Export-Plan step 5): the page selected and what it uses; or an export into the project.
const exportOpen = ref(false)
const importOpen = ref(false)
const exportItems = computed(() => selected.value && !isFiles(selected.value) && pageOf(selected.value) ? [{ kind: 'page', name: selected.value }] : [])
</script>

<template>
  <Teleport defer to="#project-actions">
    <template v-if="canEdit && loaded">
      <span v-if="pages.length" class="text-sm text-muted-foreground whitespace-nowrap">{{ dirty ? 'Unsaved changes' : 'Saved' }}</span>
      <SaveBuildGroup :project-id="project.id" :dirty="dirty" :busy="busy" @save="save" @discard="discard" />
    </template>
  </Teleport>

  <div class="navigation-builder">
    <Card class="menu gap-0 py-0">
      <CardHeader class="border-b py-6">
        <CardTitle>Navigation Builder</CardTitle>
        <CardDescription>The Application's menu: drag pages to order them, or onto another page to make a sub-page.</CardDescription>
        <CardAction class="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" size="sm" :disabled="!canEdit || !pages.length" @click="reset"><Icon name="restore" />Reset</Button>
          <Button variant="ghost" size="sm" :disabled="!canEdit || dirty"
            :title="dirty ? 'Save or discard your changes first' : 'From a Gears export: pages, modules, the theme, the menu'" @click="importOpen = true"><Icon name="package-import" />Import…</Button>
          <Button variant="ghost" size="sm" :disabled="!exportItems.length || dirty"
            :title="exportItems.length ? `${titleOf(selected!)} as a Gears export, with what it uses` : 'Select a page to export it'" @click="exportOpen = true"><Icon name="package-export" />Export…</Button>
          <Button size="sm" :disabled="!canEdit" @click="newPage"><Icon name="plus" />New page</Button>
        </CardAction>
      </CardHeader>
      <CardContent class="menu-body py-6">
        <Alert variant="destructive" v-if="error" class="mb-6"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
        <DraftNotice :draft="draft" what="the menu" class="mb-6" @discard="discard" />
        <EmptyState v-if="loaded && !pages.length" icon="sitemap" title="No pages yet"
          description="Pages make up the Application's menu. Make one in the Page Builder, or save a model to get a page for it.">
          <Button :disabled="!canEdit" @click="newPage"><Icon name="plus" />New page</Button>
        </EmptyState>
        <template v-else-if="pages.length">
          <div class="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2">
            <span class="flex-1 text-sm text-muted-foreground">{{ shownCount }} of {{ menuEntries.length }} pages in the menu</span>
            <Tooltip><TooltipTrigger as-child>
              <label class="flex items-center gap-2"><Switch :model-value="!!nav.breadcrumbs" :disabled="!canEdit" @update:model-value="v => setBreadcrumbs(!!v)" /><span>Breadcrumbs</span></label>
            </TooltipTrigger><TooltipContent class="max-w-72">Each page's header is a trail of where it is in the menu, ending in its title, in place of the environment.</TooltipContent></Tooltip>
            <Tooltip><TooltipTrigger as-child>
              <label class="flex items-center gap-2"><Switch :model-value="!!nav.files" :disabled="!canEdit" @update:model-value="v => setFiles(!!v)" /><span>Files page</span></label>
            </TooltipTrigger><TooltipContent class="max-w-72">A built-in page with the app's files, as each user may see them.</TooltipContent></Tooltip>
          </div>
          <SortableTree v-model="nav.menu" item-key="name" :max-depth="2" handle :disabled="!canEdit">
            <template #item="{ item, depth }">
              <div :class="['menu-row', { active: selected === item.name, muted: hidden(item.name) }]" @click="selected = item.name">
                <SortableHandle v-if="canEdit" label="Drag to move" />
                <Icon v-else name="grip-vertical" class="size-4 text-muted-foreground opacity-50" />
                <Icon :name="iconOf(item.name)" class="text-muted-foreground size-4" />
                <div class="min-w-0 flex-1">
                  <div class="truncate font-medium">{{ titleOf(item.name) }}</div>
                  <div v-if="titleOf(item.name) !== item.name" class="truncate text-sm text-muted-foreground">{{ item.name }}</div>
                </div>
                <Badge variant="secondary" v-if="depth === 1 && item.children.length">{{ `${item.children.length} sub-page${item.children.length === 1 ? '' : 's'}` }}</Badge>
                <Badge variant="secondary" v-if="hidden(item.name)"><Icon name="eye-off" />Hidden</Badge>
                <Badge variant="secondary" v-if="isFiles(item.name)"><Icon name="folders" />Built in</Badge>
                <Badge variant="warning" v-if="limited(item.name)"><Icon name="lock" />Groups</Badge>
                <Badge variant="info" v-else-if="openToSignedIn(item.name)"><Icon name="world" />Signed in</Badge>
                <Dropdown :items="rowMenu(item, depth)" align="end">
                  <Button variant="ghost" size="icon-sm" :aria-label="`Actions for ${titleOf(item.name)}`" :disabled="!canEdit" @click.stop><Icon name="dots" /></Button>
                </Dropdown>
              </div>
            </template>
          </SortableTree>
        </template>
      </CardContent>
    </Card>

    <Card class="inspector gap-0 py-0" role="complementary" aria-label="The selected page">
      <template v-if="selected && current">
        <CardHeader class="border-b py-6">
          <CardTitle class="flex min-w-0 items-center gap-2">
            <Icon :name="iconOf(selected)" class="size-4 shrink-0 text-muted-foreground" />
            <span class="truncate">{{ titleOf(selected) }}</span>
          </CardTitle>
        </CardHeader>
        <CardContent class="inspector-body flex flex-col gap-6 py-6">
          <FormField label="Place in the menu" :description="current.list[current.index].children.length ? 'A page with sub-pages stays at the top level.' : 'Top level, or a sub-page of another page.'">
            <SelectMenu :model-value="current.parent?.name ?? ''" :items="parentItems" :disabled="!canEdit || current.list[current.index].children.length > 0"
              @update:model-value="v => setParent(selected!, (v as string) || null)" />
          </FormField>
          <label class="flex items-start gap-4"><Switch :model-value="!hidden(selected)" :disabled="!canEdit" class="mt-0.5" @update:model-value="toggleHidden(selected!)" />
            <span><span class="font-medium">Show in the menu</span><span class="block text-sm text-muted-foreground">A hidden page still opens by its address, or from another page.</span></span></label>
          <FormField label="Who can open it">
            <ChoiceGroup :model-value="accessOf(selected)" :items="accessItems" :disabled="!canEdit"
              @update:model-value="v => v && setAccess(selected!, v)" />
          </FormField>
          <FormField v-if="limited(selected)" label="Groups" required
            :description="groupNames.length ? 'Matched by name in each environment: make them on the Members page.' : 'No environment has groups yet: make them on the Members page.'">
            <SelectMenu searchable :model-value="nav.access[selected] ?? []" :items="groupItems" multiple :disabled="!canEdit" placeholder="Choose groups…"
              search-placeholder="Search groups…" aria-label="Groups that can open the page" @update:model-value="v => setGroups(selected!, (v as string[]) ?? [])" />
          </FormField>
          <Separator />
          <template v-if="isFiles(selected) && nav.files">
            <FormField label="Title" description="In the menu and on the page." v-slot="{ attrs }">
              <Input v-bind="attrs" :model-value="nav.files.title ?? ''" placeholder="Files" :maxlength="80" :disabled="!canEdit" aria-label="The Files page's title"
                @update:model-value="v => setFilesField('title', String(v ?? ''))" />
            </FormField>
            <FormField label="Icon" description="A Tabler icon's name." v-slot="{ attrs }">
              <Input v-bind="attrs" :model-value="nav.files.icon ?? ''" placeholder="folders" :disabled="!canEdit" aria-label="The Files page's icon"
                @update:model-value="v => setFilesField('icon', String(v ?? ''))" />
            </FormField>
            <div class="text-sm text-muted-foreground">The File Explorer over the app's files: each user sees and changes what their role and the File Categories' grants allow. It needs the app running.</div>
          </template>
          <template v-else>
            <div class="text-sm text-muted-foreground">The page's title, icon and contents are set in the Page Builder.</div>
            <div>
              <Button variant="outline" @click="editPage(selected!)"><Icon name="layout-dashboard" />Open in the Page Builder</Button>
            </div>
          </template>
        </CardContent>
      </template>
      <EmptyState v-else icon="click" title="No page selected" description="Select a page to see where it goes in the menu and who can open it." class="m-auto" />
      <CardFooter class="border-t py-6 text-sm text-muted-foreground">
        Saving commits the menu to Development; other environments get it when promoted.
      </CardFooter>
    </Card>
    <ExportPieceModal v-model:open="exportOpen" :project-id="project.id" :items="exportItems" />
    <ImportPieceModal v-model:open="importOpen" :project-id="project.id" @imported="load" />
  </div>
</template>

<style scoped>
.navigation-builder {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(18rem, 24rem);
  gap: 1rem;
  height: 100%;
  min-height: 0;
  padding: 1rem;
}
.menu, .inspector { min-height: 0; display: flex; flex-direction: column; }
.menu-body { flex: 1; min-height: 0; overflow: auto; }
.inspector-body { flex: 1; min-height: 0; overflow: auto; }
.menu-row {
  display: flex;
  align-items: center;
  gap: 0.625rem;
  margin-bottom: 0.375rem;
  padding: 0.5rem 0.625rem;
  cursor: pointer;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
}
.menu-row:hover { border-color: color-mix(in oklab, var(--primary) 40%, var(--border)); }
.menu-row.active { border-color: var(--primary); background: color-mix(in oklab, var(--primary) 6%, var(--card)); }
.menu-row.muted .font-medium { color: var(--muted-foreground); }
@media (max-width: 1000px) {
  .navigation-builder { grid-template-columns: 1fr; height: auto; }
}
</style>
