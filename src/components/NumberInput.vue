<script setup lang="ts">
// A number typed in or stepped with − and +: Gears UI's Number Field parts, its id and invalid state
// from the FormField around it (useField). v-model is the number, or null when it's empty.
import {
  NumberField, NumberFieldContent, NumberFieldDecrement, NumberFieldIncrement, NumberFieldInput, useField
} from '@ternarytech-io/gears-ui'

const props = withDefaults(defineProps<{
  min?: number; max?: number; step?: number; placeholder?: string; disabled?: boolean; readonly?: boolean; invalid?: boolean; id?: string
}>(), { step: 1 })
const model = defineModel<number | null | undefined>()
const field = useField(props)
</script>

<template>
  <NumberField :model-value="model ?? undefined" :min="min" :max="max" :step="step" :disabled="disabled" :readonly="readonly"
    :format-options="{ useGrouping: false, maximumFractionDigits: 20 }" @update:model-value="v => model = Number.isNaN(v) ? null : v">
    <NumberFieldContent>
      <NumberFieldDecrement />
      <NumberFieldInput v-bind="field.attrs.value" :placeholder="placeholder" />
      <NumberFieldIncrement />
    </NumberFieldContent>
  </NumberField>
</template>
