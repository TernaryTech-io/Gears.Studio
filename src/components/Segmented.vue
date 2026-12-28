<script setup lang="ts" generic="V extends string">
// A segmented control: one of a few choices, side by side on a muted track, the chosen one raised
// (as the app's Segmented control draws; shadcn-vue's ToggleGroup underneath, for its keys). One is
// always chosen: choosing the chosen one again keeps it. Items may have an icon; an icon alone
// takes its label as its name.
import { Badge, Icon, ToggleGroup, ToggleGroupItem } from '@ternarytech-io/gears-ui'
import type { TabItem } from '../tabs'

withDefaults(defineProps<{ items: readonly (TabItem & { value: V })[]; size?: 'sm' | 'default'; disabled?: boolean; iconOnly?: boolean }>(), { size: 'sm' })
const model = defineModel<V>()
</script>

<template>
  <ToggleGroup type="single" :size="size" :disabled="disabled" :model-value="model"
    :class="['w-fit gap-0.5 rounded-4xl bg-muted p-[3px]', size === 'sm' ? 'h-8' : 'h-9']"
    @update:model-value="v => { if (typeof v === 'string' && v) model = v as V }">
    <ToggleGroupItem v-for="item in items" :key="item.value" :value="item.value" :disabled="item.disabled"
      class="h-full min-w-0 gap-1.5 px-3 text-foreground/60 hover:bg-transparent hover:text-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm"
      :aria-label="iconOnly && item.icon ? item.label : undefined" :title="iconOnly && item.icon ? item.label : undefined">
      <Icon v-if="item.icon" :name="item.icon" :size="16" />
      <span v-if="!iconOnly || !item.icon">{{ item.label }}</span>
      <Badge v-if="item.badge != null" variant="secondary" class="h-4 px-1.5 text-[0.7rem]">{{ item.badge }}</Badge>
    </ToggleGroupItem>
  </ToggleGroup>
</template>
