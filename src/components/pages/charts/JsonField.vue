<script setup lang="ts">
// A JSON object in the inspector (the Json property kind: a custom chart's ECharts options), in a
// code editor. It's saved once it reads as an object; until then it says what's wrong, and the
// chart keeps the last good options.
import { ref, watch } from 'vue'
import type { JsonValue, PropertyDefinition } from '../../../api'
import { Icon, Tooltip, TooltipContent, TooltipTrigger } from '@ternarytech-io/gears-ui'
import { CodeEditor } from '@ternarytech-io/gears-ui/code-editor'

const props = defineProps<{ definition: PropertyDefinition; value: JsonValue | undefined; disabled?: boolean }>()
const emit = defineEmits<{ change: [value: JsonValue] }>()

const pretty = (v: JsonValue | undefined) => JSON.stringify(v ?? {}, null, 2)
const text = ref(pretty(props.value))
const problem = ref('')
// Its value changed elsewhere (undo, another inspector): shown, unless it's what's typed.
watch(() => props.value, v => {
  try {
    if (JSON.stringify(JSON.parse(text.value)) === JSON.stringify(v)) return
  } catch { /* typed text that doesn't read yet */ }
  text.value = pretty(v)
})
let timer: ReturnType<typeof setTimeout> | undefined
watch(text, t => {
  clearTimeout(timer)
  timer = setTimeout(() => {
    try {
      const parsed = JSON.parse(t) as JsonValue
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('The options are an object: { … }.')
      problem.value = ''
      if (JSON.stringify(parsed) !== JSON.stringify(props.value)) emit('change', parsed)
    } catch (e) {
      problem.value = e instanceof Error ? e.message : 'This isn\'t JSON.'
    }
  }, 400)
})
</script>

<template>
  <div class="flex flex-col gap-1">
    <label class="property-label">{{ definition.label }}
      <Tooltip v-if="definition.help"><TooltipTrigger as-child><Icon name="info-circle" class="text-muted-foreground size-4" /></TooltipTrigger><TooltipContent>{{ definition.help }}</TooltipContent></Tooltip>
    </label>
    <div class="json-field">
      <CodeEditor v-model="text" language="json" :read-only="disabled" :line-numbers="false" :label="definition.label" />
    </div>
    <div v-if="problem" class="text-sm text-destructive">{{ problem }}</div>
    <div class="text-sm text-muted-foreground">
      The data is the <code>dataset</code>: a header row, then a row each. Series use it with <code>encode</code>, such as <code>{ "x": 0, "y": 1 }</code>.
    </div>
  </div>
</template>

<style scoped>
.property-label { display: inline-flex; align-items: center; gap: 0.25rem; font-size: 0.8125rem; color: var(--muted-foreground); margin: 0; }
.json-field { height: 16rem; border: 1px solid var(--border); border-radius: var(--radius); overflow: hidden; }
.json-field > * { height: 100%; }
</style>
