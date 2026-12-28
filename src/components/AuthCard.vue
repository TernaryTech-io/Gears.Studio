<script setup lang="ts">
// The sign-in, setup and password pages' frame: the Gears Studio brand above one centered card.
import { AuthLayout } from '@ternarytech-io/gears-ui'

defineProps<{ title: string; subtitle?: string; wide?: boolean }>()
</script>

<template>
  <AuthLayout brand="Gears Studio" logo="/gears-logo.png" :title="title" :subtitle="subtitle" :wide="wide">
    <template v-if="$slots.above" #above>
      <slot name="above" />
    </template>
    <slot />
  </AuthLayout>
</template>
