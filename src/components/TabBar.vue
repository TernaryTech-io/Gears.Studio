<script setup lang="ts">
// A row of tabs (shadcn-vue's Tabs) for a panel whose content changes with the chosen tab: the
// caller shows the content (v-if on v-model), so tabs with no panel of their own still work.
// Studio's tabs are shadcn's default look: a muted track the page's width, the chosen tab raised
// (Account has them). `line` is the underlined look pages had before; each moves to the default as
// it's laid out again.
import { Badge, Icon, Tabs, TabsList, TabsTrigger } from '@ternarytech-io/gears-ui'
import type { TabItem } from '../tabs'

withDefaults(defineProps<{ items: readonly TabItem[]; variant?: 'default' | 'line' }>(), { variant: 'default' })
const model = defineModel<string>()
</script>

<template>
  <Tabs :model-value="model ?? items[0]?.value" @update:model-value="v => model = String(v)">
    <!-- Scrolls sideways when the tabs don't fit, without a scrollbar: the edge fades instead. The
         line's underline is drawn just below the list, so the scroller reaches past it (pb-1) and
         gives the room back (-mb-1); clipping only sideways would still clip it, and auto on one
         axis makes the other scroll. -->
    <div :class="['no-scrollbar scroll-fade-x max-w-full overflow-x-auto overflow-y-hidden', variant === 'line' && '-mb-1 pb-1']">
      <!-- The default track fills the width, its tabs sharing it, and grows past it when they don't fit. -->
      <TabsList :variant="variant" :class="variant === 'line' ? 'justify-start' : 'w-max min-w-full'">
        <TabsTrigger v-for="item in items" :key="item.value" :value="item.value" :disabled="item.disabled" :class="variant === 'line' && 'flex-none'">
          <Icon v-if="item.icon" :name="item.icon" :size="16" />{{ item.label }}
          <Badge v-if="item.badge != null" variant="secondary" class="h-4 px-1.5 text-[0.7rem]">{{ item.badge }}</Badge>
        </TabsTrigger>
      </TabsList>
    </div>
  </Tabs>
</template>
