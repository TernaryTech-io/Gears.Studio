<script setup lang="ts">
// A model's search settings (Search-Plan SR2, decision 4), from the Model Builder: whether it's found
// by search at all (every model is, by default), which text fields a search's text matches (every
// one, by default), and the field its results are titled by (the one that names its records, by
// default), and its facets: the fields a search engine counts the values of among the results
// (SR5). Saved to .gears/search.json on its own, without a build, like the API Builder; only
// what differs from the defaults is kept. Who may search it is its Access.
import { computed, ref, watch } from 'vue'
import { Alert, AlertDescription, AlertTitle, Button, Checkbox, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, Icon, SelectMenu, Spinner, Switch } from '@ternarytech-io/gears-ui'
import { api, errorText, type SearchModelSettings, type SearchSettingsState } from '../api'
import SkeletonLines from './SkeletonLines.vue'

const props = defineProps<{ projectId: string; model: string; canEdit: boolean }>()
const open = defineModel<boolean>('open', { default: false })

const state = ref<SearchSettingsState | null>(null)
const searchable = ref(true)
const chooseFields = ref(false)
const fields = ref<string[]>([])
const title = ref<string | undefined>()
const facets = ref<string[]>([])
const loading = ref(false)
const saving = ref(false)
const error = ref('')

const info = computed(() => state.value?.models.find(m => m.name === props.model) ?? null)
const titleItems = computed(() => (info.value?.fields ?? []).map(f => ({ label: f === info.value?.defaultTitle ? `${f} (default)` : f, value: f })))

async function load() {
  loading.value = true
  error.value = ''
  try {
    state.value = await api.searchSettings(props.projectId)
    const own: SearchModelSettings = state.value.settings.models[props.model] ?? {}
    searchable.value = own.searchable !== false
    chooseFields.value = !!own.fields?.length
    fields.value = own.fields?.length ? [...own.fields] : [...(info.value?.textFields ?? [])]
    title.value = own.title ?? info.value?.defaultTitle
    facets.value = [...(own.facets ?? [])]
  } catch (e) {
    error.value = errorText(e, 'The search settings couldn\'t be read.')
  } finally {
    loading.value = false
  }
}
watch(open, o => { if (o) void load() }, { immediate: true })

function toggleField(field: string, on: boolean) {
  fields.value = on ? [...fields.value, field] : fields.value.filter(f => f !== field)
}
function toggleFacet(field: string, on: boolean) {
  facets.value = on ? [...facets.value, field] : facets.value.filter(f => f !== field)
}

async function save() {
  if (!state.value || !info.value) return
  saving.value = true
  error.value = ''
  try {
    const models = { ...state.value.settings.models }
    const own: SearchModelSettings = {
      searchable: searchable.value ? null : false,
      fields: chooseFields.value ? info.value.textFields.filter(f => fields.value.includes(f)) : null,
      facets: facets.value.length ? (info.value.facetable ?? []).filter(f => facets.value.includes(f)) : null,
      title: title.value && title.value !== info.value.defaultTitle ? title.value : null
    }
    models[props.model] = own
    state.value = await api.saveSearchSettings(props.projectId, { models })
    open.value = false
  } catch (e) {
    error.value = errorText(e, 'The search settings couldn\'t be saved.')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="sm:max-w-lg">
      <DialogHeader><DialogTitle>{{ `How ${model} is searched` }}</DialogTitle></DialogHeader>
      <div class="flex flex-col gap-4">
        <Alert v-if="error" variant="destructive"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
        <Alert v-if="!loading && state && !info" variant="info"><Icon name="info-circle" /><AlertTitle>Save the model first.</AlertTitle>
          <AlertDescription>Search settings are given to models that are saved.</AlertDescription></Alert>
        <SkeletonLines v-if="loading" :lines="4" />
        <template v-else-if="info">
          <label class="flex items-center justify-between gap-4">
            <span>
              <span class="block font-medium">Found by search</span>
              <span class="block text-sm text-muted-foreground">Off leaves it out of every search. Who may search it is its Access.</span>
            </span>
            <Switch v-model="searchable" :disabled="!canEdit" aria-label="Found by search" />
          </label>
          <template v-if="searchable">
            <div class="flex flex-col gap-2">
              <div class="font-medium">What a search's text matches</div>
              <p v-if="!info.textFields.length" class="text-sm text-muted-foreground">It has no text fields: it's found by its criteria only.</p>
              <template v-else>
                <label class="flex items-center gap-2"><Checkbox :model-value="!chooseFields" :disabled="!canEdit" @update:model-value="chooseFields = $event !== true" />
                  <span>Every text field</span></label>
                <div v-if="chooseFields" class="flex flex-wrap gap-x-4 gap-y-2 ps-6">
                  <label v-for="f in info.textFields" :key="f" class="flex items-center gap-2">
                    <Checkbox :model-value="fields.includes(f)" :disabled="!canEdit" @update:model-value="toggleField(f, $event === true)" /><span>{{ f }}</span>
                  </label>
                </div>
              </template>
            </div>
            <div class="flex flex-col gap-2">
              <label for="search-title" class="font-medium">Results are titled by</label>
              <SelectMenu id="search-title" v-model="title" :items="titleItems" :disabled="!canEdit" class="max-w-xs" />
            </div>
            <div v-if="info.facetable?.length" class="flex flex-col gap-2">
              <div>
                <div class="font-medium">Facets</div>
                <p class="text-sm text-muted-foreground">With a search engine, results show how many have each value of these, and choosing one narrows the search.</p>
              </div>
              <div class="flex flex-wrap gap-x-4 gap-y-2">
                <label v-for="f in info.facetable" :key="f" class="flex items-center gap-2">
                  <Checkbox :model-value="facets.includes(f)" :disabled="!canEdit" @update:model-value="toggleFacet(f, $event === true)" /><span>{{ f }}</span>
                </label>
              </div>
            </div>
          </template>
        </template>
      </div>
      <DialogFooter>
        <Button variant="ghost" @click="open = false">Cancel</Button>
        <Button v-if="canEdit && info" :disabled="chooseFields && searchable && !fields.length" @click="save"><Spinner v-if="saving" />Save</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
