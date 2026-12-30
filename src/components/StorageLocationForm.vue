<script setup lang="ts">
// Where a storage is in an environment: its kind's settings (a folder; a bucket and a prefix), as
// the Storages page's Location tab and the import's dialog (StorageLocationModal) edit them. A
// bucket and the like are picked from the outside system with the storage's credential.
import { computed } from 'vue'
import { Alert, AlertDescription, AlertTitle, FormField, Icon, Input, SelectMenu, Switch } from '@ternarytech-io/gears-ui'
import type { EnvironmentSlug, StorageView } from '../api'
import { environmentName } from '../session'
import { fieldsBefore, locationFields, type LocationValues } from '../storageForm'
import OptionPicker from './pipelines/OptionPicker.vue'

const props = defineProps<{ projectId: string; environment: EnvironmentSlug; storage: StorageView }>()
const values = defineModel<LocationValues>({ required: true })

const envName = computed(() => environmentName(props.environment))
const fields = computed(() => locationFields(props.storage, values.value))
// What an options source reads: the storage's credential, and the location so far.
const pickSettings = computed(() => ({ ...values.value, credential: props.storage.storage.credential ?? null }))
function set(name: string, value: unknown) {
  values.value = { ...values.value, [name]: value }
}
// Choices come camelCase (oneDrive, sharePoint): shown with a capital, as their names are written.
function choiceItems(options: string[] | null | undefined) {
  return (options ?? []).map(o => ({ label: o.charAt(0).toUpperCase() + o.slice(1), value: o }))
}
</script>

<template>
  <Alert variant="warning" v-if="!storage.kind"><Icon name="alert-triangle" /><AlertTitle>{{ `${envName} doesn't know ${storage.storage.kind} storages.` }}</AlertTitle><AlertDescription>Is its connector added and built? Its location's form comes from it.</AlertDescription></Alert>
  <div v-else class="flex flex-col gap-4">
    <p class="text-sm text-muted-foreground">
      {{ storage.kind.name }}. Kept in {{ envName }}'s vault as <code>Storage.{{ storage.storage.name }}</code>; each environment has its own.
      <template v-if="storage.storage.credential"> It signs in with <code>{{ storage.storage.credential }}</code>.</template>
    </p>
    <template v-for="f in fields" :key="f.name">
      <label v-if="f.type === 'boolean'" class="flex items-start gap-2 text-sm"><Switch class="mt-0.5" :model-value="!!values[f.name]"
        @update:model-value="v => set(f.name, v)" /><span>{{ f.label }}<span class="block text-sm text-muted-foreground">{{ f.description ?? undefined }}</span></span></label>
      <FormField v-else :label="f.label" :required="f.required" :description="f.description ?? undefined" v-slot="{ attrs }">
        <OptionPicker v-if="f.picks === 'option' && f.source" :project-id="projectId" :environment="environment" :source="f.source"
          :settings="pickSettings" :after="fieldsBefore(fields, f)" :label="f.label" :model-value="(values[f.name] as string | undefined) ?? ''"
          @update:model-value="v => set(f.name, v)" />
        <SelectMenu v-else-if="f.type === 'choice'" :model-value="(values[f.name] as string | undefined) ?? ''" :items="choiceItems(f.options)" :aria-label="f.label"
          @update:model-value="v => set(f.name, v)" />
        <Input v-bind="attrs" v-else-if="f.type === 'number'" type="number" :model-value="String(values[f.name] ?? '')"
          @update:model-value="v => set(f.name, v === '' ? undefined : Number(v))" />
        <Input v-bind="attrs" v-else :model-value="(values[f.name] as string | undefined) ?? ''" :aria-label="f.label" @update:model-value="v => set(f.name, v)" />
      </FormField>
    </template>
  </div>
</template>
