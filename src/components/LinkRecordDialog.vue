<script setup lang="ts">
// Link to record…, by search (Search-Plan SR2): the record a file is linked to is found with the
// search form (a model the file can be linked to, criteria on its properties) instead of typed in
// by its id. Picking a result links the file to it, as "Linked as" when that's filled in. The
// models offered are those the caller may search; linking needs Change on the file's category.
import { computed, ref, watch } from 'vue'
import {
  Alert, AlertTitle, Badge, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Icon, Input, SearchForm, SearchResults, emptySearch,
  searchChooseFacet, searchRequest, type SearchFormValue, type SearchGroupValue, type SearchHitValue, type SearchRequestValue
} from '@ternarytech-io/gears-ui'
import { api, errorText, searchedBy, type EnvironmentSlug, type ExplorerLinkView, type SearchSchema } from '../api'

const props = defineProps<{ projectId: string; environment: EnvironmentSlug; fileId: string; fileName: string; linked: ExplorerLinkView[] }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ linked: [] }>()

const schema = ref<SearchSchema | null>(null)
const value = ref<SearchFormValue>(emptySearch())
const groups = ref<SearchGroupValue[] | null>(null)
/** What answered the last search (the engine or the database). */
const answeredBy = ref('')
const last = ref<SearchRequestValue | null>(null)
const linkAs = ref('')
const loading = ref(false)
const linking = ref(false)
const error = ref('')
// The search engine couldn't answer, so the database search did (Search-Plan SR4).
const notice = ref('')

// The Project Database's models a file can be linked to, as far as the caller may search them.
const models = computed(() => {
  const files = schema.value?.models.find(m => m.kind === 'Files')
  return (schema.value?.models ?? []).filter(m => m.kind === 'Records' && !m.source && (files?.linkable ?? []).includes(m.name))
})

watch(open, async o => {
  if (!o) return
  error.value = ''
  groups.value = null
  linkAs.value = ''
  if (schema.value) return
  try {
    schema.value = await api.searchSchema(props.projectId, props.environment)
  } catch (e) {
    error.value = errorText(e, 'What you can search couldn\'t be read.')
  }
})
watch(() => props.environment, () => { schema.value = null })

async function search(request: SearchRequestValue) {
  loading.value = true
  error.value = ''
  try {
    last.value = request
    const answer = await api.search(props.projectId, props.environment, request)
    groups.value = answer.groups
    notice.value = answer.notice ?? ''
    answeredBy.value = searchedBy(answer)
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
const facets = computed(() => groups.value?.[0]?.model === value.value.model ? groups.value[0].facets ?? null : null)
async function more(group: SearchGroupValue) {
  if (!last.value) return
  loading.value = true
  try {
    const next = (await api.search(props.projectId, props.environment, { ...last.value, skip: group.hits.length })).groups[0]
    if (next) groups.value = groups.value?.map(g => g.model === group.model ? { ...g, hits: [...g.hits, ...next.hits] } : g) ?? null
  } catch (e) {
    error.value = errorText(e, 'The search couldn\'t be run.')
  } finally {
    loading.value = false
  }
}

const isLinked = (group: SearchGroupValue, hit: SearchHitValue) =>
  props.linked.some(l => l.model === group.model && l.record === hit.id && (l.property ?? '') === linkAs.value.trim())
async function pick(hit: SearchHitValue, group: SearchGroupValue) {
  if (!hit.id || linking.value || isLinked(group, hit)) return
  linking.value = true
  error.value = ''
  try {
    await api.linkFile(props.projectId, props.environment, props.fileId, group.model, hit.id, linkAs.value.trim() || null)
    emit('linked')
    open.value = false
  } catch (e) {
    error.value = errorText(e, 'The link couldn\'t be made.')
  } finally {
    linking.value = false
  }
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="sm:max-w-3xl">
      <DialogHeader>
        <DialogTitle>Link to record</DialogTitle>
        <DialogDescription>Find the record {{ fileName }} belongs to, then choose it.</DialogDescription>
      </DialogHeader>
      <div class="flex flex-col gap-4">
        <Alert v-if="error" variant="destructive"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
        <Alert v-else-if="notice" variant="warning"><Icon name="alert-triangle" /><AlertTitle>{{ notice }}</AlertTitle></Alert>
        <p v-if="schema && !models.length" class="text-sm text-muted-foreground">There are no records you can search to link files to.</p>
        <template v-else-if="schema">
          <SearchForm v-model="value" :models="models" :loading="loading" :facets="facets" @search="search" @clear="groups = null; answeredBy = ''" />
          <SearchResults :groups="groups" :models="models" :loading="loading" :value="value" selectable placeholder="Search for the record, then choose it."
            @select="pick" @more="more" @facet="(_, field, v) => facet(field, v)">
            <template #actions="{ hit, group }">
              <Badge v-if="isLinked(group, hit)" variant="secondary">Linked</Badge>
            </template>
          </SearchResults>
          <p v-if="groups && answeredBy" class="text-xs text-muted-foreground">{{ answeredBy }}</p>
          <div class="flex items-center gap-2 border-t pt-3">
            <label for="link-as" class="text-sm text-muted-foreground whitespace-nowrap">Linked as</label>
            <Input id="link-as" v-model="linkAs" placeholder="Optional, such as Contract or Signed copy" class="max-w-sm" />
          </div>
        </template>
      </div>
    </DialogContent>
  </Dialog>
</template>
