<script setup lang="ts">
// A file data source's File tab: the file of the environment selected in the top bar (each has its
// own), to upload or replace, and how it's read: its options, and its columns (a workbook's sheets).
import { computed } from 'vue'
import { formatDate, type DataSourceFile, type DataSourceModel } from '../api'
import { defaultCsvSettings, defaultXlsxSettings } from '../dataSources'
import { fileSize } from '../files'
import { environmentName, session } from '../session'
import { Badge, Button, DataList, DataListItem, Icon, Spinner } from '@ternarytech-io/gears-ui'
import EmptyState from './EmptyState.vue'

const props = defineProps<{ source: DataSourceModel; file: DataSourceFile | undefined; uploading: boolean; canEdit: boolean }>()
const emit = defineEmits<{ upload: [] }>()

const csv = computed(() => props.source.csv ?? defaultCsvSettings())
const separators: Record<string, string> = { '': 'Detected from the header row', ',': 'Comma ( , )', ';': 'Semicolon ( ; )', '\t': 'Tab', '|': 'Pipe ( | )' }
</script>

<template>
  <div class="flex flex-col gap-6">
    <EmptyState v-if="!file" icon="file-off" :title="`No file in ${environmentName(session.environment)} yet`"
      description="Each environment has its own file. Upload one to load its data here.">
      <Button v-if="canEdit" :disabled="uploading" @click="emit('upload')"><Spinner v-if="uploading" /><Icon v-else name="upload" />Upload file</Button>
    </EmptyState>
    <div v-else class="flex flex-col gap-4">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h4 class="font-medium">{{ environmentName(session.environment) }}'s file</h4>
          <p class="text-sm text-muted-foreground">Each environment has its own.</p>
        </div>
        <Button v-if="canEdit" variant="outline" size="sm" :disabled="uploading" @click="emit('upload')"><Spinner v-if="uploading" /><Icon v-else name="upload" />Replace file</Button>
      </div>
      <DataList>
        <DataListItem label="File" :value="file.fileName" />
        <DataListItem label="Size" :value="fileSize(file.size)" />
        <DataListItem label="Uploaded" :value="formatDate(file.uploadedAt)" />
      </DataList>
    </div>

    <div class="flex flex-col gap-4 border-t pt-6">
      <h4 class="font-medium">How it's read</h4>
      <DataList v-if="source.kind === 'Xlsx'">
        <DataListItem label="Header row" :value="(source.xlsx ?? defaultXlsxSettings()).headerRow" />
      </DataList>
      <DataList v-else>
        <DataListItem label="Header row" :value="csv.headerMode === 'HeaderPresent' ? 'The first row is the header' : 'No header row'" />
        <DataListItem label="Separator" :value="separators[csv.separator] ?? csv.separator" />
        <DataListItem label="Rows to skip" :value="csv.rowsToSkip" />
      </DataList>
      <div v-if="source.kind === 'Xlsx' && source.sheets?.length" class="grid gap-1">
        <div class="text-sm text-muted-foreground">Sheets</div>
        <div v-for="sheet in source.sheets" :key="sheet.name" class="text-sm">{{ sheet.name }} <span class="text-muted-foreground">· {{ sheet.columns.length }} columns</span></div>
      </div>
      <div v-else-if="source.columns.length" class="grid gap-1.5">
        <div class="text-sm text-muted-foreground">Columns</div>
        <div class="flex flex-wrap gap-1"><Badge v-for="(column, i) in source.columns" :key="i" variant="secondary">{{ column || `Column ${i + 1}` }}</Badge></div>
      </div>
    </div>
  </div>
</template>
