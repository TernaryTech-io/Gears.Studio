<script setup lang="ts">
// A PDF viewer (Gears UI's PdfViewer, on PDF.js), on the builder's canvas and in the app: its PDF
// from where an image comes from (with the page, File Storage, a URL), filling its place, starting
// on a page and at a zoom, with or without the toolbar and download. setPage and download for
// event handlers; the page shown and the number of pages for others to read.
import { computed, ref, watch } from 'vue'
import { IconFileTypePdf } from '@tabler/icons-vue'
import { PdfViewer } from '@ternarytech-io/gears-ui/viewers'
import type { EnvironmentSlug, JsonValue, PageComponent } from '../../../api'
import { describe, sourceOf, urlOf } from './media'

const props = defineProps<{
  component: PageComponent
  prop: (key: string) => JsonValue | undefined
  projectId: string
  environment: EnvironmentSlug
  preview?: boolean
}>()
export interface PdfState { page: number; pages: number }
const emit = defineEmits<{ load: []; error: []; pageChange: []; state: [state: PdfState] }>()

const source = computed(() => sourceOf(props.prop('src')))
const src = computed(() => urlOf(source.value, props.projectId, props.environment))
const zoom = computed(() => {
  const z = String(props.prop('zoom') ?? 'width')
  return z === 'width' || z === 'page' ? z : Number(z) || 'width'
})
const page = ref(Math.max(1, Number(props.prop('startPage') ?? 1)))
watch(() => props.prop('startPage'), p => { page.value = Math.max(1, Number(p ?? 1)) })
const pages = ref(0)
watch(page, (_, before) => { if (before !== undefined) emit('pageChange') })
watch(() => [page.value, pages.value], () => emit('state', { page: page.value, pages: pages.value }), { immediate: true })
const label = computed(() => String(props.prop('label') || '') || describe(source.value) || 'PDF document')

const viewer = ref<InstanceType<typeof PdfViewer> | null>(null)
defineExpose({
  setPage: (n: number) => viewer.value?.setPage(n),
  download: () => viewer.value?.download()
})
</script>

<template>
  <div class="page-pdf" :class="{ 'pointer-events-none': preview }">
    <PdfViewer v-if="src" ref="viewer" v-model:page="page" :src="src" :zoom="zoom" :toolbar="prop('toolbar') !== false" :download="prop('download') !== false"
      :file-name="source.from === 'url' ? undefined : source.name ?? undefined" height="100%" :label="label"
      @load="info => { pages = info.pages; emit('load') }" @error="emit('error')" />
    <div v-else class="page-pdf-empty">
      <IconFileTypePdf class="size-6" />
      <span>{{ preview ? 'Choose its PDF in Content.' : 'No PDF yet.' }}</span>
    </div>
  </div>
</template>

<style scoped>
/* A narrow viewer drops its zoom choice, then its zoom buttons (Gears UI's PdfViewer does that itself). */
.page-pdf { height: 100%; }
.page-pdf-empty {
  height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: calc(var(--spacing) * 2);
  color: var(--muted-foreground); font-size: var(--text-sm);
  border: 1px dashed var(--border); border-radius: var(--radius); background: var(--muted);
}
</style>
