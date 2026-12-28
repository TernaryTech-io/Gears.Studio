<script setup lang="ts">
// A Studio page: its title and body, and its `actions`, which go in the frame's top bar (App.vue's
// #studio-page-actions). `fill` pages take the whole height and scroll inside instead; `flush`
// pages (project work sections) also drop the title and padding, since they bring their own panel.
//
// Pages use the frame's whole width, lined up with the top bar's breadcrumbs; `narrow` ones (forms
// such as wizards) cap their body but stay on the left with the rest.
//
// `centered` is the layout pages are moving to (Account first): the title and body in a column of
// at most 56rem in the middle, with room on the left for a secondary menu (the `nav` slot) and on
// the right for a side panel (`aside`), each kept in view as the page scrolls. Where the page is too
// narrow for the three side by side, the menu goes above the body and the panel below it.
import { computed, useSlots } from 'vue'
import { Page, Separator } from '@ternarytech-io/gears-ui'

defineProps<{ title?: string; description?: string; fill?: boolean; flush?: boolean; narrow?: boolean; centered?: boolean }>()

// The columns only when there's a menu or a panel: without them, a column placed second would leave
// an empty first one, and the body would sit right of centre.
const slots = useSlots()
const sides = computed(() => !!(slots.nav || slots.aside))
</script>

<template>
  <Teleport v-if="$slots.actions" defer to="#studio-page-actions">
    <slot name="actions" />
    <Separator orientation="vertical" class="mx-1 data-[orientation=vertical]:h-4 data-[orientation=vertical]:self-center" />
  </Teleport>

  <!-- Centered: three columns once the page is 87rem wide (56rem, two 14rem sides and the gaps). -->
  <Page v-if="centered" wide>
    <div class="@container pt-4">
      <div :class="['grid gap-6', sides && '@min-[87rem]:grid-cols-[minmax(14rem,1fr)_minmax(0,56rem)_minmax(14rem,1fr)]']">
        <nav v-if="$slots.nav" aria-label="On this page"
          class="mx-auto w-full max-w-4xl @min-[87rem]:sticky @min-[87rem]:top-4 @min-[87rem]:col-start-1 @min-[87rem]:row-start-1 @min-[87rem]:mx-0 @min-[87rem]:w-56 @min-[87rem]:self-start @min-[87rem]:justify-self-end">
          <slot name="nav" />
        </nav>
        <div :class="['mx-auto flex w-full max-w-4xl min-w-0 flex-col gap-4', sides && '@min-[87rem]:col-start-2 @min-[87rem]:row-start-1']">
          <div v-if="title || description || $slots.header" class="mb-2">
            <slot name="header">
              <h1 class="font-heading text-2xl font-semibold tracking-tight">{{ title }}</h1>
              <p v-if="description" class="mt-1 text-muted-foreground">{{ description }}</p>
            </slot>
          </div>
          <slot />
        </div>
        <aside v-if="$slots.aside"
          class="mx-auto w-full max-w-4xl @min-[87rem]:sticky @min-[87rem]:top-4 @min-[87rem]:col-start-3 @min-[87rem]:row-start-1 @min-[87rem]:mx-0 @min-[87rem]:max-w-sm @min-[87rem]:self-start @min-[87rem]:justify-self-start">
          <slot name="aside" />
        </aside>
      </div>
    </div>
  </Page>

  <Page v-else :title="title" :description="description" :fill="fill" :flush="flush" wide>
    <template v-if="$slots.header" #header>
      <slot name="header" />
    </template>
    <div v-if="!flush" :class="['flex flex-col gap-4', { 'min-h-0 flex-1': fill, 'max-w-3xl': narrow }]">
      <slot />
    </div>
    <slot v-else />
  </Page>
</template>
