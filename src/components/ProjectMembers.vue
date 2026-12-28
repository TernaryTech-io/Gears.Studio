<script setup lang="ts">
// Environment › Members, a tab for each part (`?tab=`), as Project › Settings has: the people on the
// project and their roles, the groups (the roles they give, GroupRolesPanel, and what the
// project's group names stand for in the environment selected, GroupsPanel), and the apps given to
// people who aren't on it (AppGrantsPanel). Anyone on the project sees them; Owners change them.
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Alert, AlertAction, AlertTitle, Avatar, AvatarFallback, Badge, Button, Card, CardDescription, CardFooter, CardHeader, CardTitle, DataTable, Icon, SelectMenu, useToast, type TableColumn } from '@ternarytech-io/gears-ui'
import { api, errorText, projectRoles, type DirectoryUser, type Member, type ProjectRole } from '../api'
import { initials } from '../format'
import { loadLicense } from '../session'
import type { TabItem } from '../tabs'
import AppGrantsPanel from './AppGrantsPanel.vue'
import GroupRolesPanel from './GroupRolesPanel.vue'
import GroupsPanel from './GroupsPanel.vue'
import TabBar from './TabBar.vue'

const props = defineProps<{ projectId: string; isOwner: boolean }>()
/** Someone's role changed, which may be the reader's own: the project is read again. */
const emit = defineEmits<{ changed: [] }>()
const toast = useToast()
const route = useRoute()
const router = useRouter()

const tabs: TabItem[] = [
  { label: 'Users', value: 'users', icon: 'users' },
  { label: 'Groups', value: 'groups', icon: 'users-group' },
  { label: 'App Access', value: 'apps', icon: 'apps' }
]
// The address keeps the tab, so a reload or a shared link opens it.
const tab = computed({
  get: () => tabs.find(t => t.value === route.query.tab)?.value ?? 'users',
  set: value => { router.replace({ query: { ...route.query, tab: value === 'users' ? undefined : value } }) }
})

const members = ref<Member[]>([])
const directory = ref<DirectoryUser[]>([])
const loading = ref(true)
const error = ref('')
const adding = ref({ userId: undefined as string | undefined, role: 'Viewer' as ProjectRole })

async function load() {
  try {
    members.value = await api.members(props.projectId)
    if (props.isOwner) directory.value = await api.directory()
  } catch (e) {
    error.value = errorText(e, 'The members couldn\'t be read.')
  } finally {
    loading.value = false
  }
}
watch(() => [props.projectId, props.isOwner], load, { immediate: true })

const candidates = computed(() => directory.value
  .filter(u => !members.value.some(m => m.userId === u.id))
  .map(u => ({ label: u.name, description: u.email, value: u.id })))
const seatNote: Record<ProjectRole, string> = {
  Viewer: 'no seat', Editor: 'editor seat', Builder: 'builder seat', Developer: 'builder seat', Owner: 'builder seat'
}
const roleItems = projectRoles.map(role => ({ label: `${role} (${seatNote[role]})`, value: role }))

const columns = computed<TableColumn<Member>[]>(() => [
  { key: 'name', label: 'Name' },
  { key: 'role', label: 'Role' },
  ...(props.isOwner ? [{ key: 'actions', label: '', align: 'end' as const }] : [])
])

/** After a role changed, here or by a group: who's on the project, the project itself and the seats taken. */
async function changed() {
  await load()
  emit('changed')
  await loadLicense()
}
async function run(action: () => Promise<unknown>) {
  error.value = ''
  try {
    await action()
    await changed()
  } catch (e) {
    error.value = errorText(e, 'That didn’t work.')
  }
}
const setRole = (member: Member, role: ProjectRole) => run(() => api.setMember(props.projectId, member.userId, role))
// The groups that give a member a role (AU12), said as "Builder through Ops".
const viaText = (member: Member) => (member.via ?? []).map(v => `${v.role} through ${v.name}`).join(', ')
const remove = (member: Member) => run(async () => {
  await api.removeMember(props.projectId, member.userId)
  toast.add({ title: member.via?.length ? `${member.name} has only their groups' role here now.` : `${member.name} isn't on the project now.`, color: 'success', icon: 'check' })
})
const add = () => run(async () => {
  if (!adding.value.userId) return
  await api.setMember(props.projectId, adding.value.userId, adding.value.role)
  adding.value = { userId: undefined, role: 'Viewer' }
})
</script>

<template>
  <TabBar v-model="tab" :items="tabs" />
  <Alert variant="destructive" v-if="error && tab === 'users'"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle><AlertAction><Button variant="ghost" size="icon-xs" aria-label="Dismiss" @click="error = ''"><Icon name="x" /></Button></AlertAction></Alert>

  <Card v-if="tab === 'users'" class="gap-0 pb-0" data-testid="members"><CardHeader class="border-b"><CardTitle>Members</CardTitle><CardDescription>Viewers are free. Editors take an editor seat; Builders, Developers and Owners take a builder seat.</CardDescription></CardHeader>
    <DataTable :rows="members" :columns="columns" row-key="userId" :loading="loading" flush>
      <template #name-cell="{ row }">
        <div class="flex min-w-40 items-center gap-2 whitespace-normal">
          <Avatar size="sm"><AvatarFallback>{{ initials(row.name) }}</AvatarFallback></Avatar>
          <div class="min-w-0">
            <div class="font-medium">{{ row.name }}</div>
            <div class="text-sm break-all text-muted-foreground">{{ row.email }}</div>
          </div>
        </div>
      </template>
      <template #role-cell="{ row }">
        <SelectMenu v-if="isOwner" :model-value="row.direct ?? undefined" :items="roleItems" style="width: 14rem" placeholder="None by hand"
          :aria-label="`Role of ${row.name}`" @update:model-value="v => v && setRole(row, v as ProjectRole)" size="sm" />
        <Badge variant="secondary" v-else>{{ row.role }}</Badge>
        <div v-if="row.via?.length" class="text-sm text-muted-foreground mt-1">{{ viaText(row) }}</div>
      </template>
      <template #actions-cell="{ row }">
        <Button v-if="row.direct" variant="ghost" size="sm" type="button" :aria-label="`Remove ${row.name}`"
          :title="row.via?.length ? 'Takes away the role given by hand; their groups still give theirs.' : undefined" @click="remove(row)" class="text-destructive"><Icon name="user-minus" />Remove</Button>
      </template>
    </DataTable>
    <CardFooter class="border-t pb-6" v-if="isOwner">
      <form class="flex w-full flex-wrap items-center gap-2" @submit.prevent="add">
        <div class="flex-1" style="min-width: 16rem">
          <SelectMenu searchable v-model="adding.userId" :items="candidates" placeholder="Add a user…" search-placeholder="Search users…" aria-label="User to add" />
        </div>
        <SelectMenu v-model="adding.role" :items="roleItems" style="width: 14rem" aria-label="Role" />
        <Button type="submit" :disabled="!adding.userId"><Icon name="user-plus" />Add</Button>
      </form>
    </CardFooter>
  </Card>

  <template v-else-if="tab === 'groups'">
    <GroupRolesPanel :project-id="projectId" :is-owner="isOwner" :role-items="roleItems" @changed="changed" />
    <GroupsPanel :project-id="projectId" :members="members" :is-owner="isOwner" />
  </template>

  <AppGrantsPanel v-else :project-id="projectId" :is-owner="isOwner" />
</template>
