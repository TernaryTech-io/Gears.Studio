<script setup lang="ts">
// A table cell's content, as its column's format shows it (cellFormat.ts): text, a tick, a tag, a
// link, or files. `chosen` marks the row selected by clicking, which the table shades.
import { IconCheck, IconFile } from '@tabler/icons-vue'
import { viewLinks } from '../../fileViewer'
import type { CellView } from './cellFormat'
import { softColor } from './look'

// `fileHref`: where a File property's file is read from (none in the builder). A file opens in
// the viewer, beside the cell's others.
const props = defineProps<{ view: CellView; chosen?: boolean; fileHref?: (id: string) => string }>()
function openFile(id: string) {
  const files = props.view.kind === 'files' ? props.view.files ?? [] : [{ id: props.view.fileId!, name: props.view.text }]
  viewLinks(files.map(f => ({ ...f, href: props.fileHref!(f.id) })), id)
}
</script>

<template>
  <span v-if="chosen" class="page-table-chosen" />
  <IconCheck v-if="view.kind === 'tick'" class="size-4 text-(color:--page-primary-text)" :aria-label="view.text" />
  <span v-else-if="view.kind === 'tag'" class="inline-flex h-5 items-center rounded-full px-2 text-xs font-medium" :style="softColor(view.color)">{{ view.text }}</span>
  <a v-else-if="view.kind === 'link'" :href="view.href" :target="view.href?.startsWith('mailto:') ? undefined : '_blank'" rel="noopener"
    class="text-(color:--page-primary-text) underline-offset-4 hover:underline" @click.stop>{{ view.text }}</a>
  <a v-else-if="view.kind === 'file' && fileHref && view.fileId" :href="fileHref(view.fileId)" class="inline-flex items-center gap-1 text-(color:--page-primary-text) underline-offset-4 hover:underline"
    @click.stop.prevent="openFile(view.fileId)"><IconFile class="size-4" />{{ view.text }}</a>
  <span v-else-if="view.kind === 'file'" class="inline-flex items-center gap-1"><IconFile class="size-4" />{{ view.text }}</span>
  <span v-else-if="view.kind === 'files'" class="page-table-files" :title="view.text">
    <span v-for="(file, i) in view.files" :key="file.id"><template v-if="i > 0">, </template>
      <a v-if="fileHref" :href="fileHref(file.id)" class="inline-flex items-center gap-1 text-(color:--page-primary-text) underline-offset-4 hover:underline"
        @click.stop.prevent="openFile(file.id)"><IconFile class="size-4" />{{ file.name }}</a>
      <span v-else class="inline-flex items-center gap-1"><IconFile class="size-4" />{{ file.name }}</span></span>
  </span>
  <template v-else>{{ view.text }}</template>
</template>
