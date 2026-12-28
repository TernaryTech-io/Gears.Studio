<script setup lang="ts">
// A component in the Outline, with what's in it below. Click to select it (a side or modal panel
// opens on the canvas); double-click to rename it; its menu duplicates or deletes it. A container's
// or panel's data items are listed first inside it.
import { computed, nextTick, ref } from 'vue'
import type { PageComponent } from '../../api'
import { useBuilder } from './builder'
import { Button, Dropdown, Icon } from '@ternarytech-io/gears-ui'

const props = defineProps<{ component: PageComponent; depth: number }>()
const builder = useBuilder()
const type = computed(() => builder.types.get(props.component.type))
const children = computed(() => Object.values(props.component.slots ?? {}).flat())
const hidden = computed(() => builder.shown(props.component, 'hidden') === true)

const editing = ref(false)
const name = ref('')
const input = ref<HTMLInputElement | null>(null)
const problem = computed(() => (name.value === props.component.name ? null : builder.nameProblem(name.value.trim(), props.component.id)))
async function startRename() {
  if (!builder.canEdit.value) return
  name.value = props.component.name
  editing.value = true
  await nextTick()
  input.value?.select()
}
function finishRename(apply: boolean) {
  if (apply && !problem.value && name.value.trim() !== props.component.name) builder.rename(props.component.id, name.value.trim())
  editing.value = false
}
</script>

<template>
  <div>
    <div :class="['outline-row', { active: builder.selected.value === component.id }]" :style="{ paddingLeft: `${0.5 + depth * 0.9}rem` }"
      @click="builder.select(component.id)" @dblclick="startRename">
      <Icon :name="type?.icon ?? 'help'" class="outline-icon size-4" />
      <input v-if="editing" ref="input" v-model="name" :class="['outline-input', { invalid: problem }]" :title="problem ?? undefined"
        @keydown.enter="finishRename(true)" @keydown.esc.stop="finishRename(false)" @blur="finishRename(true)" @click.stop>
      <span v-else class="truncate flex-1 font-mono">{{ component.name }}</span>
      <Icon v-if="hidden && !editing" name="eye-off" class="text-muted-foreground size-4" title="Hidden" />
      <Dropdown v-if="builder.canEdit.value && !editing" align="end" class="outline-menu" :items="[
        [{ label: 'Rename', icon: 'pencil', onSelect: startRename }, { label: 'Duplicate', icon: 'copy', onSelect: () => builder.duplicate(component.id) }],
        [{ label: 'Delete', icon: 'trash', color: 'error', onSelect: () => builder.remove(component.id) }]]" @click.stop>
        <Button variant="ghost" size="icon-xs" :aria-label="`More for ${component.name}`"><Icon name="dots" /></Button>
      </Dropdown>
    </div>
    <OutlineNode v-for="child in children" :key="child.id" :component="child" :depth="depth + 1" />
  </div>
</template>

<style scoped>
.outline-row {
  display: flex; align-items: center; gap: 0.4rem; min-height: 1.875rem; padding-right: 0.25rem; border-radius: var(--radius);
  font-size: 0.8125rem; cursor: pointer;
}
.outline-row:hover { background: var(--muted); }
.outline-row.active { background: var(--accent); color: var(--accent-foreground); font-weight: 500; }
.outline-icon { color: var(--muted-foreground); flex-shrink: 0; }
.outline-row.active .outline-icon { color: inherit; }
.outline-menu { opacity: 0; }
.outline-row:hover .outline-menu, .outline-row.active .outline-menu { opacity: 1; }
.outline-input { flex: 1; min-width: 0; font: inherit; font-family: var(--font-mono); padding: 0 0.25rem; border: 1px solid var(--primary); border-radius: 3px; background: var(--card); color: var(--foreground); }
.outline-input.invalid { border-color: var(--destructive); }
</style>
