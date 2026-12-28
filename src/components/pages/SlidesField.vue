<script setup lang="ts">
// A hero's slides, in the inspector (the Slides property kind): each one's label, in order, to add,
// move and remove; and the one shown on the canvas opened, with its background (none, a color, or
// a picture: with the page, from File Storage or a URL, covering the slide or shown whole) and its
// fade (a color at one edge fading to transparent across the slide). Choosing a slide here shows
// it on the canvas, where its components are edited.
import { computed } from 'vue'
import type { HeroSlide, JsonValue, PageComponent, PropertyDefinition } from '../../api'
import { newId, useBuilder } from './builder'
import { maxSlides, savedSlide, slidesOf } from './hero'
import MediaSourceField from './media/MediaSourceField.vue'
import PropertyField from './PropertyField.vue'
import { Button, FormField, Icon, Input, SelectMenu } from '@ternarytech-io/gears-ui'

const props = defineProps<{ definition: PropertyDefinition; value: JsonValue | undefined; component: PageComponent; disabled?: boolean }>()
const emit = defineEmits<{ change: [value: JsonValue] }>()
const builder = useBuilder()

const slides = computed(() => slidesOf(props.value))
const open = computed(() => slides.value.find(s => s.id === builder.editingStep[props.component.id])?.id ?? slides.value[0]?.id ?? null)
const write = (next: HeroSlide[]) => emit('change', next.map(savedSlide) as unknown as JsonValue)
const change = (index: number, patch: Partial<HeroSlide>) => write(slides.value.map((s, i) => (i === index ? { ...s, ...patch } : s)))
function move(index: number, by: number) {
  const next = [...slides.value]
  const [slide] = next.splice(index, 1)
  next.splice(index + by, 0, slide!)
  write(next)
}
function add() {
  const id = newId()
  write([...slides.value, { id, label: `Slide ${slides.value.length + 1}`, background: 'none' }])
  builder.editingStep[props.component.id] = id
}
const show = (slide: HeroSlide) => (builder.editingStep[props.component.id] = slide.id)

// The theme's colors (as a border color's), for a background; for a fade, Default is black.
const themeColors = computed(() => builder.types.get(props.component.type)?.properties.find(p => p.key === 'borderColor')?.options ?? [])
const colorDefinition = computed<PropertyDefinition>(() => ({
  ...props.definition, key: 'color', label: 'Color', kind: 'Color', help: null, showWhen: null, default: 'primary',
  options: themeColors.value.filter(o => o.value !== 'default')
}))
const fadeColorDefinition = computed<PropertyDefinition>(() => ({
  ...props.definition, key: 'fadeColor', label: 'Fade color', kind: 'Color', help: null, showWhen: null, default: 'default',
  options: themeColors.value.map(o => (o.value === 'default' ? { ...o, label: 'Black' } : o))
}))
const pictureDefinition = computed<PropertyDefinition>(() => ({ ...props.definition, key: 'image', label: 'Picture', kind: 'Image', help: null, showWhen: null, default: null }))
const backgrounds = [{ label: 'None', value: 'none' }, { label: 'Color', value: 'color' }, { label: 'Picture', value: 'image' }]
const fits = [{ label: 'Cover the slide', value: 'cover' }, { label: 'Show it whole', value: 'contain' }]
const fades = [
  { label: 'None', value: 'none' }, { label: 'From the bottom', value: 'bottom' }, { label: 'From the top', value: 'top' },
  { label: 'From the left', value: 'left' }, { label: 'From the right', value: 'right' }
]
</script>

<template>
  <div class="flex flex-col gap-1">
    <div v-for="(slide, index) in slides" :key="slide.id" :class="['slide', { open: slide.id === open }]">
      <div class="flex items-center gap-1">
        <button type="button" class="slide-number" :aria-label="`Show ${slide.label} on the canvas`" :aria-pressed="slide.id === open" @click="show(slide)">{{ index + 1 }}</button>
        <Input :model-value="slide.label" :disabled="disabled" :aria-label="`Slide ${index + 1} label`" class="flex-1 h-8"
          @focus="show(slide)" @update:model-value="v => change(index, { label: String(v ?? '') })" />
        <Button variant="ghost" size="icon-sm" aria-label="Move up" :disabled="disabled || index === 0" @click="move(index, -1)"><Icon name="arrow-up" /></Button>
        <Button variant="ghost" size="icon-sm" aria-label="Move down" :disabled="disabled || index === slides.length - 1" @click="move(index, 1)"><Icon name="arrow-down" /></Button>
        <Button variant="ghost" size="icon-sm" aria-label="Remove the slide" :disabled="disabled || slides.length <= 1"
          @click="write(slides.filter((_, i) => i !== index))"><Icon name="trash" /></Button>
      </div>
      <div v-if="slide.id === open" class="slide-settings flex flex-col gap-2">
        <FormField label="Background">
          <SelectMenu :model-value="slide.background" :items="backgrounds" :disabled="disabled" :aria-label="`${slide.label} background`"
            @update:model-value="v => change(index, { background: (v as HeroSlide['background']) ?? 'none', ...(v === 'color' && !slide.color ? { color: 'primary' } : {}) })" size="sm" />
        </FormField>
        <PropertyField v-if="slide.background === 'color'" :definition="colorDefinition" :value="slide.color ?? 'primary'" :disabled="disabled"
          @change="v => change(index, { color: String(v) })" />
        <template v-if="slide.background === 'image'">
          <MediaSourceField :definition="pictureDefinition" :value="(slide.image ?? undefined) as unknown as JsonValue" :disabled="disabled"
            @change="v => change(index, { image: v as unknown as HeroSlide['image'] })" />
          <FormField label="Fit">
            <SelectMenu :model-value="slide.fit ?? 'cover'" :items="fits" :disabled="disabled" :aria-label="`${slide.label} picture fit`"
              @update:model-value="v => change(index, { fit: v === 'contain' ? 'contain' : 'cover' })" size="sm" />
          </FormField>
        </template>
        <FormField label="Fade" description="A color at one edge, fading to transparent across the slide: to set text off a picture.">
          <SelectMenu :model-value="slide.fade ?? 'none'" :items="fades" :disabled="disabled" :aria-label="`${slide.label} fade`"
            @update:model-value="v => change(index, { fade: (v as HeroSlide['fade']) ?? 'none' })" size="sm" />
        </FormField>
        <PropertyField v-if="slide.fade && slide.fade !== 'none'" :definition="fadeColorDefinition" :value="slide.fadeColor ?? 'default'" :disabled="disabled"
          @change="v => change(index, { fadeColor: v === 'default' ? null : String(v) })" />
      </div>
    </div>
    <Button variant="outline" size="sm" :disabled="disabled || slides.length >= maxSlides" @click="add"><Icon name="plus" />Add a slide</Button>
  </div>
</template>

<style scoped>
.slide { border-radius: var(--radius); }
.slide.open { background: var(--muted); padding: calc(var(--spacing) * 1); }
.slide-settings { padding: calc(var(--spacing) * 2) calc(var(--spacing) * 1) calc(var(--spacing) * 1); }
.slide-number {
  flex: 0 0 auto; width: 1.5rem; height: 1.5rem; padding: 0; border: 1px solid var(--border); border-radius: 50%;
  background: none; color: var(--muted-foreground); font-size: 0.75rem; line-height: 1;
}
.slide.open .slide-number { border-color: var(--primary); background: var(--primary); color: var(--primary-foreground); }
</style>
