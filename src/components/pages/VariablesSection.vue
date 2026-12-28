<script setup lang="ts">
// The page's variables in the inspector (the page selected): values kept while the page is open,
// set by event handlers (Set variable) and read by expressions. Each has a name, a type and a
// starting value; one that handlers set can't be deleted. With `inputs` (the Module Builder), the
// module's inputs instead: variables the page sets on each Module component, each with its
// default and whether it's required.
import { computed, ref } from 'vue'
import type { JsonValue, PageVariable } from '../../api'
import { useBuilder } from './builder'
import { Button, Icon, Input, SelectMenu, Switch, Textarea } from '@ternarytech-io/gears-ui'
import NumberInput from '../NumberInput.vue'

const props = defineProps<{ disabled?: boolean; inputs?: boolean }>()
const builder = useBuilder()
const variables = computed(() => (builder.page.value.variables ?? []).filter(v => !!v.input === !!props.inputs))
const typeItems = computed(() => builder.catalog.variableTypes.map(t => ({ label: { text: 'Text', number: 'Number', boolean: 'Yes/no', list: 'List', object: 'Object' }[t] ?? t, value: t })))
const refused = ref<{ id: string; count: number } | null>(null)

// Names, applied when they're valid.
const names = ref<Record<string, string>>({})
const nameOf = (v: PageVariable) => names.value[v.id] ?? v.name
const problemOf = (v: PageVariable) => (nameOf(v) === v.name ? null : builder.nameProblem(nameOf(v).trim(), v.id))
function applyName(v: PageVariable) {
  if (!problemOf(v) && nameOf(v).trim() !== v.name) builder.renameVariable(v.id, nameOf(v).trim())
  delete names.value[v.id]
}

// Lists and objects are edited as JSON, applied when it reads.
const drafts = ref<Record<string, string>>({})
const jsonOf = (v: PageVariable) => drafts.value[v.id] ?? JSON.stringify(v.default ?? (v.type === 'list' ? [] : {}))
const jsonProblem = (v: PageVariable) => {
  try {
    const parsed = JSON.parse(jsonOf(v)) as JsonValue
    return v.type === 'list' ? (Array.isArray(parsed) ? null : 'A list, as [ … ].') : parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? null : 'An object, as { … }.'
  } catch {
    return 'This isn\'t JSON.'
  }
}
function applyJson(v: PageVariable) {
  if (jsonProblem(v)) return
  builder.setVariable(v.id, { default: JSON.parse(jsonOf(v)) as JsonValue })
  delete drafts.value[v.id]
}
function remove(v: PageVariable) {
  const count = builder.removeVariable(v.id)
  refused.value = count ? { id: v.id, count } : null
}
</script>

<template>
  <div class="flex flex-col gap-2">
    <p v-if="inputs" class="text-sm text-muted-foreground">What a page gives the module, on each Module component. Read by name, as variables are; their defaults until the page sets them.</p>
    <p v-else class="text-sm text-muted-foreground">Values kept while the {{ builder.kind.value === 'module' ? 'module' : 'page' }} is open. Event handlers set them (Set variable); expressions read them.</p>
    <div v-for="v in variables" :key="v.id" class="variable">
      <div class="flex gap-1 items-start">
        <Input :model-value="nameOf(v)" class="font-mono flex-1 h-8" :disabled="props.disabled" aria-label="Variable name"
          @update:model-value="x => (names[v.id] = String(x ?? ''))" @keydown.enter="applyName(v)" @blur="applyName(v)" :aria-invalid="(!!problemOf(v)) || undefined" />
        <SelectMenu :model-value="v.type" :items="typeItems" class="variable-type" :disabled="props.disabled" aria-label="Type"
          @update:model-value="t => t && builder.setVariable(v.id, { type: t })" size="sm" />
        <Button variant="ghost" size="icon-sm" :aria-label="`Delete ${v.name}`" :disabled="props.disabled" @click="remove(v)"><Icon name="trash" /></Button>
      </div>
      <div v-if="problemOf(v)" class="text-sm text-destructive">{{ problemOf(v) }}</div>
      <div v-if="refused?.id === v.id" class="text-sm text-destructive">
        {{ refused.count === 1 ? 'A handler sets' : `${refused.count} handlers set` }} it. Remove {{ refused.count === 1 ? 'it' : 'them' }} first.
      </div>
      <label v-if="inputs" class="flex items-center gap-2"><Switch :model-value="v.required === true" :disabled="props.disabled"
        @update:model-value="x => builder.setVariable(v.id, { required: !!x })" /><span>Required</span></label>
      <label v-if="v.type === 'boolean'" class="flex items-center gap-2"><Switch :model-value="v.default === true" :disabled="props.disabled"
        @update:model-value="x => builder.setVariable(v.id, { default: !!x })" /><span>{{ inputs ? 'On by default' : 'Starts on' }}</span></label>
      <NumberInput v-else-if="v.type === 'number'" :model-value="typeof v.default === 'number' ? v.default : null" :disabled="props.disabled"
        aria-label="Starting value" placeholder="Starting value" @update:model-value="x => builder.setVariable(v.id, { default: x ?? 0 }, `${v.id}.default`)" />
      <template v-else-if="v.type === 'list' || v.type === 'object'">
        <Textarea :model-value="jsonOf(v)" :rows="2" class="min-h-14 font-mono text-sm" :aria-invalid="!!jsonProblem(v) || undefined" :disabled="props.disabled" aria-label="Starting value"
          @update:model-value="x => (drafts[v.id] = String(x ?? ''))" @blur="applyJson(v)" />
        <div v-if="jsonProblem(v)" class="text-sm text-destructive">{{ jsonProblem(v) }}</div>
      </template>
      <Input v-else :model-value="typeof v.default === 'string' ? v.default : ''" placeholder="Starting value (empty)" :disabled="props.disabled"
        aria-label="Starting value" @update:model-value="x => builder.setVariable(v.id, { default: String(x ?? '') }, `${v.id}.default`)" class="h-8" />
    </div>
    <Button variant="outline" size="sm" :disabled="props.disabled" @click="builder.addVariable(inputs)"><Icon name="plus" />{{ inputs ? 'Add an input' : 'Add a variable' }}</Button>
  </div>
</template>

<style scoped>
.variable { display: flex; flex-direction: column; gap: 0.35rem; padding: 0.5rem; border: 1px solid var(--border); border-radius: var(--radius); }
.variable-type { width: 6.5rem; flex: none; }
</style>
