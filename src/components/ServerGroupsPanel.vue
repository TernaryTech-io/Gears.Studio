<script setup lang="ts">
// The server's groups (Authentication plan AU12), for admins: who's in each, by hand or by an
// identity provider's group mapping, and the roles projects give it. Projects' pages, models and
// file categories name groups; each environment can map a name to other groups.
import { computed, onMounted, ref } from 'vue'
import { Alert, AlertTitle, Badge, Button, Card, CardHeader, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, FormField, Icon, Input, SelectMenu, Spinner, useToast } from '@ternarytech-io/gears-ui'
import { api, errorText, type GroupView, type IdentityProvider, type User } from '../api'
import { loadLicense } from '../session'

const props = defineProps<{ users: User[] }>()
const emit = defineEmits<{ changed: [] }>()
const toast = useToast()

const groups = ref<GroupView[]>([])
const providers = ref<IdentityProvider[]>([])
const loading = ref(false)
const error = ref('')
const busy = ref<string | null>(null)

async function load() {
  loading.value = true
  error.value = ''
  try {
    groups.value = await api.serverGroups()
    providers.value = await api.identityProviders().catch(() => [])
  } catch (e) {
    error.value = errorText(e, 'The groups couldn\'t be read.')
  } finally {
    loading.value = false
  }
}
onMounted(load)

const userOf = (id: string) => props.users.find(u => u.id === id)
const providerName = (id: string) => providers.value.find(p => p.id === id)?.name ?? 'an identity provider'
const candidates = (group: GroupView) => props.users.filter(u => !group.members.some(m => m.userId === u.id))
  .map(u => ({ label: u.name, description: u.email, value: u.id }))
const count = computed(() => groups.value.length)

async function run(key: string, action: () => Promise<unknown>, done?: string) {
  busy.value = key
  error.value = ''
  try {
    await action()
    if (done) toast.add({ title: done, color: 'success', icon: 'check' })
    await load()
    await loadLicense()
    emit('changed')
  } catch (e) {
    error.value = errorText(e, 'That didn\'t work.')
  } finally {
    busy.value = null
  }
}

// ---- Make or edit a group ----
const editorOpen = ref(false)
const editing = ref<GroupView | null>(null)
const form = ref({ name: '', description: '' })
function open(group: GroupView | null) {
  editing.value = group
  form.value = { name: group?.name ?? '', description: group?.description ?? '' }
  editorOpen.value = true
}
async function save() {
  const name = form.value.name.trim()
  const description = form.value.description.trim() || null
  await run('save', () => editing.value ? api.saveServerGroup(editing.value.id, name, description) : api.addServerGroup(name, description),
    `${name} is ${editing.value ? 'saved' : 'made'}.`)
  if (!error.value) editorOpen.value = false
}
function remove(group: GroupView) {
  const roles = group.projects.length ? ` Its roles on ${group.projects.length} project${group.projects.length === 1 ? '' : 's'} go, and so do the mappings to it.` : ''
  if (!confirm(`Delete the group ${group.name}?${roles} Its members stay users.`)) return
  void run(group.id, () => api.deleteServerGroup(group.id), `${group.name} is deleted.`)
}
const picking = ref<Record<string, string | undefined>>({})
function addMember(group: GroupView) {
  const userId = picking.value[group.id]
  if (!userId) return
  picking.value[group.id] = undefined
  void run(group.id, () => api.addServerGroupMember(group.id, userId))
}
function removeMember(group: GroupView, userId: string) {
  void run(group.id, () => api.removeServerGroupMember(group.id, userId))
}
</script>

<template>
  <Card class="gap-0 pb-0"><CardHeader class="border-b">
      <div class="flex flex-wrap items-center gap-2 w-full">
        <h3 class="font-heading text-base font-medium">Groups</h3>
        <Badge variant="secondary">{{ count }}</Badge>
        <span class="text-sm text-muted-foreground">· projects give them roles, and their pages, models and file categories name them</span>
        <Button size="sm" type="button" class="ms-auto" @click="open(null)"><Icon name="users-plus" />New group</Button>
      </div>
    </CardHeader>
    <Alert variant="destructive" v-if="error" class="m-4"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
    <p v-if="!groups.length && !loading" class="text-muted-foreground text-sm p-4">
      No groups yet. Make one here, or have an identity provider's group mapping make one.
    </p>
    <div v-for="group in groups" :key="group.id" class="p-4 border-b">
      <div class="flex items-start gap-2">
        <Icon name="users-group" class="text-muted-foreground mt-1 size-4" />
        <div class="grow">
          <div class="font-medium">{{ group.name }}</div>
          <div v-if="group.description" class="text-sm text-muted-foreground">{{ group.description }}</div>
          <div class="flex flex-wrap gap-1 mt-1">
            <span v-if="!group.projects.length" class="text-sm text-muted-foreground">No role on any project.</span>
            <Badge variant="info" v-for="p in group.projects" :key="p.projectId">{{ `${p.role} on ${p.name}` }}</Badge>
          </div>
        </div>
        <Button variant="ghost" size="icon-sm" type="button" :aria-label="`Edit ${group.name}`" title="Rename" @click="open(group)"><Icon name="pencil" /></Button>
        <Button variant="ghost" size="icon-sm" type="button" :aria-label="`Delete ${group.name}`" title="Delete" @click="remove(group)" class="text-destructive"><Spinner v-if="busy === group.id" /><Icon v-else name="trash" /></Button>
      </div>
      <div class="flex flex-wrap items-center gap-1 mt-2 ms-6">
        <span v-if="!group.members.length" class="text-sm text-muted-foreground">No members.</span>
        <Badge variant="secondary" v-for="m in group.members" :key="m.userId"
          :title="m.source ? `Put here by ${providerName(m.source)}'s group mapping, which keeps it in step at each sign-in. Adding them here makes it yours.` : undefined"><Icon v-if="m.source" name="link" />
          {{ userOf(m.userId)?.name ?? 'A removed user' }}
          <button type="button" class="ms-0.5 rounded-full opacity-70 hover:opacity-100" :aria-label="`Take ${userOf(m.userId)?.name ?? 'them'} out of ${group.name}`"
            @click="removeMember(group, m.userId)"><Icon name="x" class="size-3" /></button>
        </Badge>
        <form v-if="candidates(group).length" class="flex gap-1 ms-2" style="min-width: 16rem" @submit.prevent="addMember(group)">
          <SelectMenu searchable v-model="picking[group.id]" :items="candidates(group)" placeholder="Add a user…" search-placeholder="Search users…"
            :aria-label="`User to add to ${group.name}`" size="sm" />
          <Button variant="outline" size="icon-sm" type="submit" :disabled="!picking[group.id]" :aria-label="`Add to ${group.name}`"><Icon name="user-plus" /></Button>
        </form>
      </div>
    </div>

    <Dialog v-model:open="editorOpen"><DialogContent class="sm:max-w-sm"><DialogHeader><DialogTitle>{{ editing ? `Edit ${editing.name}` : 'New group' }}</DialogTitle></DialogHeader>
      <div class="flex flex-col gap-4">
        <FormField label="Name" description="Letters, digits, spaces, dashes and underscores. Pages, models and file categories name groups by it." required v-slot="{ attrs }">
          <Input v-bind="attrs" v-model="form.name" placeholder="Finance" />
        </FormField>
        <FormField label="Description" v-slot="{ attrs }">
          <Input v-bind="attrs" v-model="form.description" placeholder="Who's in it, and what for" />
        </FormField>
      </div>
    <DialogFooter>
        <Button variant="ghost" type="button" @click="editorOpen = false">Cancel</Button>
        <Button type="button" :disabled="!form.name.trim()" @click="save"><Spinner v-if="busy === 'save'" /><Icon v-else name="check" />{{ editing ? 'Save' : 'Make' }}</Button>
      </DialogFooter></DialogContent></Dialog>
  </Card>
</template>
