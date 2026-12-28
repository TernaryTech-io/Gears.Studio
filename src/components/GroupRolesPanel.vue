<script setup lang="ts">
// Server groups' roles on the project (Authentication plan AU12): everyone in a group with a role
// is on the project with it (their highest, with any given by hand). An identity provider's
// group mapping puts people in groups, so this is how a provider's groups reach projects. Anyone
// on the project sees them; Owners give and take them.
import { computed, ref, watch } from 'vue'
import { Alert, AlertTitle, Badge, Button, Card, CardDescription, CardFooter, CardHeader, CardTitle, Icon, SelectMenu, useToast } from '@ternarytech-io/gears-ui'
import { api, errorText, type GroupRef, type GroupRole, type ProjectRole } from '../api'

const props = defineProps<{ projectId: string; isOwner: boolean; roleItems: { label: string; value: ProjectRole }[] }>()
const emit = defineEmits<{ changed: [] }>()
const toast = useToast()

const roles = ref<GroupRole[]>([])
const groups = ref<GroupRef[]>([])
const error = ref('')
const adding = ref({ groupId: undefined as string | undefined, role: 'Viewer' as ProjectRole })

async function load() {
  error.value = ''
  try {
    roles.value = await api.groupRoles(props.projectId)
    if (props.isOwner) groups.value = await api.groupNames()
  } catch (e) {
    error.value = errorText(e, 'The groups\' roles couldn\'t be read.')
  }
}
watch(() => [props.projectId, props.isOwner], load, { immediate: true })

const candidates = computed(() => groups.value.filter(g => !roles.value.some(r => r.groupId === g.id)).map(g => ({ label: g.name, value: g.id })))

async function run(action: () => Promise<unknown>, done?: string) {
  error.value = ''
  try {
    await action()
    if (done) toast.add({ title: done, color: 'success', icon: 'check' })
    await load()
    emit('changed')
  } catch (e) {
    error.value = errorText(e, 'That didn\'t work.')
  }
}
const setRole = (role: GroupRole, value: ProjectRole) => run(() => api.setGroupRole(props.projectId, role.groupId, value))
const remove = (role: GroupRole) => run(() => api.removeGroupRole(props.projectId, role.groupId), `${role.name} has no role here now.`)
const add = () => run(async () => {
  if (!adding.value.groupId) return
  await api.setGroupRole(props.projectId, adding.value.groupId, adding.value.role)
  adding.value = { groupId: undefined, role: 'Viewer' }
})
</script>

<template>
  <Card class="gap-0 pb-0"><CardHeader class="border-b"><CardTitle>Groups with a role</CardTitle><CardDescription>Everyone in a Gears group here is on the project with its role, or a higher one they have. Admins say who's in a group.</CardDescription></CardHeader>
    <Alert variant="destructive" v-if="error" class="m-4"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
    <p v-if="!roles.length" class="text-muted-foreground text-sm p-4">No group has a role on this project.</p>
    <div class="divide-y"><div v-for="role in roles" :key="role.groupId" class="flex flex-wrap items-center gap-2 p-4">
      <Icon name="users-group" class="text-muted-foreground size-4" />
      <div class="grow">
        <div class="font-medium">{{ role.name }}</div>
        <div class="text-sm text-muted-foreground">{{ role.members === 1 ? '1 person' : `${role.members} people` }}</div>
      </div>
      <SelectMenu v-if="isOwner" :model-value="role.role" :items="roleItems" style="width: 14rem" :aria-label="`Role of ${role.name}`"
        @update:model-value="v => v && setRole(role, v as ProjectRole)" size="sm" />
      <Badge variant="secondary" v-else>{{ role.role }}</Badge>
      <Button v-if="isOwner" variant="ghost" size="sm" type="button" @click="remove(role)" class="text-destructive"><Icon name="users-minus" />Remove</Button>
    </div></div>

    <CardFooter class="border-t pb-6" v-if="isOwner">
      <form class="flex w-full flex-wrap items-center gap-2" @submit.prevent="add">
        <div class="flex-1" style="min-width: 16rem">
          <SelectMenu searchable v-model="adding.groupId" :items="candidates" placeholder="Give a group a role…" search-placeholder="Search groups…" aria-label="Group" />
        </div>
        <SelectMenu v-model="adding.role" :items="roleItems" style="width: 14rem" aria-label="Role" />
        <Button type="submit" :disabled="!adding.groupId"><Icon name="users-plus" />Add</Button>
      </form>
    </CardFooter></Card>
</template>
