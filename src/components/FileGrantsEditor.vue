<script setup lang="ts">
// A File Category's grants in one environment (File-Storage-Plan S6b step 3): what each User
// Group, or a role below Builder (Viewer, Editor), may do with the category's files there. Kept in
// the environment's Project Database. A category with no grants works by roles alone; with grants,
// anyone below Builder needs one (to their role or a group), and their role still caps it. Owners
// give them, as they manage groups. The File Categories page holds the changes (v-model) and saves
// them with its own.
import { computed, ref, watch } from 'vue'
import type { SelectOption } from '@ternarytech-io/gears-ui'
import { api, type EnvironmentSlug, type FileGrant, type FilePermissions } from '../api'
import { Button, Checkbox, Icon, SelectMenu } from '@ternarytech-io/gears-ui'

const props = defineProps<{
  projectId: string; environment: EnvironmentSlug; environmentName: string; canEdit: boolean
  /** The environment has the category; without it, its grants do nothing and can only be cleared. */
  known: boolean
}>()
const grants = defineModel<FileGrant[]>({ required: true })

const permissions = [
  { key: 'see', label: 'See' }, { key: 'add', label: 'Add' }, { key: 'change', label: 'Change' },
  { key: 'move', label: 'Move' }, { key: 'delete', label: 'Delete' }, { key: 'manageHolds', label: 'Holds' }
] as const

/** The environment's groups; null until they're read. */
const groupNames = ref<string[] | null>(null)
watch(() => props.environment, async environment => {
  groupNames.value = null
  const names = (await api.groups(props.projectId, environment).catch(() => [])).map(g => g.name).sort((a, b) => a.localeCompare(b))
  if (environment === props.environment) groupNames.value = names
}, { immediate: true })

const has = (kind: FileGrant['kind'], name: string) => grants.value.some(g => g.kind === kind && g.grantee.toLowerCase() === name.toLowerCase())
const addItems = computed<SelectOption<string>[]>(() => [
  ...(['Viewer', 'Editor'] as const).filter(r => !has('Role', r)).map(r => ({ label: `Every ${r}`, value: `Role:${r}`, group: 'Roles' })),
  ...(groupNames.value ?? []).filter(n => !has('Group', n)).map(n => ({ label: n, value: `Group:${n}`, group: 'Groups' }))
])
const unknown = (grant: FileGrant) => grant.kind === 'Group' && !!groupNames.value && !groupNames.value.some(n => n.toLowerCase() === grant.grantee.toLowerCase())

function add(value: string | undefined) {
  if (!value) return
  const at = value.indexOf(':')
  grants.value = [...grants.value, {
    kind: value.slice(0, at) as FileGrant['kind'], grantee: value.slice(at + 1),
    permissions: { see: true, add: false, change: false, move: false, delete: false, manageHolds: false }
  }]
}
function set(index: number, key: keyof FilePermissions, on: boolean) {
  grants.value = grants.value.map((g, i) => i === index ? { ...g, permissions: { ...g.permissions, [key]: on } } : g)
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <SelectMenu v-if="canEdit && known" searchable :model-value="undefined" :items="addItems" placeholder="Give to a group or role…" search-placeholder="Search…"
      :disabled="!addItems.length" aria-label="Give to a group or role" @update:model-value="v => add(v as string | undefined)" />
    <p v-if="!grants.length" class="text-sm text-muted-foreground">No grants: roles alone decide.</p>
    <ul v-else class="flex list-none flex-col divide-y rounded-lg border">
      <li v-for="(grant, i) in grants" :key="`${grant.kind}:${grant.grantee}`" class="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2 text-sm" :aria-label="grant.grantee">
        <div class="min-w-40 flex-1 font-medium">
          <Icon :name="grant.kind === 'Role' ? 'user-shield' : 'users-group'" class="me-1 inline size-4 text-muted-foreground" />
          {{ grant.kind === 'Role' ? `Every ${grant.grantee}` : grant.grantee }}
          <div v-if="unknown(grant)" class="text-sm font-normal text-warning">{{ environmentName }} has no group by this name.</div>
        </div>
        <label v-for="p in permissions" :key="p.key" class="flex items-center gap-2 text-sm"><Checkbox :model-value="grant.permissions[p.key]" :disabled="!canEdit || !known"
          @update:model-value="v => set(i, p.key, v === true)" /><span>{{ p.label }}</span></label>
        <Button v-if="canEdit" variant="ghost" size="icon-sm" :aria-label="`Remove ${grant.grantee}`" @click="grants = grants.filter((_, at) => at !== i)"><Icon name="x" /></Button>
      </li>
    </ul>
  </div>
</template>
