<script setup lang="ts">
// Pages of a List view, a table or an image grid: shadcn-vue's Pagination, the middle folded to
// ellipses, small, as the tools beside it. v-model:page is the page, from 1.
import {
  Pagination, PaginationContent, PaginationEllipsis, PaginationItem, PaginationNext, PaginationPrevious
} from '@ternarytech-io/gears-ui'

defineProps<{ total: number; itemsPerPage: number }>()
const page = defineModel<number>('page', { required: true })
</script>

<template>
  <Pagination v-slot="{ page: current }" v-model:page="page" :total="total" :items-per-page="itemsPerPage" :sibling-count="1" show-edges class="mx-0 w-auto">
    <PaginationContent v-slot="{ items }">
      <PaginationPrevious size="sm" />
      <template v-for="(item, index) in items" :key="index">
        <PaginationItem v-if="item.type === 'page'" :value="item.value" size="icon-sm" :is-active="item.value === current">{{ item.value }}</PaginationItem>
        <PaginationEllipsis v-else :index="index" />
      </template>
      <PaginationNext size="sm" />
    </PaginationContent>
  </Pagination>
</template>
