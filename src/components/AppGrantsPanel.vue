<script setup lang="ts">
// Apps given to people who aren't on the project (Authentication plan AU11): one environment's
// app, to a user or a Gears group's members. They open it as Viewers, take no seat, and see
// nothing of the project in the Studio. Anyone on the project sees the grants; Owners give them.
import { computed, ref, watch } from 'vue'
import { Alert, AlertTitle, Badge, Button, Card, CardDescription, CardFooter, CardHeader, CardTitle, Icon, SelectMenu, useToast } from '@ternarytech-io/gears-ui'
import { api, errorText, type AppGrant, type DirectoryUser, type EnvironmentSlug, type GroupRef } from '../api'
import { session } from '../session'

const props = defineProps<{ projectId: string; isOwner: boolean }>()
const toast = useToast()

const grants = ref<AppGrant[]>([])
const users = ref<DirectoryUser[]>([])
const groups = ref<GroupRef[]>([])
const error = ref('')
const adding = ref({ who: undefined as string | undefined, environment: undefined as EnvironmentSlug | undefined })

async function load() {
  error.value = ''
  try {
    grants.value = await api.appGrants(props.projectId)
    if (props.isOwner) [users.value, groups.value] = await Promise.all([api.directory(), api.groupNames()])
  } catch (e) {
    error.value = errorText(e, 'The app grants couldn\'t be read.')
  }
}
watch(() => [props.projectId, props.isOwner], load, { immediate: true })

const environmentItems = computed(() => session.environments.map(e => ({ label: e.name, value: e.slug })))
const environmentName = (slug: string) => session.environments.find(e => e.slug === slug)?.name ?? slug
// Groups first (the way a provider's people come in), then people; each value says which it is.
const whoItems = computed(() => [
  ...groups.value.map(g => ({ label: g.name, description: 'Group', value: `group:${g.id}`, icon: 'users-group' })),
  ...users.value.map(u => ({ label: u.name, description: u.email, value: `user:${u.id}`, icon: 'user' }))
])

async function add() {
  const [kind, id] = (adding.value.who ?? '').split(':')
  if (!id || !adding.value.environment) return
  error.value = ''
  try {
    const grant = await api.addAppGrant(props.projectId, { environment: adding.value.environment, ...(kind === 'group' ? { groupId: id } : { userId: id }) })
    toast.add({ title: `${grant.name} can open ${environmentName(grant.environment)}'s app.`, color: 'success', icon: 'check' })
    adding.value = { who: undefined, environment: adding.value.environment }
    await load()
  } catch (e) {
    error.value = errorText(e, 'The app couldn\'t be given.')
  }
}

async function remove(grant: AppGrant) {
  error.value = ''
  try {
    await api.removeAppGrant(props.projectId, grant.id)
    toast.add({ title: `${grant.name} can't open ${environmentName(grant.environment)}'s app now.`, color: 'success', icon: 'check' })
    await load()
  } catch (e) {
    error.value = errorText(e, 'The grant couldn\'t be removed.')
  }
}
</script>

<template>
  <Card class="gap-0 pb-0" data-testid="app-grants"><CardHeader class="border-b"><CardTitle>App access</CardTitle><CardDescription>People who use an environment's app without being on the project. They open it as Viewers, take no seat, and don't see the project in the Studio. They find it on their Apps page.</CardDescription></CardHeader>
    <Alert variant="destructive" v-if="error" class="m-4"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
    <p v-if="!grants.length" class="text-muted-foreground text-sm p-4">No one outside the project has its apps.</p>
    <div class="divide-y"><div v-for="grant in grants" :key="grant.id" class="flex items-center gap-2 p-4">
      <Icon :name="grant.groupId ? 'users-group' : 'user'" class="text-muted-foreground size-4" />
      <div class="grow">
        <div class="font-medium">{{ grant.name }}</div>
        <div class="text-sm text-muted-foreground">{{ grant.groupId ? (grant.members === 1 ? '1 person' : `${grant.members} people`) : grant.email }}</div>
      </div>
      <Badge variant="secondary">{{ environmentName(grant.environment) }}</Badge>
      <Button v-if="isOwner" variant="ghost" size="sm" type="button" @click="remove(grant)" class="text-destructive"><Icon name="x" />Remove</Button>
    </div></div>

    <CardFooter class="border-t pb-6" v-if="isOwner">
      <form class="flex w-full flex-wrap items-center gap-2" @submit.prevent="add">
        <div class="flex-1" style="min-width: 16rem">
          <SelectMenu searchable v-model="adding.who" :items="whoItems" placeholder="Give a group or a user an app…" search-placeholder="Search groups and users…"
            aria-label="Group or user" />
        </div>
        <SelectMenu v-model="adding.environment" :items="environmentItems" placeholder="Environment" style="width: 14rem" aria-label="Environment" />
        <Button type="submit" :disabled="!adding.who || !adding.environment"><Icon name="apps" />Give</Button>
      </form>
    </CardFooter></Card>
</template>
