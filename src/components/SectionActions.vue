<script setup lang="ts">
// A work section's actions, in the footer bar under it (ProjectView's #project-actions), the same on
// every page: where the changes stand (`status`), then the buttons, [ Save | Build | Discard ] last.
// The sections with them are projectSections' `editor` ones; the others have the model's (ModelActions).
// On a narrow screen the status gives way to the buttons.
defineProps<{ status?: string }>()
</script>

<template>
  <Teleport defer to="#project-actions">
    <span v-if="status" class="min-w-0 truncate text-sm text-muted-foreground" :title="status" aria-live="polite">{{ status }}</span>
    <div class="flex shrink-0 items-center gap-2"><slot /></div>
  </Teleport>
</template>
