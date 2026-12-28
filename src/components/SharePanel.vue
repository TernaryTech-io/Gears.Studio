<script setup lang="ts">
// Share, beside a file in the viewer (File-Viewer-Plan step 6): a new link, for people signed in
// who can see the file or for anyone (while the project's public links are on), expiring after a
// day, a week, a month or never; its address to copy, shown once; and the file's links, with
// Revoke on your own (Builders revoke anyone's from Settings › File sharing).
import { computed, ref, watch } from 'vue'
import type { SelectOption } from '@ternarytech-io/gears-ui'
import { api, errorText, formatDate, type FileShare } from '../api'
import type { ShareTarget } from '../fileViewer'
import { Alert, AlertDescription, AlertTitle, Badge, Button, ChoiceGroup, CopyButton, FormField, Icon, Input, SelectMenu, Separator, Spinner } from '@ternarytech-io/gears-ui'
import { badgeVariant } from '../badge'

const props = defineProps<{ target: ShareTarget; fileName: string }>()
const emit = defineEmits<{ close: [] }>()

const publicLinks = ref(true)
const links = ref<FileShare[]>([])
const who = ref<'signed-in' | 'public'>('signed-in')
const days = ref<number | null>(null)
const daysChosen = ref(false)
const busy = ref<string | null>(null)
const error = ref('')
const made = ref<{ url: string; public: boolean } | null>(null)

async function load() {
  error.value = ''
  try {
    const [sharing, list] = await Promise.all([api.sharing(props.target.projectId), api.fileShares(props.target.projectId, props.target.environment, props.target.fileId)])
    publicLinks.value = sharing.publicLinks
    links.value = list
  } catch (e) {
    error.value = errorText(e, 'The file\'s links couldn\'t be read.')
  }
}
// Another file (previous and next): its own links, and a fresh start.
watch(() => `${props.target.projectId}/${props.target.environment}/${props.target.fileId}`, () => {
  made.value = null
  who.value = 'signed-in'
  daysChosen.value = false
  days.value = null
  void load()
}, { immediate: true })

const whoItems = computed<SelectOption<'signed-in' | 'public'>[]>(() => [
  { label: 'People signed in', value: 'signed-in', description: 'Those who can already see the file, after signing in to Gears.' },
  {
    label: 'Anyone with the link', value: 'public', disabled: !publicLinks.value,
    description: publicLinks.value ? 'No sign-in. It stops if you lose access to the file.' : 'Public links are switched off for this project.'
  }
])
const expiryItems: SelectOption<string>[] = [
  { label: 'In a day', value: '1' }, { label: 'In a week', value: '7' }, { label: 'In 30 days', value: '30' }, { label: 'Never', value: 'never' }
]
// A public link expires in a week, and a signed-in one never, unless an expiry was chosen.
watch(who, now => { if (!daysChosen.value) days.value = now === 'public' ? 7 : null })
const expiry = computed({
  get: () => (days.value == null ? 'never' : String(days.value)),
  set: (value: string) => { daysChosen.value = true; days.value = value === 'never' ? null : Number(value) }
})

async function create() {
  busy.value = 'create'
  error.value = ''
  try {
    const created = await api.shareFile(props.target.projectId, props.target.environment, props.target.fileId, who.value === 'public', days.value)
    made.value = { url: `${window.location.origin}/share/${created.token}`, public: created.share.public }
    links.value = [created.share, ...links.value]
  } catch (e) {
    error.value = errorText(e, 'The link couldn\'t be made.')
  } finally {
    busy.value = null
  }
}

async function revoke(link: FileShare) {
  busy.value = link.id
  error.value = ''
  try {
    const revoked = await api.revokeShare(props.target.projectId, link.id)
    links.value = links.value.map(l => (l.id === revoked.id ? revoked : l))
  } catch (e) {
    error.value = errorText(e, 'The link couldn\'t be revoked.')
  } finally {
    busy.value = null
  }
}

const stateText: Record<FileShare['state'], string> = { Active: 'Active', Expired: 'Expired', Revoked: 'Revoked', Off: 'Off: public links are off' }
const stateColor: Record<FileShare['state'], 'success' | 'neutral' | 'warning'> = { Active: 'success', Expired: 'neutral', Revoked: 'neutral', Off: 'warning' }
</script>

<template>
  <div class="share-panel" data-testid="share-panel">
    <div class="flex items-start gap-2 mb-4">
      <div class="min-w-0">
        <h3>Share</h3>
        <div class="text-sm text-muted-foreground truncate" :title="fileName">{{ fileName }}</div>
      </div>
      <Button variant="ghost" size="icon-sm" class="ms-auto" aria-label="Close sharing" @click="emit('close')"><Icon name="x" /></Button>
    </div>

    <Alert variant="destructive" v-if="error" class="mb-4"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>

    <template v-if="made">
      <Alert variant="success" class="mb-2"><Icon name="link" /><AlertTitle>The link is ready.</AlertTitle><AlertDescription>Copy it now: Gears keeps only a fingerprint of it, so it can't be shown again.</AlertDescription></Alert>
      <div class="mb-2 flex gap-2">
        <Input class="font-mono text-sm" :model-value="made.url" readonly aria-label="The link" @focus="($event.target as HTMLInputElement).select()" />
        <CopyButton :text="made.url" label="Copy" />
      </div>
      <Button variant="ghost" size="sm" class="mb-4" @click="made = null"><Icon name="plus" />Make another link</Button>
    </template>
    <div v-else class="flex flex-col gap-4 mb-4">
      <ChoiceGroup v-model="who" :items="whoItems" legend="Who can open it" orientation="vertical" />
      <FormField label="Expires">
        <SelectMenu v-model="expiry" :items="expiryItems" aria-label="Expires" />
      </FormField>
      <Button @click="create"><Spinner v-if="busy === 'create'" /><Icon v-else name="link" />Make a link</Button>
    </div>

    <Separator class="my-4" />
    <div class="font-medium mb-2">Links to this file</div>
    <p v-if="!links.length" class="text-sm text-muted-foreground">None yet.</p>
    <ul v-else class="list-none flex flex-col gap-2">
      <li v-for="link in links" :key="link.id" class="share-link">
        <Icon :name="link.public ? 'world' : 'lock'" class="text-muted-foreground mt-1 size-4" />
        <div class="flex-1 min-w-0">
          <div class="text-sm font-medium">{{ link.public ? 'Anyone with the link' : 'People signed in' }}</div>
          <div class="text-sm text-muted-foreground">
            {{ link.mine ? 'You' : link.createdBy }}, {{ formatDate(link.created) }} · {{ link.expires ? `until ${formatDate(link.expires)}` : 'no expiry' }}
            · {{ link.opens === 0 ? 'not opened yet' : link.opens === 1 ? 'opened once' : `opened ${link.opens} times` }}
          </div>
          <Badge :variant="badgeVariant(stateColor[link.state])" class="mt-1">{{ stateText[link.state] }}</Badge>
        </div>
        <Button v-if="link.mine && (link.state === 'Active' || link.state === 'Off')" variant="ghost" size="icon-sm" :aria-label="`Revoke the link made ${formatDate(link.created)}`" title="Revoke" @click="revoke(link)" class="text-destructive"><Spinner v-if="busy === link.id" /><Icon v-else name="link-off" /></Button>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.share-panel { padding: 1rem; }
.share-link { display: flex; gap: 0.5rem; align-items: flex-start; padding-bottom: 0.5rem; border-bottom: 1px solid var(--border); }
.share-link:last-child { border-bottom: 0; }
</style>
