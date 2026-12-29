<script setup lang="ts">
// File Storage › File Categories (File-Storage-Plan S6b): every file type is in exactly one
// category, and access to files is given by category. The project's own categories are listed in the
// section's panel as Models and Converters list theirs, then the reserved ones (the system's own
// types: Unclassified, and the data sources' files), then any only the selected environment has.
// The one chosen (`?category=`) shows its name and description, its access in that environment
// (FileGrantsEditor), and its file types, each of which can be given another category.
//
// Save saves all of it, though it's kept in three places: the categories in
// .gears/file-categories.json, at the head of Development; a file type's category in the model,
// where its file type model names it (as in Models); and the grants in each environment's Project
// Database, by Owners. In that order, so a file type can go in a category made just now. What's
// saved before a part fails stays saved, and the rest is still there to save again.
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Alert, AlertAction, AlertDescription, AlertTitle, Button, FormField, Icon, Input, InputGroup, InputGroupAddon, InputGroupInput, PanelList, SectionLayout, SelectMenu, Textarea, type PanelListItem, type SelectOption, useToast } from '@ternarytech-io/gears-ui'
import {
  api, ApiError, errorText,
  type CategoryGrants, type EnvironmentSlug, type FileCategoriesState, type FileCategory, type FileGrant, type FileGrantsState, type ModelDocument, type ModelIssue, type ReservedFileCategory
} from '../api'
import { draftKey, useEditorDraft } from '../editorDraft'
import { keepDraft } from '../modelDraft'
import { ModelSaveError, saveModelChange } from '../modelSave'
import { projectSaved } from '../projectBuild'
import { environmentName, session } from '../session'
import DraftNotice from './DraftNotice.vue'
import EmptyState from './EmptyState.vue'
import FileGrantsEditor from './FileGrantsEditor.vue'
import SaveBuildGroup from './SaveBuildGroup.vue'
import SectionActions from './SectionActions.vue'
import SectionColumn from './SectionColumn.vue'
import SkeletonLines from './SkeletonLines.vue'

const props = defineProps<{ projectId: string; canEdit: boolean; isOwner?: boolean }>()
const toast = useToast()
const route = useRoute()
const router = useRouter()

/** A category being edited. `key` stays the same while it's renamed: the name it was read with, or `new-1` for a new one. */
interface Row { key: string; name: string; description: string | null; fileTypes: string[]; originalName: string | null }
/** Grants changed and not saved yet, with what was saved when they were (as JSON), so nobody else's change is undone. */
interface AccessChange { was: string; grants: FileGrant[] }
/** By environment, then by the category's key. */
type AccessChanges = Partial<Record<EnvironmentSlug, Record<string, AccessChange>>>

const development = 'development' as EnvironmentSlug
const loaded = ref<FileCategory[]>([])
const rows = ref<Row[]>([])
const access = ref<AccessChanges>({})
const reserved = ref<ReservedFileCategory[]>([])
/** File types in no category, as saved. */
const unplaced = ref<string[]>([])
const loading = ref(false)
const ready = ref(false)
const saving = ref(false)
const error = ref('')
const issues = ref<ModelIssue[]>([])

const copy = (list: FileCategory[]): Row[] => list.map(c => ({ key: c.name, name: c.name, description: c.description ?? null, fileTypes: [...c.fileTypes], originalName: c.name }))
const savedJson = () => JSON.stringify({ rows: copy(loaded.value), access: {} })
const dirty = computed(() => JSON.stringify({ rows: rows.value, access: access.value }) !== savedJson())
/** How the Studio names a file type: the system's own by their labels. */
const typeLabel = (type: string) => type === 'DataSourceFile' ? 'Data source file' : type
const count = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'type' : 'types'}`

function read(state: FileCategoriesState) {
  loaded.value = state.categories
  reserved.value = state.reserved
  unplaced.value = state.unplaced
}
async function load() {
  loading.value = true
  error.value = ''
  try {
    read(await api.fileCategories(props.projectId))
    rows.value = copy(loaded.value)
    issues.value = []
    ready.value = true
    draft.check()
  } catch (e) {
    error.value = errorText(e, "The File Categories couldn't be read.")
  } finally {
    loading.value = false
  }
}

// Unsaved changes kept in this browser while you move around (editorDraft.ts), once the saved ones are read.
const draft = useEditorDraft<{ rows: Row[]; access: AccessChanges }>(() => props.canEdit && ready.value ? draftKey(props.projectId, 'file-categories') : null,
  () => ({ rows: rows.value, access: access.value }), () => ready.value ? savedJson() : null, () => dirty.value,
  value => {
    rows.value = value.rows
    access.value = value.access
  })
watch(() => props.projectId, load, { immediate: true })

// ---- Access, in the selected environment ----
const grants = ref<FileGrantsState | null>(null)
const grantsError = ref('')
const environment = computed(() => session.environment)
const envName = computed(() => environmentName(environment.value))
async function loadGrants() {
  const asked = environment.value
  grantsError.value = ''
  try {
    const state = await api.fileGrants(props.projectId, asked)
    if (asked === environment.value) grants.value = state
  } catch (e) {
    if (asked === environment.value) grantsError.value = errorText(e, "The access couldn't be read.")
  }
}
watch(environment, () => { grants.value = null; void loadGrants() }, { immediate: true })
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
/** What a grant says, for comparing: who gave it and when aside, in any order. */
const said = (list: FileGrant[]) => JSON.stringify(list
  .map(({ kind, grantee, permissions: p }) => [kind, grantee, p.see, p.add, p.change, p.move, p.delete, p.manageHolds])
  .sort((a, b) => `${a[0]}:${a[1]}` < `${b[0]}:${b[1]}` ? -1 : 1))

// ---- The list, and the one chosen: `?category=`, else the first ----
type Kind = 'own' | 'reserved' | 'elsewhere'
/** Categories only the environment has: renamed or removed in Development since it was promoted, or grants left behind by one. */
const elsewhere = computed(() => (grants.value?.categories ?? []).filter(e => !e.reserved
  && !loaded.value.some(c => same(c.name, e.category)) && (e.known || e.grants.length)))
const selected = computed<{ kind: Kind; key: string } | null>(() => {
  const key = route.query.category
  if (typeof key === 'string') {
    if (rows.value.some(r => r.key === key)) return { kind: 'own', key }
    if (reserved.value.some(r => r.name === key)) return { kind: 'reserved', key }
    if (elsewhere.value.some(e => e.category === key)) return { kind: 'elsewhere', key }
  }
  return rows.value[0] ? { kind: 'own', key: rows.value[0].key } : null
})
function select(key: string | undefined) {
  router.replace({ query: { ...route.query, category: key } })
}
const index = computed(() => selected.value?.kind === 'own' ? rows.value.findIndex(r => r.key === selected.value!.key) : -1)
const row = computed(() => rows.value[index.value] ?? null)
const system = computed(() => selected.value?.kind === 'reserved' ? reserved.value.find(r => r.name === selected.value!.key) ?? null : null)
const issue = (key: string) => issues.value.find(i => i.path === `categories[${index.value}].${key}`)?.message
const hasIssues = (i: number) => issues.value.some(x => x.path.startsWith(`categories[${i}].`))
const general = computed(() => issues.value.filter(i => !/^categories\[\d+\]\./.test(i.path)).map(i => i.message))

const search = ref('')
const found = (name: string) => name.toLowerCase().includes(search.value.trim().toLowerCase())
const ownItems = computed<PanelListItem<string>[]>(() => rows.value.map((r, i) => ({ r, i })).filter(({ r }) => found(r.name)).map(({ r, i }) => ({
  value: r.key, label: r.name || 'Unnamed', icon: 'category', trailing: count(r.fileTypes.length), title: r.description ?? undefined, invalid: hasIssues(i)
})))
const reservedItems = computed<PanelListItem<string>[]>(() => reserved.value.filter(r => found(r.name)).map(r => ({ value: r.name, label: r.name, icon: 'lock', title: r.description })))
const elsewhereItems = computed<PanelListItem<string>[]>(() => elsewhere.value.filter(e => found(e.category)).map(e => ({
  value: e.category, label: e.category, icon: e.known ? 'category' : 'alert-triangle'
})))

/** The chosen category's access in the environment; null when the environment doesn't have it. */
const entry = computed<CategoryGrants | null>(() => {
  const s = selected.value
  if (!s || !grants.value) return null
  const there = grants.value.categories.find(c => same(c.category, s.key))
  // A new one: Development has it once it's saved.
  return there ?? (s.kind === 'own' && environment.value === development ? { category: s.key, reserved: false, known: true, grants: [] } : null)
})
const chosenGrants = computed<FileGrant[]>({
  get: () => selected.value ? access.value[environment.value]?.[selected.value.key]?.grants ?? entry.value?.grants ?? [] : [],
  set: value => {
    if (!selected.value || !entry.value) return
    const was = said(entry.value.grants)
    const changes = { ...access.value[environment.value] }
    if (said(value) === was) delete changes[selected.value.key]
    else changes[selected.value.key] = { was, grants: value }
    setAccess(environment.value, changes)
  }
})
function setAccess(slug: EnvironmentSlug, changes: Record<string, AccessChange>) {
  const next = { ...access.value }
  if (Object.keys(changes).length) next[slug] = changes
  else delete next[slug]
  access.value = next
}
/** Other environments with access changes to save: Save saves them too, so the page says so. */
const otherAccess = computed(() => (Object.keys(access.value) as EnvironmentSlug[]).filter(slug => slug !== environment.value).map(slug => environmentName(slug)))

// ---- File types ----
/** The category a file type is saved in, by its key; null for none. */
const savedIn = (type: string) => loaded.value.find(c => c.fileTypes.includes(type))?.name ?? null
const rowOf = (type: string) => rows.value.find(r => r.fileTypes.includes(type))
const nameOf = (key: string) => rows.value.find(r => r.key === key)?.name ?? key
const waiting = computed(() => unplaced.value.filter(t => !rowOf(t)))
/** The chosen category's file types, then those on their way out of it. */
const types = computed(() => {
  const r = row.value
  if (!r) return []
  const out = loaded.value.find(c => c.name === r.key)?.fileTypes.filter(t => !r.fileTypes.includes(t)) ?? []
  return [
    ...r.fileTypes.map(type => ({ type, to: null as string | null, from: savedIn(type) === r.key ? null : savedIn(type) ?? '' })),
    ...out.map(type => ({ type, to: rowOf(type)?.name ?? '', from: null }))
  ]
})
const moving = ref<string | null>(null)
watch(() => selected.value?.key, () => { moving.value = null })
const targets = computed<SelectOption<string>[]>(() => rows.value.map(r => ({ label: r.name || 'Unnamed', value: r.key })))
const addable = computed<SelectOption<string>[]>(() => [
  ...waiting.value.map(t => ({ label: t, value: t, group: 'In no category yet' })),
  ...rows.value.filter(r => r.key !== row.value?.key).flatMap(r => r.fileTypes.map(t => ({ label: t, value: t, description: `In ${r.name}`, group: 'In another category' })))
])
function place(type: string, key: string | undefined) {
  moving.value = null
  const to = rows.value.find(r => r.key === key)
  if (!to || to.fileTypes.includes(type)) return
  for (const r of rows.value) r.fileTypes = r.fileTypes.filter(t => t !== type)
  to.fileTypes = [...to.fileTypes, type].sort()
}

// ---- New, remove, discard, save ----
function add() {
  search.value = ''
  let n = rows.value.length + 1
  while (rows.value.some(r => same(r.name, `Category ${n}`) || r.key === `new-${n}`)) n++
  rows.value.push({ key: `new-${n}`, name: `Category ${n}`, description: null, fileTypes: [], originalName: null })
  select(`new-${n}`)
}
function remove() {
  const key = row.value!.key
  const next = rows.value[index.value + 1] ?? rows.value[index.value - 1]
  rows.value.splice(index.value, 1)
  issues.value = []
  const changes = { ...access.value[development] }
  delete changes[key]
  setAccess(development, changes)
  select(next?.key)
}
function discard() {
  draft.clear()
  rows.value = copy(loaded.value)
  access.value = {}
  issues.value = []
  error.value = ''
  moving.value = null
}

const listOf = (list: { name: string; description?: string | null; originalName?: string | null }[]) => JSON.stringify(list.map(c => [c.name, c.description ?? null, c.originalName ?? null]))

/** Saves the categories' names and descriptions, and which there are. One removed goes only once its file types have. */
async function saveCategories() {
  const kept = loaded.value.filter(c => c.fileTypes.length && !rows.value.some(r => r.originalName === c.name))
  const list: FileCategory[] = [...rows.value.map(({ name, description, fileTypes, originalName }) => ({ name, description, fileTypes, originalName })),
    ...kept.map(c => ({ ...c, originalName: c.name }))]
  if (listOf(list) === listOf(copy(loaded.value))) return
  const renamed = new Map(rows.value.filter(r => r.originalName && r.originalName !== r.name.trim()).map(r => [r.originalName!, r.name.trim()]))
  const rename = (document: ModelDocument) => {
    for (const m of document.models) if (m.fileCategory && renamed.has(m.fileCategory)) m.fileCategory = renamed.get(m.fileCategory)!
  }
  read(await keepDraft(props.projectId, rename, () => api.saveFileCategories(props.projectId, list)))

  // They're known by their saved names now. Development's grants follow a rename; the other environments' don't.
  const chosen = row.value
  const changes = { ...access.value[development] }
  const moved: Record<string, AccessChange> = {}
  for (const r of rows.value) {
    const name = r.name.trim()
    if (changes[r.key]) moved[name] = changes[r.key]!
    delete changes[r.key]
    Object.assign(r, { key: name, name, originalName: name, description: r.description?.trim() || null })
  }
  setAccess(development, { ...changes, ...moved })
  if (chosen) await router.replace({ query: { ...route.query, category: chosen.key } })
}

/** Saves the file types given another category, in the model: one commit for all of them. */
async function saveTypes() {
  const moves = new Map(rows.value.flatMap(r => r.fileTypes.filter(t => savedIn(t) !== r.key).map(t => [t, r.name] as const)))
  if (!moves.size) return
  const message = moves.size === 1 ? [...moves].map(([type, to]) => `${type} is in the File Category ${to}`)[0]! : `Gave ${moves.size} file types another File Category`
  await saveModelChange(props.projectId, document => {
    for (const m of document.models) {
      // A model renamed in the draft is still known by its saved name.
      const to = moves.get(m.originalName ?? m.name)
      if (to && m.fileType) m.fileCategory = to
    }
  }, message)
  read(await api.fileCategories(props.projectId))
}

async function saveAccess() {
  for (const slug of Object.keys(access.value) as EnvironmentSlug[]) {
    const now = await api.fileGrants(props.projectId, slug)
    for (const [key, change] of Object.entries(access.value[slug] ?? {})) {
      const there = now.categories.find(c => same(c.category, key))
      const rest = { ...access.value[slug] }
      delete rest[key]
      if (said(there?.grants ?? []) !== change.was) {
        setAccess(slug, rest)
        throw new ModelSaveError(`Someone else changed who can use ${key} in ${environmentName(slug)}. Theirs is shown now: make your change again.`)
      }
      await api.saveFileGrants(props.projectId, slug, there?.category ?? key, change.grants)
      setAccess(slug, rest)
    }
  }
}

async function save() {
  saving.value = true
  error.value = ''
  issues.value = []
  try {
    await saveCategories()
    await saveTypes()
    // Those removed whose file types have only now left them.
    await saveCategories()
    await saveAccess()
    rows.value = copy(loaded.value)
    draft.clear()
    toast.add({ title: 'Saved the File Categories.', color: 'success' })
  } catch (e) {
    if (e instanceof ApiError && Array.isArray(e.body?.issues)) {
      issues.value = e.body.issues as ModelIssue[]
      const first = issues.value.map(i => /^categories\[(\d+)\]/.exec(i.path)?.[1]).find(Boolean)
      if (first !== undefined && rows.value[Number(first)]) select(rows.value[Number(first)]!.key)
      error.value = e.code === 'invalid_model' ? "The file types couldn't be given their categories: the model has problems." : 'Some File Categories have problems.'
    } else error.value = e instanceof ModelSaveError ? e.message : errorText(e, "The File Categories couldn't all be saved.")
    // What's left is kept as made on what's saved now.
    draft.flush()
  } finally {
    saving.value = false
    void loadGrants()
    void projectSaved(props.projectId)
  }
}
</script>

<template>
  <SectionLayout title="File Categories">
    <template #panel-header>
      <div class="flex flex-col gap-2 p-4 border-b">
        <Button size="sm" class="w-full" :disabled="!canEdit || !ready || saving" @click="add"><Icon name="plus" />New category</Button>
        <InputGroup v-if="rows.length" class="h-8"><InputGroupAddon><Icon name="search" /></InputGroupAddon><InputGroupInput v-model="search" placeholder="Search categories…" aria-label="Search categories" /></InputGroup>
      </div>
    </template>
    <template #panel>
      <p v-if="loading && !ready" class="p-4 text-sm text-muted-foreground">Loading…</p>
      <template v-else-if="ready">
        <p v-if="!rows.length" class="p-4 text-sm text-muted-foreground">No categories yet. A category groups file types, and access to files is given by category.</p>
        <p v-else-if="search.trim() && !ownItems.length && !reservedItems.length && !elsewhereItems.length" class="p-4 text-sm text-muted-foreground">No categories match.</p>
        <PanelList v-if="ownItems.length" data-testid="file-categories" :model-value="selected?.key" :items="ownItems" @update:model-value="select" />
        <PanelList v-if="reservedItems.length" data-testid="file-categories-reserved" heading="Reserved" :model-value="selected?.key" :items="reservedItems" class="border-t" @update:model-value="select" />
        <PanelList v-if="elsewhereItems.length" data-testid="file-categories-elsewhere" :heading="elsewhere.some(e => e.known) ? `Only in ${envName}` : `No longer in ${envName}`" :model-value="selected?.key" :items="elsewhereItems" class="border-t" @update:model-value="select" />
      </template>
    </template>

    <SectionActions v-if="canEdit" :status="ready ? (dirty ? 'Unsaved changes' : 'Saved') : undefined">
      <SaveBuildGroup :project-id="projectId" :dirty="dirty" :busy="saving" @save="save" @discard="discard" />
    </SectionActions>

    <SectionColumn>
      <Alert variant="destructive" v-if="error" class="shrink-0"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle><AlertDescription v-if="general.length"><p v-for="(message, i) in general" :key="i">{{ message }}</p></AlertDescription><AlertAction><Button variant="ghost" size="icon-xs" aria-label="Dismiss" @click="error = ''"><Icon name="x" /></Button></AlertAction></Alert>
      <DraftNotice :draft="draft" what="the File Categories" class="shrink-0" @discard="discard" />
      <Alert variant="warning" v-if="waiting.length" class="shrink-0"><Icon name="alert-triangle" /><AlertTitle>{{ `${waiting.join(', ')} ${waiting.length === 1 ? 'isn\'t' : 'aren\'t'} in a category yet.` }}</AlertTitle><AlertDescription>Every file type needs one, and the model can't be saved until then. Open a category and add {{ waiting.length === 1 ? 'it' : 'them' }} under File types.</AlertDescription></Alert>

      <!-- The chosen category -->
      <section v-if="ready" class="rounded-2xl bg-card text-card-foreground ring-1 ring-foreground/10" aria-label="Category">
        <EmptyState v-if="!selected" icon="category" title="No categories yet" class="m-auto"
          description="A category groups file types, such as HR for Employment Contract, Review and Timesheet. Access to files is given by category.">
          <Button v-if="canEdit" @click="add"><Icon name="plus" />New category</Button>
        </EmptyState>

        <fieldset v-else class="flex min-w-0 flex-col gap-6 p-6" :disabled="saving">
          <div v-if="row" class="flex flex-col gap-4">
            <div class="flex items-start gap-4">
              <FormField label="Name" :error="issue('name')" class="min-w-0 flex-1" v-slot="{ attrs }">
                <Input v-bind="attrs" v-model="row.name" :disabled="!canEdit" />
              </FormField>
              <Button v-if="canEdit" variant="ghost" size="icon-sm" class="mt-6" :aria-label="`Remove ${row.name}`" :disabled="row.fileTypes.length > 0"
                :title="row.fileTypes.length ? 'It holds file types: give them another category first.' : 'Remove'" @click="remove"><Icon name="trash" /></Button>
            </div>
            <FormField label="Description" :error="issue('description')" v-slot="{ attrs }">
              <Textarea v-bind="attrs" :model-value="row.description ?? ''" :rows="2" autoresize :disabled="!canEdit" placeholder="What it holds"
                @update:model-value="v => row!.description = String(v ?? '').trim() ? String(v) : null" />
            </FormField>
          </div>
          <div v-else class="flex flex-col gap-1">
            <h2 class="flex items-center gap-2 text-base font-medium"><Icon :name="system ? 'lock' : 'category'" class="size-4 text-muted-foreground" />{{ selected.key }}</h2>
            <p v-if="system" class="text-sm text-muted-foreground">{{ system.description }} Gears keeps this category: only its access can be changed.</p>
            <p v-else-if="entry?.known" class="text-sm text-muted-foreground">{{ envName }} still has this category, though it was renamed or removed in Development. Promoting to {{ envName }} brings that change.</p>
            <p v-else class="text-sm text-warning">{{ envName }} has no category by this name: it was renamed or removed, so these grants do nothing. Give them to its new name, then clear them.</p>
          </div>

          <section class="flex flex-col gap-3" aria-labelledby="category-access">
            <div>
              <h3 id="category-access" class="text-sm font-medium">Access in {{ envName }}</h3>
              <p class="text-sm text-muted-foreground">
                With no grants, roles alone decide. With grants, a Viewer or Editor needs one, to their role or a group, and their role must still allow it.
                Builders and Owners aren't limited. Each environment has its own: switch it in the project menu.
                {{ isOwner ? '' : 'Owners give access.' }}
              </p>
            </div>
            <Alert variant="destructive" v-if="grantsError"><Icon name="alert-circle" /><AlertTitle>{{ grantsError }}</AlertTitle></Alert>
            <SkeletonLines v-else-if="!grants" :lines="2" />
            <Alert variant="info" v-else-if="!grants.available"><Icon name="info-circle" /><AlertTitle>{{ grants.message ?? 'Access needs the environment’s database.' }}</AlertTitle></Alert>
            <p v-else-if="!entry" class="text-sm">{{ envName }} doesn't have this category yet. Promote it there, then give access.</p>
            <template v-else>
              <FileGrantsEditor :key="`${environment}:${selected.key}`" v-model="chosenGrants" :project-id="projectId" :environment="environment" :environment-name="envName"
                :can-edit="!!isOwner && canEdit" :known="entry.known" />
              <p v-if="chosenGrants.length" class="text-sm text-muted-foreground">Holds are kept now and enforced once Records Management comes.</p>
            </template>
            <p v-if="otherAccess.length" class="text-sm text-warning">Unsaved access changes in {{ otherAccess.join(', ') }} are saved too.</p>
          </section>

          <section v-if="row || system" class="flex flex-col gap-3" aria-labelledby="category-types">
            <div>
              <h3 id="category-types" class="text-sm font-medium">File types</h3>
              <p class="text-sm text-muted-foreground">{{ system ? "The system's own, which stay here." : 'Each file type is in one category. The file types themselves are made in Data Models.' }}</p>
            </div>
            <ul v-if="system" class="flex list-none flex-col divide-y rounded-lg border">
              <li v-for="type in system.fileTypes" :key="type" class="flex items-center gap-2 px-3 py-2 text-sm"><Icon name="file" class="size-4 text-muted-foreground" />{{ typeLabel(type) }}</li>
            </ul>
            <template v-else-if="row">
              <SelectMenu v-if="canEdit && addable.length" searchable :model-value="undefined" :items="addable" placeholder="Add a file type…" search-placeholder="Search…" aria-label="Add a file type"
                :disabled="saving" @update:model-value="v => v && place(v as string, row!.key)" />
              <ul v-if="types.length" class="flex list-none flex-col divide-y rounded-lg border">
                <li v-for="{ type, to, from } in types" :key="type" class="flex min-h-11 flex-wrap items-center gap-2 px-3 py-1.5 text-sm" :aria-label="type">
                  <Icon name="file" class="size-4 shrink-0 text-muted-foreground" />
                  <span :class="['min-w-0 truncate font-medium', to !== null && 'text-muted-foreground line-through']">{{ type }}</span>
                  <span v-if="to !== null" class="text-sm text-muted-foreground">Moves to {{ to }} when you save</span>
                  <span v-else-if="from !== null" class="text-sm text-muted-foreground">{{ from ? `Moves here from ${nameOf(from)} when you save` : 'Added when you save' }}</span>
                  <div v-if="canEdit" class="ms-auto flex items-center gap-2">
                    <Button v-if="to !== null" variant="ghost" size="sm" @click="place(type, row!.key)">Undo</Button>
                    <template v-else-if="moving === type">
                      <SelectMenu class="w-48" :model-value="row.key" :items="targets" :aria-label="`Category of ${type}`" @update:model-value="v => place(type, v as string | undefined)" />
                      <Button variant="ghost" size="sm" @click="moving = null">Cancel</Button>
                    </template>
                    <Button v-else variant="outline" size="sm" :aria-label="`Edit ${type}`" :disabled="rows.length < 2" :title="rows.length < 2 ? 'Make another category to move it to.' : 'Give it another category'"
                      @click="moving = type"><Icon name="pencil" />Edit</Button>
                  </div>
                </li>
              </ul>
              <p v-else class="text-sm text-muted-foreground">None yet.</p>
            </template>
          </section>
        </fieldset>
      </section>
    </SectionColumn>
  </SectionLayout>
</template>
