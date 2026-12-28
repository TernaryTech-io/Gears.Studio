<script setup lang="ts">
// A Link, in the builder (`preview`: it goes nowhere) and in the app: text or a button, with its
// icon before or after. `href` is where it goes (none: nowhere, or not a safe address); a click
// is reported, and the app decides whether the browser follows it (a new tab, a modified click) or
// it runs the click handlers first and then goes.
import { computed } from 'vue'
import { Icon } from '@ternarytech-io/gears-ui'
import { linkLook, type PropReader } from './look'
import PageButton from './PageButton.vue'

const props = defineProps<{ prop: PropReader; href?: string | null; newTab?: boolean; preview?: boolean }>()
const emit = defineEmits<{ click: [event: MouseEvent] }>()
const look = computed(() => linkLook(props.prop))
const href = computed(() => (props.preview || look.value.disabled ? undefined : props.href ?? undefined))
const attrs = computed(() => (href.value && props.newTab ? { target: '_blank', rel: 'noopener noreferrer' } : {}))
function click(event: MouseEvent) {
  if (props.preview || look.value.disabled) {
    event.preventDefault()
    return
  }
  emit('click', event)
}
</script>

<template>
  <div :class="['page-link-view', `align-${look.align}`]">
    <PageButton v-if="look.button" :label="look.text" :icon="look.icon" :icon-end="look.iconEnd" :variant="look.buttonColor.variant" :style="look.buttonColor.style"
      :disabled="look.disabled" :href="href ?? '#'" v-bind="attrs" :tabindex="preview ? -1 : undefined" @click="click" />
    <a v-else :href="href ?? '#'" v-bind="attrs" :class="['page-link-text', `underline-${look.underline}`, { disabled: look.disabled }]"
      :style="look.colorStyle" :aria-disabled="look.disabled || undefined" :tabindex="preview ? -1 : undefined" @click="click">
      <Icon v-if="look.icon && !look.iconEnd" :name="look.icon" class="size-4" />
      <span>{{ look.text }}</span>
      <Icon v-if="look.icon && look.iconEnd" :name="look.icon" class="size-4" />
    </a>
  </div>
</template>
