<script setup lang="ts">
// A script (or other code) in the Page Builder's inspector: a small Monaco editor, with a button
// that opens the same code in a large one, in a modal, for writing more than a few lines. Both edit
// the same value, so what's typed in one is in the other. `reference` links to the App Builder's
// Documentation (its anchor, such as scripts), opened in a new tab.
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import type { CodeCompletion } from '@ternarytech-io/gears-ui'
import { Button, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, Icon, Tooltip, TooltipContent, TooltipTrigger } from '@ternarytech-io/gears-ui'
import { CodeEditor } from '@ternarytech-io/gears-ui/code-editor'

const props = withDefaults(defineProps<{
  language: string
  label: string
  /** The modal's title; the label otherwise. */
  title?: string
  completions?: CodeCompletion[]
  readOnly?: boolean
  /** The inline editor's height. */
  height?: string
  /** A section of the App Builder's Documentation to link to. */
  reference?: string
}>(), { completions: () => [], height: '10rem' })

const value = defineModel<string>({ default: '' })
const open = ref(false)

const route = useRoute()
const referenceHref = computed(() => props.reference && route.params.id ? `/projects/${route.params.id}/app-docs#${props.reference}` : null)
</script>

<template>
  <div class="code-field">
    <CodeEditor v-model="value" :language="language" :completions="completions" :line-numbers="false" :label="label" :read-only="readOnly"
      :style="{ height }" />
    <Tooltip><TooltipTrigger as-child>
      <Button variant="ghost" size="icon-sm" class="code-field-expand" :aria-label="`Open ${label} in a larger editor`"
        @click="open = true"><Icon name="arrows-maximize" /></Button>
    </TooltipTrigger><TooltipContent>Open in a larger editor</TooltipContent></Tooltip>
    <Dialog v-model:open="open">
      <DialogContent class="flex h-[calc(100svh-4rem)] flex-col sm:max-w-[calc(100vw-4rem)]">
      <DialogHeader><DialogTitle>{{ title ?? label }}</DialogTitle></DialogHeader>
      <div class="code-field-large">
        <CodeEditor v-if="open" v-model="value" :language="language" :completions="completions" :label="label" :read-only="readOnly" class="h-full" />
      </div>
      <DialogFooter class="items-center">
        <a v-if="referenceHref" :href="referenceHref" target="_blank" rel="noopener" class="me-auto text-sm text-(color:--page-primary-text) hover:underline">Reference: what a script can use</a>
        <Button @click="open = false">Done</Button>
      </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>

<style scoped>
.code-field { position: relative; }
/* Over the editor's corner, clear of its scrollbar. */
.code-field-expand { position: absolute; top: 0.25rem; right: 1.25rem; z-index: 2; background: var(--card); }
.code-field-large { height: 70vh; }
</style>
