<script setup lang="ts">
// A date and a time (the Date and time input, and the DateTime property kind): the Single date's
// calendar beside Gears UI's time input. v-model is always UTC, "YYYY-MM-DDTHH:mm:ssZ" (null when
// there's no date); it's shown and typed in the user's time zone. A time without a date waits for
// the date; a date without a time is its midnight. `min` and `max` (UTC) limit the calendar, and the
// time on their own days. (Gears UI 1.0's calendar has no week numbers: `weekNumbers` is kept for
// the saved property, and shows nothing.)
import { computed, ref, watch } from 'vue'
import { DatePicker, TimeInput } from '@ternarytech-io/gears-ui'
import { fromLocal, localParts, timeZone } from './dateTimes'

const props = withDefaults(defineProps<{
  hour12?: boolean; seconds?: boolean; step?: 1 | 5 | 10 | 15 | 30 | 60 | null
  min?: string | null; max?: string | null
  format?: string; firstWeekday?: 0 | 1; weekNumbers?: boolean
  placeholder?: string; disabled?: boolean; invalid?: boolean; label?: string
}>(), { step: 30 })
const model = defineModel<string | null | undefined>()

const date = ref<string | null>(null)
const time = ref<string | null>(null)
// What this sent last, so its own change doesn't reset what's being typed.
let sent: string | null | undefined
function show(v: string | null | undefined) {
  const parts = localParts(v, props.seconds)
  date.value = parts?.date ?? null
  time.value = parts?.time ?? null
}
watch(model, v => {
  if ((v || null) !== sent) show(v)
}, { immediate: true })
watch(() => props.seconds, () => { if (model.value) show(model.value) })
function send() {
  const next = fromLocal(date.value, time.value) || null
  sent = next
  if (next !== (model.value || null)) model.value = next
}
function setDate(v: string | string[] | null | undefined) {
  date.value = (Array.isArray(v) ? v[0] : v) || null
  send()
}
function setTime(v: string | null | undefined) {
  time.value = v || null
  send()
}

const lowest = computed(() => localParts(props.min, props.seconds))
const highest = computed(() => localParts(props.max, props.seconds))
// The time is limited on the earliest's and latest's own days.
const timeMin = computed(() => (lowest.value && date.value === lowest.value.date ? lowest.value.time : null))
const timeMax = computed(() => (highest.value && date.value === highest.value.date ? highest.value.time : null))
const zone = timeZone()
</script>

<template>
  <div class="page-date-time" :title="`In ${zone}`">
    <DatePicker :model-value="date" :format="format" :first-weekday="firstWeekday" :min="lowest?.date" :max="highest?.date"
      :placeholder="placeholder" :disabled="disabled" :invalid="invalid" class="page-date-time-date" :aria-label="label ? `${label}, date` : 'Date'"
      @update:model-value="setDate" />
    <TimeInput :model-value="time" :hour-cycle="hour12 ? 12 : 24" :seconds="seconds" :step="step" :min="timeMin" :max="timeMax" :disabled="disabled"
      :invalid="invalid" class="page-date-time-time" :aria-label="label ? `${label}, time in ${zone}` : `Time in ${zone}`" @update:model-value="setTime" />
  </div>
</template>

<style scoped>
.page-date-time { display: flex; gap: calc(var(--spacing) * 2); min-width: 0; }
.page-date-time > .page-date-time-date { flex: 3 1 0; min-width: 0; }
.page-date-time > .page-date-time-time { flex: 2 1 0; min-width: 7rem; }
</style>
