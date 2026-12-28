<script setup lang="ts">
// The Outline: the page, the components on its canvas (and what's in them), and its frames, as a
// tree. It's how hidden side and modal panels are found: selecting one opens it on the canvas.
// The page's data items are listed first, child items under their parent, with how many
// components read each.
import { computed } from 'vue'
import { kindOf } from '../../api'
import { useBuilder } from './builder'
import { itemTree, kindIcons, kindLabels } from './pageData'
import OutlineNode from './OutlineNode.vue'
import { Icon } from '@ternarytech-io/gears-ui'

const builder = useBuilder()
const items = computed(() => itemTree(builder.page.value.data ?? []))
/** Who reads a data item, for its tooltip. */
function readers(id: string) {
  const users = [...new Set(builder.usersOf(id).map(u => u.component.name))]
  return users.length ? `Read by ${users.join(', ')}` : 'No component reads it yet'
}
</script>

<template>
  <div class="outline">
    <div :class="['outline-root', { active: builder.selected.value === null }]" @click="builder.select(null)">
      <Icon name="file" class="text-muted-foreground size-4" />
      <span class="truncate font-medium">{{ builder.page.value.name || 'New page' }}</span>
    </div>

    <h4 class="outline-heading">Data</h4>
    <div v-for="{ item, depth } in items" :key="item.id" class="outline-item" :style="depth ? { paddingLeft: `${0.5 + depth * 0.9}rem` } : undefined"
      :title="`${kindLabels[kindOf(item)]} item. ${readers(item.id)}`" @click="builder.select(null)">
      <Icon :name="kindIcons[kindOf(item)]" class="text-muted-foreground size-4" />
      <span class="truncate font-mono">{{ item.name }}</span>
      <span class="ms-auto text-sm text-muted-foreground">{{ builder.usersOf(item.id).length }}</span>
    </div>
    <p v-if="!builder.page.value.data?.length" class="outline-empty">No data items yet. Add them in the page's Data.</p>

    <h4 class="outline-heading">Canvas</h4>
    <OutlineNode v-for="component in builder.page.value.components ?? []" :key="component.id" :component="component" :depth="0" />
    <p v-if="!builder.page.value.components?.length" class="outline-empty">Nothing on the canvas yet.</p>

    <h4 class="outline-heading">Frames</h4>
    <OutlineNode v-for="frame in builder.page.value.frames ?? []" :key="frame.id" :component="frame" :depth="0" />
    <p v-if="!builder.page.value.frames?.length" class="outline-empty">No side, modal or split panels yet. Add them from Components.</p>
  </div>
</template>

<style scoped>
.outline { padding: 0.75rem 0.5rem; }
.outline-root { display: flex; align-items: center; gap: 0.4rem; min-height: 1.875rem; padding: 0 0.5rem; border-radius: var(--radius); font-size: 0.8125rem; cursor: pointer; }
.outline-root:hover { background: var(--muted); }
.outline-root.active { background: var(--accent); color: var(--accent-foreground); font-weight: 500; }
.outline-item { display: flex; align-items: center; gap: 0.4rem; min-height: 1.75rem; padding: 0 0.5rem; border-radius: var(--radius); font-size: 0.8125rem; cursor: pointer; }
.outline-item:hover { background: var(--muted); }
.outline-heading { margin: 0.875rem 0.5rem 0.25rem; font-size: 0.6875rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted-foreground); }
.outline-empty { margin: 0 0.5rem; font-size: 0.8125rem; color: var(--muted-foreground); }
</style>
