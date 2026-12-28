<script setup lang="ts">
// A button group's buttons (ButtonItems) or a split button's menu (MenuItems), in the inspector:
// each a label and an icon; a button's tooltip, or an item off or in the danger color; lines
// between items. Each has an id, made from its label when added, that click handlers name it by.
import { computed } from 'vue'
import type { JsonValue, PropertyDefinition } from '../../api'
import { Button, Checkbox, Icon, IconPicker, Input } from '@ternarytech-io/gears-ui'

interface Item { id: string; label?: string | null; icon?: string | null; tooltip?: string | null; disabled?: boolean; danger?: boolean; divider?: boolean }

const props = defineProps<{ definition: PropertyDefinition; value: JsonValue | undefined; disabled?: boolean }>()
const emit = defineEmits<{ change: [value: JsonValue] }>()

const menu = computed(() => props.definition.kind === 'MenuItems')
const items = computed<Item[]>(() => (Array.isArray(props.value) ? props.value as unknown as Item[] : []))
const most = computed(() => (menu.value ? 30 : 10))
const set = (next: Item[]) => emit('change', next.map(tidy) as unknown as JsonValue)
// Left out of the file when empty or off.
function tidy(item: Item): Item {
  const out: Item = { id: item.id }
  if (item.divider) return { ...out, divider: true }
  if (item.label) out.label = item.label
  if (item.icon) out.icon = item.icon
  if (item.tooltip) out.tooltip = item.tooltip
  if (item.disabled) out.disabled = true
  if (item.danger) out.danger = true
  return out
}
const change = (index: number, change: Partial<Item>) => set(items.value.map((it, i) => (i === index ? { ...it, ...change } : it)))
function move(index: number, by: number) {
  const next = [...items.value]
  const [it] = next.splice(index, 1)
  next.splice(index + by, 0, it!)
  set(next)
}
/** An id from a label (camelCase), not taken yet. */
function idFor(label: string) {
  const words = label.replace(/[^A-Za-z0-9 ]/g, ' ').trim().split(/\s+/).filter(Boolean)
  const base = (words.map((w, i) => (i ? w[0]!.toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase())).join('') || 'item').slice(0, 30)
  const taken = new Set(items.value.map(i => i.id))
  let id = /^[A-Za-z]/.test(base) ? base : `item${base}`
  for (let n = 2; taken.has(id); n++) id = `${base}${n}`
  return id
}
function add(divider = false) {
  if (divider) return set([...items.value, { id: idFor('line'), divider: true }])
  const label = menu.value ? `Action ${items.value.filter(i => !i.divider).length + 1}` : `Button ${items.value.length + 1}`
  set([...items.value, { id: idFor(label), label }])
}
const event = computed(() => (menu.value ? 'itemClick' : 'click'))
</script>

<template>
  <div class="flex flex-col gap-2">
    <label class="property-label">{{ definition.label }}</label>
    <div v-for="(item, index) in items" :key="item.id" :class="['item-box', { divider: item.divider }]">
      <div class="flex gap-1 items-center">
        <template v-if="item.divider">
          <span class="flex-1 text-sm text-muted-foreground item-line">A line</span>
        </template>
        <Input v-else :model-value="item.label ?? ''" class="flex-1 h-8" :placeholder="menu ? 'Label' : 'Label (or just an icon)'" :disabled="disabled"
          :aria-label="`${menu ? 'Item' : 'Button'} ${index + 1} label`" @update:model-value="v => change(index, { label: String(v ?? '') })" />
        <Button variant="ghost" size="icon-sm" aria-label="Move up" :disabled="disabled || index === 0" @click="move(index, -1)"><Icon name="arrow-up" /></Button>
        <Button variant="ghost" size="icon-sm" :aria-label="`Remove ${item.label || 'it'}`"
          :disabled="disabled || (!menu && items.length <= 1)" @click="set(items.filter((_, i) => i !== index))"><Icon name="trash" /></Button>
      </div>
      <template v-if="!item.divider">
        <IconPicker :model-value="item.icon || null" placeholder="No icon" :disabled="disabled"
          :aria-label="`${item.label || 'Item'} icon`" @update:model-value="(v?: string | null) => change(index, { icon: v || null })" />
        <Input v-if="!menu" :model-value="item.tooltip ?? ''" placeholder="Tooltip" :disabled="disabled" :aria-label="`${item.label || 'Button'} tooltip`"
          @update:model-value="v => change(index, { tooltip: String(v ?? '') })" class="h-8" />
        <div class="flex flex-wrap gap-6">
          <label class="flex items-center gap-2"><Checkbox :model-value="!!item.disabled" :disabled="disabled" @update:model-value="v => change(index, { disabled: !!v })" /><span>Off</span></label>
          <label v-if="menu" class="flex items-center gap-2"><Checkbox :model-value="!!item.danger" :disabled="disabled" @update:model-value="v => change(index, { danger: !!v })" /><span>Danger color</span></label>
        </div>
        <div class="text-sm text-muted-foreground">Handlers of <code>{{ event }}</code> name it <code>{{ item.id }}</code>.</div>
      </template>
    </div>
    <div class="flex gap-2">
      <Button variant="outline" size="sm" :disabled="disabled || items.length >= most"
        @click="add()"><Icon name="plus" />{{ menu ? 'Add an item' : 'Add a button' }}</Button>
      <Button v-if="menu" variant="outline" size="sm" :disabled="disabled || items.length >= most" @click="add(true)"><Icon name="separator" />Add a line</Button>
    </div>
  </div>
</template>

<style scoped>
.property-label { font-size: 0.8125rem; color: var(--muted-foreground); margin: 0; }
.item-box { display: flex; flex-direction: column; gap: 0.35rem; padding: 0.5rem; border: 1px solid var(--border); border-radius: var(--radius); }
.item-box.divider { padding-block: 0.25rem; border-style: dashed; }
</style>
