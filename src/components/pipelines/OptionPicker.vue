<script setup lang="ts">
// A picker for a setting whose values come from a connector (its options source: an S3
// credential's buckets, a SharePoint site's libraries, a spreadsheet's sheets). The values are read
// from the outside system with the node's settings so far (its credential), in Development: on the
// server for a connector that ships with Gears or is installed, through Development's running Worker
// for the project's own. They're read again when a setting before this one changes, and searched
// there when there are more than one page. The value it has stays listed when the source doesn't
// give it (or can't be read). It can be typed instead: an address, or in a node a {{ }} value.
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { api, errorText, type EnvironmentSlug } from '../../api'
import { Button, Icon, Input, SelectMenu, Spinner } from '@ternarytech-io/gears-ui'

const props = defineProps<{
  projectId?: string
  /** The environment whose credentials it reads with; Development when unset (a node's settings). */
  environment?: EnvironmentSlug
  /** The options source's key (`s3.buckets`). */
  source: string
  /** The node's settings so far, which the source reads its credential from. */
  settings: Record<string, unknown>
  /** The settings before this one, which its choices can depend on (a spreadsheet, for its sheets). */
  after?: string[]
  modelValue: string
  disabled?: boolean
  label: string
}>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

interface Choice { value: string; label: string; description: string | null }
const items = ref<Choice[]>([])
const loading = ref(false)
const error = ref('')
const search = ref('')
/** There are more than the page read, so a search asks the source. */
const more = ref(false)

let asked = 0
async function load(filter = '') {
  if (!props.projectId) return
  const mine = ++asked
  loading.value = true
  error.value = ''
  try {
    const page = await api.connectorOptions(props.projectId, props.environment ?? 'development', props.source, props.settings, filter || undefined)
    if (mine !== asked) return
    items.value = page.items
    if (!filter) more.value = !!page.cursor
  } catch (e) {
    if (mine !== asked) return
    items.value = []
    error.value = errorText(e, 'The choices couldn\'t be read.')
  } finally {
    if (mine === asked) loading.value = false
  }
}
let timer: ReturnType<typeof setTimeout> | undefined
function soon(filter = '') {
  clearTimeout(timer)
  timer = setTimeout(() => void load(filter), 400)
}
onBeforeUnmount(() => clearTimeout(timer))
// Read again when the credential or environment changes, and shortly after a setting before it does (one may be being typed).
watch(() => JSON.stringify([props.settings?.credential, props.environment, props.source]), () => { clearTimeout(timer); void load() }, { immediate: true })
watch(() => JSON.stringify((props.after ?? []).map(name => props.settings?.[name] ?? null)), () => soon())
watch(search, term => { if (more.value) soon(term.trim()) })

const choices = computed(() => {
  const listed = items.value.map(i => ({ label: i.label, value: i.value, description: i.description ?? undefined }))
  if (props.modelValue && !listed.some(i => i.value === props.modelValue))
    listed.unshift({ label: props.modelValue, value: props.modelValue, description: error.value ? 'Not checked' : search.value ? 'Chosen' : 'Not offered now' })
  return [{ label: loading.value ? 'Reading the choices…' : 'Pick one', value: '' }, ...listed]
})

// ---- Typing it: what's chosen when it's a {{ }} value, which no list has ----
const typing = ref(props.modelValue.includes('{{'))
watch(() => props.modelValue, value => { if (value.includes('{{')) typing.value = true })
</script>

<template>
  <div class="flex flex-col gap-1">
    <div class="flex gap-1">
      <Input v-if="typing" class="grow" :model-value="modelValue" :disabled="disabled" :aria-label="label" placeholder="Type its value"
        @update:model-value="v => emit('update:modelValue', String(v ?? ''))" />
      <SelectMenu v-else v-model:search="search" class="grow" searchable :loading="loading" :model-value="modelValue" :items="choices" :disabled="disabled" :aria-label="label"
        @update:model-value="v => emit('update:modelValue', (v as string) ?? '')" />
      <Button v-if="!typing" variant="ghost" size="icon-sm" :disabled="disabled"
        :aria-label="`Read ${label}'s choices again`" title="Read the choices again" @click="load()"><Spinner v-if="loading" /><Icon v-else name="refresh" /></Button>
      <Button variant="ghost" size="icon-sm" :disabled="disabled" :aria-label="typing ? `Pick ${label} from a list` : `Type ${label}`"
        :title="typing ? 'Pick from a list' : 'Type it instead'" @click="typing = !typing"><Icon :name="typing ? 'list' : 'pencil'" /></Button>
    </div>
    <div v-if="error && !typing" class="text-sm text-destructive">{{ error }}</div>
  </div>
</template>
