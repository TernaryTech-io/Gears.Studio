<script setup lang="ts">
// API Builder › Documentation: the API documentation of the environment selected in the top bar.
// It opens the documentation page in a new tab (members read it whether or not it's published) and
// downloads it. Whether it's published follows .gears/api.json at the environment's commit: the
// switch is on Api Endpoints, and other environments get it when they're promoted.
import { computed, ref, watch } from 'vue'
import { api, errorText, formatDate, type ApiDocs } from '../api'
import { readDocument, type OpenApiDocument } from '../openApi'
import { environmentName, session } from '../session'
import { Alert, AlertDescription, AlertTitle, Badge, Button, Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle, CopyButton, Icon } from '@ternarytech-io/gears-ui'
import EmptyState from './EmptyState.vue'
import SkeletonLines from './SkeletonLines.vue'

const props = defineProps<{ projectId: string }>()

const docs = ref<ApiDocs | null>(null)
const loading = ref(false)
const error = ref('')

async function load() {
  loading.value = true
  error.value = ''
  try {
    docs.value = await api.apiDocs(props.projectId, session.environment)
  } catch (e) {
    docs.value = null
    error.value = errorText(e, 'The API documentation couldn\'t be read.')
  } finally {
    loading.value = false
  }
}
watch(() => [props.projectId, session.environment], load, { immediate: true })

const environment = computed(() => environmentName(session.environment))
const publicAddress = computed(() => (docs.value ? `${window.location.origin}${docs.value.address}` : ''))
// The page, for members: it reads the members' copy when it isn't published.
const pageHref = computed(() => (docs.value ? `${docs.value.address}?project=${encodeURIComponent(props.projectId)}` : ''))
const download = (format: 'json' | 'yaml') =>
  `/api/projects/${encodeURIComponent(props.projectId)}/environments/${encodeURIComponent(session.environment)}/api-docs/openapi.${format}`
const counts = computed(() => {
  if (!docs.value?.spec) return null
  const groups = readDocument(docs.value.spec as unknown as OpenApiDocument)
  const models = groups.flatMap(g => g.models)
  return { sources: groups.length, models: models.length, endpoints: models.reduce((n, m) => n + m.operations.length, 0) }
})
const endpointsTo = computed(() => ({ name: 'project', params: { id: props.projectId, section: 'api-endpoints' } }))
</script>

<template>
  <div class="flex flex-col gap-4">
    <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>

    <Card v-if="loading && !docs"><CardContent><SkeletonLines :lines="4" /></CardContent></Card>

    <Card v-else-if="docs && !docs.spec"><CardContent>
      <EmptyState icon="file-description" :title="`${environment} has no commit yet`"
        description="Its documentation is built once the environment has a model: save one in Models, or promote to it." />
    </CardContent></Card>

    <template v-else-if="docs">
      <Alert variant="info" v-if="!docs.published"><Icon name="eye-off" /><AlertTitle>{{ `Not published in ${environment}` }}</AlertTitle><AlertDescription>
        Members can open it while signed in; anyone else gets “not found”. A Builder publishes it with
        <RouterLink class="link" :to="endpointsTo">Publish documentation on Api Endpoints</RouterLink>; other environments get the setting when they're promoted.
      </AlertDescription></Alert>

      <Card><CardHeader><CardTitle>{{ `${environment}'s API documentation` }}</CardTitle><CardDescription>What its Api Keys may do, from the API Builder's settings.</CardDescription><CardAction class="flex items-center gap-2">
          <Button as="a" :href="pageHref" target="_blank"><Icon name="external-link" />Open documentation</Button>
        </CardAction></CardHeader><CardContent>
        <div class="flex flex-col gap-4">
          <div class="flex flex-wrap items-center gap-2">
            <Badge :variant="docs.published ? 'success' : 'warning'"><Icon :name="docs.published ? 'world' : 'eye-off'" />{{ docs.published ? 'Published' : 'Not published' }}</Badge>
            <Badge variant="secondary" v-if="docs.release">{{ docs.release }}</Badge>
            <span v-if="docs.builtAt" class="text-sm text-muted-foreground">Updated {{ formatDate(docs.builtAt) }}</span>
            <span v-if="counts" class="text-sm text-muted-foreground">
              · {{ counts.models }} {{ counts.models === 1 ? 'model' : 'models' }}, {{ counts.endpoints }} {{ counts.endpoints === 1 ? 'endpoint' : 'endpoints' }}
            </span>
          </div>
          <div v-if="docs.published">
            <div class="text-sm text-muted-foreground mb-1">Its address, to share: anyone with it can read the documentation.</div>
            <div class="flex items-center gap-2 min-w-0">
              <code class="break-words">{{ publicAddress }}</code>
              <CopyButton variant="ghost" size="sm" :text="publicAddress" icon-only label="Copy the address" />
            </div>
          </div>
          <div class="flex flex-wrap gap-2">
            <Button variant="outline" as="a" :href="download('json')"><Icon name="download" />openapi.json</Button>
            <Button variant="outline" as="a" :href="download('yaml')"><Icon name="download" />openapi.yaml</Button>
          </div>
        </div>
      </CardContent></Card>
    </template>
  </div>
</template>
