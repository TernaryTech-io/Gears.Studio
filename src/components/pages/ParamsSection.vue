<script setup lang="ts">
// The values the page's address can carry (?ticket=42), in the inspector (the page selected): a
// name, a type and a default for when the address doesn't carry it. They're read as page.params,
// set by Go to (which is checked against them), and the page reports paramsChange.
import { computed } from 'vue'
import type { PageParam } from '../../api'
import { useBuilder } from './builder'
import { Button, Icon, Input, SelectMenu } from '@ternarytech-io/gears-ui'

const props = defineProps<{ disabled?: boolean }>()
const builder = useBuilder()
const params = computed(() => builder.page.value.params ?? [])
const typeItems = computed(() => builder.catalog.paramTypes.map(t => ({ label: { text: 'Text', number: 'Number', boolean: 'Yes/no', date: 'Date' }[t] ?? t, value: t })))
const namePattern = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/

function set(index: number, change: Partial<PageParam>, coalesce?: string) {
  builder.setParams(params.value.map((p, i) => (i === index ? { ...p, ...change } : p)), coalesce)
}
function add() {
  const taken = new Set(params.value.map(p => p.name.toLowerCase()))
  let n = 1
  while (taken.has(`value${n}`)) n++
  builder.setParams([...params.value, { name: `value${n}`, type: 'text', default: null }])
}
function problem(p: PageParam, index: number) {
  if (!namePattern.test(p.name)) return 'A letter or _, then letters, digits, - or _.'
  if (params.value.some((o, i) => i !== index && o.name.toLowerCase() === p.name.toLowerCase())) return `There's already a value named ${p.name}.`
  const d = p.default ?? ''
  if (!d) return null
  if (p.type === 'number' && !Number.isFinite(Number(d))) return 'The default must be a number.'
  if (p.type === 'boolean' && d !== 'true' && d !== 'false') return 'The default must be true or false.'
  if (p.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(d)) return 'The default must be a date, as YYYY-MM-DD.'
  return null
}
const address = computed(() => (params.value.length ? `?${params.value.map(p => `${p.name}=…`).join('&')}` : ''))
</script>

<template>
  <div class="flex flex-col gap-2">
    <p class="text-sm text-muted-foreground">
      Values the page's address can carry{{ address ? ` (${address})` : '' }}, read as <code>page.params</code> and set by Go to.
    </p>
    <div v-for="(p, i) in params" :key="i" class="param">
      <div class="flex gap-1">
        <Input :model-value="p.name" class="font-mono flex-1 h-8" :disabled="props.disabled"
          aria-label="Address value name" @update:model-value="x => set(i, { name: String(x ?? '') }, `param${i}.name`)" :aria-invalid="(!!problem(p, i) && !namePattern.test(p.name)) || undefined" />
        <SelectMenu :model-value="p.type" :items="typeItems" class="param-type" :disabled="props.disabled" aria-label="Type"
          @update:model-value="t => t && set(i, { type: t, default: null })" size="sm" />
        <Button variant="ghost" size="icon-sm" :aria-label="`Remove ${p.name}`" :disabled="props.disabled"
          @click="builder.setParams(params.filter((_, j) => j !== i))"><Icon name="trash" /></Button>
      </div>
      <Input :model-value="p.default ?? ''" :placeholder="p.type === 'date' ? 'Default (YYYY-MM-DD)' : 'Default (none)'" :disabled="props.disabled"
        aria-label="Default" @update:model-value="x => set(i, { default: String(x ?? '') || null }, `param${i}.default`)" class="h-8" />
      <div v-if="problem(p, i)" class="text-sm text-destructive">{{ problem(p, i) }}</div>
    </div>
    <Button variant="outline" size="sm" :disabled="props.disabled" @click="add"><Icon name="plus" />Add an address value</Button>
  </div>
</template>

<style scoped>
.param { display: flex; flex-direction: column; gap: 0.35rem; padding: 0.5rem; border: 1px solid var(--border); border-radius: var(--radius); }
.param-type { width: 6.5rem; flex: none; }
</style>
