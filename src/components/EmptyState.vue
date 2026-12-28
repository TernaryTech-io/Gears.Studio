<script setup lang="ts">
// Nothing to show yet: Gears UI's Empty with an icon (a Tabler name), a title, a description, and
// what to do about it in the default slot.
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle, Icon } from '@ternarytech-io/gears-ui'

defineProps<{ icon?: string; title: string; description?: string }>()
</script>

<template>
  <Empty>
    <EmptyHeader>
      <EmptyMedia v-if="icon" variant="icon"><Icon :name="icon" /></EmptyMedia>
      <EmptyTitle>{{ title }}</EmptyTitle>
      <EmptyDescription v-if="description || $slots.description"><slot name="description">{{ description }}</slot></EmptyDescription>
    </EmptyHeader>
    <EmptyContent v-if="$slots.default"><slot /></EmptyContent>
  </Empty>
</template>
