<script setup lang="ts">
// The Presentation components that show something, on the builder's canvas and in the app: an
// Image (its fit, position, corners and caption), a Circular image (initials or an icon when
// there's none), an Icon (any Tabler icon, sized and colored) and a Divider (TSeparator: a label
// at the start, center or end; color, style, thickness; across or upright). An image's click
// shows it larger (TLightbox), runs its click handlers, or does nothing. A missing image shows
// a placeholder that says what's missing. On the canvas (`preview`) they take no clicks.
import { computed, ref, watch } from 'vue'
import { IconPhotoOff, IconUser } from '@tabler/icons-vue'
import { Icon, Lightbox } from '@ternarytech-io/gears-ui'
import type { EnvironmentSlug, JsonValue, PageComponent } from '../../../api'
import { cssColor, softColor } from '../look'
import { describe, sourceOf, urlOf } from './media'

const props = defineProps<{
  component: PageComponent
  prop: (key: string) => JsonValue | undefined
  projectId: string
  environment: EnvironmentSlug
  preview?: boolean
}>()
const emit = defineEmits<{ click: []; load: []; error: [] }>()

const type = computed(() => props.component.type)
const text = (key: string) => String(props.prop(key) ?? '')

// ---- Images ----
const source = computed(() => sourceOf(props.prop('src')))
/** A URL from an expression ({{ item.url }}): worked out in the app; on the canvas it's a placeholder. */
const fromExpression = computed(() => source.value.from === 'url' && (source.value.url ?? '').includes('{{'))
const src = computed(() => (fromExpression.value ? null : urlOf(source.value, props.projectId, props.environment)))
const failed = ref(false)
watch(src, () => { failed.value = false })
const decorative = computed(() => props.prop('decorative') === true)
const alt = computed(() => (decorative.value ? '' : text('alt')))
const action = computed(() => (props.preview ? 'none' : text('clickAction') || 'none'))
const lightbox = ref<number | null>(null)
function clicked() {
  if (action.value === 'lightbox' && src.value && !failed.value) lightbox.value = 0
  else if (action.value === 'event') emit('click')
}
function loaded() {
  failed.value = false
  emit('load')
}
function broke() {
  failed.value = true
  emit('error')
}
const missing = computed(() => {
  if (fromExpression.value) return props.preview ? `From ${source.value.url}, in the app.` : ''
  if (!src.value) return props.preview ? `Choose ${type.value === 'circularImage' ? 'an image' : 'its image'} in Content.` : ''
  if (!failed.value) return ''
  return source.value.from === 'storage' ? `There's no image named ${describe(source.value)} in this environment's File Storage.`
    : source.value.from === 'page' ? `${describe(source.value)} isn't kept with the pages here.` : 'The image couldn\'t be loaded.'
})
const imageStyle = computed(() => ({
  objectFit: (text('fit') || 'cover') as 'cover' | 'contain' | 'fill',
  objectPosition: text('position') || 'center'
}))
const radius = computed(() => ({ none: '0', large: 'calc(var(--radius) * 3)' } as Record<string, string>)[text('radius')] ?? 'var(--radius)')

// ---- Circular image ----
const circleSize = computed(() => (text('size') && text('size') !== 'fill' ? `${Number(text('size'))}px` : null))
const initials = computed(() => text('initials').slice(0, 3).toUpperCase())
const tint = computed(() => {
  const c = text('color') || 'primary'
  return c.startsWith('#') ? { background: `${c}22`, color: c } : softColor(c === 'default' ? 'primary' : c)
})

// ---- Icon ----
const iconLabel = computed(() => text('label'))
const iconStyle = computed(() => ({ color: cssColor(props.prop('color'), 'inherit') }))
const iconAlign = computed(() => ({ start: 'flex-start', end: 'flex-end' } as Record<string, string>)[text('align')] ?? 'center')

// ---- Divider ----
// Its line: the color (the border's by default), style (solid, dashed, dotted) and thickness; a
// label on a horizontal one, at its start, center or end.
const dividerStyle = computed(() => {
  const c = text('color')
  return {
    '--divider-color': !c || c === 'default' ? 'var(--border)' : cssColor(c, 'var(--border)'),
    '--divider-style': ['dashed', 'dotted'].includes(text('lineStyle')) ? text('lineStyle') : 'solid',
    '--divider-width': `${Math.max(1, Number(props.prop('thickness') ?? 1) || 1)}px`
  }
})
const dividerLabel = computed(() => (text('orientation') === 'vertical' ? '' : text('label')))
</script>

<template>
  <!-- Image -->
  <figure v-if="type === 'image'" class="page-image" :class="{ clickable: action !== 'none' }">
    <div class="page-image-frame" :style="{ borderRadius: radius }">
      <img v-if="src && !failed" :src="src" :alt="alt" :style="imageStyle" :role="action !== 'none' ? 'button' : undefined"
        :tabindex="action !== 'none' ? 0 : undefined" @load="loaded" @error="broke" @click="clicked" @keydown.enter="clicked">
      <div v-else class="page-media-missing" role="img" :aria-label="missing || alt || 'Image'">
        <IconPhotoOff class="size-6" />
        <span v-if="missing">{{ missing }}</span>
      </div>
    </div>
    <figcaption v-if="text('caption')">{{ text('caption') }}</figcaption>
  </figure>

  <!-- Circular image -->
  <div v-else-if="type === 'circularImage'" class="page-circle-place">
    <div :class="['page-circle', { bordered: prop('border') === true, clickable: action !== 'none' }]"
      :style="[circleSize ? { width: circleSize, height: circleSize } : {}, !src || failed ? tint : {}]"
      :role="action !== 'none' ? 'button' : undefined" :tabindex="action !== 'none' ? 0 : undefined" @click="clicked" @keydown.enter="clicked">
      <img v-if="src && !failed" :src="src" :alt="alt" @load="loaded" @error="broke">
      <span v-else-if="initials" class="page-circle-initials" :aria-label="alt || initials" role="img">{{ initials }}</span>
      <IconUser v-else class="page-circle-icon" :aria-label="alt || 'No image'" />
    </div>
  </div>

  <!-- Icon -->
  <div v-else-if="type === 'icon'" class="page-icon" :style="{ justifyContent: iconAlign }">
    <Icon :name="text('icon') || 'star'" :size="Number(prop('size') ?? 24)" :style="iconStyle" :role="iconLabel ? 'img' : undefined" :aria-label="iconLabel || undefined"
      :aria-hidden="iconLabel ? undefined : 'true'" :title="iconLabel || undefined" @click="!preview && emit('click')" />
  </div>

  <!-- Divider -->
  <div v-else-if="type === 'divider'" :class="['page-divider', { upright: text('orientation') === 'vertical' }]">
    <div class="page-divider-rule" role="separator" :aria-orientation="text('orientation') === 'vertical' ? 'vertical' : 'horizontal'"
      :aria-label="text('label') || undefined" :style="dividerStyle">
      <span :class="['page-divider-line', { short: dividerLabel && text('labelPosition') === 'start' }]" />
      <template v-if="dividerLabel">
        <span class="page-divider-label">{{ dividerLabel }}</span>
        <span :class="['page-divider-line', { short: text('labelPosition') === 'end' }]" />
      </template>
    </div>
  </div>

  <Lightbox v-if="src && (type === 'image' || type === 'circularImage')" v-model="lightbox"
    :images="[{ src, alt: alt || undefined, caption: text('caption') || undefined }]" />
</template>

<style scoped>
.page-image { height: 100%; margin: 0; display: flex; flex-direction: column; gap: calc(var(--spacing) * 2); }
.page-image-frame { flex: 1; min-height: 0; overflow: hidden; }
.page-image-frame img { width: 100%; height: 100%; display: block; }
.page-image.clickable img, .page-circle.clickable { cursor: pointer; }
.page-image figcaption { font-size: var(--text-sm); color: var(--muted-foreground); text-align: center; }
.page-media-missing {
  width: 100%; height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: calc(var(--spacing) * 2); padding: calc(var(--spacing) * 2);
  text-align: center; font-size: var(--text-sm); color: var(--muted-foreground); background: var(--muted);
  border: 1px dashed var(--border); border-radius: inherit;
}
.page-circle-place { height: 100%; display: flex; align-items: center; justify-content: center; }
.page-circle { height: 100%; max-width: 100%; aspect-ratio: 1; border-radius: 50%; overflow: hidden; display: grid; place-items: center; flex-shrink: 0; container-type: size; }
.page-circle.bordered { box-shadow: 0 0 0 2px var(--card), 0 0 0 4px var(--border); }
.page-circle img { width: 100%; height: 100%; object-fit: cover; display: block; }
.page-circle-initials { font-weight: 600; font-size: 38cqmin; line-height: 1; }
.page-circle-icon { width: 50cqmin; height: 50cqmin; display: block; }
.page-icon { height: 100%; display: flex; align-items: center; }
.page-divider { height: 100%; display: flex; flex-direction: column; justify-content: center; }
.page-divider.upright { flex-direction: row; justify-content: center; }
.page-divider-rule { display: flex; align-items: center; gap: calc(var(--spacing) * 2); width: 100%; }
.page-divider.upright .page-divider-rule { flex-direction: column; width: auto; height: 100%; }
.page-divider-line { flex: 1 1 0; border-top: var(--divider-width) var(--divider-style) var(--divider-color); }
.page-divider.upright .page-divider-line { border-top: 0; border-left: var(--divider-width) var(--divider-style) var(--divider-color); align-self: stretch; }
.page-divider-line.short { flex: 0 0 1.5rem; }
.page-divider-label { font-size: var(--text-xs); color: var(--muted-foreground); white-space: nowrap; }
</style>
