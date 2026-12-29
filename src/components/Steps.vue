<script setup lang="ts">
// A wizard's steps across the top: each a numbered circle (a check once done), its title and
// description, joined by a line (Gears UI's Stepper). v-model is the step, counted from 0. A done
// step is a button, to go back to it; the current one and those after are marked, not chosen (as 0.x's TSteps).
import { computed } from 'vue'
import { Button, Icon, Stepper, StepperDescription, StepperItem, StepperSeparator, StepperTitle, StepperTrigger } from '@ternarytech-io/gears-ui'
import type { StepItem } from '../steps'

const props = defineProps<{ items: StepItem[] }>()
const model = defineModel<number>({ default: 0 })
const current = computed({ get: () => model.value + 1, set: (v: number) => { model.value = v - 1 } })
</script>

<template>
  <!-- isolate: the circles are above their line, never above the page's top bar as it scrolls. -->
  <Stepper v-model="current" class="isolate flex w-full items-start gap-2">
    <StepperItem v-for="(item, i) in props.items" :key="i" v-slot="{ state }" :step="i + 1" class="relative flex w-full flex-col items-center justify-center">
      <StepperSeparator v-if="i < props.items.length - 1"
        class="absolute top-4 right-[calc(-50%+20px)] left-[calc(50%+20px)] block h-0.5 shrink-0 rounded-full bg-muted group-data-[state=completed]:bg-primary" />
      <StepperTrigger v-if="state === 'completed'" as-child>
        <Button size="icon-sm" class="z-10 shrink-0 rounded-full" :aria-label="`Back to ${item.title}`"><Icon name="check" /></Button>
      </StepperTrigger>
      <span v-else :aria-current="state === 'active' ? 'step' : undefined"
        :class="['z-10 flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-medium',
          state === 'active' ? 'bg-primary text-primary-foreground' : 'border bg-background text-muted-foreground']">{{ i + 1 }}</span>
      <div class="mt-2 flex flex-col items-center text-center">
        <StepperTitle class="text-sm font-semibold">{{ item.title }}</StepperTitle>
        <StepperDescription v-if="item.description" class="text-xs text-muted-foreground">{{ item.description }}</StepperDescription>
      </div>
    </StepperItem>
  </Stepper>
</template>
