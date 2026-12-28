<script setup lang="ts">
// Loading: lines of Gears UI's Skeleton, the last one shorter.
import { Skeleton } from '@ternarytech-io/gears-ui'

withDefaults(defineProps<{ lines?: number }>(), { lines: 3 })
</script>

<template>
  <div class="flex flex-col gap-3" aria-busy="true" aria-label="Loading">
    <Skeleton v-for="n in lines" :key="n" :class="['h-4', n === lines && lines > 1 ? 'w-2/3' : 'w-full']" />
  </div>
</template>
