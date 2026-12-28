<script setup lang="ts">
// A section the back end can't serve yet: what it will do, so the menu can already show it.
import type { ProjectSection } from '../projectSections'
import { Badge, Card, CardContent, Icon } from '@ternarytech-io/gears-ui'

defineProps<{ section: ProjectSection }>()
</script>

<template>
  <Card><CardContent>
    <div class="flex items-start gap-4">
      <span class="flex size-12 shrink-0 items-center justify-center rounded-xl bg-info/10 text-info"><Icon :name="section.icon" class="size-6" /></span>
      <div class="flex flex-col gap-2 min-w-0">
        <div class="flex items-center gap-2">
          <Badge variant="secondary">Coming soon</Badge>
          <span class="text-muted-foreground">This section isn’t available yet. What it’s planned to do:</span>
        </div>
        <ul class="list-none flex flex-col gap-1">
          <li v-for="item in section.planned" :key="item" class="flex items-start gap-2">
            <Icon name="circle-dashed-check" class="text-muted-foreground mt-1 shrink-0 size-4" />
            <span>{{ item }}</span>
          </li>
        </ul>
      </div>
    </div>
  </CardContent></Card>
</template>
