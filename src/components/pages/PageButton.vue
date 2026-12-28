<script setup lang="ts">
// A button as look.ts works it out (buttonColor's variant and style), with its icon (before the
// label, or after it with `iconEnd`) and label: Button, Link's button look, and containers' footer
// buttons, in the builder and the app. `href` makes it a link.
import { Button, Icon } from '@ternarytech-io/gears-ui'

defineProps<{
  variant: 'default' | 'secondary' | 'outline' | 'ghost'
  label?: string
  icon?: string
  iconEnd?: boolean
  size?: 'sm' | 'default' | 'lg'
  disabled?: boolean
  block?: boolean
  href?: string
}>()
</script>

<template>
  <Button :as="href !== undefined ? 'a' : 'button'" :href="href" :type="href !== undefined ? undefined : 'button'" :variant="variant" :size="size"
    :disabled="href === undefined ? disabled : undefined" :aria-disabled="href !== undefined && disabled ? true : undefined"
    :class="[block && 'w-full', href !== undefined && disabled && 'pointer-events-none opacity-50']">
    <Icon v-if="icon && !iconEnd" :name="icon" />
    <span v-if="label" class="truncate">{{ label }}</span>
    <Icon v-if="icon && iconEnd" :name="icon" />
  </Button>
</template>
