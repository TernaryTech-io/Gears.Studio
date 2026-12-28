<script setup lang="ts">
// Ask AI on the Projects page ("What do you want to build?", AI-Studio-Plan step 6): the builder
// describes an app, the AI asks what it needs and proposes a plan. The plan is changed and approved
// on its own page (AiScaffoldView), where the same conversation carries on. Nothing is made here.
import { computed, onMounted, ref, watch } from 'vue'
import { Button, FormField, Icon, SelectMenu } from '@ternarytech-io/gears-ui'
import { isFileProvider } from '../../connectionStrings'
import DatabaseConnectionForm from '../DatabaseConnectionForm.vue'
import AiChatSheet from '../ai/AiChatSheet.vue'
import AiQuestionsCard from '../ai/AiQuestionsCard.vue'
import AiReply from '../ai/AiReply.vue'
import { providerNames, usePlanChat } from '../ai/planChat'

const { entries, draft, running, plan, name, provider, connectionString, connectionReady, providerItems, started, loadProviders, send, stop, reset } = usePlanChat()
const open = ref(false)
onMounted(loadProviders)

// Gears keeps a file database's file, so there's nothing to fill in; a server's needs its connection.
const needsConnection = computed(() => !isFileProvider(provider.value) || !!connectionString.value)
watch(provider, () => { if (isFileProvider(provider.value)) connectionString.value = '' })
watch([needsConnection, connectionReady], () => { if (!needsConnection.value) connectionReady.value = true }, { immediate: true })

const examples = [
  'A field service desk: customers, jobs with a status and a technician, and an email when a job is done',
  'An equipment register: what we own, who has it, and when it\'s due for service'
]

const planSummary = computed(() => {
  const count = (n: number, noun: string) => n ? [`${n} ${noun}${n === 1 ? '' : 's'}`] : []
  const p = plan.value
  return p ? [...count(p.models.length, 'model'), ...count(p.pickLists.length, 'pick list'), ...count(p.pages.length, 'page'), ...count(p.workflows.length, 'workflow')].join(', ') : ''
})
</script>

<template>
  <AiChatSheet v-model:open="open" v-model:draft="draft" :entries="entries" :running="running" :unready="!connectionReady"
    description="Describe what you want to build. The AI proposes a plan you can change, then builds the project in Gears."
    :placeholder="plan ? 'Change the plan: “No workflows yet”, “Add invoices”…' : 'What do you want to build?'"
    @send="send()" @stop="stop" @clear="reset">
    <template #reply="{ entry, at }">
      <AiReply :entry="entry" />
      <AiQuestionsCard v-if="entry.questions?.length" :questions="entry.questions" :disabled="running" :answered="at < entries.length - 1" @answer="send" />
    </template>

    <template v-if="!started">
      <FormField label="Database" description="The plan is made for it: what it can and can't store." data-testid="plan-database">
        <SelectMenu v-model="provider" :items="providerItems" aria-label="Database" />
      </FormField>
      <DatabaseConnectionForm v-if="needsConnection" v-model="connectionString" v-model:valid="connectionReady" :provider="provider" label="Development connection" />
      <div class="flex flex-col gap-2">
        <p class="text-muted-foreground text-sm">Say what it's for, who uses it, and what it keeps track of. Nothing is made until you approve the plan.</p>
        <Button v-for="example in examples" :key="example" variant="outline" size="sm" class="h-auto justify-start whitespace-normal py-2 text-left"
          :disabled="!connectionReady || running" @click="send(example)">{{ example }}</Button>
      </div>
    </template>
    <div v-else class="text-sm text-muted-foreground">Database: {{ providerNames[provider] }}</div>

    <div v-if="plan" class="flex items-center justify-between gap-4 rounded-xl border p-3" data-testid="plan-ready">
      <div class="min-w-0">
        <div class="truncate text-sm font-medium">{{ name || 'The plan' }}</div>
        <div class="text-sm text-muted-foreground">{{ planSummary }}</div>
      </div>
      <Button as-child size="sm"><RouterLink :to="{ name: 'ai-scaffold' }">Review the plan<Icon name="arrow-right" /></RouterLink></Button>
    </div>
  </AiChatSheet>
</template>
