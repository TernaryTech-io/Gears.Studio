<script setup lang="ts">
// A theme color in the Theme Designer: a color of your choosing (#rrggbb, Gears UI's ColorPicker), or
// empty for the theme's own. The button goes back to the theme's own.
import { Button, ColorPicker, FormField, Icon, Tooltip, TooltipContent, TooltipTrigger } from '@ternarytech-io/gears-ui'

defineProps<{ label: string; disabled?: boolean }>()
const model = defineModel<string>({ required: true })
</script>

<template>
  <FormField :label="label">
    <div class="flex items-center gap-2">
      <ColorPicker :model-value="model || null" placeholder="The theme's own" :disabled="disabled" class="flex-1"
        @update:model-value="v => model = (v ?? '').toLowerCase()" />
      <Tooltip><TooltipTrigger as-child>
        <Button variant="outline" size="icon" :aria-label="`${label}: use the theme's own`" :disabled="disabled || !model" @click="model = ''"><Icon name="restore" /></Button>
      </TooltipTrigger><TooltipContent>Use the theme's own</TooltipContent></Tooltip>
    </div>
  </FormField>
</template>
