<script setup lang="ts">
// Administration › Settings › Package feeds (Project-Export-Plan step 6): the NuGet feeds node packages come
// from, in the order they're tried: nuget.org until others are set, a v3 feed's index.json or a
// folder of .nupkg files, a private one with a user name and a password or token (never shown
// again once saved; empty keeps it). Imports fetch the packages they need from them, and Builders
// add packages by id from the node palette.
import { computed, onMounted, ref } from 'vue'
import { Alert, AlertTitle, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Checkbox, FormField, Icon, Input, Spinner, useToast } from '@ternarytech-io/gears-ui'
import { api, errorText, type PackageFeed } from '../api'

interface Row { name: string; source: string; userName: string; password: string; hasPassword: boolean; clearPassword: boolean }
const toast = useToast()
const rows = ref<Row[]>([])
const saved = ref('')
const error = ref('')
const busy = ref(false)

function apply(feeds: PackageFeed[]) {
  rows.value = feeds.map(f => ({ name: f.name, source: f.source, userName: f.userName ?? '', password: '', hasPassword: f.hasPassword, clearPassword: false }))
  saved.value = JSON.stringify(rows.value)
}
onMounted(async () => {
  try {
    apply(await api.packageFeeds())
  } catch (e) {
    error.value = errorText(e, 'The feeds couldn\'t be read.')
  }
})
const dirty = computed(() => JSON.stringify(rows.value) !== saved.value)

function add() {
  rows.value.push({ name: '', source: '', userName: '', password: '', hasPassword: false, clearPassword: false })
}
function move(index: number, by: number) {
  const [row] = rows.value.splice(index, 1)
  rows.value.splice(index + by, 0, row!)
}
async function save() {
  busy.value = true
  error.value = ''
  try {
    apply(await api.savePackageFeeds(rows.value.map(r => ({
      name: r.name, source: r.source, userName: r.userName.trim() || null, password: r.password || null, clearPassword: r.clearPassword
    }))))
    toast.add({ title: 'The feeds are saved.', color: 'success', icon: 'check' })
  } catch (e) {
    error.value = errorText(e, 'The feeds couldn\'t be saved.')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <Card><CardHeader><CardTitle>Package feeds</CardTitle><CardDescription>Where node packages come from: imports fetch the ones they need, and Builders add them by id. The first feed that has a package gives it.</CardDescription></CardHeader><CardContent>
      <Alert variant="destructive" v-if="error" class="mb-4"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
      <div class="flex flex-col gap-4">
        <div v-for="(feed, at) in rows" :key="at" class="feed-row">
          <div class="flex gap-2 items-end">
            <FormField label="Name" class="feed-name" v-slot="{ attrs }">
              <Input v-bind="attrs" v-model="feed.name" :aria-label="`Name of feed ${at + 1}`" />
            </FormField>
            <FormField label="Source" class="flex-1" v-slot="{ attrs }">
              <Input v-bind="attrs" v-model="feed.source" class="font-mono" placeholder="A feed's index.json address, or a folder" :aria-label="`Source of feed ${at + 1}`" />
            </FormField>
            <div class="flex flex-wrap items-center gap-2 flex-nowrap">
              <Button variant="ghost" size="icon-sm" :aria-label="`Move feed ${at + 1} up`" :disabled="at === 0" @click="move(at, -1)"><Icon name="arrow-up" /></Button>
              <Button variant="ghost" size="icon-sm" :aria-label="`Move feed ${at + 1} down`" :disabled="at === rows.length - 1" @click="move(at, 1)"><Icon name="arrow-down" /></Button>
              <Button variant="ghost" size="icon-sm" :aria-label="`Remove feed ${at + 1}`" :disabled="rows.length === 1" @click="rows.splice(at, 1)" class="text-destructive"><Icon name="trash" /></Button>
            </div>
          </div>
          <div class="flex gap-2 mt-2">
            <FormField label="User name" class="flex-1" description="For a private feed." v-slot="{ attrs }">
              <Input v-bind="attrs" v-model="feed.userName" :aria-label="`User name for feed ${at + 1}`" />
            </FormField>
            <FormField label="Password or token" class="flex-1" :description="feed.hasPassword && !feed.clearPassword ? 'Saved: empty keeps it.' : 'For a private feed.'" v-slot="{ attrs }">
              <Input v-bind="attrs" v-model="feed.password" type="password" :placeholder="feed.hasPassword && !feed.clearPassword ? '••••••••' : ''" :aria-label="`Password for feed ${at + 1}`" />
            </FormField>
          </div>
          <label v-if="feed.hasPassword" class="mt-2 flex items-center gap-2"><Checkbox v-model="feed.clearPassword" /><span>Take the saved password off</span></label>
        </div>
      </div>
      <div class="flex justify-between mt-4">
        <Button variant="outline" @click="add"><Icon name="plus" />Add a feed</Button>
        <Button :disabled="!dirty" @click="save"><Spinner v-if="busy" /><Icon v-else name="device-floppy" />Save</Button>
      </div>
    </CardContent></Card>
  </div>
</template>

<style scoped>
.feed-row { padding-bottom: 1rem; border-bottom: 1px solid var(--border); }
.feed-row:last-child { border-bottom: 0; padding-bottom: 0; }
.feed-name { width: 12rem; }
</style>
