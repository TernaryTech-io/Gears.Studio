<script setup lang="ts">
// The page's data items in the inspector (the page selected): each with its kind, what it reads (its
// model or query, or its parent's relation) and how many components read it; child items under
// their parent. Add and Edit open the setup modal. An item can't be deleted while a component reads
// it or an item under it.
import { computed, ref } from 'vue'
import { kindOf, type DataItem } from '../../api'
import { useBuilder } from './builder'
import DataItemModal from './DataItemModal.vue'
import { itemTree, kindIcons, kindLabels, usePageData } from './pageData'
import { Button, Icon } from '@ternarytech-io/gears-ui'

const props = defineProps<{ disabled?: boolean }>()
const builder = useBuilder()
const data = usePageData()
const editing = ref<string | null>(null)
const modalOpen = ref(false)
const refused = ref<{ id: string; names: string[] } | null>(null)

/** The items in order, each child under its parent, with how deep it is. */
const rows = computed(() => itemTree(builder.page.value.data ?? []))
function describe(item: DataItem) {
  // A child: the relation it reads through names its model (Client, Task.Project).
  if (item.parent) return `through ${item.relation ?? '?'}`
  if (kindOf(item) === 'query') return data?.schema.value?.queries.find(q => q.id === item.query)?.name ?? (item.query ? 'A saved query' : 'Reads nothing yet')
  if (item.model) return item.source ? `${item.model} · ${item.source}` : item.model
  return 'Reads nothing yet'
}
const users = (item: DataItem) => builder.usersOf(item.id).length

function add() {
  editing.value = null
  modalOpen.value = true
}
function edit(item: DataItem) {
  editing.value = item.id
  modalOpen.value = true
}
function remove(item: DataItem) {
  const under = builder.descendantsOf(item.id)
  if (under.length && !builder.readersUnder(item.id).length
    && !confirm(`Deleting ${item.name} deletes the items read through it too: ${under.map(i => i.name).join(', ')}.`)) return
  const readers = builder.removeItem(item.id)
  refused.value = readers.length ? { id: item.id, names: readers.map(c => c.name) } : null
}
</script>

<template>
  <div class="flex flex-col gap-2">
    <p class="text-sm text-muted-foreground">Data the page's components choose from. Each filters, sorts and pages it its own way.</p>
    <div v-for="{ item, depth } in rows" :key="item.id" class="item" :style="{ marginLeft: `${depth * 0.9}rem` }">
      <div class="item-head">
        <button type="button" class="item-toggle" :aria-label="`Edit ${item.name}`" @click="edit(item)">
          <Icon :name="kindIcons[kindOf(item)]" class="text-muted-foreground size-4" />
          <span class="min-w-0 flex-1 text-left">
            <span class="block font-mono text-sm truncate">{{ item.name }}</span>
            <span class="block text-sm text-muted-foreground truncate">{{ item.input ? 'Data input · ' : '' }}{{ kindLabels[kindOf(item)] }} · {{ describe(item) }} · {{ users(item) === 1 ? '1 component' : `${users(item)} components` }}</span>
          </span>
          <Icon name="pencil" class="text-muted-foreground size-4" />
        </button>
        <Button variant="ghost" size="icon-sm" :aria-label="`Delete ${item.name}`" :disabled="props.disabled" @click="remove(item)"><Icon name="trash" /></Button>
      </div>
      <div v-if="refused && refused.id === item.id" class="text-sm text-destructive px-2 pb-2">
        {{ refused.names.join(', ') }} {{ refused.names.length === 1 ? 'reads' : 'read' }} it{{ builder.descendantsOf(item.id).length ? ' or an item under it' : '' }}.
        Choose other data for {{ refused.names.length === 1 ? 'it' : 'them' }} first.
      </div>
    </div>
    <Button variant="outline" size="sm" :disabled="props.disabled" @click="add"><Icon name="plus" />Add a data item</Button>
    <DataItemModal v-model:open="modalOpen" :item-id="editing" :disabled="props.disabled" />
  </div>
</template>

<style scoped>
.item { border: 1px solid var(--border); border-radius: var(--radius); }
.item-head { display: flex; align-items: center; gap: 0.25rem; padding-right: 0.25rem; }
.item-toggle { display: flex; align-items: center; gap: 0.5rem; flex: 1 1 auto; min-width: 0; padding: 0.4rem 0.5rem; border: 0; background: none; color: inherit; }
</style>
