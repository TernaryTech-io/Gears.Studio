<script setup lang="ts">
// The Search component (Search-Plan SR2): Gears UI's search form over what the reader may search
// in the environment (the search schema), on one model, or the files, or on any they choose; and
// its results below, unless a table shows them (its Search event runs the table's Set criteria
// with {{ search1.filter }}). It reports its results, total, chosen result, criteria and text as
// its state. On the Page Builder's canvas it shows the form, and runs nothing.
import { computed, ref, watch } from 'vue'
import { Alert, AlertTitle, Icon, SearchForm, SearchResults, emptySearch, searchChooseFacet, searchRequest, type SearchFormValue, type SearchGroupValue, type SearchHitValue, type SearchRequestValue } from '@ternarytech-io/gears-ui'
import { api, errorText, type EnvironmentSlug, type JsonValue, type SearchSchema } from '../../api'

const props = defineProps<{ prop: (key: string) => JsonValue | undefined; preview: boolean; projectId: string; environment: EnvironmentSlug }>()
const emit = defineEmits<{ search: []; select: []; clear: []; state: [state: Record<string, unknown>] }>()

const schema = ref<SearchSchema | null>(null)
const value = ref<SearchFormValue>(emptySearch())
const groups = ref<SearchGroupValue[] | null>(null)
const last = ref<SearchRequestValue | null>(null)
const loading = ref(false)
const error = ref('')
// The search engine couldn't answer, so the database search did (Search-Plan SR4).
const notice = ref('')
const selected = ref<Record<string, unknown> | null>(null)

const model = computed(() => String(props.prop('model') ?? '').trim())
const title = computed(() => String(props.prop('title') ?? ''))
const take = computed(() => Math.min(100, Math.max(5, Number(props.prop('pageSize') ?? 25) || 25)))
// The models offered: the one set (the files with the models they're linked to, for a linked
// record's criteria), or any the reader may search.
const models = computed(() => {
  const all = schema.value?.models ?? []
  if (!model.value) return all
  const chosen = all.find(m => m.name.toLowerCase() === model.value.toLowerCase())
  if (!chosen) return []
  return [chosen, ...all.filter(m => m !== chosen && (chosen.linkable ?? []).includes(m.name))]
})
const searchable = computed(() => (model.value && models.value[0] ? [models.value[0].name] : undefined))

watch(() => [props.projectId, props.environment] as const, async ([project, environment]) => {
  schema.value = null
  groups.value = null
  try {
    schema.value = await api.searchSchema(project, environment)
  } catch (e) {
    error.value = errorText(e, 'What you can search couldn\'t be read.')
  }
}, { immediate: true })

function report() {
  const group = groups.value?.[0]
  emit('state', {
    results: (group?.hits ?? []).map(h => ({ id: h.id, title: h.title, ...h.values })),
    total: group?.total ?? 0,
    selectedResult: selected.value,
    filter: last.value?.targets[0]?.filter ?? null,
    text: last.value?.text ?? '',
    model: last.value?.targets[0]?.model ?? value.value.model
  })
}
// Reported at once (not in a watcher) before each event, so its handlers read the state it's about.
report()

async function search(request: SearchRequestValue, more = false) {
  if (props.preview) return
  loading.value = true
  error.value = ''
  try {
    const skip = more ? groups.value?.[0]?.hits.length ?? 0 : 0
    const answer = await api.search(props.projectId, props.environment, { ...request, skip, take: take.value })
    const found = answer.groups
    notice.value = answer.notice ?? ''
    last.value = request
    groups.value = more && groups.value ? groups.value.map((g, i) => ({ ...g, hits: [...g.hits, ...(found[i]?.hits ?? [])] })) : found
    if (!more) selected.value = null
    report()
    if (!more) emit('search')
  } catch (e) {
    error.value = errorText(e, 'The search couldn\'t be run.')
  } finally {
    loading.value = false
  }
}
// A facet chosen (a search engine's, SR5): it's a criterion now, and the search runs again.
function facet(field: string, chosen: string) {
  value.value = searchChooseFacet(value.value, field, chosen)
  void search(searchRequest(value.value, name => models.value.find(m => m.name === name)?.fields ?? []))
}
// The last search's facets, for the form's choices, while it's still on that model.
const facets = computed(() => groups.value?.[0]?.model === value.value.model ? groups.value[0].facets ?? null : null)
function choose(hit: SearchHitValue) {
  selected.value = { id: hit.id, title: hit.title, ...hit.values }
  report()
  emit('select')
}
function clear() {
  value.value = emptySearch(value.value.model)
  groups.value = null
  last.value = null
  selected.value = null
  report()
  emit('clear')
}

defineExpose({ clear })
</script>

<template>
  <div class="flex flex-col gap-3">
    <div v-if="title" class="font-medium">{{ title }}</div>
    <Alert v-if="error" variant="destructive"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
    <Alert v-else-if="notice" variant="warning"><Icon name="alert-triangle" /><AlertTitle>{{ notice }}</AlertTitle></Alert>
    <p v-if="!error && schema && !models.length" class="text-sm text-muted-foreground">
      {{ model ? `${model} can't be searched here.` : 'There\'s nothing you can search here.' }}
    </p>
    <template v-else-if="schema && !error">
      <SearchForm v-model="value" :models="models" :searchable="searchable" :text="prop('anyText') !== false" :loading="loading" :facets="facets"
        @search="search($event)" @clear="clear" />
      <SearchResults v-if="prop('showResults') !== false" :groups="groups" :models="models" :loading="loading" :value="value" selectable
        @select="choose" @more="last && search(last, true)" @facet="(_, field, v) => facet(field, v)" />
    </template>
  </div>
</template>
