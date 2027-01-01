<script setup lang="ts">
// What fills each property of the record a Create, Update or Upsert Record node saves (Into Type):
// the model's properties, relations' keys among them, each with text or {{ }} on the input. One
// left empty isn't set. Fill from input writes the ones the input has by name. Values for
// properties the model no longer has stay listed until they're removed, as the node fails on them.
import { computed, ref, watch } from 'vue'
import { api, errorText, type RecordField, type RecordShape } from '../../api'
import { ExpressionError, hasExpression, memberPath, read as readExpression } from '../pages/expressions'
import FlowExpressionInput from './FlowExpressionInput.vue'
import { Alert, AlertDescription, AlertTitle, Badge, Button, Icon, Spinner } from '@ternarytech-io/gears-ui'

interface FieldValue { name: string; value: string | null }

const props = withDefaults(defineProps<{
  projectId?: string
  /** The model the record is saved in. */
  into: string
  /** Whether it sets only what's filled in of a record that's there, so nothing is required. */
  updates?: boolean
  readOnly?: boolean
  /** The node's first input item, for completion, the values' preview and Fill from input. */
  sample?: Record<string, unknown> | null
}>(), { projectId: undefined, updates: false, readOnly: false, sample: null })
const values = defineModel<FieldValue[]>({ default: () => [] })

const shape = ref<RecordShape | null>(null)
const loading = ref(false)
const error = ref('')
/** How many Fill from input filled, once it has. */
const filled = ref<number | null>(null)
watch(() => [props.projectId, props.into] as const, async ([projectId, into]) => {
  shape.value = null
  error.value = ''
  filled.value = null
  if (!projectId || !into) return
  loading.value = true
  try {
    const found = await api.recordShape(projectId, { name: into })
    if (props.into === into) shape.value = found
  } catch (e) {
    if (props.into === into) error.value = errorText(e, `${into}'s properties couldn't be read.`)
  } finally {
    if (props.into === into) loading.value = false
  }
}, { immediate: true })

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
const valueOf = (name: string) => values.value.find(v => same(v.name, name))?.value ?? ''
function set(name: string, text: string) {
  const at = values.value.findIndex(v => same(v.name, name))
  if (!text) values.value = values.value.filter(v => !same(v.name, name))
  else values.value = at < 0 ? [...values.value, { name, value: text }] : values.value.map((v, i) => i === at ? { name, value: text } : v)
}
/** Values for properties the model doesn't have: renamed or removed since, or another model's from before Into Type changed. */
const gone = computed(() => shape.value ? values.value.filter(v => !shape.value!.fields.some(f => same(f.name, v.name))) : [])
const removeGone = () => { const names = gone.value.map(g => g.name); values.value = values.value.filter(v => !names.includes(v.name)) }

const typeOf = (f: RecordField) => f.type === 'Key' ? (f.values ? f.target : `${f.target}'s Id`) : `${f.type}${f.maxLength ? `(${f.maxLength})` : ''}${f.array ? ' list' : ''}`
/** What a dataset's key takes: its values, the first few. */
const choicesOf = (f: RecordField) => f.values?.length ? `One of ${f.values.slice(0, 6).join(', ')}${f.values.length > 6 ? '…' : ''}.` : null
function problem(text: string) {
  if (!hasExpression(text)) return undefined
  try { readExpression(text); return undefined } catch (e) { return e instanceof ExpressionError ? `It doesn't read: ${e.message}` : String(e) }
}

// ---- Fill from input: the empty properties the input has a value for by name, the nearest to the top first ----
const paths = computed(() => {
  const found = new Map<string, string>()
  let level: { value: Record<string, unknown>; path: string }[] = props.sample ? [{ value: props.sample, path: '' }] : []
  for (let depth = 0; depth < 4 && level.length; depth++) {
    const next: typeof level = []
    for (const { value, path } of level)
      for (const [key, v] of Object.entries(value)) {
        const at = memberPath(path, key)
        if (!at) continue
        if (!found.has(key.toLowerCase())) found.set(key.toLowerCase(), at)
        if (v && typeof v === 'object' && !Array.isArray(v)) next.push({ value: v as Record<string, unknown>, path: at })
      }
    level = next
  }
  return found
})
function fill() {
  const added = (shape.value?.fields ?? []).filter(f => !valueOf(f.name) && paths.value.has(f.name.toLowerCase()))
    .map(f => ({ name: f.name, value: `{{ ${paths.value.get(f.name.toLowerCase())} }}` }))
  values.value = [...values.value.filter(v => !added.some(a => same(a.name, v.name))), ...added]
  filled.value = added.length
}
</script>

<template>
  <p v-if="!into" class="text-sm text-muted-foreground">Pick Into Type first: its properties are listed here.</p>
  <p v-else-if="error" class="text-sm text-destructive">{{ error }}</p>
  <div v-else-if="loading" class="flex items-center gap-2 text-sm text-muted-foreground"><Spinner /> Reading {{ into }}'s properties…</div>
  <div v-else-if="shape" class="flex flex-col gap-3" data-testid="record-fields">
    <Alert v-if="shape.fileType" variant="info"><Icon name="info-circle" /><AlertTitle>{{ `${shape.name} is a file type: its record belongs to a file.` }}</AlertTitle>
      <AlertDescription>To give a file this type and its fields, use Set file type.</AlertDescription></Alert>
    <p class="text-sm text-muted-foreground">
      <template v-if="updates">Only the ones filled in change: text, or <code>{{ '{' + '{ }' + '}' }}</code> on the input's values. An expression that gives nothing clears its property.</template>
      <template v-else>What each one is set to: text, or <code>{{ '{' + '{ }' + '}' }}</code> on the input's values. One left empty isn't set.</template>
    </p>
    <div v-if="!readOnly" class="flex flex-wrap items-center gap-2">
      <Button variant="outline" size="sm" :disabled="!sample" :title="sample ? 'Fill the empty properties from the input\'s values of the same name' : 'There\'s no input to fill from yet'" @click="fill">
        <Icon name="wand" />Fill from input</Button>
      <span v-if="filled !== null" class="text-sm text-muted-foreground" role="status">{{ filled ? `Filled ${filled}.` : 'The input has no other values by these names.' }}</span>
    </div>
    <p v-if="!shape.fields.length" class="text-sm text-muted-foreground">{{ shape.name }} has no properties yet.</p>
    <div v-for="f in shape.fields" :key="f.name" class="record-field">
      <div class="flex items-center gap-2 mb-1">
        <span class="text-sm font-medium truncate" :title="f.description ?? undefined">{{ f.name }}</span>
        <span class="text-sm text-muted-foreground whitespace-nowrap">{{ typeOf(f) }}</span>
        <Badge v-if="f.required && !updates" :key="valueOf(f.name) ? 'filled' : 'empty'" :variant="valueOf(f.name) ? 'secondary' : 'warning'" class="ms-auto">Required</Badge>
      </div>
      <FlowExpressionInput :rows="1" :sample="sample" :model-value="valueOf(f.name)" :disabled="readOnly" :aria-label="f.name" :invalid="!!problem(valueOf(f.name))"
        @update:model-value="v => set(f.name, v)" />
      <div v-if="problem(valueOf(f.name))" class="text-sm text-destructive mt-1">{{ problem(valueOf(f.name)) }}</div>
      <div v-else-if="choicesOf(f)" class="text-sm text-muted-foreground mt-1">{{ choicesOf(f) }}</div>
    </div>
    <Alert v-if="gone.length" variant="warning"><Icon name="alert-triangle" /><AlertTitle>{{ `${shape.name} has no ${gone.map(g => g.name).join(', ')}.` }}</AlertTitle>
      <AlertDescription>The step fails until {{ gone.length === 1 ? 'its value is' : 'their values are' }} removed.
        <Button v-if="!readOnly" variant="ghost" size="sm" @click="removeGone">{{ gone.length === 1 ? 'Remove it' : 'Remove them' }}</Button>
      </AlertDescription></Alert>
  </div>
</template>

<style scoped>
.record-field { border-bottom: 1px solid var(--border); padding-bottom: 0.625rem; }
.record-field:last-child { border-bottom: 0; }
</style>
