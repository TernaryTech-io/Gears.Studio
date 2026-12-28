<script setup lang="ts">
// A share link's page (/share/{token}, File-Viewer-Plan step 5): the one file, in the viewer, with
// its Download. Outside the Studio's frame and any app's, and open to anyone: a public link shows
// the file with no sign-in; a signed-in one asks to sign in, then shows it to someone who can see
// it. A link that doesn't open says only that, and nothing about the file.
import { computed, onMounted, ref } from 'vue'
import { api, ApiError, type SharedFile } from '../api'
import type { ViewerFile } from '@ternarytech-io/gears-ui'
import { Button, Icon, Spinner } from '@ternarytech-io/gears-ui'
import EmptyState from '../components/EmptyState.vue'
import { FileViewer } from '@ternarytech-io/gears-ui/viewers'

const props = defineProps<{ token: string }>()

const file = ref<SharedFile | null>(null)
const problem = ref<'gone' | 'sign-in' | 'no-access' | 'failed' | null>(null)
const loading = ref(true)

onMounted(async () => {
  try {
    file.value = await api.sharedFile(props.token)
  } catch (e) {
    const status = e instanceof ApiError ? e.status : 0
    problem.value = status === 401 ? 'sign-in' : status === 403 ? 'no-access' : status === 404 ? 'gone' : 'failed'
  } finally {
    loading.value = false
  }
})

const files = computed<ViewerFile[]>(() => file.value
  ? [{ id: props.token, name: file.value.name, src: api.sharedFileUrl(props.token), download: api.sharedFileUrl(props.token, true), size: file.value.size, type: file.value.type }]
  : [])
const signIn = computed(() => ({ name: 'login', query: { next: `/share/${props.token}` } }))
const expires = computed(() => file.value?.expires
  ? new Date(file.value.expires).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
  : null)
</script>

<template>
  <div class="share-page">
    <header class="share-bar">
      <img src="/gears-logo.png" alt="" class="share-logo">
      <span class="font-medium">Shared file</span>
      <span v-if="file" class="text-sm text-muted-foreground ms-auto text-right">
        {{ file.public ? 'Anyone with this link can open it' : 'Shared with people signed in' }}<template v-if="expires"> · until {{ expires }}</template>
      </span>
    </header>

    <main class="share-main">
      <Spinner v-if="loading" label="Opening the file" class="m-auto" />
      <!-- The viewer's own root is a Teleport (off when inline), so its box is sized here. -->
      <div v-else-if="file" class="share-viewer"><FileViewer :model-value="0" :files="files" inline height="100%" /></div>
      <div v-else class="share-message">
        <EmptyState v-if="problem === 'sign-in'" icon="lock" title="Sign in to open this file."
          description="It was shared with people signed in to Gears who can see it.">
          <Button as-child><RouterLink :to="signIn"><Icon name="login" />Sign in</RouterLink></Button>
        </EmptyState>
        <EmptyState v-else-if="problem === 'no-access'" icon="lock" title="You don't have access to this file."
          description="It was shared with people who can see it. Ask whoever sent the link for access." />
        <EmptyState v-else-if="problem === 'gone'" icon="link-off" title="This link no longer works."
          description="Ask whoever sent it for a new one." />
        <EmptyState v-else icon="alert-triangle" title="The file couldn't be opened." description="Try again in a moment." />
      </div>
    </main>
  </div>
</template>

<style scoped>
.share-page { display: flex; flex-direction: column; height: 100vh; background: var(--muted); }
.share-bar { display: flex; align-items: center; gap: 0.75rem; padding: 0.625rem 1rem; background: var(--card); border-bottom: 1px solid var(--border); flex: none; }
.share-logo { height: 1.5rem; width: auto; }
.share-main { flex: 1 1 auto; min-height: 0; display: flex; padding: 1rem; }
.share-viewer { flex: 1 1 auto; min-width: 0; }
.share-viewer > :deep([data-slot=file-viewer]) { margin: 0; }
.share-message { margin: auto; max-width: 32rem; }
@media (max-width: 576px) {
  .share-main { padding: 0; }
  .share-viewer > :deep([data-slot=file-viewer]) { border-radius: 0; border-left: 0; border-right: 0; }
}
</style>
