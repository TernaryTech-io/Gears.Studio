<script setup lang="ts">
// The Page Builder's Modules tab: the project's modules, each with its description, size and
// inputs, to place on the page (into the selected container, or at the bottom of the canvas). In
// the Module Builder it says modules don't go inside modules yet.
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useBuilder } from './builder'
import { inputsOf } from './modules'
import { Badge, Button, Icon, InputGroup, InputGroupAddon, InputGroupInput } from '@ternarytech-io/gears-ui'
import EmptyState from '../EmptyState.vue'

const props = defineProps<{ projectId: string }>()
const builder = useBuilder()
const router = useRouter()
const search = ref('')
const shown = computed(() => builder.modules.value.filter(m => m.name.toLowerCase().includes(search.value.trim().toLowerCase())))
// Gears' forms for each model in a group of their own, after the others.
const groups = computed(() => [
  { label: '', list: shown.value.filter(m => !m.generated) },
  { label: 'Made from models', list: shown.value.filter(m => m.generated) }
].filter(g => g.list.length))
const open = (name: string) => router.push({ path: `/projects/${props.projectId}/modules`, query: { page: name } })
</script>

<template>
  <div v-if="builder.kind.value === 'module'" class="p-6">
    <EmptyState icon="packages" title="Modules go on pages" description="A module can't hold another module yet. Place modules on pages in the Page Builder." />
  </div>
  <div v-else class="flex flex-col gap-2 p-2">
    <InputGroup v-if="builder.modules.value.length > 4" class="h-8">
      <InputGroupAddon><Icon name="search" /></InputGroupAddon>
      <InputGroupInput v-model="search" placeholder="Search modules" aria-label="Search modules" />
    </InputGroup>
    <EmptyState v-if="!builder.modules.value.length" icon="packages" title="No modules yet"
      description="Make one in the Module Builder, or with Save as module on a container's menu (…)." />
    <template v-for="g in groups" :key="g.label">
    <h4 v-if="g.label" class="modules-group">{{ g.label }}</h4>
    <div v-for="m in g.list" :key="m.name" class="module-tile">
      <div class="flex items-center gap-2">
        <Icon :name="m.generated ? 'forms' : 'packages'" class="text-muted-foreground size-4" />
        <span class="font-medium truncate flex-1">{{ m.name }}</span>
        <Badge variant="destructive" v-if="m.generated?.gone">{{ `${m.generated.model} is gone` }}</Badge>
        <Badge variant="secondary" v-else-if="m.generated?.edited">Edited</Badge>
        <Button variant="ghost" size="icon-sm" :aria-label="`Edit ${m.name} in the Module Builder`" @click="open(m.name)"><Icon name="pencil" /></Button>
        <Button variant="outline" size="sm" :disabled="!builder.canEdit.value" @click="builder.addModule(m)"><Icon name="plus" />Add</Button>
      </div>
      <div v-if="m.description" class="text-sm text-muted-foreground">{{ m.description }}</div>
      <div class="text-sm text-muted-foreground">
        {{ m.width }} × {{ m.height }}{{ inputsOf(m).length ? ` · inputs: ${inputsOf(m).map(i => i.name + (i.required ? '*' : '')).join(', ')}` : '' }}
      </div>
    </div>
    </template>
  </div>
</template>

<style scoped>
.modules-group { font-size: 0.75rem; font-weight: 600; color: var(--muted-foreground); margin: 0.5rem 0 0; }
.module-tile { display: flex; flex-direction: column; gap: 0.25rem; padding: 0.5rem; border: 1px solid var(--border); border-radius: var(--radius); }
</style>
