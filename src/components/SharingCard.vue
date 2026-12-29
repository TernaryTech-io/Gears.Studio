<script setup lang="ts">
// Project › Settings › File Sharing (File-Viewer-Plan step 4): whether files can be shared by
// public links (Builders switch it; saved in .gears/sharing.json, the same in every environment),
// and the project's share links: everyone's for Builders and Owners, your own otherwise, each with
// Revoke while it still opens.
import { computed, onMounted, ref } from 'vue'
import { Alert, AlertTitle, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, DataTable, Icon, Spinner, Switch, useToast, type TableColumn } from '@ternarytech-io/gears-ui'
import { api, errorText, formatDate, type FileShare } from '../api'
import { environmentName } from '../session'
import { badgeVariant } from '../badge'

const props = defineProps<{ projectId: string; isBuilder: boolean }>()
const toast = useToast()

const publicLinks = ref<boolean | null>(null)
const shares = ref<FileShare[]>([])
const loading = ref(true)
const error = ref('')
const busy = ref<string | null>(null)

async function load() {
  loading.value = true
  try {
    const [sharing, list] = await Promise.all([api.sharing(props.projectId), api.projectShares(props.projectId)])
    publicLinks.value = sharing.publicLinks
    shares.value = list
    error.value = ''
  } catch (e) {
    error.value = errorText(e, 'The share links couldn\'t be read.')
  } finally {
    loading.value = false
  }
}
onMounted(load)

async function setPublic(on: boolean) {
  busy.value = 'switch'
  try {
    publicLinks.value = (await api.setSharing(props.projectId, on)).publicLinks
    shares.value = await api.projectShares(props.projectId)
    toast.add({ title: on ? 'Public links are on.' : 'Public links are off: they stop until they\'re switched on again.', color: 'success', icon: 'check' })
  } catch (e) {
    toast.add({ title: errorText(e, 'Public links couldn\'t be switched.'), color: 'error', icon: 'alert-triangle' })
  } finally {
    busy.value = null
  }
}

async function revoke(share: FileShare) {
  busy.value = share.id
  try {
    const revoked = await api.revokeShare(props.projectId, share.id)
    shares.value = shares.value.map(s => (s.id === revoked.id ? revoked : s))
    toast.add({ title: `The link to ${share.fileName} is revoked.`, color: 'success', icon: 'check' })
  } catch (e) {
    toast.add({ title: errorText(e, 'The link couldn\'t be revoked.'), color: 'error', icon: 'alert-triangle' })
  } finally {
    busy.value = null
  }
}

const columns: TableColumn[] = [
  { key: 'fileName', label: 'File' },
  { key: 'public', label: 'Who can open it' },
  { key: 'createdBy', label: 'Shared' },
  { key: 'expires', label: 'Expires' },
  { key: 'opens', label: 'Opened' },
  { key: 'state', label: 'State' },
  { key: 'actions', label: '' }
]
const states: Record<FileShare['state'], { label: string; color: 'success' | 'neutral' | 'warning' | 'error' }> = {
  Active: { label: 'Active', color: 'success' },
  Expired: { label: 'Expired', color: 'neutral' },
  Revoked: { label: 'Revoked', color: 'neutral' },
  Off: { label: 'Off: public links are off', color: 'warning' }
}
const revocable = (s: FileShare) => (s.state === 'Active' || s.state === 'Off') && (s.mine || props.isBuilder)
const empty = computed(() => (props.isBuilder ? 'No files are shared yet.' : 'You haven\'t shared any files.'))
</script>

<template>
  <Card class="gap-0 pb-0" data-testid="sharing"><CardHeader><CardTitle>File sharing</CardTitle><CardDescription>{{ isBuilder ? 'Links to files, made from the file viewer\'s Share. You see everyone\'s.' : 'Links to files you\'ve shared, from the file viewer\'s Share.' }}</CardDescription></CardHeader><CardContent class="border-b py-6">
    <Alert variant="destructive" v-if="error" class="mb-4"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
    <label
      class="flex items-start gap-2 text-sm"><Switch class="mt-0.5" :model-value="publicLinks ?? true" :disabled="!isBuilder || publicLinks === null || busy === 'switch'" @update:model-value="v => setPublic(!!v)" /><span>Public links<span class="block text-sm text-muted-foreground">Anyone with a public link opens the file without signing in. Off, every public link stops at once, and opens again when it's switched back on; signed-in links work either way. Saved with the project's files.</span></span></label>
  </CardContent>
    <!-- Flush, to the card's edges: seven columns need the room. -->
    <div class="overflow-x-auto">
      <DataTable :rows="shares" :columns="columns" row-key="id" :loading="loading" :empty="empty" flush>
        <template #fileName-cell="{ row }">
          <div class="font-medium break-words">{{ row.fileName }}</div>
          <div class="text-sm text-muted-foreground">{{ environmentName(row.environment) }}</div>
        </template>
        <template #public-cell="{ row }">
          <span class="whitespace-nowrap"><Icon :name="row.public ? 'world' : 'lock'" class="me-1 inline size-4 text-muted-foreground" />{{ row.public ? 'Anyone with the link' : 'People signed in' }}</span>
        </template>
        <template #createdBy-cell="{ row }">
          <div class="text-sm whitespace-nowrap">{{ formatDate(row.created) }}</div>
          <div class="text-sm text-muted-foreground">{{ row.mine ? 'You' : row.createdBy }}</div>
        </template>
        <template #expires-cell="{ row }"><span class="text-sm whitespace-nowrap">{{ row.expires ? formatDate(row.expires) : 'Never' }}</span></template>
        <template #opens-cell="{ row }">
          <div class="text-sm whitespace-nowrap">{{ row.opens === 1 ? 'Once' : `${row.opens.toLocaleString()} times` }}</div>
          <div v-if="row.lastOpened" class="text-sm text-muted-foreground whitespace-nowrap">Last {{ formatDate(row.lastOpened) }}</div>
        </template>
        <template #state-cell="{ row }">
          <Badge :variant="badgeVariant(states[row.state as FileShare['state']].color)">{{ states[row.state as FileShare['state']].label }}</Badge>
          <div v-if="row.revokedBy" class="text-sm text-muted-foreground">by {{ row.revokedBy }}</div>
        </template>
        <template #actions-cell="{ row }">
          <div class="flex justify-end">
            <Button v-if="revocable(row)" variant="ghost" size="icon-sm" title="Revoke"
              :aria-label="`Revoke the link to ${row.fileName}`" @click="revoke(row)" class="text-destructive"><Spinner v-if="busy === row.id" /><Icon v-else name="link-off" /></Button>
          </div>
        </template>
      </DataTable>
    </div>
  </Card>
</template>
