<script setup lang="ts">
// The Code section: the C# the model generates (Models/Generated), read-only. Developers edit it
// through a clone (`gears clone`); the Studio shows what the last save wrote.
import { computed, ref, watch } from 'vue'
import type { PanelListItem } from '@ternarytech-io/gears-ui'
import { api, errorText } from '../api'
import { useModelSave } from '../modelSave'
import { Alert, AlertTitle, Card, CardAction, CardContent, CardHeader, Icon, PanelList, SectionLayout } from '@ternarytech-io/gears-ui'
import EmptyState from './EmptyState.vue'
import { CodeEditor } from '@ternarytech-io/gears-ui/code-editor'

const props = defineProps<{ projectId: string }>()

const files = ref<{ path: string; content: string }[] | null>(null)
const selected = ref('')
const error = ref('')
const file = computed(() => files.value?.find(f => f.path === selected.value))
const fileItems = computed<PanelListItem[]>(() => (files.value ?? []).map(f => ({ value: f.path, label: f.path, icon: 'file-code' })))

// Read again once the model is saved, which generates it.
const { state: modelSave } = useModelSave(props.projectId)
watch(() => modelSave.saved, async () => {
  try {
    files.value = await api.code(props.projectId)
    if (!file.value) selected.value = files.value[0]?.path ?? ''
  } catch (e) {
    error.value = errorText(e, 'The code could not be loaded.')
  }
}, { immediate: true })
</script>

<template>
  <SectionLayout title="Code">
    <template #panel>
      <PanelList v-model="selected" heading="Models/Generated" :items="fileItems" />
    </template>

    <Alert variant="destructive" v-if="error" class="shrink-0"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
    <Card v-else-if="files && !files.length"><CardContent>
      <EmptyState icon="file-code" title="No code yet" description="Saving the model generates the code." />
    </CardContent></Card>
    <Card v-else-if="files" class="flex-1 flex flex-col gap-0 pb-0" style="min-height: 0"><CardHeader class="border-b">
        <h3 class="font-heading text-base font-medium font-mono truncate">{{ file?.path }}</h3>
      <CardAction class="flex items-center gap-2">
        <span class="text-sm text-muted-foreground">Read-only · edit through <code>gears clone</code></span>
      </CardAction></CardHeader>
      <CodeEditor :model-value="file?.content ?? ''" language="csharp" read-only label="Generated code" flush class="flex-1" />
    </Card>
  </SectionLayout>
</template>
