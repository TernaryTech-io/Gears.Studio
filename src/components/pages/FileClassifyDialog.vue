<script setup lang="ts">
// Classifying at upload (File-Storage-Plan S6b step 5, decision 6): a file component set to Ask
// opens this before it uploads. The person picks a file type (from those the component offers
// and they may add to) and fills in its fields; the files dropped together all get that answer
// (decision 11). Required fields (not nullable, with no default) must be filled first.
import { computed, ref, watch } from 'vue'
import { IconAlertTriangle, IconUpload } from '@tabler/icons-vue'
import {
  Alert, AlertDescription, AlertTitle, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, FormField, Input,
  SelectMenu, Switch
} from '@ternarytech-io/gears-ui'
import NumberInput from '../NumberInput.vue'
import type { AddableFileType, FileAnswer, PropertyModel } from '../../api'
import { fieldDefaults } from '../../files'

const props = defineProps<{ types: AddableFileType[]; files: number }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ answer: [answer: FileAnswer | null] }>()

const type = ref<string | undefined>()
const values = ref<Record<string, unknown>>({})
const tried = ref(false)

watch(open, o => {
  if (!o) return
  tried.value = false
  type.value = props.types.length === 1 ? props.types[0]!.name : undefined
}, { immediate: true })
const chosen = computed(() => props.types.find(t => t.name === type.value) ?? null)
watch(chosen, t => { values.value = t ? fieldDefaults(t.properties) : {} }, { immediate: true })

const items = computed(() => props.types.map(t => ({ label: t.name, value: t.name, description: t.category ?? undefined, icon: 'file-description' })))
const kindOf = (p: PropertyModel) => p.type === 'Bool' ? 'bool'
  : ['Int', 'Long', 'Decimal', 'Double'].includes(p.type) ? 'number'
    : p.type === 'Date' ? 'date' : p.type === 'DateTime' ? 'datetime' : p.type === 'Time' ? 'time' : 'text'
const local = (value: unknown) => typeof value === 'string' && value ? value.slice(0, 16) : ''
const required = (p: PropertyModel) => !p.nullable && p.type !== 'Bool' && !p.default
const missing = computed(() => (chosen.value?.properties ?? []).filter(p => required(p) && (values.value[p.name] === undefined || values.value[p.name] === null || values.value[p.name] === '')))

function finish() {
  tried.value = true
  if (!chosen.value || missing.value.length) return
  emit('answer', { type: chosen.value.name, values: { ...values.value } })
  open.value = false
}
function cancel() {
  emit('answer', null)
  open.value = false
}
</script>

<template>
  <!-- Only Cancel or Upload closes it: the upload waits for the answer. -->
  <Dialog v-model:open="open">
    <DialogContent :show-close-button="false" @interact-outside.prevent @escape-key-down.prevent>
      <DialogHeader>
        <DialogTitle>{{ files === 1 ? 'What is this file?' : `What are these ${files} files?` }}</DialogTitle>
        <DialogDescription class="sr-only">Choose a file type and fill in its fields before it uploads.</DialogDescription>
      </DialogHeader>
      <div class="flex flex-col gap-4">
        <Alert v-if="!types.length" variant="warning">
          <IconAlertTriangle />
          <AlertTitle>There's no file type you may add here.</AlertTitle>
          <AlertDescription>Ask an Owner for a grant to add files in a category, or a Builder to offer other file types.</AlertDescription>
        </Alert>
        <FormField v-else label="File type" :error="tried && !chosen ? 'Choose what the files are.' : undefined"
          :description="files > 1 ? 'Each of the files gets this type and these fields.' : undefined">
          <SelectMenu v-model="type" :items="items" placeholder="Choose a file type" />
        </FormField>
        <template v-if="chosen">
          <p v-if="chosen.description" class="text-sm text-muted-foreground">{{ chosen.description }}</p>
          <FormField v-for="f in chosen.properties" :key="f.name" v-slot="{ attrs }" :label="f.label || f.name" :required="required(f)"
            :error="tried && missing.includes(f) ? 'Fill this in.' : undefined" :description="f.form?.help ?? undefined">
            <Switch v-if="kindOf(f) === 'bool'" v-bind="attrs" :model-value="!!values[f.name]" @update:model-value="v => values[f.name] = v" />
            <NumberInput v-else-if="kindOf(f) === 'number'" :model-value="typeof values[f.name] === 'number' ? values[f.name] as number : null"
              @update:model-value="v => values[f.name] = v ?? null" />
            <Input v-else-if="kindOf(f) === 'date'" v-bind="attrs" type="date" :model-value="typeof values[f.name] === 'string' ? (values[f.name] as string).slice(0, 10) : ''"
              @update:model-value="v => values[f.name] = v || null" />
            <Input v-else-if="kindOf(f) === 'datetime'" v-bind="attrs" type="datetime-local" :model-value="local(values[f.name])"
              @update:model-value="v => values[f.name] = v ? new Date(String(v)).toISOString() : null" />
            <Input v-else-if="kindOf(f) === 'time'" v-bind="attrs" type="time" :model-value="typeof values[f.name] === 'string' ? values[f.name] as string : ''"
              @update:model-value="v => values[f.name] = v || null" />
            <Input v-else v-bind="attrs" :model-value="values[f.name] == null ? '' : String(values[f.name])" @update:model-value="v => values[f.name] = v" />
          </FormField>
        </template>
      </div>
      <DialogFooter>
        <Button variant="ghost" @click="cancel">Cancel</Button>
        <Button v-if="types.length" @click="finish"><IconUpload />{{ files === 1 ? 'Upload' : `Upload ${files}` }}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
