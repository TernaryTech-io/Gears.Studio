<script setup lang="ts">
// Group names in an environment (Authentication plan AU12). Groups are the server's (Administration
// › Users › Groups); the project's pages, models and file categories name them. Here an
// environment says which server groups a name stands for: by default a name is the server group
// of the same name, so Development can map Finance to a testers' group while Production keeps the
// real one. Anyone on the project sees the names; Owners map them.
import { computed, ref, watch } from 'vue'
import { Alert, AlertTitle, Badge, Button, Card, CardAction, CardDescription, CardHeader, CardTitle, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, FormField, Icon, Input, SelectMenu, Spinner, useToast } from '@ternarytech-io/gears-ui'
import { api, errorText, type EnvironmentGroup, type GroupRef, type Member } from '../api'
import { environmentName, session } from '../session'

const props = defineProps<{ projectId: string; members: Member[]; isOwner: boolean }>()
const toast = useToast()

const names = ref<EnvironmentGroup[]>([])
const serverGroups = ref<GroupRef[]>([])
const people = ref<Record<string, string>>({})
const loading = ref(false)
const error = ref('')
const busy = ref<string | null>(null)

async function load() {
  loading.value = true
  error.value = ''
  try {
    names.value = await api.groups(props.projectId, session.environment)
    if (props.isOwner) serverGroups.value = await api.groupNames()
  } catch (e) {
    error.value = errorText(e, 'The groups couldn\'t be read.')
  } finally {
    loading.value = false
  }
}
watch(() => [props.projectId, session.environment, props.isOwner], load, { immediate: true })
// Names for the people in groups: the project's members, and the directory where the caller may read it.
watch(() => props.members, async members => {
  const known: Record<string, string> = Object.fromEntries(members.map(m => [m.userId, m.name]))
  try {
    for (const user of await api.directory()) known[user.id] ??= user.name
  } catch { /* the members are enough */ }
  people.value = known
}, { immediate: true })
const nameOf = (id: string) => people.value[id] ?? 'Someone'

// A name nothing stands for, which the project uses: nobody is in it.
const unmatched = (group: EnvironmentGroup) => group.used && !group.groups.length
const what = (group: EnvironmentGroup) => {
  if (group.mapped) return group.groups.length ? `Mapped here to ${group.groups.map(g => g.name).join(', ')}.` : 'Mapped here to no group: nobody is in it.'
  return group.groups.length ? 'The Gears group of the same name.' : 'No Gears group has this name, so nobody is in it.'
}
const sorted = computed(() => [...names.value].sort((a, b) => Number(unmatched(b)) - Number(unmatched(a)) || a.name.localeCompare(b.name)))

async function run(key: string, action: () => Promise<unknown>, done?: string) {
  busy.value = key
  error.value = ''
  try {
    await action()
    if (done) toast.add({ title: done, color: 'success', icon: 'check' })
    await load()
  } catch (e) {
    error.value = errorText(e, 'That didn\'t work.')
  } finally {
    busy.value = null
  }
}

// ---- Map a name ----
const mapOpen = ref(false)
const form = ref({ name: '', groupIds: [] as string[], fixedName: false })
const groupItems = computed(() => serverGroups.value.map(g => ({ label: g.name, value: g.id })))
function openMap(group: EnvironmentGroup | null) {
  form.value = { name: group?.name ?? '', groupIds: group ? group.groups.map(g => g.id) : [], fixedName: !!group }
  mapOpen.value = true
}
async function saveMap() {
  const name = form.value.name.trim()
  await run('map', () => api.mapGroup(props.projectId, session.environment, name, form.value.groupIds),
    `${name} in ${environmentName(session.environment)} is ${form.value.groupIds.length ? 'mapped' : 'mapped to nobody'}.`)
  if (!error.value) mapOpen.value = false
}
function unmap(group: EnvironmentGroup) {
  void run(group.name, () => api.unmapGroup(props.projectId, session.environment, group.name),
    `${group.name} is the Gears group of the same name again.`)
}
const title = computed(() => `Groups in ${environmentName(session.environment)}`)
</script>

<template>
  <Card class="gap-0 pb-0"><CardHeader class="border-b"><CardTitle>{{ title }}</CardTitle><CardDescription>The group names this project's pages, models and file categories use. A name is the Gears group of the same name unless this environment maps it to others.</CardDescription><CardAction v-if="isOwner" class="flex items-center gap-2">
      <Button size="sm" @click="openMap(null)"><Icon name="arrows-split" />Map a name</Button>
    </CardAction></CardHeader>
    <Alert variant="destructive" v-if="error" class="m-4"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
    <p v-if="!names.length && !loading" class="text-muted-foreground text-sm p-4">
      No groups yet. An admin makes them in Administration › Authentication › Groups.
    </p>
    <div class="divide-y"><div v-for="group in sorted" :key="group.name" class="p-4">
      <div class="flex items-start gap-2">
        <Icon :name="unmatched(group) ? 'alert-triangle' : 'users-group'" :class="unmatched(group) ? 'text-warning mt-1' : 'text-muted-foreground mt-1'" />
        <div class="grow">
          <div class="flex items-center gap-2">
            <span class="font-medium">{{ group.name }}</span>
            <Badge variant="info" v-if="group.used" title="A page, model or file category here names this group.">Used</Badge>
            <Badge variant="secondary" v-if="group.mapped"><Icon name="arrows-split" />Mapped</Badge>
          </div>
          <div class="text-sm text-muted-foreground">{{ what(group) }}</div>
        </div>
        <template v-if="isOwner">
          <Button variant="ghost" size="icon-sm" :aria-label="`Map ${group.name}`" title="Map" @click="openMap(group)"><Icon name="pencil" /></Button>
          <Button v-if="group.mapped" variant="ghost" size="icon-sm"
            :aria-label="`Forget ${group.name}'s map`" title="Back to the group of the same name" @click="unmap(group)"><Spinner v-if="busy === group.name" /><Icon v-else name="arrow-back-up" /></Button>
        </template>
      </div>
      <div class="flex flex-wrap items-center gap-1 mt-2 ms-6">
        <span v-if="!group.members.length" class="text-sm text-muted-foreground">Nobody.</span>
        <Badge variant="secondary" v-for="id in group.members" :key="id">{{ nameOf(id) }}</Badge>
      </div>
    </div></div>

    <Dialog v-model:open="mapOpen"><DialogContent class="sm:max-w-sm"><DialogHeader><DialogTitle>{{ form.fixedName ? `${form.name} in ${environmentName(session.environment)}` : `Map a name in ${environmentName(session.environment)}` }}</DialogTitle></DialogHeader>
      <div class="flex flex-col gap-4">
        <FormField v-if="!form.fixedName" label="Name" description="The name the project's pages, models or file categories use." required v-slot="{ attrs }">
          <Input v-bind="attrs" v-model="form.name" placeholder="Finance" />
        </FormField>
        <FormField label="Gears groups" description="Who's in any of these is in the name here. None: nobody is.">
          <SelectMenu searchable v-model="form.groupIds" :items="groupItems" multiple placeholder="Choose groups…" search-placeholder="Search groups…" aria-label="Gears groups" />
        </FormField>
      </div>
    <DialogFooter>
        <Button variant="ghost" @click="mapOpen = false">Cancel</Button>
        <Button :disabled="!form.name.trim()" @click="saveMap"><Spinner v-if="busy === 'map'" /><Icon v-else name="check" />Save</Button>
      </DialogFooter></DialogContent></Dialog>
  </Card>
</template>
