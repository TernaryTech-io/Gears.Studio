<script setup lang="ts">
// A Studio page: its title and body, and its `actions`, which go in the frame's top bar (App.vue's
// #studio-page-actions). `fill` pages take the whole height and scroll inside instead; `flush`
// pages (project work sections) also drop the title and padding, since they bring their own panel.
// A page can have a `footer`: a bar at the foot of the window, as tall as the top bar, which stays in
// view while the page scrolls (its height is --page-footer, for what else sits at the foot).
//
// Pages use the frame's whole width, lined up with the top bar's breadcrumbs.
//
// `centered` is the layout pages are moving to (Account first): the title and body in a column of
// at most 56rem in the middle, with room on the left for a secondary menu (the `nav` slot) and on
// the right for a side panel (`aside`), each kept in view as the page scrolls. Where the page is too
// narrow for the three side by side, the menu goes above the body and the panel below it. With an
// `icon`, its title looks like a project's dashboard's (ProjectDashboard).
import { computed, useSlots } from 'vue'
import { Icon, Page, Separator } from '@ternarytech-io/gears-ui'

defineProps<{ title?: string; description?: string; fill?: boolean; flush?: boolean; centered?: boolean; icon?: string }>()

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
              <div v-if="icon" class="flex items-center gap-4">
                <span class="flex size-12 shrink-0 items-center justify-center rounded-xl bg-info/10 text-info"><Icon :name="icon" class="size-6" /></span>
                <div class="min-w-0">
                  <h1 class="text-[1.75rem] leading-[1.2]">{{ title }}</h1>
                  <p v-if="description" class="text-muted-foreground">{{ description }}</p>
                </div>
              </div>
              <template v-else>
                <h1 class="font-heading text-2xl font-semibold tracking-tight">{{ title }}</h1>
                <p v-if="description" class="mt-1 text-muted-foreground">{{ description }}</p>
              </template>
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
    <div v-if="!flush" :class="['flex flex-col gap-4', { 'min-h-0 flex-1': fill }]">
      <slot />
    </div>
    <div v-else class="flex min-h-0 flex-1 flex-col overflow-auto"><slot /></div>
  </Page>

  <!-- AppShell's top bar, at the foot: as tall, folded sidebar or not. -->
  <footer v-if="$slots.footer" data-slot="page-footer"
    class="sticky bottom-0 z-10 mt-auto flex h-16 shrink-0 items-center justify-end gap-2 bg-background/80 px-4 backdrop-blur transition-[height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-12 print:hidden">
    <slot name="footer" />
  </footer>
</template>
