<script setup lang="ts">
// A work section's page beside its list (in a SectionLayout): it scrolls across the whole area, in a
// column that starts beside the list, as the Models' does, and is as wide as StudioPage's centered.
// The 1px keeps the cards' outlines, which are drawn outside them, from being cut off.
</script>

<template>
  <div data-slot="section-column" class="min-h-0 flex-auto overflow-y-auto p-px">
    <div class="flex w-full max-w-4xl flex-col gap-4"><slot /></div>
  </div>
</template>
