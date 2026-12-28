<script setup lang="ts">
// A tabbed container's tabs, in the builder and the app: across the top, or down the side
// (`vertical`), each with its icon and label, or only one of them (`display`; an icon alone has
// its label as a tooltip). Choosing a tab selects it (the builder edits it; the app shows it).
import { Icon, Tabs, TabsList, TabsTrigger } from '@ternarytech-io/gears-ui'
import type { ContainerStep } from '../../api'

defineProps<{ tabs: (ContainerStep & { icon?: string | null })[]; current: number; vertical: boolean; display: string }>()
const emit = defineEmits<{ select: [index: number] }>()
</script>

<template>
  <!-- Tabs for its keyboard (the arrows move between tabs); the container draws the tab's panel. -->
  <Tabs :model-value="String(current)" :orientation="vertical ? 'vertical' : 'horizontal'" :class="['tab-strip', { vertical }]"
    @update:model-value="v => emit('select', Number(v))">
    <!-- Across the top it scrolls sideways when the tabs don't fit, without a scrollbar (the edge
         fades). The underline is drawn just below the list, so the scroller reaches past it (pb-1)
         and gives the room back (-mb-1). -->
    <div :class="!vertical && 'no-scrollbar scroll-fade-x -mb-1 max-w-full overflow-x-auto overflow-y-hidden pb-1'">
      <TabsList :variant="vertical ? 'default' : 'line'" :class="vertical ? 'w-full items-stretch' : 'justify-start'">
        <TabsTrigger v-for="(tab, index) in tabs" :key="tab.id" :value="String(index)" :class="vertical && 'justify-start'"
          :title="display === 'icon' ? tab.label : undefined" :aria-label="display === 'icon' && tab.icon ? tab.label : undefined" @click.stop>
          <Icon v-if="display !== 'label' && tab.icon" :name="tab.icon" />
          <span v-if="display !== 'icon' || !tab.icon">{{ tab.label }}</span>
        </TabsTrigger>
      </TabsList>
    </div>
  </Tabs>
</template>

<style scoped>
.tab-strip.vertical { padding: calc(var(--spacing) * 2); }
</style>
