<script setup lang="ts">
// The planner's questions (AI-Build-Quality-Plan step 5), as cards: each with its choices (one, or
// several), the one the AI recommends marked, and room for an answer in the builder's own words.
// Send answers says them as the builder's next message; once sent, they stay, read-only.
import { computed, reactive, ref } from 'vue'
import type { AiQuestion } from '../../api'
import { Badge, Button, Icon, Input } from '@ternarytech-io/gears-ui'

const props = defineProps<{
  questions: AiQuestion[]
  disabled?: boolean
  /** Answered already, by an earlier showing of this card. */
  answered?: boolean
}>()
const emit = defineEmits<{ answer: [text: string] }>()

const picked = reactive<Record<number, string[]>>({})
const own = reactive<Record<number, string>>({})
const sent = ref(props.answered)

function choose(at: number, label: string, multiple: boolean, on: boolean) {
  const now = picked[at] ?? []
  picked[at] = multiple ? (on ? [...now.filter(l => l !== label), label] : now.filter(l => l !== label)) : on ? [label] : []
}
const answerOf = (at: number) => [...(picked[at] ?? []), ...(own[at]?.trim() ? [own[at]!.trim()] : [])]
const ready = computed(() => props.questions.every((_, at) => answerOf(at).length > 0))
function send() {
  if (!ready.value || sent.value) return
  sent.value = true
  emit('answer', ['My answers:', ...props.questions.map((q, at) => `- ${q.question} ${answerOf(at).join('; ')}`)].join('\n'))
}
</script>

<template>
  <div class="ai-questions flex flex-col gap-2" data-testid="ai-questions">
    <fieldset v-for="(q, at) in questions" :key="at" class="ai-question" :disabled="disabled || sent">
      <legend class="ai-question-text">
        <Badge variant="secondary" v-if="q.header" class="me-1">{{ q.header }}</Badge>{{ q.question }}
      </legend>
      <label v-for="option in q.options" :key="option.label" class="ai-option">
        <input :type="q.multiple ? 'checkbox' : 'radio'" :name="`question-${at}`" class="mt-1 size-4 shrink-0 accent-primary"
          :checked="(picked[at] ?? []).includes(option.label)" @change="choose(at, option.label, q.multiple, ($event.target as HTMLInputElement).checked)">
        <span>
          <span class="font-medium">{{ option.label }}</span><span v-if="option.recommended" class="text-primary text-sm"> (recommended)</span>
          <span v-if="option.description" class="block text-sm text-muted-foreground">{{ option.description }}</span>
        </span>
      </label>
      <Input v-model="own[at]" placeholder="Or in your own words…" :aria-label="`Your own answer: ${q.question}`" class="mt-1 h-8" />
    </fieldset>
    <div v-if="!sent" class="flex justify-end">
      <Button size="sm" :disabled="!ready || disabled" @click="send"><Icon name="send" />Send answers</Button>
    </div>
    <div v-else class="text-sm text-muted-foreground">Answered.</div>
  </div>
</template>

<style scoped>
.ai-question { border: 1px solid var(--border); border-radius: var(--radius); padding: 0.5rem 0.75rem; margin: 0; }
.ai-question-text { float: none; width: auto; font-size: 0.875rem; font-weight: 500; margin-bottom: 0.25rem; padding: 0; }
.ai-option { display: flex; gap: 0.5rem; align-items: flex-start; padding: 0.25rem 0; cursor: pointer; font-size: 0.875rem; }
</style>
