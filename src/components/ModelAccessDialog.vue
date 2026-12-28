<script setup lang="ts">
// A model's access per User Group (File-Storage-Plan S6a step 4), from the Model Builder: which
// groups may Create, Read, Update, Delete and Search its records (.gears/model-access.json). A grant
// can name a role (Viewer or Editor) instead of a group, for everyone with that role exactly
// (Search-Plan SR1, decision 10). A model with no grants works by roles alone; with grants, anyone
// below Builder needs one granting each operation, and their role must still allow it. Search
// follows Read until it's turned off, and needs Read. Groups match by name in each environment, so
// the list offers every environment's. It saves on its own, without a build, like the API Builder.
import { computed, ref, watch } from 'vue'
import type { SelectOption } from '@ternarytech-io/gears-ui'
import { api, errorText, type ModelAccessFile, type ModelGrant } from '../api'
import { Alert, AlertDescription, AlertTitle, Button, Checkbox, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, Icon, SelectMenu, Spinner } from '@ternarytech-io/gears-ui'
import SkeletonLines from './SkeletonLines.vue'

const props = defineProps<{ projectId: string; model: string; canEdit: boolean }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ saved: [limited: boolean] }>()

/** A grant: to a group, or to a role (Viewer or Editor). */
type Row = ModelGrant & { group: string; role: boolean }
const operations = [
  { key: 'create', label: 'Create' }, { key: 'read', label: 'Read' }, { key: 'update', label: 'Update' }, { key: 'delete', label: 'Delete' }
] as const
const roleItems = computed(() => ['Viewer', 'Editor'].filter(r => !rows.value.some(row => row.role && row.group === r)).map(r => ({ label: `Every ${r}`, value: r })))
const addingRole = ref<string | undefined>()
/** Search, as it's shown: what's set, or Read where it isn't; never without Read. */
const searches = (row: Row) => row.read && (row.search ?? true)
function setSearch(row: Row, on: boolean) {
  row.search = on === row.read ? null : on
}

const file = ref<ModelAccessFile>({ models: {} })
const known = ref<string[]>([])
const groupNames = ref<string[]>([])
const rows = ref<Row[]>([])
const adding = ref<string | undefined>()
const loading = ref(false)
const saving = ref(false)
const error = ref('')

const saved = computed(() => known.value.includes(props.model))
const groupItems = computed<SelectOption<string>[]>(() => groupNames.value
  .filter(n => !rows.value.some(r => r.group.toLowerCase() === n.toLowerCase()))
  .map(n => ({ label: n, value: n })))
const unknown = (group: string) => !groupNames.value.some(n => n.toLowerCase() === group.toLowerCase())

async function load() {
  loading.value = true
  error.value = ''
  try {
    const [state, environments] = await Promise.all([api.modelAccess(props.projectId), api.environments(props.projectId)])
    const lists = await Promise.all(environments.map(e => api.groups(props.projectId, e.slug).catch(() => [])))
    const names = new Map<string, string>()
    for (const group of lists.flat()) if (!names.has(group.name.toLowerCase())) names.set(group.name.toLowerCase(), group.name)
    groupNames.value = [...names.values()].sort((a, b) => a.localeCompare(b))
    file.value = state.access
    known.value = state.models
    rows.value = [
      ...Object.entries(state.access.models[props.model] ?? {}).map(([group, grant]) => ({ group, role: false, ...grant })),
      ...Object.entries(state.access.roles?.[props.model] ?? {}).map(([role, grant]) => ({ group: role, role: true, ...grant }))
    ]
  } catch (e) {
    error.value = errorText(e, "The model's access could not be loaded.")
  } finally {
    loading.value = false
  }
}
watch(open, o => { if (o) load() }, { immediate: true })

function add(group: string | undefined) {
  if (!group) return
  rows.value.push({ group, role: false, create: false, read: true, update: false, delete: false })
  adding.value = undefined
}
function addRole(role: string | undefined) {
  if (!role) return
  rows.value.push({ group: role, role: true, create: false, read: true, update: false, delete: false })
  addingRole.value = undefined
}

async function save() {
  saving.value = true
  error.value = ''
  try {
    const grants: Record<string, ModelGrant> = {}
    const byRole: Record<string, ModelGrant> = {}
    for (const r of rows.value)
      if (r.create || r.read || r.update || r.delete) (r.role ? byRole : grants)[r.group] = { create: r.create, read: r.read, update: r.update, delete: r.delete, search: r.search ?? null }
    const models = { ...file.value.models }
    const roles = { ...(file.value.roles ?? {}) }
    if (Object.keys(grants).length) models[props.model] = grants
    else delete models[props.model]
    if (Object.keys(byRole).length) roles[props.model] = byRole
    else delete roles[props.model]
    const state = await api.saveModelAccess(props.projectId, { models, roles: Object.keys(roles).length ? roles : null })
    file.value = state.access
    emit('saved', !!state.access.models[props.model] || !!state.access.roles?.[props.model])
    open.value = false
  } catch (e) {
    error.value = errorText(e, "The model's access could not be saved.")
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog v-model:open="open"><DialogContent class="sm:max-w-2xl"><DialogHeader><DialogTitle>{{ `Who can use ${model}` }}</DialogTitle></DialogHeader>
    <div class="flex flex-col gap-4">
      <p class="text-sm text-muted-foreground">
        With no grants here, roles alone decide. With grants, anyone below Builder needs one (to a group of theirs, or to their role) that grants
        what they do, and their role must still allow it: a Viewer never writes. Search needs Read, and follows it unless it's turned off.
        Builders, Owners and service keys aren't limited. Each environment uses its own groups, by name.
      </p>
      <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
      <Alert variant="info" v-if="!loading && !saved"><Icon name="info-circle" /><AlertTitle>Save the model first.</AlertTitle><AlertDescription>Access is given to models that are saved.</AlertDescription></Alert>
      <SkeletonLines v-if="loading" :lines="3" />
      <template v-else-if="saved">
        <div v-if="rows.length" class="flex flex-col gap-2">
          <div v-for="(row, i) in rows" :key="`${row.role}:${row.group}`" class="flex flex-wrap items-center gap-4 border rounded-md p-2">
            <div class="font-medium flex-1">
              {{ row.role ? `Every ${row.group}` : row.group }}
              <div v-if="!row.role && unknown(row.group)" class="text-sm text-warning">No environment has this group.</div>
            </div>
            <label v-for="op in operations" :key="op.key" class="flex items-center gap-2"><Checkbox v-model="row[op.key]" :disabled="!canEdit" /><span>{{ op.label }}</span></label>
            <label class="flex items-center gap-2" :title="row.read ? 'Find its records with a search' : 'Searching needs Read'">
              <Checkbox :model-value="searches(row)" :disabled="!canEdit || !row.read" @update:model-value="setSearch(row, $event === true)" /><span>Search</span>
            </label>
            <Button v-if="canEdit" variant="ghost" size="icon-sm" :aria-label="`Remove ${row.group}`" @click="rows.splice(i, 1)"><Icon name="x" /></Button>
          </div>
        </div>
        <p v-else class="text-sm">Open to every role: no group or role limits it.</p>
        <div v-if="canEdit" class="grid gap-2 sm:grid-cols-[1fr_12rem]">
          <SelectMenu searchable :model-value="adding" :items="groupItems" placeholder="Add a group…" search-placeholder="Search groups…"
            :disabled="!groupItems.length" aria-label="Add a group" @update:model-value="v => add(v as string | undefined)" />
          <SelectMenu :model-value="addingRole" :items="roleItems" placeholder="Add a role…" :disabled="!roleItems.length" aria-label="Add a role"
            @update:model-value="v => addRole(v as string | undefined)" />
        </div>
        <p v-if="canEdit && !groupNames.length" class="text-sm text-muted-foreground">There are no groups yet. An Owner makes them on the Members page.</p>
      </template>
    </div>
    
  <DialogFooter>
      <Button variant="ghost" @click="open = false">Cancel</Button>
      <Button v-if="canEdit && saved" @click="save"><Spinner v-if="saving" />Save</Button>
    </DialogFooter></DialogContent></Dialog>
</template>
