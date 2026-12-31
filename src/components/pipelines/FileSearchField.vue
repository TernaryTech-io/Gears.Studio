<script setup lang="ts">
// The File search node's search: the File Explorer's search form, kept with the node rather than
// run, with each value typed, picked, or {{ }} on the incoming item. What can be searched is
// Development's, from the server's search schema. A value left blank is said here, as the step
// fails on one: left out, it would find files it was meant to keep out.
import { computed, ref, watch } from 'vue'
import { Alert, AlertTitle, Icon, SearchForm, Spinner, searchCriterionReady, type SearchCriterion, type SearchFormField, type SearchFormValue, type SearchOperator } from '@ternarytech-io/gears-ui'
import { api, errorText, type SearchSchema } from '../../api'
import { ExpressionError, hasExpression, read as readExpression } from '../pages/expressions'
import FlowExpressionInput from './FlowExpressionInput.vue'

type Saved = Record<string, unknown>
const props = withDefaults(defineProps<{ modelValue?: Saved; label: string; projectId?: string; sample?: Record<string, unknown> | null; readOnly?: boolean }>(),
  { modelValue: undefined, projectId: undefined, sample: null, readOnly: false })
const emit = defineEmits<{ 'update:modelValue': [value: Saved | undefined] }>()

const schema = ref<SearchSchema | null>(null)
const failed = ref('')
watch(() => props.projectId, async id => {
  if (!id) return
  failed.value = ''
  try { schema.value = await api.searchSchema(id, 'development') } catch (e) { failed.value = errorText(e, "What can be searched couldn't be read.") }
}, { immediate: true })
const files = computed(() => schema.value?.models.find(m => m.kind === 'Files'))

// ---- The setting as the form's value, and back ----
const pascal = (text: unknown) => String(text ?? 'Equals').replace(/^./, c => c.toUpperCase()) as SearchOperator
const listOf = (value: unknown) => (Array.isArray(value) ? value : []) as Saved[]
const criterionOf = (c: Saved): SearchCriterion => ({
  field: String(c.field ?? ''), operator: pascal(c.operator), value: c.value == null ? '' : String(c.value), values: listOf(c.values).map(String), property: String(c.property ?? '')
})
function formOf(saved: Saved | undefined): SearchFormValue {
  const sort = saved?.sort as { field?: string; descending?: boolean } | undefined
  return {
    model: 'Files', text: String(saved?.text ?? ''), criteria: listOf(saved?.criteria).map(criterionOf),
    linked: listOf(saved?.linked).map(l => ({ model: String(l.model ?? ''), criteria: listOf(l.criteria).map(criterionOf) })),
    sort: sort?.field ? { field: sort.field, descending: !!sort.descending } : null
  }
}
/** A criterion with only what its comparison takes. */
const savedCriterion = (c: SearchCriterion): Saved => ({
  field: c.field, operator: c.operator, ...(c.property ? { property: c.property } : {}),
  ...(['IsEmpty', 'IsNotEmpty'].includes(c.operator) ? {} : ['Between', 'In', 'NotIn'].includes(c.operator) ? { values: [...(c.values ?? [])] } : { value: c.value ?? '' })
})
function savedOf(form: SearchFormValue): Saved | undefined {
  const saved: Saved = {
    ...(form.text ? { text: form.text } : {}),
    ...(form.criteria.length ? { criteria: form.criteria.map(savedCriterion) } : {}),
    ...(form.linked.length ? { linked: form.linked.map(l => ({ model: l.model, ...(l.criteria.length ? { criteria: l.criteria.map(savedCriterion) } : {}) })) } : {}),
    ...(form.sort ? { sort: { ...form.sort } } : {})
  }
  return Object.keys(saved).length ? saved : undefined
}
const textOf = (form: SearchFormValue) => JSON.stringify(savedOf(form) ?? null)
const form = ref(formOf(props.modelValue))
let last = textOf(form.value)
// The form is edited in place; an undo, or another's change, replaces it.
watch(form, value => {
  const text = textOf(value)
  if (text === last) return
  last = text
  emit('update:modelValue', savedOf(value))
}, { deep: true })
watch(() => props.modelValue, saved => {
  const next = formOf(saved)
  const text = textOf(next)
  if (text === last) return
  last = text
  form.value = next
}, { deep: true })

// ---- What would make the step fail ----
function unread(text: string | undefined): string | undefined {
  if (!text || !hasExpression(text)) return undefined
  try { readExpression(text); return undefined } catch (e) { return e instanceof ExpressionError ? e.message : undefined }
}
function criterionProblem(c: SearchCriterion, fields: SearchFormField[], owner = ''): string | undefined {
  const field = fields.find(f => f.name === c.field)
  const name = `${owner}${field?.label ?? (c.field || 'A criterion')}`
  if (field?.special === 'metadata' && !c.property?.trim()) return `${name} needs a property.`
  if (!searchCriterionReady(c, field)) return `${name} needs a value: the step fails without one.`
  const wrong = [c.value, ...(c.values ?? [])].map(unread).find(Boolean)
  return wrong ? `${name}'s value doesn't read: ${wrong}` : undefined
}
const problems = computed(() => {
  if (!files.value) return []
  const text = unread(form.value.text)
  return [
    text ? `Any text doesn't read: ${text}` : undefined,
    ...form.value.criteria.map(c => criterionProblem(c, files.value!.fields)),
    ...form.value.linked.flatMap(l => {
      const model = schema.value!.models.find(m => m.name === l.model)
      return l.criteria.map(c => criterionProblem(c, model?.fields ?? [], `${model?.label ?? l.model}'s `))
    })
  ].filter((p): p is string => !!p)
})
</script>

<template>
  <fieldset class="flex min-w-0 flex-col gap-2" :disabled="readOnly" data-testid="file-search">
    <legend class="mb-1 text-sm font-medium">{{ label }}</legend>
    <p class="text-sm text-muted-foreground">Files that meet all of this, as the File Explorer's search finds them. Press fx to work a value out on the incoming item. A blank value fails the step.</p>
    <Alert v-if="failed" variant="destructive"><Icon name="alert-triangle" /><AlertTitle>{{ failed }}</AlertTitle></Alert>
    <Alert v-else-if="schema && !files" variant="warning"><Icon name="alert-triangle" /><AlertTitle>The project has a model named Files, so its files can't be searched.</AlertTitle></Alert>
    <Spinner v-else-if="!schema" />
    <SearchForm v-else v-model="form" :models="schema.models" :searchable="['Files']" embedded expressions>
      <template #expression="{ value, update, label: name }">
        <FlowExpressionInput :rows="1" :sample="sample" :model-value="value" :placeholder="name === 'Any text' ? 'Any text' : '{{ }}'" :disabled="readOnly" :aria-label="name"
          @update:model-value="update" />
      </template>
    </SearchForm>
    <ul v-if="problems.length" class="text-sm text-destructive" data-testid="file-search-problems"><li v-for="p in problems" :key="p">{{ p }}</li></ul>
  </fieldset>
</template>
