<script setup lang="ts">
// A picker for a setting whose values come from a connector (its options source: an S3
// credential's buckets, a SharePoint site's libraries). The values are read from the outside
// system with the node's settings so far (its credential), in Development: on the server for an
// connector that ships with Gears, through Development's running Worker for the project's own.
// The value it has stays listed when the source doesn't give it (or can't be read).
import { computed, ref, watch } from 'vue'
import { api, errorText, type EnvironmentSlug } from '../../api'
import { Button, Icon, SelectMenu, Spinner } from '@ternarytech-io/gears-ui'

const props = defineProps<{
  projectId?: string
  /** The environment whose credentials it reads with; Development when unset (a node's settings). */
  environment?: EnvironmentSlug
  /** The options source's key (`s3.buckets`). */
  source: string
  /** The node's settings so far, which the source reads its credential from. */
  settings: Record<string, unknown>
  modelValue: string
  disabled?: boolean
  label: string
}>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const items = ref<{ value: string; label: string; description: string | null }[]>([])
const loading = ref(false)
const error = ref('')

async function load() {
  if (!props.projectId) return
  loading.value = true
  error.value = ''
  try {
    items.value = (await api.connectorOptions(props.projectId, props.environment ?? 'development', props.source, props.settings)).items
  } catch (e) {
    items.value = []
    error.value = errorText(e, 'The choices couldn\'t be read.')
  } finally {
    loading.value = false
  }
}
// Read again when the credential (or anything else the source reads) changes.
watch(() => [props.settings?.credential, props.environment], load, { immediate: true })

const choices = computed(() => {
  const listed = items.value.map(i => ({ label: i.label, value: i.value, description: i.description ?? undefined }))
  if (props.modelValue && !listed.some(i => i.value === props.modelValue))
    listed.unshift({ label: props.modelValue, value: props.modelValue, description: error.value ? 'Not checked' : 'Not offered now' })
  return [{ label: loading.value ? 'Reading the choices…' : 'Pick one', value: '' }, ...listed]
})
</script>

<template>
  <div class="flex flex-col gap-1">
    <div class="flex gap-1">
      <SelectMenu class="grow" :model-value="modelValue" :items="choices" :disabled="disabled" :aria-label="label"
        @update:model-value="v => emit('update:modelValue', (v as string) ?? '')" />
      <Button variant="ghost" size="icon-sm" :disabled="disabled"
        :aria-label="`Read ${label}'s choices again`" title="Read the choices again" @click="load"><Spinner v-if="loading" /><Icon v-else name="refresh" /></Button>
    </div>
    <div v-if="error" class="text-sm text-destructive">{{ error }}</div>
  </div>
</template>
